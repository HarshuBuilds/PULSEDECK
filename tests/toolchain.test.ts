/**
 * PulseDeck v2.1 — Agent Toolchain checks.
 *
 * These prove the composer and the shared action pipeline, the two pieces the
 * CLI and MCP server put in front of an agent. They run in-process with no node
 * APIs, so `npm test` covers them; `scripts/verify-tool.mjs` exercises the CLI,
 * MCP stdio and the self-hosted server on top.
 */

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  composeSong,
  projectSongTicks,
  resolveScaleName,
  retuneProject,
  sectionStats,
  syncSongLoops,
} from '../src/music/composer';
import { noteFallsOnStep } from '../src/music/groove';
import { SCALES } from '../src/music/scales';
import { THEORY_SCALE_IDS, scaleNotes, theoryForLegacyScale } from '../src/music/theory';
import { getInstrument } from '../src/audio/instrumentCatalog';
import { ENSEMBLE_IDS, GENRE_ENSEMBLES } from '../src/music/genreEnsembles';
import { applyActions, createSession, describeSong } from '../src/agent/session';
import { normalizeAction } from '../src/agent/actions';
import { TRACK_IDS } from '../src/types/studio';
import type { UniversalProject } from '../src/types/universal';
import { equal, ok, run, test, throws } from './harness';

/** Ignore wall-clock stamps when comparing two composed documents. */
function stable(project: UniversalProject): string {
  return JSON.stringify({
    ...project,
    metadata: { ...project.metadata, createdAt: 0, updatedAt: 0 },
  });
}

function pitchClasses(scale: (typeof SCALES)[keyof typeof SCALES]): Set<number> {
  return new Set(scale.intervals.map((interval) => (scale.rootMidi + interval) % 12));
}

test('[V2.1] identical brief and seed compose identical songs', () => {
  const brief = {
    style: 'jazz',
    bars: 12,
    lead: { instrumentId: 'tenor_sax', density: 0.6 },
    seed: 2027,
  } as const;
  const first = composeSong(brief);
  const second = composeSong(brief);
  equal(stable(first.project), stable(second.project), 'same seed must produce the same document');
  equal(first.seed, second.seed, 'the seed is reported');

  const other = composeSong({ ...brief, seed: 99 });
  ok(stable(first.project) !== stable(other.project), 'a different seed must produce a different song');
  ok(first.summary.tracks.some((track) => track.role === 'melody'), 'the requested lead track exists');
});

test('[V2.1] every compose style produces a playable, in-range song', () => {
  for (const style of ENSEMBLE_IDS) {
    const result = composeSong({ style, bars: 8, seed: 11 });
    const project = result.project;
    const channels = project.tracks.filter((channel) => channel.notes.length > 0);
    ok(channels.length > 0, `${style} must produce notes`);
    equal(
      project.sections.reduce((sum, section) => sum + section.bars, 0),
      8,
      `${style} must honour the requested bar count`,
    );

    for (const channel of project.tracks) {
      // The four legacy lanes are the 1.0 projection and keep their internal
      // voice ids; only composed channels must resolve to the catalog.
      if (channel.legacyTrackId) continue;
      const instrument = getInstrument(channel.instrumentId);
      ok(Boolean(instrument), `${style}: every channel has a catalog instrument (${channel.instrumentId})`);
      if (!instrument) continue;
      const [min, max] = instrument.noteRange;
      for (const note of channel.notes) {
        for (const pitch of note.pitch) {
          ok(
            pitch >= min && pitch <= max,
            `${style}: ${channel.instrumentId} pitch ${pitch} inside ${min}–${max}`,
          );
        }
        ok(note.durationTicks > 0, `${style}: notes have a real duration`);
      }
    }
  }
});

