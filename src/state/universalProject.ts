/**
 * PulseDeck v1.1 — dynamic track operations.
 *
 * The schema-2 document is immutable in spirit: every operation here returns a
 * new project and leaves the caller's object untouched. That makes adding and
 * removing tracks safe inside React state, undo and the agent bridge.
 *
 * Operations never touch unrelated channels, the arrangement order of existing
 * tracks, acoustic settings or the deck's 1.0 projection. `syncUniversalFromLegacy`
 * folds edits made on the four shipped lanes back into the document while
 * keeping any dynamically added channels intact.
 */

import { SCALES } from '../music/scales';
import { channelDefaultsFor, getInstrument } from '../audio/instrumentCatalog';
import { defaultStripForRole } from '../audio/channelStrip';
import type { ChannelMix, PersonaId, ScaleName, SongProject, StepEvent, TrackId } from '../types/studio';
import { TRACK_IDS } from '../types/studio';
import {
  DEFAULT_LOOP_TICKS,
  MAX_TRACK_CHANNELS,
  TICKS_PER_STEP,
  createNoteEvent,
  ticksPerBar,
  dynamicChannels,
  isChannelAudible,
  isNeutralStrip,
  normalizeNoteEvents,
  type ChannelStrip,
  type InstrumentCategory,
  type InstrumentSettings,
  type NoteEvent,
  type TrackChannel,
  type TrackRole,
  type UniversalProject,
  type UniversalSection,
} from '../types/universal';
import {
  LEGACY_CHANNEL_IDS,
  LEGACY_LANE_DEFINITIONS,
  SCALE_TONIC,
  migrateProject,
  normalizeLegacySteps,
  stepsToNoteEvents,
} from './migrations';

export { dynamicChannels, isChannelAudible };

export interface RoleDefaults {
  name: string;
  instrumentId: string;
  category: InstrumentCategory;
  settings: InstrumentSettings;
  /** Default reverb character, 0–1. */
  reverbSend: number;
  /** Default kick-duck depth, 0–1. */
  sidechainAmount: number;
}

/**
 * Defaults for a newly added track. `sampled` never appears yet: the sampler
 * lands in 1.2 behind the internal abstraction, exactly as planned.
 */
export const ROLE_DEFAULTS: Record<TrackRole, RoleDefaults> = {
  drums: {
    name: 'DRUM KIT',
    instrumentId: 'trap_drums',
    category: 'drums',
    settings: { backend: 'procedural', voice: 'drums' },
    reverbSend: 0.08,
    sidechainAmount: 0,
  },
  bass: {
    name: 'BASS',
    instrumentId: 'titan_808',
    category: 'bass',
    settings: { backend: 'procedural', voice: 'titan808' },
    reverbSend: 0.02,
    sidechainAmount: 1,
  },
  keys: {
    name: 'KEYS',
    instrumentId: 'rhodes',
    category: 'keys',
    settings: { backend: 'procedural', voice: 'fm' },
    reverbSend: 0.24,
    sidechainAmount: 0.55,
  },
  melody: {
    name: 'MELODY',
    instrumentId: 'tr808_cowbell',
    category: 'melody',
    settings: { backend: 'procedural', voice: 'cowbell' },
    reverbSend: 0.3,
    sidechainAmount: 0.45,
  },
  strings: {
    name: 'STRINGS',
    instrumentId: 'string_ensemble',
    category: 'strings',
    settings: { backend: 'procedural', voice: 'pad' },
    reverbSend: 0.4,
    sidechainAmount: 0.25,
  },
  brass: {
    name: 'BRASS',
    instrumentId: 'brass_section',
    category: 'brass',
    settings: { backend: 'procedural', voice: 'pad' },
    reverbSend: 0.32,
    sidechainAmount: 0.3,
  },
  choir: {
    name: 'CHOIR',
    instrumentId: 'choir_aah',
    category: 'choir',
    settings: { backend: 'procedural', voice: 'pad' },
    reverbSend: 0.45,
    sidechainAmount: 0.2,
  },
  pads: {
    name: 'PAD',
    instrumentId: 'atmos_pad',
    category: 'pads',
    settings: { backend: 'procedural', voice: 'pad' },
    reverbSend: 0.38,
    sidechainAmount: 0.35,
  },
  guitars: {
    name: 'GUITAR',
    instrumentId: 'nylon_guitar',
    category: 'guitars',
    settings: { backend: 'procedural', voice: 'fm' },
    reverbSend: 0.28,
    sidechainAmount: 0.4,
  },
  world: {
    name: 'WORLD',
    instrumentId: 'sitar',
    category: 'world',
    settings: { backend: 'procedural', voice: 'cowbell' },
    reverbSend: 0.3,
    sidechainAmount: 0.35,
  },
  percussion: {
    name: 'PERCUSSION',
    instrumentId: 'world_percussion',
    category: 'drums',
    settings: { backend: 'procedural', voice: 'drums' },
    reverbSend: 0.18,
    sidechainAmount: 0.2,
  },
  woodwinds: {
    name: 'WOODWINDS',
    instrumentId: 'flute',
    category: 'melody',
    settings: { backend: 'procedural', voice: 'fm' },
    reverbSend: 0.3,
    sidechainAmount: 0.3,
  },
  synth: {
    name: 'SYNTH',
    instrumentId: 'supersaw',
    category: 'electronic',
    settings: { backend: 'procedural', voice: 'saw' },
    reverbSend: 0.26,
    sidechainAmount: 0.5,
  },
};

