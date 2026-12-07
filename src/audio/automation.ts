/**
 * PulseDeck v3.2 — drawable arrangement automation.
 *
 * One pure implementation of the envelope maths, imported by the live rack, the
 * offline exporter, the arrangement timeline and the tests. A lane stores one
 * normalised 0…1 value per bar; `null` holds the previous value, and an empty
 * lane means the parameter is not automated at all. Because both render paths
 * read the same function, a bounce can never disagree with what is heard.
 */

import type {
  ArrangementAutomation,
  AutomationLane,
} from '../types/universal';

/** Anything that carries a drawn envelope (the document, or a deck projection). */
type AutomationSource = { automation?: ArrangementAutomation };
/** Just enough section shape to find a bar and its fallback drive target. */
type SectionBars = readonly { bars: number; driveTarget?: number }[];

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(value, 0, 1);

/** Automated master-filter range; logarithmic, like a DJ filter. */
export const AUTOMATION_FILTER_MIN_HZ = 120;
export const AUTOMATION_FILTER_MAX_HZ = 18_000;

/** Neutral automation — nothing drawn. */
export function emptyAutomation(): ArrangementAutomation {
  return { filterHz: [], drive: [], volume: {} };
}

/** Bars in the arrangement, from its sections. */
export function projectBarCount(project: { sections: SectionBars }): number {
  return project.sections.reduce((total, section) => total + Math.max(0, section.bars), 0);
}

/** The last bar index that holds a value in the lane, or -1. */
export function lastAutomationBar(lane: AutomationLane | undefined): number {
  if (!lane) return -1;
  for (let index = lane.length - 1; index >= 0; index -= 1) {
    if (lane[index] !== null && lane[index] !== undefined) return index;
  }
  return -1;
}

/**
 * The lane's value at a bar. Between two drawn points the envelope is linear;
 * before the first point it holds that point, after the last it holds the last.
 * Returns `fallback` when nothing is drawn.
 */
export function automationValueAt(
  lane: AutomationLane | undefined,
  bar: number,
  fallback = 0.5,
): number {
  if (!lane || lane.length === 0) return fallback;
  const at = Math.max(0, Math.floor(bar));

  let previousIndex = -1;
  let previousValue = 0;
  for (let index = 0; index <= Math.min(at, lane.length - 1); index += 1) {
    const value = lane[index];
    if (value !== null && value !== undefined) {
      previousIndex = index;
      previousValue = clamp01(value);
    }
  }
  if (previousIndex < 0) return fallback;

  let nextIndex = -1;
  let nextValue = previousValue;
  for (let index = previousIndex + 1; index < lane.length; index += 1) {
    const value = lane[index];
    if (value !== null && value !== undefined) {
      nextIndex = index;
      nextValue = clamp01(value);
      break;
    }
  }
  if (nextIndex < 0 || at <= previousIndex) return previousValue;

  const progress = (at - previousIndex) / (nextIndex - previousIndex);
  return previousValue + (nextValue - previousValue) * progress;
}

/** Write (or clear) one bar of a lane, padding gaps with `null`. */
export function setAutomationPoint(
  lane: AutomationLane,
  bar: number,
  value: number | null,
  bars: number,
): AutomationLane {
  const size = Math.max(1, Math.min(512, Math.round(bars)));
  const at = clamp(Math.round(bar), 0, size - 1);
  const next: AutomationLane = Array.from({ length: size }, (_, index) => {
    const existing = lane[index];
    return existing === undefined ? null : existing;
  });
  next[at] = value === null ? null : Math.round(clamp01(value) * 1000) / 1000;

  // Trim trailing gaps so an empty lane stays empty.
  while (next.length > 0 && next[next.length - 1] === null) next.pop();
  return next;
}

/** Grow/shrink a lane (and its volume lanes) to the arrangement's bar count. */
export function resizeAutomation(
  automation: ArrangementAutomation,
  bars: number,
): ArrangementAutomation {
  const resize = (lane: AutomationLane): AutomationLane => {
    const next = lane.slice(0, bars);
    while (next.length < bars) next.push(null);
    while (next.length > 0 && next[next.length - 1] === null) next.pop();
    return next;
  };
  const volume: Record<string, AutomationLane> = {};
  for (const [channelId, lane] of Object.entries(automation.volume)) {
    volume[channelId] = resize(lane);
  }
  return { filterHz: resize(automation.filterHz), drive: resize(automation.drive), volume };
}