test('[V2.1] key overrides transpose pitches into the requested scale', () => {
  const result = composeSong({ style: 'jazz', bars: 8, key: 'D', seed: 7 });
  equal(result.project.musical.scale, 'D_phrygian', 'key override is resolved');
  const legal = pitchClasses(SCALES.D_phrygian);
  const theory = theoryForLegacyScale('D_phrygian');
  ok(THEORY_SCALE_IDS.includes(theory.scale), 'the theory mapping exists');

  for (const channel of result.project.tracks) {
    if (channel.category === 'drums' || channel.role === 'drums') continue;
    if (channel.notes.length === 0) continue;
    for (const note of channel.notes) {
      for (const pitch of note.pitch) {
        ok(
          legal.has(((pitch % 12) + 12) % 12),
          `transposed pitch ${pitch} belongs to D Phrygian`,
        );
      }
    }
  }

  const retuned = retuneProject(result.project, 'A_dorian');
  equal(retuned.project.musical.scale, 'A_dorian', 'retune changes the key');
  const dorian = pitchClasses(SCALES.A_dorian);
  for (const channel of retuned.project.tracks) {
    if (channel.category === 'drums' || channel.role === 'drums') continue;
    for (const note of channel.notes) {
      for (const pitch of note.pitch) {
        ok(dorian.has(((pitch % 12) + 12) % 12), `retuned pitch ${pitch} belongs to A Dorian`);
      }
    }
  }
  ok(scaleNotes(theory.rootMidi, theory.scale).length > 0, 'scale notes are addressable');
});

test('[V2.1] structure, meter, mood and unknown inputs are reported honestly', () => {
  const result = composeSong({
    style: 'orchestral',
    bars: 16,
    timeSignature: '3/4',
    mood: 'dark',
    structure: ['intro', 'theme', 'solo', 'outro'],
    seed: 5,
  });
  equal(result.project.sections.length, 4, 'the requested structure is built');
  equal(
    result.project.sections.reduce((sum, section) => sum + section.bars, 0),
    16,
    'the structure spans the requested bars',
  );
  equal(result.project.musical.timeSignature, '3/4', 'the meter override applies');
  equal(result.project.master.filterHz, 6500, 'the dark mood sets the master filter');
  equal(result.warnings.length, 0, 'a valid brief needs no warnings');

  const odd = composeSong({ style: 'polka', key: 'H', mood: 'spicy', seed: 1 });
  equal(odd.style, 'jazz_quartet', 'an unknown style falls back to jazz');
  ok(odd.warnings.some((warning) => warning.field === 'style'), 'the style fallback is reported');
  ok(odd.warnings.some((warning) => warning.field === 'scale'), 'the key fallback is reported');
  ok(odd.warnings.some((warning) => warning.field === 'mood'), 'the mood fallback is reported');
});

test('[V2.1] generated leads stay inside the instrument and the song', () => {
  const result = composeSong({
    style: 'phonk',
    bars: 8,
    lead: { instrumentId: 'supersaw', density: 0.9 },
    seed: 3,
  });
  const lead = result.project.tracks.find((channel) => channel.instrumentId === 'supersaw');
  ok(Boolean(lead), 'a lead channel was added');
  if (!lead) return;
  const instrument = getInstrument('supersaw');
  ok(Boolean(instrument), 'the lead instrument exists');
  const [min, max] = instrument!.noteRange;
  ok(lead.notes.length > 0, 'the lead has notes');
  for (const note of lead.notes) {
    for (const pitch of note.pitch) {
      ok(pitch >= min && pitch <= max, `lead pitch ${pitch} inside ${min}–${max}`);
    }
    ok(note.tick >= 0, 'lead events sit on the tick grid');
    ok(note.durationTicks >= 240, 'lead events have a musical length');
  }
  ok(
    result.project.sections.slice(1).every((section) => section.activeTrackIds.includes(lead.id)),
    'the lead is audible in every section after the opening statement',
  );
  ok(
    !result.project.sections[0]?.activeTrackIds.includes(lead.id),
    'the lead waits for the first section to end, so the arrangement can build',
  );
});

test('[V2.2] multi-bar patterns play every bar, not only their first', () => {
  // Absolute song steps, one bar = 16 steps.
  equal(noteFallsOnStep(0, 48, 0), true, 'the downbeat fires');
  equal(noteFallsOnStep(0, 48, 16), false, 'a bar-0 note does not refire in bar 1');
  equal(noteFallsOnStep(3840, 48, 16), true, 'a bar-2 note fires on absolute step 16');
  equal(noteFallsOnStep(3840, 48, 0), false, 'a bar-local step 0 must not trigger bar 2');
  equal(noteFallsOnStep(3840, 384, 16), true, 'song-length loops preserve absolute positions');
  equal(noteFallsOnStep(3840, 48, 64), true, 'short loops wrap on purpose after their length');
});