const MAX_NAME = 24;
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
const clamp01 = (value: number): number => clamp(value, 0, 1);

function channelIdExists(project: UniversalProject, id: string): boolean {
  return project.tracks.some((channel) => channel.id === id);
}

function nextChannelId(project: UniversalProject, role: TrackRole): string {
  let index = project.tracks.length + 1;
  let id = `channel-${role}-${index}`;
  while (channelIdExists(project, id)) {
    index += 1;
    id = `channel-${role}-${index}`;
  }
  return id;
}

export interface NewTrackSpec {
  role: TrackRole;
  name?: string;
  instrumentId?: string;
  category?: InstrumentCategory;
  /** Polyphonic content for the new track. */
  notes?: NoteEvent[];
  /** 1.0-style step content, converted through the same lane semantics. */
  steps?: StepEvent[];
  volume?: number;
  pan?: number;
  reverbSend?: number;
  sidechainAmount?: number;
  loopTicks?: number;
  /** v3.10 — explicit mix strip; defaults to the role's high-pass pocket. */
  strip?: ChannelStrip;
  /** Add to every arrangement block (default true, so it is audible at once). */
  addToSections?: boolean;
  /** Explicit id, used by tests and imports; validated for uniqueness. */
  id?: string;
}

/**
 * Create one dynamic channel. The new track gets a stable id, role defaults and
 * is added to every arrangement section so it can be heard immediately.
 */
export function createTrackChannel(project: UniversalProject, spec: NewTrackSpec): TrackChannel {
  const defaults = ROLE_DEFAULTS[spec.role];
  if (!defaults) throw new Error(`Unknown track role "${String(spec.role)}".`);

  // v1.2+: an explicit catalog instrument carries its own voice, category and
  // mix defaults, while role defaults remain the fallback for older callers.
  const definition = spec.instrumentId ? getInstrument(spec.instrumentId) : undefined;
  const catalog = definition ? channelDefaultsFor(definition) : null;

  const meterBar = ticksPerBar(project.musical.timeSignature);
  const loopTicks = Math.max(
    TICKS_PER_STEP,
    Math.round(spec.loopTicks ?? meterBar) || meterBar || DEFAULT_LOOP_TICKS,
  );

  let notes: NoteEvent[] = [];
  if (Array.isArray(spec.notes) && spec.notes.length > 0) {
    notes = normalizeNoteEvents(spec.notes, { loopTicks, idPrefix: spec.role });
  } else if (Array.isArray(spec.steps) && spec.steps.length > 0) {
    const laneId: TrackId =
      spec.role === 'drums'
        ? 'drums'
        : spec.role === 'bass'
          ? 'bass808'
          : spec.role === 'pads' || spec.role === 'strings' || spec.role === 'choir' || spec.role === 'brass'
            ? 'pad'
            : 'hook';
    notes = stepsToNoteEvents(
      laneId,
      normalizeLegacySteps(spec.steps),
      project.musical.scale,
      Math.round(loopTicks / TICKS_PER_STEP),
    );
  }

  const roleStrip = spec.strip ?? defaultStripForRole(spec.role);

  const requestedId = spec.id?.trim();
  const id =
    requestedId && !channelIdExists(project, requestedId)
      ? requestedId.slice(0, 64)
      : nextChannelId(project, spec.role);

  return {
    id,
    name: (spec.name?.trim() || definition?.name || defaults.name).slice(0, MAX_NAME).toUpperCase(),
    instrumentId: (spec.instrumentId?.trim() || defaults.instrumentId).slice(0, 48),
    category: spec.category ?? definition?.category ?? defaults.category,
    role: spec.role,
    volume: clamp(spec.volume ?? 1, 0, 1.5),
    pan: clamp(spec.pan ?? 0, -1, 1),
    reverbSend: clamp01(spec.reverbSend ?? catalog?.reverbSend ?? defaults.reverbSend),
    sidechainAmount: clamp01(
      spec.sidechainAmount ?? catalog?.sidechainAmount ?? defaults.sidechainAmount,
    ),
    mute: false,
    solo: false,
    notes,
    steps: [],
    loopTicks,
    // v3.10 — a new channel starts in its own frequency pocket. Bass and drums
    // keep a neutral strip, so no empty object is written into the document.
    ...(roleStrip && !isNeutralStrip(roleStrip) ? { strip: roleStrip } : {}),
    instrumentSettings: { ...(catalog?.settings ?? defaults.settings) },
    order: project.tracks.reduce((max, channel) => Math.max(max, channel.order), -1) + 1,
  };
}

