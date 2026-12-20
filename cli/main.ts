#!/usr/bin/env node
/**
 * PulseDeck CLI (toolchain v2.1).
 *
 *   npm run deck -- compose --style jazz --mood warm --bars 24 --out songs/blue.json
 *   npm run deck -- render songs/blue.json --out renders
 *   npm run deck -- inspect songs/blue.json
 *   npm run deck -- list | styles | instruments
 *   npm run deck -- edit songs/blue.json --ops '[{"op":"set_bpm","bpm":96}]'
 *
 * Every command returns a JSON object with `--json`, so a shell-driven agent can
 * parse results without scraping prose.
 */

import process from 'node:process';
import { loadSongFile } from '../server/songFiles';
import {
  auditTool,
  mixDoctorTool,
  improveTool,
  measureTool,
  compileScriptTool,
  composeTool,
  editTool,
  inspectTool,
  instrumentsTool,
  listTool,
  pushProjectToBridge,
  renderTool,
  scriptGuideTool,
  stylesTool,
  templatesTool,
  validateScriptTool,
} from '../server/tools';

type FlagValue = string | boolean | string[];

interface Parsed {
  command: string;
  positionals: string[];
  flags: Record<string, FlagValue>;
}

export function parseArgs(argv: string[]): Parsed {
  const positionals: string[] = [];
  const flags: Record<string, FlagValue> = {};

  const set = (name: string, value: FlagValue): void => {
    const previous = flags[name];
    if (previous === undefined) {
      flags[name] = value;
    } else if (Array.isArray(previous)) {
      previous.push(String(value));
    } else {
      flags[name] = [String(previous), String(value)];
    }
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }

    const body = arg.slice(2);
    const equals = body.indexOf('=');
    if (equals >= 0) {
      set(body.slice(0, equals), body.slice(equals + 1));
      continue;
    }

    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      set(body, next);
      index += 1;
    } else {
      set(body, true);
    }
  }

  return { command: positionals.shift() ?? 'help', positionals, flags };
}

function text(flags: Record<string, FlagValue>, name: string): string | undefined {
  const value = flags[name];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[value.length - 1];
  return undefined;
}