test('[V2.2] section edits keep through-composed loops in sync', () => {
  const original = composeSong({ style: 'rock', bars: 8, seed: 12 });
  const before = projectSongTicks(original.project);
  const extended = {
    ...original.project,
    sections: [
      ...original.project.sections,
      {
        ...original.project.sections.at(-1)!,
        id: 'added-section',
        name: 'EXTRA',
        bars: 4,
      },
    ],
  };
  const warnings: Array<{ field: string; message: string }> = [];
  const synced = syncSongLoops(extended, before, warnings);
  const after = projectSongTicks(synced);
  ok(after > before, 'the edited song is longer');
  for (const channel of synced.tracks) {
    if (channel.legacyTrackId || channel.notes.length === 0) continue;
    equal(channel.loopTicks, after, `${channel.name} loop follows the new song length`);
  }
  ok(warnings.some((warning) => warning.field === 'sections'), 'the silent new bars are reported');
});

test('[V2.2] composed songs are through-composed with real section contrast', () => {
  const result = composeSong({
    style: 'rock',
    bars: 24,
    lead: { instrumentId: 'distortion_guitar', density: 0.7 },
    seed: 2026,
  });
  const project = result.project;
  const barTicks = 16 * 240;
  const songTicks = project.sections.reduce((sum, section) => sum + section.bars, 0) * barTicks;
  const dynamic = project.tracks.filter((channel) => !channel.legacyTrackId && channel.notes.length > 0);

  equal(dynamic.length >= 4, true, 'the band has several performed parts');
  for (const channel of dynamic) {
    equal(channel.loopTicks, songTicks, `${channel.name} is performed once, not looped`);
    const lastTick = Math.max(...channel.notes.map((note) => note.tick));
    ok(lastTick > songTicks * 0.5, `${channel.name} plays past the first half of the song`);
  }

  const lead = project.tracks.find(
    (channel) => channel.role === 'melody' && channel.instrumentId === 'distortion_guitar',
  );
  ok(Boolean(lead), 'the requested lead exists');
  if (lead) {
    const lastTick = Math.max(...lead.notes.map((note) => note.tick));
    ok(lastTick > songTicks * 0.75, `the lead spans the whole form (last tick ${lastTick}/${songTicks})`);
    ok(lead.notes.length > 20, `the lead has a real line (${lead.notes.length} notes)`);
  }

  const stats = sectionStats(project);
  equal(stats.length, project.sections.length, 'every section is measured');
  ok(stats.every((section) => section.notes > 0), 'no section is silent');
  ok(stats.every((section) => section.parts.length > 0), 'every section has an arranged cast');
  const casts = new Set(stats.map((section) => section.parts.join('|')));
  ok(casts.size >= 2, `sections have different casts (${casts.size} distinct)`);
  const counts = new Set(stats.map((section) => section.notes));
  ok(counts.size >= 3, `sections carry different note counts (${[...counts].join(', ')})`);
  ok(result.summary.notesPerBar > 3, `the arrangement is dense enough (${result.summary.notesPerBar}/bar)`);
});

test('[V2.1] one session pipeline validates, clamps and batches actions', () => {
  const session = createSession();
  const before = session.universal.tracks.length;

  const result = applyActions(session, [
    { type: 'set_stage', bpm: 999, scale: 'A_dorian' },
    { type: 'sculpt_drums', euclidean: { pulses: 5, steps: 16 }, humanize: 0.1 },
    { type: 'add_instrument', instrumentId: 'cello', name: 'TOOL CELLO' },
  ]);

  equal(result.count, 3, 'all three actions applied');
  equal(session.project.bpm, 200, 'tempo is clamped to the legal ceiling');
  equal(session.project.scale, 'A_dorian', 'scale applies');
  equal(session.universal.tracks.length, before + 1, 'the instrument became a channel');
  ok(
    session.universal.tracks.some((channel) => channel.name === 'TOOL CELLO'),
    'the new channel has its requested name',
  );

  const summary = describeSong(session);
  equal(summary.bpm, 200, 'the read model reports the clamped tempo');
  equal(
    (summary.channels as unknown[]).length,
    session.universal.tracks.length,
    'every channel is described',
  );
  equal(
    (summary.tracks as Record<string, { hits: number }>).drums.hits >= 0,
    true,
    'the four legacy lanes are still reported',
  );

  throws(() => applyActions(session, [{ type: 'rm_rf' }]), 'unknown action types are rejected');
  throws(() => applyActions(session, []), 'an empty batch is rejected');
  ok(
    (normalizeAction({ type: 'set_stage', bpm: 'fast' }) as { bpm?: number }).bpm === undefined,
    'a non-numeric tempo is omitted, not invented',
  );
  throws(
    () => normalizeAction({ type: 'sculpt_drums', pattern: 'nope' }),
    'a pattern-less drum action is rejected with a readable error',
  );
});