/** Add a track to every arrangement block. */
function includeInSections(sections: UniversalSection[], channelId: string): UniversalSection[] {
  return sections.map((section) =>
    section.activeTrackIds.includes(channelId)
      ? section
      : { ...section, activeTrackIds: [...section.activeTrackIds, channelId] },
  );
}

/** Append a dynamic track. Throws only at the abuse guard. */
export function addTrackChannel(project: UniversalProject, spec: NewTrackSpec): UniversalProject {
  if (project.tracks.length >= MAX_TRACK_CHANNELS) {
    throw new Error(`PulseDeck supports at most ${MAX_TRACK_CHANNELS} tracks per song.`);
  }
  const channel = createTrackChannel(project, spec);
  return {
    ...project,
    tracks: [...project.tracks, channel],
    sections: spec.addToSections === false ? project.sections : includeInSections(project.sections, channel.id),
    metadata: { ...project.metadata, updatedAt: Date.now() },
  };
}

/** Remove a track and forget it in every arrangement block. */
export function removeTrackChannel(project: UniversalProject, channelId: string): UniversalProject {
  if (!project.tracks.some((channel) => channel.id === channelId)) return project;

  return {
    ...project,
    tracks: project.tracks.filter((channel) => channel.id !== channelId),
    sections: project.sections.map((section) => ({
      ...section,
      activeTrackIds: section.activeTrackIds.filter((id) => id !== channelId),
    })),
    metadata: { ...project.metadata, updatedAt: Date.now() },
  };
}

export interface TrackChannelPatch {
  name?: string;
  instrumentId?: string;
  category?: InstrumentCategory;
  role?: TrackRole;
  volume?: number;
  pan?: number;
  reverbSend?: number;
  sidechainAmount?: number;
  mute?: boolean;
  solo?: boolean;
  notes?: NoteEvent[];
  loopTicks?: number;
  instrumentSettings?: Partial<InstrumentSettings>;
  /** v3.2 — the channel's mix strip. */
  strip?: TrackChannel['strip'];
}

/** Patch one channel (mixer, instrument swap, note edits) in place. */
export function updateTrackChannel(
  project: UniversalProject,
  channelId: string,
  patch: TrackChannelPatch,
): UniversalProject {
  if (!project.tracks.some((channel) => channel.id === channelId)) return project;

  return {
    ...project,
    tracks: project.tracks.map((channel) => {
      if (channel.id !== channelId) return channel;
      const loopTicks =
        patch.loopTicks !== undefined
          ? Math.max(TICKS_PER_STEP, Math.round(patch.loopTicks))
          : channel.loopTicks;

      const notes =
        patch.notes !== undefined
          ? normalizeNoteEvents(patch.notes, { loopTicks, idPrefix: channel.role })
          : patch.loopTicks !== undefined &&
              channel.notes.some((note) => note.tick < 0 || note.tick >= loopTicks)
            ? normalizeNoteEvents(channel.notes, { loopTicks, idPrefix: channel.role })
            : channel.notes;

      return {
        ...channel,
        ...(patch.name !== undefined
          ? { name: patch.name.trim().slice(0, MAX_NAME).toUpperCase() || channel.name }
          : {}),
        ...(patch.instrumentId !== undefined
          ? { instrumentId: patch.instrumentId.slice(0, 48) }
          : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {}),
        ...(patch.role !== undefined ? { role: patch.role } : {}),
        volume: clamp(patch.volume ?? channel.volume, 0, 1.5),
        pan: clamp(patch.pan ?? channel.pan, -1, 1),
        reverbSend: clamp01(patch.reverbSend ?? channel.reverbSend),
        sidechainAmount: clamp01(patch.sidechainAmount ?? channel.sidechainAmount),
        mute: patch.mute ?? channel.mute,
        solo: patch.solo ?? channel.solo,
        notes,
        loopTicks,
        instrumentSettings: patch.instrumentSettings
          ? { ...channel.instrumentSettings, ...patch.instrumentSettings }
          : channel.instrumentSettings,
        // A mix-strip patch must reach the channel; `strip` is read by the rack.
        ...(patch.strip !== undefined ? { strip: patch.strip } : {}),
      };
    }),
    metadata: { ...project.metadata, updatedAt: Date.now() },
  };
}