function number(flags: Record<string, FlagValue>, name: string): number | undefined {
  const raw = text(flags, name);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function list(flags: Record<string, FlagValue>, name: string): string[] | undefined {
  const value = flags[name];
  if (value === undefined) return undefined;
  return (Array.isArray(value) ? value : [String(value)])
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export const HELP = `
PulseDeck — compose and render music from a command line.

  compose      Build a song from a brief and save it as .pulsedeck/songs/<title>.json
    --style <jazz|orchestral|opera|ballad|phonk|rock|world>
    --mood <dark|warm|bright|energetic|calm>
    --bpm <60-200>          --meter <4/4|3/4|6/8>
    --key <D|F|A|C|minor|dorian|phrygian|pentatonic>
    --bars <n>              --structure <intro,theme,solo,outro>
    --reference <file.mid>  Guide the melody from a user-owned MIDI file
    --reference-audio <file.wav>  Transcribe a user-owned WAV into a melody guide (approximate)
    --instrument <id>       (repeatable, adds catalog instruments)
    --lead <instrumentId>   --density <0.1-1>
    --seed <n>              --title <name>
    --out <file.json>       --render (render immediately)
    --auto-repair           (run deterministic repair passes)
    --live                  (push the song to the open studio)
    --json

  render <song.json>    Render a WAV + beats.json (+ optional .mid)
    --out <dir>  --name <base>  --seed <n>  --no-beats  --midi  --json

  script <script.json>  Compile a SongScript into a through-composed song
    --out <file.json>  --render  --auto-repair  --live  --json
  validate-script <script.json>
                        Validate a SongScript without writing a song
  inspect <song.json>   Show key, tempo, sections, channels and note counts
  audit <song.json>     Quality gates, recommendations and optional audio headroom
    --audio  --json
  mix-doctor <song.json>  Mix Doctor fault scan on a rendered bounce
    --channel <id>  --fix (apply pin patches and save)  --seed <n>
  measure <song.json>   Objective offline measurement (LUFS, peak, stereo, pins)
    --channel <id> (proposed strip fix + matched trim)  --audio (ears)
    --lufs <target>  --seed <n>  --json
  improve <song.json>   Audit, repair and save in one pass
    --style <id>  --seed <n>  --live  --json
  edit <song.json>      Apply structured operations
    --ops '<json array>'  or  --ops-file <file.json>
  templates [id]        List the 13 genre templates (or inspect one template)
  list                  List .pulsedeck/songs
  styles                Show compose styles, scales, moods, brief schema
  guide                 Show the Music Scripter guide (workflow, patterns, recipes)
  instruments           Search the catalog: --query --category --genre --limit
  help

Environment: PULSEDECK_HOME, PULSEDECK_BRIDGE, PULSEDECK_TOKEN
`;

export function printHuman(command: string, result: Record<string, unknown>): void {
  const write = (line = ''): void => {
    process.stdout.write(`${line}\n`);
  };
  const printLive = () => {
    if (!result.live) return;
    const live = result.live as Record<string, unknown>;
    write(
      live.ok === true
        ? `  live: pushed to ${String(live.bridge)}`
        : `  live: ${String(live.reason ?? live.error ?? 'skipped')}`,
    );
  };

  if (command === 'compose') {
    const summary = result.summary as Record<string, unknown>;
    write(`PULSEDECK · composed ${String(summary?.title)}`);
    write(
      `  ${summary?.style} · ${summary?.bpm} BPM · ${summary?.timeSignature} · ${summary?.scale} · ${summary?.bars} bars · ${summary?.durationSec}s`,
    );
    write(`  song: ${String(result.path)}`);
    const tracks = summary?.tracks as Array<Record<string, unknown>> | undefined;
    for (const track of tracks ?? []) {
      write(`    · ${String(track.name)} — ${String(track.instrumentId)} (${String(track.notes)} notes)`);
    }
    const warnings = result.warnings as Array<{ message: string }> | undefined;
    for (const warning of warnings ?? []) write(`  ! ${warning.message}`);
    if (result.render) {
      const render = result.render as Record<string, unknown>;
      write(`  wav: ${String(render.wavPath)}`);
      if (render.beatsPath) write(`  beats: ${String(render.beatsPath)}`);
    }
    printLive();
    return;
  }

  if (command === 'render') {
    write(`PULSEDECK · rendered ${String(result.baseName)}`);
    write(`  wav: ${String(result.wavPath)}`);
    if (result.beatsPath) write(`  beats: ${String(result.beatsPath)}`);
    if (result.midiPath) write(`  mid: ${String(result.midiPath)}`);
    write(`  ${String(result.durationSec)}s · ${String(result.bytes)} bytes · sha ${String(result.sha256)}`);
    const analysis = result.analysis as Record<string, unknown>;
    write(`  peak ${String(analysis?.peak)} · rms ${String(analysis?.rms)} · ${String(analysis?.sampleRate)} Hz`);
    return;
  }

  if (command === 'templates') {
    const templates = result.templates as Array<Record<string, unknown>>;
    write(`PULSEDECK · ${templates.length} genre templates`);
    for (const template of templates) {
      write(
        `  ${String(template.id)} — ${String(template.name)} · ${String(template.bpm)} BPM · ${String(template.bars)} bars`,
      );
      write(`    ${String(template.signature)}`);
      for (const section of (template.sections as Array<Record<string, unknown>>) ?? []) {
        write(`    · ${String(section.name)} (${String(section.bars)} bars) — ${String(section.why)}`);
      }
    }
    return;
  }

  if (command === 'script' || command === 'compile') {
    const summary = result.summary as Record<string, unknown>;
    write(`PULSEDECK · compiled ${String(summary?.title)}`);
    write(
      `  ${summary?.style ?? 'script'} · ${summary?.bpm} BPM · ${summary?.timeSignature} · ${String(summary?.key)} · ${summary?.bars} bars · ${summary?.durationSec}s · ${String(summary?.notes)} notes · ${String(summary?.notesPerBar)}/bar`,
    );
    write(`  song: ${String(result.path)}`);
    for (const section of (summary?.sections as Array<Record<string, unknown>>) ?? []) {
      write(
        `    ${String(section.name)} (${String(section.bars)} bars · ${String(section.notes)} notes · ${String(section.notesPerBar)}/bar)`,
      );
      if (Array.isArray(section.parts)) write(`      ${section.parts.join(', ')}`);
    }
    const warnings = result.warnings as Array<{ message: string }> | undefined;
    for (const warning of warnings ?? []) write(`  ! ${warning.message}`);
    if (result.render) {
      const render = result.render as Record<string, unknown>;
      write(`  wav: ${String(render.wavPath)}`);
    }
    printLive();
    return;
  }

  if (command === 'guide') {
    write(`PULSEDECK · ${String(result.name)} v${String(result.version)}`);
    write(`  ${String(result.summary)}`);
    write('');
    write('Workflow');
    for (const step of (result.workflow as Array<Record<string, unknown>>) ?? []) {
      write(`  ${String(step.step)}. ${String(step.name)} — ${String(step.detail)}`);
    }
    write('');
    write('Patterns');
    for (const entry of (result.patternMatrix as Array<Record<string, unknown>>) ?? []) {
      write(`  ${String(entry.pattern)} (${String(entry.role)}) — ${String(entry.feel)} · ${String(entry.useFor)}`);
    }
    write('');
    write('Recipes');
    for (const recipe of (result.recipes as Array<Record<string, unknown>>) ?? []) {
      write(`  ${String(recipe.name)} — ${String(recipe.tempo)}`);
    }
    write('');
    write('Starting scripts');
    for (const example of (result.examples as Array<Record<string, unknown>>) ?? []) {
      write(`  ${String(example.path)} — ${String(example.title)} (${String(example.style)})`);
    }
    write('');
    write(`  skill: ${String(result.skillPath)}`);
    write(`  docs:  ${String(result.docsPath)}`);
    return;
  }

  if (command === 'validate-script') {
    if (result.ok === true) {
      const script = result.script as Record<string, unknown>;
      write(`PULSEDECK · valid SongScript: ${String(script.title)}`);
      write(
        `  ${(script.parts as unknown[]).length} parts · ${(script.form as unknown[]).length} sections · ${String(script.bpm)} BPM · ${String(script.key)}`,
      );
      for (const warning of (result.warnings as Array<{ message: string }>) ?? []) {
        write(`  ! ${warning.message}`);
      }
    } else {
      write(`PULSEDECK · invalid SongScript`);
      write(`  ✗ ${String(result.error)}`);
    }
    return;
  }

  if (command === 'inspect' || command === 'load') {
    const summary = result.summary as Record<string, unknown>;
    write(`PULSEDECK · ${String(summary?.title)}`);
    write(`  ${String(result.path)}`);
    write(
      `  ${summary?.bpm} BPM · ${summary?.timeSignature} · ${String(summary?.key)} · ${summary?.bars} bars · ${summary?.durationSec}s · ${summary?.notes} notes · ${String(summary?.notesPerBar ?? '?')}/bar`,
    );
    for (const section of (summary?.sections as Array<Record<string, unknown>>) ?? []) {
      const parts = Array.isArray(section.parts) ? section.parts.join(', ') : '';
      write(
        `    ${String(section.name)} (${String(section.bars)} bars · ${String(section.notes ?? '?')} notes · ${String(section.notesPerBar ?? '?')}/bar)`,
      );
      if (parts) write(`      ${parts}`);
    }
    for (const channel of (summary?.channels as Array<Record<string, unknown>>) ?? []) {
      write(`    ${String(channel.id)} · ${String(channel.name)} · ${String(channel.instrumentId)} · ${String(channel.notes)} notes`);
    }
    return;
  }

  if (command === 'list') {
    const songs = result.songs as Array<Record<string, unknown>>;
    write(`PULSEDECK · ${songs.length} song${songs.length === 1 ? '' : 's'} in the library`);
    for (const song of songs) {
      write(`  ${String(song.title)} — ${String(song.bpm)} BPM · ${String(song.tracks)} tracks · ${String(song.path)}`);
    }
    return;
  }

  if (command === 'styles') {
    const styles = result.styles as Array<Record<string, unknown>>;
    write('PULSEDECK · compose styles');
    for (const style of styles) write(`  ${String(style.style)} — ${String(style.name)} · say: ${(style.aliases as string[]).join(', ')}`);
    write(`  moods: ${(result.moods as string[]).join(', ')}`);
    return;
  }

  if (command === 'instruments') {
    const instruments = result.instruments as Array<Record<string, unknown>>;
    write(`PULSEDECK · ${instruments.length} instruments`);
    for (const instrument of instruments) {
      write(`  ${String(instrument.instrumentId)} — ${String(instrument.name)} · ${String(instrument.category)}`);
    }
    return;
  }

  if (command === 'audit') {
    const audit = result.audit as Record<string, unknown>;
    const failures = (result.failures as Array<Record<string, unknown>>) ?? [];
    write(`PULSEDECK · audited ${String(result.title)}`);
    write(
      `  ${String(audit.bars)} bars · ${String(audit.notes)} notes · ${String(audit.melodyCoverage)} melody · energy ${String(audit.energyDelta)} · clash ${String(audit.clash)} · silent ${String(audit.silentBars)} · out-of-range ${String(audit.outOfRange)}`,
    );
    write(failures.length === 0 ? '  ✓ every template gate passes' : `  ✗ ${failures.length} gate(s) failed`);
    for (const failure of failures) write(`  ! ${String(failure.gate)} = ${String(failure.actual)} (needs ${String(failure.limit)})`);
    for (const item of (result.recommendations as Array<Record<string, unknown>>) ?? []) {
      write(`  → ${String(item.action)}: ${String(item.reason)}`);
    }
    if (result.audio) {
      const audio = result.audio as Record<string, unknown>;
      write(`  audio peak ${String(audio.peak)} · rms ${String(audio.rms)} · headroom ${String(audio.headroomDb)} dB`);
    }
    return;
  }

  if (command === 'improve') {
    const before = (result.before as Record<string, unknown>) ?? {};
    const after = (result.after as Record<string, unknown>) ?? {};
    const afterAudit = (after.audit as Record<string, unknown>) ?? {};
    const beforeFailures = (before.failures as unknown[]) ?? [];
    const afterFailures = (after.failures as Array<Record<string, unknown>>) ?? [];
    const repairs = (result.repairs as string[]) ?? [];
    write(`PULSEDECK · improved ${String(result.title)}`);
    write(`  song: ${String(result.path)}`);
    write(`  repairs (${repairs.length}): ${repairs.length > 0 ? repairs.join('; ') : 'none needed'}`);
    write(
      `  gates: ${beforeFailures.length} → ${afterFailures.length} failed · clash ${String(afterAudit.clash ?? '?')} · ${result.pass === true ? 'PASS' : 'NEEDS WORK'}`,
    );
    if (result.keptOriginal === true) {
      const rejected = (result.rejected as Record<string, unknown>) ?? {};
      const rejectedFailures = (rejected.failures as Array<Record<string, unknown>>) ?? [];
      write(
        `  kept the original song; the repair pass regressed (${rejectedFailures.length} failed, clash ${String((rejected.audit as Record<string, unknown> | undefined)?.clash ?? '?')})`,
      );
    }
    for (const item of (result.recommendations as Array<Record<string, unknown>>) ?? []) {
      write(`  → ${String(item.action)}: ${String(item.reason)}`);
    }
    printLive();
    return;
  }

  if (command === 'mix-doctor') {
    write(`PULSEDECK · mix-doctor ${String(result.title)}`);
    const master = (result.master as Record<string, unknown>) ?? {};
    const masterPins = (master.pins as Array<Record<string, unknown>>) ?? [];
    write(`  master: ${masterPins.length === 0 ? 'clean' : masterPins.map((pin) => String(pin.label)).join(', ')}`);
    for (const channel of (result.channels as Array<Record<string, unknown>>) ?? []) {
      const pins = (channel.pins as Array<Record<string, unknown>>) ?? [];
      write(`  ${String(channel.name)}: ${pins.length === 0 ? 'clean' : pins.map((pin) => String(pin.label)).join(', ')}`);
    }
    for (const entry of (result.applied as Array<Record<string, unknown>>) ?? []) {
      write(`  fixed ${String(entry.name)} · pins ${((entry.pins as string[]) ?? []).join(', ')}`);
    }
    if (result.after) {
      const after = result.after as Record<string, unknown>;
      const afterPins = (after.masterPins as Array<Record<string, unknown>>) ?? [];
      write(
        `  after master: ${afterPins.length === 0 ? 'clean' : afterPins.map((pin) => String(pin.label)).join(', ')}`,
      );
    }
    return;
  }

  if (command === 'measure') {
    const metrics = result.metrics as Record<string, unknown> | undefined;
    write(`PULSEDECK · measured ${String(result.title)}`);
    write(
      `  ${String(metrics?.integratedLufs ?? 'silent')} LUFS · peak ${String(metrics?.peakDb)} dBFS · rms ${String(metrics?.rmsDb)} dBFS · crest ${String(metrics?.crestFactorDb)} dB`,
    );
    write(
      `  stereo corr ${String(metrics?.stereoCorrelation)} · width ${String(metrics?.stereoWidth)} · clipping ${String(metrics?.clippingSamples)} · snapshot ${String(result.snapshotHash)}`,
    );
    const pins = (result.pins as Array<Record<string, unknown>>) ?? [];
    write(`  mix doctor: ${pins.length === 0 ? 'clean' : pins.map((pin) => String(pin.label)).join(', ')}`);
    if (result.proposedFix) {
      const fix = result.proposedFix as Record<string, unknown>;
      const match = fix.levelMatch as Record<string, unknown> | undefined;
      write(`  proposed fix: ${String(fix.name)} · ${match ? String(match.label) : 'no match'}`);
    }
    if (result.audio) {
      const ears = result.audio as Record<string, unknown>;
      write(
        `  ears: hook ${String(ears.hookPresenceDb)} dB · inaudible notes ${String(ears.inaudibleNotes)} · masking pairs ${((ears.maskingPairs as unknown[]) ?? []).length}`,
      );
    }
    return;
  }

  if (command === 'edit') {
    write(`PULSEDECK · edited ${String(result.path)}`);
    write(`  applied: ${(result.applied as string[]).join(', ') || 'none'}`);
    for (const warning of (result.warnings as Array<{ message: string }>) ?? []) write(`  ! ${warning.message}`);
    return;
  }

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const { command, positionals, flags } = parseArgs(argv);
  const json = flags.json === true;
  const live = flags.live === true;

  let result: Record<string, unknown>;

  switch (command) {
    case 'compose':
      result = await composeTool({
        title: text(flags, 'title'),
        style: text(flags, 'style'),
        mood: text(flags, 'mood'),
        bpm: number(flags, 'bpm'),
        timeSignature: text(flags, 'meter') ?? text(flags, 'time'),
        key: text(flags, 'key') ?? text(flags, 'scale'),
        bars: number(flags, 'bars'),
        structure: text(flags, 'structure'),
        instruments: list(flags, 'instrument') ?? list(flags, 'instruments'),
        lead: text(flags, 'lead'),
        density: number(flags, 'density'),
        seed: number(flags, 'seed'),
        persona: text(flags, 'persona'),
        out: text(flags, 'out'),
        render: flags.render === true,
        autoRepair: flags['auto-repair'] === true,
        reference: text(flags, 'reference'),
        referenceAudio: text(flags, 'reference-audio'),
      });
      if (live && typeof result.path === 'string') {
        const loaded = await loadSongFile(result.path);
        result.live = await pushProjectToBridge(loaded.project);
      }
      break;

    case 'audit': {
      const song = positionals[0] ?? text(flags, 'song');
      if (!song) throw new Error('audit needs a song path: npm run deck -- audit <song.json>');
      result = await auditTool({ song, audio: flags.audio === true });
      break;
    }

    case 'measure': {
      const song = positionals[0] ?? text(flags, 'song');
      if (!song) throw new Error('measure needs a song path: npm run deck -- measure <song.json>');
      result = await measureTool({
        song,
        channelId: text(flags, 'channel'),
        seed: number(flags, 'seed'),
        normalizeLufs: number(flags, 'lufs') ?? number(flags, 'target-lufs'),
        audio: flags.audio === true || flags.ears === true,
      });
      break;
    }

    case 'mix-doctor': {
      const song = positionals[0] ?? text(flags, 'song');
      if (!song) throw new Error('mix-doctor needs a song path: npm run deck -- mix-doctor <song.json>');
      result = await mixDoctorTool({
        song,
        channelId: text(flags, 'channel'),
        fix: flags.fix === true,
        seed: number(flags, 'seed'),
      });
      break;
    }

    case 'improve': {
      const song = positionals[0] ?? text(flags, 'song');
      if (!song) throw new Error('improve needs a song path: npm run deck -- improve <song.json>');
      result = await improveTool({
        song,
        style: text(flags, 'style'),
        seed: number(flags, 'seed'),
      });
      if (live && typeof result.path === 'string') {
        const loaded = await loadSongFile(result.path);
        result.live = await pushProjectToBridge(loaded.project);
      }
      break;
    }

    case 'templates':
      result = templatesTool({ id: positionals[0] ?? text(flags, 'id') });
      break;

    case 'script':
    case 'compile': {
      const file = positionals[0] ?? text(flags, 'script') ?? text(flags, 'file');
      if (!file) throw new Error('script needs a SongScript .json file.');
      const { readFile } = await import('node:fs/promises');
      const raw = JSON.parse(await readFile(file, 'utf8'));
      result = await compileScriptTool({
        script: raw,
        out: text(flags, 'out'),
        render: flags.render === true,
        autoRepair: flags['auto-repair'] === true,
      });
      if (live && typeof result.path === 'string') {
        const loaded = await loadSongFile(result.path);
        result.live = await pushProjectToBridge(loaded.project);
      }
      break;
    }

    case 'validate-script': {
      const file = positionals[0] ?? text(flags, 'script') ?? text(flags, 'file');
      if (!file) throw new Error('validate-script needs a SongScript .json file.');
      const { readFile } = await import('node:fs/promises');
      const raw = JSON.parse(await readFile(file, 'utf8'));
      result = validateScriptTool({ script: raw });
      break;
    }

    case 'render': {
      const song = positionals[0] ?? text(flags, 'song');
      if (!song) throw new Error('render needs a song path: npm run deck -- render <song.json>');
      result = await renderTool({
        song,
        out: text(flags, 'out'),
        name: text(flags, 'name'),
        seed: number(flags, 'seed'),
        beats: flags['no-beats'] !== true,
        midi: flags.midi === true,
      });
      break;
    }

    case 'inspect':
    case 'load': {
      const song = positionals[0] ?? text(flags, 'song');
      if (!song) throw new Error('inspect needs a song path.');
      result = await inspectTool({ song });
      break;
    }

    case 'edit': {
      const song = positionals[0] ?? text(flags, 'song');
      if (!song) throw new Error('edit needs a song path.');
      let operations: unknown;
      const inline = text(flags, 'ops');
      const file = text(flags, 'ops-file');
      if (inline) {
        operations = JSON.parse(inline);
      } else if (file) {
        const { readFile } = await import('node:fs/promises');
        operations = JSON.parse(await readFile(file, 'utf8'));
      } else {
        throw new Error('edit needs --ops \'[...]\' or --ops-file <file>.');
      }
      result = await editTool({ song, operations });
      break;
    }

    case 'list':
      result = await listTool();
      break;

    case 'styles':
      result = stylesTool();
      break;

    case 'guide':
      result = scriptGuideTool();
      break;

    case 'instruments':
      result = await instrumentsTool({
        query: text(flags, 'query') ?? positionals[0],
        category: text(flags, 'category'),
        genre: text(flags, 'genre'),
        limit: number(flags, 'limit'),
      });
      break;

    case 'help':
    case '--help':
    case '-h':
      process.stdout.write(HELP);
      return;

    default:
      process.stderr.write(`Unknown command "${command}".\n${HELP}`);
      process.exitCode = 1;
      return;
  }

  if (json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    printHuman(command === 'load' ? 'inspect' : command, result);
  }

  if (result.ok !== true) process.exitCode = 1;
}

const isCliEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === 'string' &&
  /[\\/]main\.(?:js|ts|mjs|cjs)$/.test(process.argv[1]);

if (isCliEntry) {
  main().catch((error: unknown) => {
    process.stderr.write(`PulseDeck error: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
