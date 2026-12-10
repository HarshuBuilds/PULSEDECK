/**
 * PulseDeck — URL state sharing.
 *
 * v1.0 links pack the four-lane deck (patterns, arrangement, macros) plus the
 * persona into `#s=` as a compact, lossy-on-rests JSON document. They still
 * load exactly as before:
 *
 *   https://…/#s=eyJ2IjoxLC…
 *
 * v2.0 links (`{ v: 2 }`) carry the whole schema-2 document verbatim — dynamic
 * tracks, polyphonic tick notes, meter, sections, acoustics and metadata — so a
 * round trip is lossless. Above MAX_SHARE_URL_LENGTH the build function falls
 * back to the v1 payload with an explicit warning rather than truncating the
 * document silently. Base64url needs no compression library; malformed or
 * out-of-range v1 payloads are repaired by the same validators the bridge uses.
 */

import { normalizeSteps, sanitizeSections } from '../agent/actionDispatcher';
import { PERSONA_IDS } from '../dna/sonicDna';
import { SCALES } from '../music/scales';
import { migrateProject, projectToLegacy } from '../state/migrations';
import { PROJECT_SCHEMA_VERSION, type UniversalProject } from '../types/universal';
import {
  TRACK_IDS,
  trackLength,
  type PersonaId,
  type ScaleName,
  type SongProject,
  type SongSection,
  type StepEvent,
  type TrackId,
} from '../types/studio';

export const SHARE_HASH_PREFIX = '#s=';

/**
 * Practical URL budget. Chrome and Firefox accept far longer URLs, but links
 * past ~32k are unreliable once pasted through chat clients, mail gateways or
 * proxies, and a silently truncated link is worse than a smaller honest one.
 * Above this budget the share action falls back to the four-lane 1.0 link and
 * returns an explicit warning instead of dropping dynamic tracks silently.
 */
export const MAX_SHARE_URL_LENGTH = 32_000;

/** `[step, velocity ×100, degree, flags, gateSteps?]` — flags: 1 glide, 2 accent. */
type SharedHit = [number, number, number, number, number?];
/** `[id, name, bars, activeTracks, filterTargetHz, driveTarget]` */
type SharedSection = [string, string, number, TrackId[], number, number];

interface SharedPayload {
  v: 1;
  t: string;
  b: number;
  k: ScaleName;
  w: number;
  c: number;
  d: number;
  f: number;
  p?: PersonaId;
  l: Record<TrackId, SharedHit[]>;
  s: SharedSection[];
  /** Per-lane loop length, in TRACK_IDS order; omitted when all lanes are 16. */
  L?: number[];
  /** Seed of the last generated variation, so mutations continue reproducibly. */
  x?: number;
}

export interface SharedSong {
  /** Always a playable four-lane projection of the link. */
  project: SongProject;
  /** Present for schema-2 links: dynamic tracks, meter, notes and acoustics. */
  universal?: UniversalProject;
  /** Persona the link was created on; null when the link carried none. */
  persona: PersonaId | null;
  /** True when the link restored the full schema-2 song (not just four lanes). */
  lossless: boolean;
}