/** Reorder the whole rack; unknown ids are ignored, missing ones keep their slot. */
export function reorderTrackChannels(project: UniversalProject, orderedIds: string[]): UniversalProject {
  const byId = new Map(project.tracks.map((channel) => [channel.id, channel]));
  const ordered: TrackChannel[] = [];
  for (const id of orderedIds) {
    const channel = byId.get(id);
    if (channel && !ordered.includes(channel)) ordered.push(channel);
  }
  for (const channel of project.tracks) {
    if (!ordered.includes(channel)) ordered.push(channel);
  }

  return {
    ...project,
    tracks: ordered.map((channel, index) => ({ ...channel, order: index })),
  };
}

/** Copy a channel, its notes and its routing, leaving arrangement blocks alone. */
export function duplicateTrackChannel(project: UniversalProject, channelId: string): UniversalProject {
  const source = project.tracks.find((channel) => channel.id === channelId);
  if (!source) return project;

  const copy = createTrackChannel(project, {
    role: source.role,
    name: `${source.name} COPY`.slice(0, MAX_NAME),
    instrumentId: source.instrumentId,
    category: source.category,
    notes: source.notes,
    loopTicks: source.loopTicks,
    volume: source.volume,
    pan: source.pan,
    reverbSend: source.reverbSend,
    sidechainAmount: source.sidechainAmount,
  });

  return {
    ...project,
    tracks: [
      ...project.tracks,
      {
        ...copy,
        instrumentSettings: { ...source.instrumentSettings },
        order: source.order + 0.5,
      },
    ].sort((a, b) => a.order - b.order).map((channel, index) => ({ ...channel, order: index })),
    metadata: { ...project.metadata, updatedAt: Date.now() },
  };
}

/** Add a note event to a channel (used by tests, imports and future editors). */
export function addNoteToChannel(
  project: UniversalProject,
  channelId: string,
  note: NoteEvent,
): UniversalProject {
  const channel = project.tracks.find((entry) => entry.id === channelId);
  if (!channel) return project;

  const normalized = createNoteEvent(
    { ...note, id: note.id },
    { loopTicks: channel.loopTicks, idPrefix: channel.role },
  );
  return updateTrackChannel(project, channelId, { notes: [...channel.notes, normalized] });
}

/** Read the channel bound to a 1.0 lane, if it is still present. */
export function legacyChannel(project: UniversalProject, trackId: TrackId): TrackChannel | undefined {
  return project.tracks.find((channel) => channel.legacyTrackId === trackId);
}

export interface SyncOptions {
  channels?: ChannelMix;
  persona?: PersonaId;
  now?: number;
}

/**
 * Fold the live 1.0 deck state back into the schema-2 document.
 *
 * This is the bridge the shipped UI needs: every legacy edit (steps, sections,
 * macros, tempo, key, mixer) updates the four lane channels, while dynamically
 * added channels and their arrangement membership survive untouched.
 */