test('[V2.1] sessions start from the shipped deck and keep every legacy lane', () => {
  const session = createSession();
  equal(
    session.universal.tracks.filter((channel) => channel.legacyTrackId).length,
    TRACK_IDS.length,
    'all four legacy lanes survive migration',
  );
  equal(session.project.title.length > 0, true, 'the starter deck has a title');

  const named = createSession({ persona: 'jazz' });
  equal(named.universal.metadata.persona, 'jazz', 'a session can start on any persona');

  const style = composeSong({ style: 'jazz', bars: 4, seed: 2 });
  equal(
    style.project.tracks.filter((channel) => channel.legacyTrackId).length,
    TRACK_IDS.length,
    'composed songs keep the four-lane projection available for the deck',
  );
});

test('[V2.1] key aliases resolve the way an agent would say them', () => {
  equal(resolveScaleName('F minor'), 'F_minor', 'case and spacing do not matter');
  equal(resolveScaleName('dorian'), 'A_dorian', 'a mode name resolves');
  equal(resolveScaleName('C'), 'C_minor_pentatonic', 'a root letter resolves');
  equal(resolveScaleName('H sharp'), undefined, 'an impossible key is refused');

  const jazz = GENRE_ENSEMBLES.jazz_quartet;
  ok(jazz.tracks.length >= 4, 'the jazz ensemble really has parts');
});

interface ToolFreshnessModule {
  isToolchainStale(root: string, entrypoints: string[], inputs?: string[]): boolean;
  newestToolInputMtimeMs(root: string, inputs?: string[]): number;
}

const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<ToolFreshnessModule>;

function spawnLogged(
  command: string,
  args: string[],
  cwd: string,
): Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

