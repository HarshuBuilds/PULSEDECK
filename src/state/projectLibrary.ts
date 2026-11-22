import type { ChannelMix, PersonaId, SongProject } from '../types/studio';
import type { UniversalProject } from '../types/universal';

const PROJECTS_KEY = 'pulsedeck.projects.v1';
const SESSION_KEY = 'pulsedeck.session.v1';

export interface SavedProject {
  id: string;
  name: string;
  savedAt: number;
  persona: PersonaId;
  project: SongProject;
  /** Mixer channel state travels with the project (v1.1). */
  channels?: ChannelMix;
  /** v1.1 — canonical schema-2 document; `project` stays the 1.0 projection. */
  universal?: UniversalProject;
  schemaVersion?: number;
}

export interface SavedSession {
  savedAt: number;
  persona: PersonaId;
  project: SongProject;
  channels?: ChannelMix;
  /** v1.1 — full schema-2 document, including dynamically added tracks. */
  universal?: UniversalProject;
  schemaVersion?: number;
}

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function loadProjects(): SavedProject[] {
  const parsed = parse<SavedProject[]>(localStorage.getItem(PROJECTS_KEY));
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (entry) =>
      entry &&
      typeof entry.id === 'string' &&
      typeof entry.name === 'string' &&
      typeof entry.savedAt === 'number' &&
      // A v1.1 entry may carry only the universal document; a 1.0 entry always
      // has the four-lane projection.
      Boolean(entry.universal) || Array.isArray(entry.project?.tracks?.drums),
  );
}

export function persistProjects(projects: SavedProject[]): void {
  localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects.slice(0, 24)));
}

export function newProjectId(): string {
  return `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function saveSession(session: SavedSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // A full quota must never break the studio; autosave is best-effort.
  }
}

export function loadSession(): SavedSession | null {
  const session = parse<SavedSession>(localStorage.getItem(SESSION_KEY));
  if (!session) return null;
  if (!session.universal && !Array.isArray(session.project?.tracks?.drums)) return null;
  return session;
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

/** "just now", "4 min ago", "yesterday 18:02" — honest local timestamps. */
export function formatWhen(stamp: number, now = Date.now()): string {
  const delta = Math.max(0, now - stamp);
  if (delta < 45_000) return 'just now';
  if (delta < 3_600_000) return `${Math.round(delta / 60_000)} min ago`;
  if (delta < 86_400_000) return `${Math.round(delta / 3_600_000)} h ago`;
  const date = new Date(stamp);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
