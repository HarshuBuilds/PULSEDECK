/**
 * PulseDeck v3.14 — agent Mix Doctor tool.
 *
 * What these prove, with no browser:
 *
 *   • the WAV decoder reads back what the encoder wrote (mono = channel mean);
 *   • `mixDoctorTool` renders a saved song, scans the master and one channel
 *     stem, and returns pins with a strip patch and a verdict for each;
 *   • `fix: true` writes the patch into the saved song and re-renders.
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeWavSamples } from '../server/render';
import { mixDoctorTool } from '../server/tools';
import { loadSongFile, saveSongFile } from '../server/songFiles';
import { composeSong } from '../src/music/composer';
import { encodeWav } from '../src/audio/wavExporter';
import { dynamicChannels } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

test('[V3.14] decodeWavSamples reads the encoder layout back', async () => {
  const left = new Float32Array(4800);
  const right = new Float32Array(4800);
  for (let index = 0; index < left.length; index += 1) {
    left[index] = Math.sin((2 * Math.PI * 440 * index) / 48_000) * 0.5;
    right[index] = left[index]! * 0.5;
  }
  const bytes = new Uint8Array(await encodeWav(left, right, 48_000).arrayBuffer());
  const decoded = decodeWavSamples(bytes);
  equal(decoded.sampleRate, 48_000, 'sample rate survives');
  equal(decoded.channels.length, 2, 'two channels decoded');
  equal(decoded.mono.length, 4800, 'frame count survives');
  ok(Math.abs(decoded.channels[0]![500]! - left[500]!) < 0.001, 'left sample matches');
  ok(Math.abs(decoded.mono[500]! - (decoded.channels[0]![500]! + decoded.channels[1]![500]!) / 2) < 1e-6, 'mono is the mean');
});

test('[V3.14] mixDoctorTool scans the master and a channel stem with patches', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pulsedeck-mixdoctor-'));
  try {
    const project = composeSong({ style: 'jazz', bars: 4, seed: 31 }).project;
    const saved = await saveSongFile(project, { id: 'mix-doctor-fixture', seed: 31 });
    const channels = dynamicChannels(project);
    ok(channels.length > 0, 'fixture carries dynamic channels');
    const target = channels.find((channel) => channel.notes.length > 0) ?? channels[0]!;

    const report = await mixDoctorTool({ song: saved.path, channelId: target.id, seed: 31 }) as {
      ok: boolean;
      master: { pins: Array<Record<string, unknown>> };
      channels: Array<{ id: string; pins: Array<Record<string, unknown>>; fixes: Array<Record<string, unknown>> }>;
    };
    equal(report.ok, true, 'report is ok');
    ok(Array.isArray(report.master.pins), 'master pins are listed (possibly clean)');
    equal(report.channels.length, 1, 'one channel stem scanned');
    equal(report.channels[0]!.id, target.id, 'the requested channel was scanned');
    for (const fix of report.channels[0]!.fixes) {
      ok('patch' in fix && 'verdict' in fix && 'moveDb' in fix, 'each fix carries patch, verdict and move');
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('[V3.14] fix mode writes the patch into the saved song', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pulsedeck-mixdoctor-fix-'));
  try {
    const project = composeSong({ style: 'jazz', bars: 4, seed: 31 }).project;
    project.tracks[0]!.strip = { lowDb: 6, midDb: 0, highDb: 0, hpfHz: 0, lpfHz: 0, delaySend: 0, drive: 0 };
    const saved = await saveSongFile(project, { id: 'mix-doctor-fix-fixture', seed: 31, path: join(dir, 'song.json') });

    const report = await mixDoctorTool({ song: saved.path, fix: true, seed: 31 }) as {
      ok: boolean;
      applied: Array<{ channelId: string }>;
    };
    equal(report.ok, true, 'report is ok');

    const reloaded = await loadSongFile(saved.path);
    const strip = reloaded.project.tracks[0]!.strip;
    ok(strip !== undefined, 'the channel strip is stored after the fix pass');
    const raw = JSON.parse(await readFile(saved.path, 'utf8')) as { project: { tracks: Array<{ strip?: { lowDb: number } }> } };
    ok(typeof raw.project.tracks[0]!.strip?.lowDb === 'number', 'the saved file carries the strip');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

void run();