export function syncUniversalFromLegacy(
  base: UniversalProject,
  legacy: SongProject,
  options: SyncOptions = {},
): UniversalProject {
  const now = options.now ?? Date.now();
  const musicalScale = legacy.scale;
  const key = SCALE_TONIC[musicalScale] ?? base.musical.key;

  const laneChannels = new Map<TrackId, TrackChannel>();
  for (const trackId of TRACK_IDS) {
    const existing = legacyChannel(base, trackId);
    const lane = LEGACY_LANE_DEFINITIONS[trackId];
    const steps = normalizeLegacySteps(legacy.tracks[trackId]);
    const loopSteps = Math.min(
      16,
      Math.max(1, Math.round(Number(legacy.trackLengths?.[trackId] ?? 16))),
    );
    const mix = options.channels?.[trackId];

    laneChannels.set(trackId, {
      id: existing?.id ?? LEGACY_CHANNEL_IDS[trackId],
      name: existing?.name ?? lane.name,
      instrumentId: existing?.instrumentId ?? lane.instrumentId,
      category: existing?.category ?? lane.category,
      role: existing?.role ?? lane.role,
      volume: clamp(mix?.volume ?? existing?.volume ?? 1, 0, 1.5),
      pan: clamp(mix?.pan ?? existing?.pan ?? 0, -1, 1),
      reverbSend: existing?.reverbSend ?? 0,
      sidechainAmount: existing?.sidechainAmount ?? (trackId === 'drums' ? 0 : 1),
      mute: existing?.mute ?? false,
      solo: existing?.solo ?? false,
      notes: stepsToNoteEvents(trackId, steps, musicalScale, loopSteps),
      steps,
      loopTicks: loopSteps * TICKS_PER_STEP,
      instrumentSettings: existing?.instrumentSettings ?? { ...lane.settings },
      order: existing?.order ?? lane.order,
      legacyTrackId: trackId,
      // v3.2 — a lane keeps its mix strip and backend badge across a sync.
      ...(existing?.strip ? { strip: existing.strip } : {}),
      ...(existing?.backend ? { backend: existing.backend } : {}),
    });
  }

  // Legacy lane channels occupy their original identity slots; dynamic tracks
  // keep their order and are re-indexed after the four lanes.
  const dynamic = dynamicChannels(base);
  const tracks: TrackChannel[] = [
    ...TRACK_IDS.map((trackId) => laneChannels.get(trackId) as TrackChannel),
    ...dynamic,
  ].map((channel, index) => ({
    ...channel,
    order: channel.legacyTrackId ? TRACK_IDS.indexOf(channel.legacyTrackId) : index,
  }));

  const baseSections = new Map(base.sections.map((section) => [section.id, section]));
  const allDynamicIds = dynamic.map((channel) => channel.id);
  const sections: UniversalSection[] = legacy.sections.map((section, index) => {
    const previous = baseSections.get(section.id);
    const legacyIds = section.activeTracks
      .map((trackId) => laneChannels.get(trackId)?.id)
      .filter((id): id is string => Boolean(id));
    // Dynamic tracks the section already contained stay in it. A brand-new
    // arrangement block (agent rewrite, imported timeline) admits all of them:
    // adding an instrument must never be silently muted by a later arrangement.
    const dynamicIds =
      previous?.activeTrackIds.filter((id) =>
        tracks.some((channel) => channel.id === id && !channel.legacyTrackId),
      ) ?? allDynamicIds;

    return {
      id: section.id || `section-${index + 1}`,
      name: section.name || `SECTION ${index + 1}`,
      bars: section.bars,
      activeTrackIds: [...legacyIds, ...dynamicIds.filter((id) => !legacyIds.includes(id))],
      filterTargetHz: section.filterTargetHz,
      driveTarget: section.driveTarget,
      ...(section.energy !== undefined || previous?.energy !== undefined
        ? { energy: section.energy ?? previous?.energy }
        : {}),
    };
  });

  return {
    ...base,
    title: legacy.title,
    musical: {
      bpm: Math.round(clamp(legacy.bpm, 60, 200)),
      timeSignature: base.musical.timeSignature,
      key,
      scale: musicalScale,
      swing: clamp01(legacy.swing),
      // v3.10 — the groove pocket and humanise ride the deck projection, so a
      // sync must not drop them from the canonical document.
      ...(legacy.grooveTemplate ? { grooveTemplate: legacy.grooveTemplate } : {}),
      ...(typeof legacy.humanize === 'number' ? { humanize: clamp01(legacy.humanize) } : {}),
    },
    master: {
      drive: clamp01(legacy.drive),
      sidechain: clamp01(legacy.sidechain),
      filterHz: clamp(legacy.filterHz, 60, 18000),
      ...(legacy.transitions === true ? { transitions: true } : {}),
    },
    tracks,
    sections: sections.length > 0 ? sections : base.sections,
    variationSeed: legacy.variationSeed,
    ...(legacy.performance ? { performance: legacy.performance } : {}),
    metadata: {
      ...base.metadata,
      persona: options.persona ?? base.metadata.persona,
      updatedAt: now,
    },
  };
}

/** Musical key names shown next to a channel, for future UI and the bridge. */
export function channelScale(project: UniversalProject): { scale: ScaleName; tonic: string } {
  return { scale: project.musical.scale, tonic: SCALES[project.musical.scale].rootLabel };
}

/** Build a fresh document from a 1.0 project (used by presets and imports). */
export function universalFromLegacy(
  legacy: SongProject,
  persona: PersonaId = 'phonk',
  now = Date.now(),
): UniversalProject {
  return migrateProject(legacy, { persona, now, source: 'legacy-project' }).project;
}