/** 0…1 → Hz on a log curve: 0.5 is roughly 1.47 kHz. */
export function automationFilterHz(value: number): number {
  const t = clamp01(value);
  return Math.round(
    AUTOMATION_FILTER_MIN_HZ *
      (AUTOMATION_FILTER_MAX_HZ / AUTOMATION_FILTER_MIN_HZ) ** t,
  );
}

/** Master filter cutoff at a bar, or `null` when that lane is empty. */
export function filterHzAt(
  project: AutomationSource & { sections: SectionBars },
  bar: number,
): number | null {
  const lane = project.automation?.filterHz;
  if (!lane || lastAutomationBar(lane) < 0) return null;
  return automationFilterHz(automationValueAt(lane, bar, 1));
}

/**
 * Master tape drive at a bar, 0…1. Falls back to the section's own drive target
 * when no drive lane is drawn, so adding a filter lane never flattens a sweep.
 */
export function driveAt(
  project: AutomationSource & {
    sections: SectionBars;
    master?: { drive?: number };
    drive?: number;
  },
  bar: number,
): number {
  const lane = project.automation?.drive;
  if (lane && lastAutomationBar(lane) >= 0) {
    return clamp01(automationValueAt(lane, bar, 0));
  }
  let cursor = 0;
  for (const section of project.sections) {
    if (bar < cursor + section.bars) return clamp01(section.driveTarget ?? 0);
    cursor += section.bars;
  }
  return clamp01(project.master?.drive ?? project.drive ?? 0);
}

/** Pre-gain into the fixed tape curve for a normalised drive value. */
export function masterDriveGain(value: number): number {
  return 1 + clamp01(value) * 1.15;
}

/** Per-channel volume swell at a bar: 1 when the channel has no lane. */
export function channelSwellAt(
  project: AutomationSource,
  channelId: string,
  bar: number,
): number {
  const lane = project.automation?.volume[channelId];
  if (!lane || lastAutomationBar(lane) < 0) return 1;
  return clamp01(automationValueAt(lane, bar, 1));
}

/** Which bar of the arrangement a song step falls in. */
export function barAtStep(stepInSong: number, stepsPerBar: number): number {
  return Math.floor(stepInSong / Math.max(1, stepsPerBar));
}

/** True when anything at all is drawn — the timeline shows its lane badge. */
export function hasAutomation(
  automation: ArrangementAutomation | undefined,
): boolean {
  if (!automation) return false;
  if (lastAutomationBar(automation.filterHz) >= 0) return true;
  if (lastAutomationBar(automation.drive) >= 0) return true;
  return Object.values(automation.volume).some((lane) => lastAutomationBar(lane) >= 0);
}

/** Coerce an untrusted document field into a legal automation object. */
export function normalizeAutomation(input: unknown): ArrangementAutomation {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return emptyAutomation();
  }
  const record = input as Record<string, unknown>;
  const lane = (raw: unknown): AutomationLane => {
    if (!Array.isArray(raw)) return [];
    const values: AutomationLane = raw.slice(0, 512).map((entry) => {
      if (entry === null || entry === undefined || entry === '') return null;
      const numeric = Number(entry);
      return Number.isFinite(numeric) ? clamp01(numeric) : null;
    });
    while (values.length > 0 && values[values.length - 1] === null) values.pop();
    return values;
  };

  const volume: Record<string, AutomationLane> = {};
  if (typeof record.volume === 'object' && record.volume !== null && !Array.isArray(record.volume)) {
    for (const [channelId, rawLane] of Object.entries(record.volume as Record<string, unknown>)) {
      const values = lane(rawLane);
      if (lastAutomationBar(values) >= 0) volume[channelId.slice(0, 64)] = values;
    }
  }

  return { filterHz: lane(record.filterHz), drive: lane(record.drive), volume };
}