test('[V2.1] toolchain freshness detects missing dist-tool and newer inputs across all tracked paths', async () => {
  const root = process.cwd();
  const { isToolchainStale } = await dynamicImport(
    pathToFileURL(join(root, 'scripts', 'tool-freshness.mjs')).href,
  );

  const fixture = mkdtempSync(join(tmpdir(), 'pulsedeck-stale-'));
  try {
    const cli = join(fixture, 'dist-tool', 'cli', 'main.js');
    const pkg = join(fixture, 'dist-tool', 'package.json');
    for (const rel of [
      'src/a.ts',
      'server/b.ts',
      'cli/c.ts',
      'tsconfig.tool.json',
      'package.json',
    ]) {
      const full = join(fixture, rel);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, '// stub\n');
    }

    equal(isToolchainStale(fixture, [cli]), true, 'missing dist-tool is stale');

    mkdirSync(join(cli, '..'), { recursive: true });
    writeFileSync(pkg, '{"type":"commonjs"}\n');
    writeFileSync(cli, '// built\n');

    const baseSec = Math.floor(Date.now() / 1000) - 20;
    for (const rel of ['src/a.ts', 'server/b.ts', 'cli/c.ts', 'tsconfig.tool.json', 'package.json']) {
      utimesSync(join(fixture, rel), baseSec, baseSec);
    }
    utimesSync(cli, baseSec + 5, baseSec + 5);
    equal(isToolchainStale(fixture, [cli]), false, 'newer entrypoint is fresh');

    for (const [index, rel] of [
      'src/a.ts',
      'server/b.ts',
      'cli/c.ts',
      'tsconfig.tool.json',
      'package.json',
    ].entries()) {
      const targetSec = baseSec + 10 + index;
      utimesSync(join(fixture, rel), targetSec, targetSec);
      equal(isToolchainStale(fixture, [cli]), true, `newer ${rel} invalidates dist-tool`);
      utimesSync(join(fixture, rel), baseSec, baseSec);
    }
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('[V2.1] deck.mjs and mcp.mjs rebuild stale dist-tool without polluting stdout', async () => {
  const root = process.cwd();
  const { isToolchainStale, newestToolInputMtimeMs } = await dynamicImport(
    pathToFileURL(join(root, 'scripts', 'tool-freshness.mjs')).href,
  );
  const cli = join(root, 'dist-tool', 'cli', 'main.js');
  const mcp = join(root, 'dist-tool', 'server', 'mcp.js');

  // Ensure initial build exists, then backdate entrypoints to simulate stale dist-tool
  // without mutating any repository source files.
  execFileSync(process.execPath, [join(root, 'scripts', 'build-tool.mjs'), '--if-stale'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const staleSec = Math.floor(newestToolInputMtimeMs(root) / 1000) - 60;
  utimesSync(cli, staleSec, staleSec);
  equal(isToolchainStale(root, [cli]), true, 'backdated cli entrypoint registers as stale');

  const deckOut = execFileSync(
    process.execPath,
    [join(root, 'scripts', 'deck.mjs'), 'styles', '--json'],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const parsed = JSON.parse(deckOut) as { ok?: boolean; styles?: unknown[] };
  equal(parsed.ok, true, 'deck.mjs stdout remains valid JSON after rebuilding stale dist-tool');
  ok(Array.isArray(parsed.styles) && parsed.styles.length > 0, 'deck.mjs returns styles');
  equal(isToolchainStale(root, [cli]), false, 'deck.mjs rebuilt cli is now fresh');

  utimesSync(mcp, staleSec, staleSec);
  equal(isToolchainStale(root, [mcp]), true, 'backdated mcp entrypoint registers as stale');

  const firstLine = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, 'scripts', 'mcp.mjs')], {
      cwd: root,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buffer = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.stdin.end();
      child.kill('SIGTERM');
      reject(new Error(`mcp.mjs timed out; stderr=${stderr}`));
    }, 120_000);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      const newline = buffer.indexOf('\n');
      if (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        if (line) {
          clearTimeout(timer);
          child.stdin.end();
          child.kill('SIGTERM');
          resolve(line);
        } else {
          buffer = buffer.slice(newline + 1);
        }
      }
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } })}\n`,
    );
  });

  const init = JSON.parse(firstLine) as { id?: number; result?: { serverInfo?: { name?: string } } };
  equal(init.id, 1, 'mcp.mjs first stdout line is JSON-RPC initialize response');
  equal(init.result?.serverInfo?.name, 'pulsedeck', 'mcp.mjs reports pulsedeck identity');
  equal(isToolchainStale(root, [mcp]), false, 'mcp.mjs rebuilt server is now fresh');
});

test('[V2.1] concurrent build-tool.mjs and deck.mjs invocations serialize cleanly without corrupting dist-tool', async () => {
  const root = process.cwd();
  const { isToolchainStale } = await dynamicImport(
    pathToFileURL(join(root, 'scripts', 'tool-freshness.mjs')).href,
  );
  const out = join(root, 'dist-tool');
  const cli = join(out, 'cli', 'main.js');
  const mcp = join(out, 'server', 'mcp.js');
  const lock = join(root, '.tmp', 'build-tool.lock');

  rmSync(out, { recursive: true, force: true });

  const results = await Promise.all([
    spawnLogged(process.execPath, [join(root, 'scripts', 'build-tool.mjs')], root),
    spawnLogged(process.execPath, [join(root, 'scripts', 'build-tool.mjs')], root),
    spawnLogged(process.execPath, [join(root, 'scripts', 'build-tool.mjs')], root),
    spawnLogged(process.execPath, [join(root, 'scripts', 'deck.mjs'), 'styles', '--json'], root),
    spawnLogged(process.execPath, [join(root, 'scripts', 'deck.mjs'), 'styles', '--json'], root),
  ]);

  for (const [index, res] of results.entries()) {
    equal(
      res.code,
      0,
      `concurrent worker ${index} exited 0 (code=${String(res.code)}, stderr=${res.stderr})`,
    );
  }

  for (const res of results.slice(3)) {
    const parsed = JSON.parse(res.stdout) as { ok?: boolean };
    equal(parsed.ok, true, 'concurrent deck.mjs stdout parses cleanly as JSON');
  }

  ok(existsSync(cli) && statSync(cli).size > 0, 'dist-tool/cli/main.js exists after concurrent builds');
  ok(existsSync(mcp) && statSync(mcp).size > 0, 'dist-tool/server/mcp.js exists after concurrent builds');
  ok(existsSync(join(out, 'package.json')), 'dist-tool/package.json exists after concurrent builds');
  equal(existsSync(lock), false, 'build-tool lock is released after completion');
  equal(isToolchainStale(root, [cli, mcp]), false, 'dist-tool is fresh after concurrent builds');
});

void run();