/** Result of building a share URL, including an explicit fallback reason. */
export interface ShareLinkResult {
  url: string;
  mode: 'universal' | 'legacy';
  warnings: string[];
  payloadChars: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(value, 0, 1);

const round = (value: number, digits = 3): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const SCALE_IDS = Object.keys(SCALES) as ScaleName[];

const isScale = (value: unknown): value is ScaleName =>
  typeof value === 'string' && SCALE_IDS.includes(value as ScaleName);

const isPersona = (value: unknown): value is PersonaId =>
  typeof value === 'string' && (PERSONA_IDS as readonly string[]).includes(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/* ------------------------------------------------------------------ *
 * base64url (browser only — the deck never renders on the server)
 * ------------------------------------------------------------------ */

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window
    .btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(value: string): string {
  const normalised = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalised.length % 4 === 0 ? '' : '='.repeat(4 - (normalised.length % 4));
  const binary = window.atob(normalised + padding);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/* ------------------------------------------------------------------ *
 * Encode
 * ------------------------------------------------------------------ */

function encodeLane(steps: StepEvent[]): SharedHit[] {
  const hits: SharedHit[] = [];
  for (const event of steps) {
    if (!event.active) continue;
    const flags = (event.glide ? 1 : 0) | (event.accent ? 2 : 0);
    const hit: SharedHit = [
      event.step,
      Math.round(clamp01(event.velocity) * 100),
      event.degree === undefined ? 0 : Math.round(clamp(event.degree, -14, 14)),
      flags,
    ];
    // Gate length is real note state (it extends the 808 body), so it travels too.
    if ((event.length ?? 1) > 1) hit[4] = Math.round(clamp(event.length ?? 1, 1, 16));
    hits.push(hit);
  }
  return hits;
}

function encodeSections(sections: SongSection[]): SharedSection[] {
  return sections.map((section) => [
    section.id,
    section.name,
    section.bars,
    [...section.activeTracks],
    Math.round(clamp(section.filterTargetHz, 60, 18000)),
    round(clamp01(section.driveTarget)),
  ]);
}

/**
 * Schema-2 payload: the whole document, including dynamic tracks, tick-based
 * polyphonic notes, meter, arrangement, acoustics and metadata. JSON is used
 * verbatim so the round trip is lossless; only base64url wraps it.
 */
export function encodeUniversalSharedSong(project: UniversalProject): string {
  return toBase64Url(JSON.stringify({ v: 2, p: project }));
}

/** Structural gate before trusting a schema-2 payload. */
function isUniversalShare(value: unknown): value is UniversalProject {
  if (!isRecord(value) || value.schemaVersion !== PROJECT_SCHEMA_VERSION) return false;
  if (typeof value.title !== 'string' || !isRecord(value.musical)) return false;
  if (!isRecord(value.metadata) || !isRecord(value.master) || !isRecord(value.acoustics)) return false;
  if (!Array.isArray(value.sections) || !Array.isArray(value.tracks) || value.tracks.length === 0) return false;
  return value.tracks.every(
    (track) =>
      isRecord(track) &&
      typeof track.id === 'string' &&
      Array.isArray(track.notes) &&
      Array.isArray(track.steps),
  );
}

/**
 * v2 share URL: the full song when it fits, otherwise the four-lane 1.0 link
 * with an explicit warning instead of silently dropping data.
 */
export function buildShareUrlForProject(
  project: UniversalProject,
  href = window.location.href,
  limit = MAX_SHARE_URL_LENGTH,
): ShareLinkResult {
  const base = href.split('#')[0] ?? href;
  const payload = encodeUniversalSharedSong(project);
  const url = `${base}${SHARE_HASH_PREFIX}${payload}`;

  if (url.length <= limit) {
    return { url, mode: 'universal', warnings: [], payloadChars: payload.length };
  }

  const legacyPayload = encodeSharedSong(projectToLegacy(project), project.metadata.persona);
  return {
    url: `${base}${SHARE_HASH_PREFIX}${legacyPayload}`,
    mode: 'legacy',
    payloadChars: legacyPayload.length,
    warnings: [
      `This song needs ${url.length} characters, over the ${limit}-character link budget. ` +
        'The link carries the four core lanes; dynamic tracks, meter and acoustic space are not included.',
    ],
  };
}

/** The bare payload for the hash, without the `#s=` prefix. */
export function encodeSharedSong(project: SongProject, persona: PersonaId | null): string {
  const payload: SharedPayload = {
    v: 1,
    t: project.title.slice(0, 48),
    b: Math.round(clamp(project.bpm, 60, 200)),
    k: project.scale,
    w: round(clamp01(project.swing)),
    c: round(clamp01(project.sidechain)),
    d: round(clamp01(project.drive)),
    f: Math.round(clamp(project.filterHz, 60, 18000)),
    l: {
      drums: encodeLane(project.tracks.drums),
      bass808: encodeLane(project.tracks.bass808),
      hook: encodeLane(project.tracks.hook),
      pad: encodeLane(project.tracks.pad),
    },
    s: encodeSections(project.sections),
  };

  const lengths = TRACK_IDS.map((trackId) => trackLength(project, trackId));
  if (lengths.some((length) => length !== 16)) payload.L = lengths;
  if (typeof project.variationSeed === 'number') payload.x = project.variationSeed;

  if (persona) payload.p = persona;
  return toBase64Url(JSON.stringify(payload));
}

/** Full share URL: the current page, hash replaced (never bloated). */
export function buildShareUrl(
  project: SongProject,
  persona: PersonaId | null,
  href = window.location.href,
): string {
  const base = href.split('#')[0] ?? href;
  return `${base}${SHARE_HASH_PREFIX}${encodeSharedSong(project, persona)}`;
}

/* ------------------------------------------------------------------ *
 * Decode
 * ------------------------------------------------------------------ */

function decodeLane(raw: unknown, trackId: TrackId): StepEvent[] {
  const events: StepEvent[] = [];

  if (Array.isArray(raw)) {
    for (const entry of raw.slice(0, 40)) {
      if (!Array.isArray(entry) || entry.length < 2) continue;

      const step = Math.round(Number(entry[0]));
      if (!Number.isFinite(step)) continue;

      const velocity = Number(entry[1]);
      const event: StepEvent = {
        step,
        active: true,
        velocity: Number.isFinite(velocity) ? clamp01(velocity / 100) : 0.8,
      };

      if (trackId !== 'drums') {
        const degree = Math.round(Number(entry[2] ?? 0));
        event.degree = Number.isFinite(degree) ? clamp(degree, -14, 14) : 0;
      }

      const flags = Math.round(Number(entry[3] ?? 0));
      if (Number.isFinite(flags)) {
        if ((flags & 1) === 1) event.glide = true;
        if ((flags & 2) === 2) event.accent = true;
      }

      const length = Math.round(Number(entry[4] ?? 1));
      if (Number.isFinite(length) && length > 1) {
        event.length = Math.min(16, Math.max(1, length));
      }

      events.push(event);
    }
  }

  // `normalizeSteps` guarantees exactly 16 slots and drops duplicates.
  return normalizeSteps(events);
}

function decodeSections(raw: unknown): SongSection[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const sections: SongSection[] = [];
  for (const entry of raw.slice(0, 8)) {
    if (!Array.isArray(entry) || entry.length < 3) continue;

    const tracks = Array.isArray(entry[3])
      ? (entry[3].filter((trackId) => typeof trackId === 'string') as TrackId[])
      : [...TRACK_IDS];

    sections.push({
      id: typeof entry[0] === 'string' ? entry[0] : `section-${sections.length + 1}`,
      name: typeof entry[1] === 'string' ? entry[1] : `SECTION ${sections.length + 1}`,
      bars: Math.round(Number(entry[2])),
      activeTracks: tracks,
      filterTargetHz: Number(entry[4]),
      driveTarget: Number(entry[5]),
    });
  }

  if (sections.length === 0) return null;
  return sanitizeSections(sections);
}

/** Decode a payload into a legal project, or null when it is not one of ours. */
export function decodeSharedSong(payload: string): SharedSong | null {
  if (payload.trim() === '') return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(fromBase64Url(payload));
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;

  // v2 — the full schema-2 document.
  if (isRecord(parsed) && parsed.v === 2) {
    const rawDocument = parsed.p;
    if (!isUniversalShare(rawDocument)) return null;
    try {
      // Run the payload through the same migration + clamping path as a file.
      const document = migrateProject(rawDocument, { source: 'share-link' }).project;
      return {
        project: projectToLegacy(document),
        universal: document,
        persona: isPersona(document.metadata.persona) ? document.metadata.persona : null,
        lossless: true,
      };
    } catch {
      return null;
    }
  }

  const raw = parsed as Partial<SharedPayload>;
  if (raw.v !== 1) return null;

  const sections = decodeSections(raw.s);
  if (!sections) return null;

  const lanes: Partial<Record<TrackId, unknown>> =
    raw.l !== null && typeof raw.l === 'object' ? raw.l : {};
  const bpm = Math.round(Number(raw.b));

  const rawLengths = Array.isArray(raw.L) ? raw.L : [];
  const trackLengths: Partial<Record<TrackId, number>> = {};
  TRACK_IDS.forEach((trackId, index) => {
    const value = Math.round(Number(rawLengths[index] ?? 16));
    if (Number.isFinite(value) && value !== 16) {
      trackLengths[trackId] = Math.min(16, Math.max(1, value));
    }
  });

  const project: SongProject = {
    title:
      typeof raw.t === 'string' && raw.t.trim() !== '' ? raw.t.trim().slice(0, 48) : 'SHARED BEAT',
    bpm: Number.isFinite(bpm) ? clamp(bpm, 60, 200) : 134,
    scale: isScale(raw.k) ? raw.k : 'D_phrygian',
    swing: clamp01(Number(raw.w)),
    sidechain: clamp01(Number(raw.c)),
    drive: clamp01(Number(raw.d)),
    filterHz: clamp(Number(raw.f), 60, 18000),
    tracks: {
      drums: decodeLane(lanes.drums, 'drums'),
      bass808: decodeLane(lanes.bass808, 'bass808'),
      hook: decodeLane(lanes.hook, 'hook'),
      pad: decodeLane(lanes.pad, 'pad'),
    },
    sections,
    ...(Object.keys(trackLengths).length > 0 ? { trackLengths } : {}),
  };

  const seed = Number(raw.x);
  if (Number.isFinite(seed) && seed >= 0) project.variationSeed = Math.round(seed);

  if (!Number.isFinite(project.swing)) project.swing = 0;
  if (!Number.isFinite(project.sidechain)) project.sidechain = 0.5;
  if (!Number.isFinite(project.drive)) project.drive = 0.5;
  if (!Number.isFinite(project.filterHz)) project.filterHz = 12000;

  return { project, persona: isPersona(raw.p) ? raw.p : null, lossless: false };
}

/** Read a share link out of `location.hash`, ignoring anything else. */
export function readShareFromLocation(hash = window.location.hash): SharedSong | null {
  if (!hash.startsWith(SHARE_HASH_PREFIX)) return null;
  const payload = hash.slice(SHARE_HASH_PREFIX.length);
  if (payload === '') return null;
  return decodeSharedSong(payload);
}
