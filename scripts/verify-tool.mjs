/**
 * PulseDeck v2.1 — end-to-end toolchain verification.
 *
 * Proves the three surfaces an agent actually touches:
 *   1. CLI      compose → inspect → edit → render, with a real non-silent WAV
 *   2. MCP      stdio handshake, tool discovery, compose/inspect/render calls
 *   3. Server   one self-hosted process serving UI + /agent + /api + render
 *
 * Run directly (`npm run verify:tool`) or as a gate inside `npm run verify`.
 */

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const node = process.execPath;
const cli = join(root, 'dist-tool', 'cli', 'main.js');
const mcp = join(root, 'dist-tool', 'server', 'mcp.js');
const standalone = join(root, 'dist-tool', 'server', 'standalone.js');
const work = join(root, '.tmp', 'tool-verify');
const songs = join(work, 'songs');
const renders = join(work, 'renders');
const PORT = Number(process.env.VERIFY_TOOL_PORT ?? 4419);

let passed = 0;
let failed = 0;
const failures = [];

function check(label, condition, detail = '') {
  if (condition) {
    passed += 1;
    process.stdout.write(`  ✓ ${label}${detail ? ` — ${detail}` : ''}\n`);
  } else {
    failed += 1;
    failures.push(label);
    process.stdout.write(`  ✗ ${label}${detail ? ` — ${detail}` : ''}\n`);
  }
}

function section(title) {
  process.stdout.write(`\n${'─'.repeat(66)}\n${title}\n${'─'.repeat(66)}\n`);
}

function runCli(args) {
  const output = execFileSync(node, [cli, ...args, '--json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    // Keep every command on the verification library, never the user's real
    // `.pulsedeck` directory.
    env: { ...process.env, PULSEDECK_HOME: work },
  });
  return JSON.parse(output);
}

function readWav(path) {
  const bytes = readFileSync(path);
  const tag = (offset) => bytes.toString('ascii', offset, offset + 4);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not RIFF/WAVE');

  let cursor = 12;
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let dataOffset = -1;
  let dataSize = 0;
  while (cursor + 8 <= bytes.length) {
    const id = tag(cursor);
    const size = bytes.readUInt32LE(cursor + 4);
    if (id === 'fmt ') {
      channels = bytes.readUInt16LE(cursor + 10);
      sampleRate = bytes.readUInt32LE(cursor + 12);
      bits = bytes.readUInt16LE(cursor + 22);
    } else if (id === 'data') {
      dataOffset = cursor + 8;
      dataSize = Math.min(size, bytes.length - dataOffset);
      break;
    }
    cursor += 8 + size + (size % 2);
  }

  let peak = 0;
  let sum = 0;
  let count = 0;
  for (let offset = dataOffset; offset + 1 < dataOffset + dataSize; offset += 2) {
    const value = bytes.readInt16LE(offset) / 32768;
    peak = Math.max(peak, Math.abs(value));
    sum += value * value;
    count += 1;
  }

  return {
    channels,
    sampleRate,
    bits,
    durationSec: Number((count / channels / sampleRate).toFixed(3)),
    peak: Number(peak.toFixed(4)),
    rms: Number(Math.sqrt(sum / Math.max(1, count)).toFixed(4)),
  };
}

function stableSong(path) {
  const envelope = JSON.parse(readFileSync(path, 'utf8'));
  envelope.project.metadata = { ...envelope.project.metadata, createdAt: 0, updatedAt: 0 };
  return JSON.stringify(envelope.project);
}

/* ------------------------------------------------------------------ */

function cliSection() {
  section('V2.1 · CLI compose → inspect → edit → render');

  const first = runCli([
    'compose',
    '--style', 'jazz',
    '--mood', 'warm',
    '--bars', '8',
    '--key', 'F',
    '--lead', 'tenor_sax',
    '--seed', '4242',
    '--title', 'TOOL VERIFY',
    '--out', join(songs, 'verify.json'),
  ]);
  check('compose returns a song file', first.ok === true && existsSync(first.path), first.path);
  check('compose reports the brief', first.summary.bars === 8, `${first.summary.bars} bars`);
  check('compose adds the lead part', first.summary.tracks.some((track) => track.name.includes('LEAD')));
  check('compose reports real channels', first.summary.tracks.length >= 6, `${first.summary.tracks.length} tracks`);

  const second = runCli([
    'compose',
    '--style', 'jazz',
    '--mood', 'warm',
    '--bars', '8',
    '--key', 'F',
    '--lead', 'tenor_sax',
    '--seed', '4242',
    '--title', 'TOOL VERIFY',
    '--out', join(songs, 'verify-copy.json'),
  ]);
  check(
    'identical brief + seed is byte-stable',
    stableSong(first.path) === stableSong(second.path),
  );

  const inspected = runCli(['inspect', first.path]);
  check('inspect reads the song back', inspected.summary.title === 'TOOL VERIFY');
  check('inspect reports notes', inspected.summary.notes > 0, `${inspected.summary.notes} notes`);

  // v2.2 through-composition, checked end to end on the CLI result.
  const doc = JSON.parse(readFileSync(first.path, 'utf8')).project;
  const stats = inspected.summary.sections ?? [];
  check(
    'every section carries performed notes',
    stats.length >= 4 && stats.every((section) => section.notes > 0),
    stats.map((section) => `${section.name}:${section.notes}`).join(' · '),
  );
  check(
    'sections have distinct casts',
    new Set(stats.map((section) => (section.parts ?? []).join('|'))).size >= 2,
    `${new Set(stats.map((section) => (section.parts ?? []).join('|'))).size} casts`,
  );
  check(
    'the arrangement has real density',
    inspected.summary.notesPerBar > 3,
    `${inspected.summary.notesPerBar}/bar`,
  );

  const songTicks = doc.sections.reduce((sum, section) => sum + section.bars, 0) * 3840;
  const performed = doc.tracks.filter((channel) => !channel.legacyTrackId && channel.notes.length > 0);
  check(
    'every performed part is through-composed',
    performed.length >= 4 && performed.every((channel) => channel.loopTicks === songTicks),
    `${performed.length} parts · ${songTicks} ticks`,
  );
  const lead = doc.tracks.find((channel) => channel.role === 'melody' && channel.notes.length > 0);
  check(
    'the lead reaches the final quarter',
    Boolean(lead) && Math.max(...lead.notes.map((note) => note.tick)) > songTicks * 0.75,
    lead ? `${lead.notes.length} notes` : 'missing',
  );

  const edited = runCli([
    'edit', first.path,
    '--ops', JSON.stringify([
      { op: 'set_bpm', bpm: 96 },
      { op: 'set_space', space: 'hall' },
      { op: 'set_section_bars', sectionId: 'ensemble-section-0', bars: 4 },
    ]),
  ]);
  check('edit applies structured operations', edited.applied.length === 3, edited.applied.join(', '));
  check('edit changed the tempo', edited.summary.bpm === 96, `${edited.summary.bpm} BPM`);
  check('edit moved the acoustics', edited.summary.acoustics === 'hall', edited.summary.acoustics);

  // v3.7 — audit and the surgical edit surface.
  const audited = runCli(['audit', first.path]);
  check(
    'audit measures the song and suggests repairs',
    audited.ok === true &&
      typeof audited.audit?.clash === 'number' &&
      Array.isArray(audited.recommendations) &&
      Array.isArray(audited.failures),
    `${audited.audit?.notes ?? 0} notes · clash ${audited.audit?.clash ?? '?'} · ${audited.recommendations?.length ?? 0} recommendations`,
  );

  const editedDoc = JSON.parse(readFileSync(first.path, 'utf8')).project;
  const dynamicTrack = editedDoc.tracks.find((channel) => !channel.legacyTrackId && channel.notes.length > 0);
  const firstSection = editedDoc.sections[1] ?? editedDoc.sections[0];
  const beforeNotes = dynamicTrack?.notes.length ?? 0;
  const surgical = runCli([
    'edit',
    first.path,
    '--ops',
    JSON.stringify([
      { op: 'transpose_section', sectionId: firstSection.id, semitones: 2 },
      { op: 'set_section_energy', sectionId: firstSection.id, energy: 0.9 },
      { op: 'humanize_track', trackId: dynamicTrack.id, amount: 0.3 },
      { op: 'regenerate_part', trackId: dynamicTrack.id },
      { op: 'set_track_mix', trackId: dynamicTrack.id, volume: 0.8, pan: -0.2, eqLowDb: -2, hpfHz: 180 },
      { op: 'edit_notes', trackId: dynamicTrack.id, mode: 'add', bar: 1, step: 4, pitch: 64 },
    ]),
  ]);
  check(
    'surgical edits apply (transpose, energy, humanize, regenerate, mix, notes)',
    surgical.applied.length === 6,
    surgical.applied.join(', '),
  );
  const surgicalDoc = JSON.parse(readFileSync(first.path, 'utf8')).project;
  check(
    'surgical edits reach the document',
    surgicalDoc.sections.find((section) => section.id === firstSection.id)?.energy === 0.9 &&
      surgicalDoc.tracks.find((channel) => channel.id === dynamicTrack.id)?.strip?.hpfHz === 180 &&
      (surgicalDoc.tracks.find((channel) => channel.id === dynamicTrack.id)?.notes.length ?? 0) > 0,
    `${beforeNotes} → ${surgicalDoc.tracks.find((channel) => channel.id === dynamicTrack.id)?.notes.length ?? 0} notes`,
  );

  const repaired = runCli([
    'compose', '--style', 'lofi', '--bars', '12', '--seed', '8080',
    '--auto-repair', '--out', join(songs, 'repaired.json'),
  ]);
  check(
    'compose --auto-repair reports its repairs and a post-repair audit',
    repaired.ok === true && Array.isArray(repaired.repairs) && repaired.repairs.length > 0 && repaired.audit?.silentBars === 0,
    `${repaired.repairs?.length ?? 0} repairs · clash ${repaired.audit?.clash ?? '?'}`,
  );

  const improved = runCli(['improve', repaired.path, '--style', 'lofi']);
  check(
    'improve audits, repairs and saves in one call',
    improved.ok === true &&
      Array.isArray(improved.repairs) &&
      typeof improved.before?.audit?.clash === 'number' &&
      typeof improved.after?.audit?.clash === 'number' &&
      typeof improved.pass === 'boolean',
    `${improved.repairs?.length ?? 0} repairs · ${improved.before?.failures?.length ?? 0} → ${improved.after?.failures?.length ?? 0} failures`,
  );

  const rendered = runCli(['render', first.path, '--out', renders, '--name', 'tool-verify']);
  check('render writes a WAV', rendered.ok === true && existsSync(rendered.wavPath), rendered.wavPath);
  check('render writes beats.json', Boolean(rendered.beatsPath) && existsSync(rendered.beatsPath));

  const beatMap = JSON.parse(readFileSync(rendered.beatsPath, 'utf8'));
  check(
    'beats.json maps the band kit',
    beatMap.kicks.length > 0 && beatMap.snares.length > 0,
    `${beatMap.kicks.length} kicks / ${beatMap.snares.length} snares / ${beatMap.drops.length} drops`,
  );

  const wav = readWav(rendered.wavPath);
  check('WAV is stereo 44.1 kHz 16-bit', wav.channels === 2 && wav.sampleRate === 44100 && wav.bits === 16);
  check('WAV is audible', wav.peak > 0.01 && wav.rms > 0.001, `peak ${wav.peak}, rms ${wav.rms}`);
  check(
    'WAV length matches the arrangement',
    Math.abs(wav.durationSec - rendered.durationSec) < 2.5,
    `${wav.durationSec}s vs ${rendered.durationSec}s`,
  );

  const again = runCli(['render', first.path, '--out', renders, '--name', 'tool-verify-2']);
  check(
    'the same song + seed renders byte-identically',
    createHash('sha256').update(readFileSync(rendered.wavPath)).digest('hex') ===
      createHash('sha256').update(readFileSync(again.wavPath)).digest('hex'),
  );

  // v2.3 SongScript pipeline: validate → compile → inspect.
  const scriptPath = join(root, 'examples', 'rock-script.json');
  const validated = runCli(['validate-script', scriptPath]);
  check('validate-script accepts the example', validated.ok === true);
  check(
    'validation normalizes the parts',
    validated.script?.parts?.length === 5 && validated.script?.form?.length === 4,
    `${validated.script?.parts?.length} parts / ${validated.script?.form?.length} sections`,
  );

  const compiled = runCli(['script', scriptPath, '--out', join(songs, 'script.json')]);
  check('script compiles to a song', compiled.ok === true && existsSync(compiled.path), compiled.path);
  check(
    'compiled script fills every section',
    compiled.summary?.sections?.length === 4 && compiled.summary.sections.every((section) => section.notes > 0),
    (compiled.summary?.sections ?? []).map((section) => `${section.name}:${section.notes}`).join(' · '),
  );
  check(
    'compiled script has arrangement density',
    compiled.summary?.notesPerBar > 4,
    `${compiled.summary?.notesPerBar}/bar`,
  );
  const scriptInspected = runCli(['inspect', compiled.path]);
  check(
    'compiled script reads back',
    scriptInspected.summary?.title === 'SIGNAL FIRE' && scriptInspected.summary?.sections?.length === 4,
    `${scriptInspected.summary?.notes} notes · ${scriptInspected.summary?.notesPerBar}/bar`,
  );
  const scriptDoc = JSON.parse(readFileSync(compiled.path, 'utf8')).project;
  const scriptTicks = scriptDoc.sections.reduce((sum, section) => sum + section.bars, 0) * 3840;
  const scriptParts = scriptDoc.tracks.filter((channel) => !channel.legacyTrackId && channel.notes.length > 0);
  check(
    'script parts are through-composed',
    scriptParts.length === 5 && scriptParts.every((channel) => channel.loopTicks === scriptTicks),
    `${scriptParts.length} parts · ${scriptTicks} ticks`,
  );

  // v2.4 Music Scripter pack: guide, skill and starter scripts.
  const guide = runCli(['guide']);
  check(
    'the Music Scripter guide is served',
    guide.ok === true &&
      guide.workflow?.length === 8 &&
      guide.patternMatrix?.length === 15 &&
      guide.recipes?.length === 2,
    `${guide.workflow?.length ?? 0} steps · ${guide.patternMatrix?.length ?? 0} patterns · ${guide.recipes?.length ?? 0} recipes`,
  );

  const skillPath = join(root, 'skills', 'pulsedeck-scripter', 'SKILL.md');
  check('the scripter skill is packaged', existsSync(skillPath), skillPath);
  if (existsSync(skillPath)) {
    const skill = readFileSync(skillPath, 'utf8');
    check(
      'the skill teaches the real workflow',
      skill.includes('name: pulsedeck-scripter') &&
        skill.includes('pulsedeck_script_guide') &&
        skill.includes('validate') &&
        skill.includes('Guardrails'),
    );
  }

  for (const [file, title, sections] of [
    ['lofi-script.json', 'NIGHT TAPE', 5],
    ['cinematic-script.json', 'FIRST LIGHT', 5],
  ]) {
    const path = join(root, 'examples', file);
    const validation = runCli(['validate-script', path]);
    const compiled = runCli(['script', path, '--out', join(songs, file)]);
    check(
      `starter script ${file} validates and compiles`,
      validation.ok === true &&
        compiled.ok === true &&
        compiled.summary?.title === title &&
        compiled.summary?.sections?.length === sections &&
        compiled.warnings?.length === 0,
      `${compiled.summary?.bars} bars · ${compiled.summary?.notesPerBar}/bar · ${compiled.warnings?.length ?? '?'} warnings`,
    );
  }

  const templates = runCli(['templates']);
  check(
    'the genre template library is exposed',
    templates.ok === true && templates.count === 13,
    `${templates.count ?? 0} templates`,
  );
  check(
    'templates carry a reason for every section',
    (templates.templates ?? []).every(
      (template) => template.sections.length > 0 && template.sections.every((section) => section.why),
    ),
  );
  const templateCompiled = runCli([
    'compile',
    join(root, 'templates', 'genres', 'rock_anthem.json'),
    '--out',
    join(songs, 'template-rock.json'),
  ]);
  check(
    'compile alias compiles a genre template',
    templateCompiled.ok === true && templateCompiled.summary?.sections?.length === 6,
    `${templateCompiled.summary?.bars} bars · ${templateCompiled.summary?.notes} notes`,
  );

  const listed = runCli(['list']);
  check('list finds the library', listed.count >= 2, `${listed.count} songs`);
}

async function mcpSection() {
  section('V2.1 · MCP stdio server');

  const child = spawn(node, [mcp], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
  const responses = new Map();
  let buffer = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) {
        try {
          const message = JSON.parse(line);
          if (message.id !== undefined) responses.set(message.id, message);
        } catch {
          // Protocol frames are the only expected output.
        }
      }
      newline = buffer.indexOf('\n');
    }
  });

  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const waitFor = async (id) => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      if (responses.has(id)) return responses.get(id);
      await delay(50);
    }
    throw new Error(`MCP response ${id} timed out`);
  };

  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const init = await waitFor(1);
  check('initialize returns a server identity', init.result?.serverInfo?.name === 'pulsedeck');
  check('initialize negotiates the protocol', init.result?.protocolVersion === '2024-11-05');

  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const list = await waitFor(2);
  const names = (list.result?.tools ?? []).map((tool) => tool.name);
  check('tools/list exposes the toolkit', names.includes('pulsedeck_compose'), `${names.length} tools`);
  check('render is exposed', names.includes('pulsedeck_render'));
  check('edit is exposed', names.includes('pulsedeck_edit'));
  check('style discovery is exposed', names.includes('pulsedeck_styles'));
  check('script guide is exposed', names.includes('pulsedeck_script_guide'));
  check('script validation is exposed', names.includes('pulsedeck_validate_script'));
  check('script compilation is exposed', names.includes('pulsedeck_compile_script'));
  check('audit is exposed', names.includes('pulsedeck_audit'));
  check('improve is exposed', names.includes('pulsedeck_improve'));
  check('studio push is exposed', names.includes('pulsedeck_push_to_studio'));

  send({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'pulsedeck_compose',
      arguments: { style: 'orchestral', bars: 8, seed: 9, out: join(songs, 'mcp.json') },
    },
  });
  const composed = await waitFor(3);
  const composedBody = JSON.parse(composed.result.content[0].text);
  check('MCP compose returns a file', composedBody.ok === true && existsSync(composedBody.path));
  check('MCP compose reports sections', composedBody.summary.sections.length > 0, `${composedBody.summary.sections.length} sections`);

  send({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'pulsedeck_render', arguments: { song: composedBody.path, out: renders } },
  });
  const rendered = await waitFor(4);
  const renderedBody = JSON.parse(rendered.result.content[0].text);
  check('MCP render returns a WAV', renderedBody.ok === true && existsSync(renderedBody.wavPath));
  check('MCP render is audible', renderedBody.analysis?.peak > 0.01, `peak ${renderedBody.analysis?.peak}`);

  send({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'pulsedeck_inspect', arguments: { song: join(work, 'missing.json') } },
  });
  const missing = await waitFor(5);
  check('a bad tool call returns isError, not a crash', missing.result?.isError === true);

  send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'nope' } });
  const unknown = await waitFor(6);
  check('unknown tools are rejected cleanly', unknown.result?.isError === true);

  const scriptFixture = JSON.parse(readFileSync(join(root, 'examples', 'rock-script.json'), 'utf8'));
  send({
    jsonrpc: '2.0',
    id: 7,
    method: 'tools/call',
    params: { name: 'pulsedeck_validate_script', arguments: { script: scriptFixture } },
  });
  const scriptValidated = await waitFor(7);
  const validatedBody = JSON.parse(scriptValidated.result.content[0].text);
  check(
    'MCP validates a SongScript',
    validatedBody.ok === true && validatedBody.script?.parts?.length === 5,
    `${validatedBody.script?.parts?.length ?? 0} parts`,
  );

  send({
    jsonrpc: '2.0',
    id: 8,
    method: 'tools/call',
    params: {
      name: 'pulsedeck_compile_script',
      arguments: { script: scriptFixture, out: join(songs, 'mcp-script.json') },
    },
  });
  const scriptCompiled = await waitFor(8);
  const compiledBody = JSON.parse(scriptCompiled.result.content[0].text);
  check(
    'MCP compiles a SongScript',
    compiledBody.ok === true && existsSync(compiledBody.path),
    compiledBody.path,
  );

  send({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'pulsedeck_script_guide' } });
  const guideResult = await waitFor(9);
  const guideBody = JSON.parse(guideResult.result.content[0].text);
  check(
    'MCP serves the Music Scripter guide',
    guideBody.ok === true && guideBody.patternMatrix?.length === 15 && guideBody.recipes?.length === 2,
    `${guideBody.recipes?.length ?? 0} recipes`,
  );

  send({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'pulsedeck_templates' } });
  const templatesResult = await waitFor(10);
  const templatesBody = JSON.parse(templatesResult.result.content[0].text);
  check(
    'MCP exposes the genre templates',
    templatesBody.ok === true && templatesBody.count === 13 && templatesBody.templates[0].script?.form?.length > 0,
    `${templatesBody.count ?? 0} templates`,
  );

  send({
    jsonrpc: '2.0',
    id: 12,
    method: 'tools/call',
    params: { name: 'pulsedeck_audit', arguments: { song: composedBody.path } },
  });
  const auditResult = await waitFor(12);
  const auditBody = JSON.parse(auditResult.result.content[0].text);
  check(
    'MCP audits a composed song',
    auditBody.ok === true &&
      typeof auditBody.audit?.clash === 'number' &&
      Array.isArray(auditBody.recommendations),
    `clash ${auditBody.audit?.clash ?? '?'} · ${auditBody.recommendations?.length ?? 0} recommendations`,
  );

  send({
    jsonrpc: '2.0',
    id: 14,
    method: 'tools/call',
    params: { name: 'pulsedeck_improve', arguments: { song: composedBody.path } },
  });
  const improveResult = await waitFor(14);
  const improveBody = JSON.parse(improveResult.result.content[0].text);
  check(
    'MCP improve repairs a composed song',
    improveBody.ok === true &&
      Array.isArray(improveBody.repairs) &&
      typeof improveBody.after?.audit?.clash === 'number',
    `${improveBody.repairs?.length ?? 0} repairs · pass ${improveBody.pass}`,
  );

  send({
    jsonrpc: '2.0',
    id: 13,
    method: 'tools/call',
    params: { name: 'pulsedeck_push_to_studio', arguments: { song: composedBody.path } },
  });
  const pushResult = await waitFor(13);
  const pushBody = JSON.parse(pushResult.result.content[0].text);
  check(
    'MCP studio push degrades cleanly when no studio is open',
    pushBody.ok === true && pushBody.pushed?.ok === false && typeof pushBody.pushed?.reason === 'string',
    pushBody.pushed?.reason ?? '',
  );

  send({ jsonrpc: '2.0', id: 11, method: 'resources/read', params: { uri: 'pulsedeck://templates' } });
  const resourceResult = await waitFor(11);
  const resourceBody = JSON.parse(resourceResult.result?.contents?.[0]?.text ?? '{}');
  check(
    'MCP resources serve the template library',
    resourceBody.count === 13 && resourceResult.result?.contents?.[0]?.uri === 'pulsedeck://templates',
    `${resourceBody.count ?? 0} templates`,
  );

  child.kill('SIGTERM');
  await delay(200);
}

async function serverSection() {
  section('V2.1 · self-hosted server');

  const child = spawn(node, [standalone], {
    cwd: root,
    env: {
      ...process.env,
      PULSEDECK_PORT: String(PORT),
      PULSEDECK_HOST: '127.0.0.1',
      PULSEDECK_HOME: work,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (chunk) => (log += chunk));
  child.stderr.on('data', (chunk) => (log += chunk));

  const base = `http://127.0.0.1:${PORT}`;
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    await delay(200);
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // still booting
    }
  }

  try {
    check('server boots', ready, ready ? base : log.slice(0, 200));
    if (!ready) return;

    const health = await (await fetch(`${base}/api/health`)).json();
    check('health reports the toolchain', health.toolchain === '2.1.0');

    const handbook = await (await fetch(`${base}/agent`)).json();
    check('bridge handbook is served', handbook.version === '2.0.0' && handbook.toolchain === '2.1.0');
    check('handbook advertises styles', (handbook.bridge?.endpoints ?? {})['GET /agent/styles'] !== undefined);

    const styles = await (await fetch(`${base}/agent/styles`)).json();
    check('styles endpoint returns ensembles', styles.styles?.length === 13, `${styles.styles?.length}`);

    const composeResponse = await fetch(`${base}/api/compose`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ style: 'jazz', bars: 8, seed: 12, out: join(songs, 'server.json') }),
    });
    const composed = await composeResponse.json();
    check('HTTP compose works', composeResponse.ok && composed.ok === true, composed.path);

    // v3.7 — compose and load over the bridge feed the open studio.
    const liveCompose = await fetch(`${base}/agent/compose`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ style: 'lofi', bars: 8, seed: 44, out: join(songs, 'bridge-live.json') }),
    });
    const liveComposed = await liveCompose.json();
    check('bridge composes a live song', liveCompose.ok && liveComposed.ok === true, liveComposed.path);

    const liveLoad = await fetch(`${base}/agent/load`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ song: liveComposed.path }),
    });
    const loadedBody = await liveLoad.json();
    check(
      'bridge loads a song into the studio session',
      liveLoad.ok && loadedBody.ok === true && Array.isArray(loadedBody.channels) && loadedBody.channels.length > 0,
      `${loadedBody.channels?.length ?? 0} channels`,
    );

    const templatesResponse = await fetch(`${base}/api/templates`);
    const templatesBody = await templatesResponse.json();
    check(
      'HTTP serves the genre templates',
      templatesResponse.ok && templatesBody.ok === true && templatesBody.count === 13,
      `${templatesBody.count ?? 0} templates`,
    );

    const scriptFixture = JSON.parse(readFileSync(join(root, 'examples', 'rock-script.json'), 'utf8'));
    const validateResponse = await fetch(`${base}/api/script/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ script: scriptFixture }),
    });
    const scriptValidated = await validateResponse.json();
    check(
      'HTTP script validation works',
      validateResponse.ok && scriptValidated.ok === true,
      `${scriptValidated.script?.parts?.length ?? 0} parts`,
    );

    const compileResponse = await fetch(`${base}/api/script/compile`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ script: scriptFixture, out: join(songs, 'server-script.json') }),
    });
    const scriptCompiled = await compileResponse.json();
    check(
      'HTTP script compilation works',
      compileResponse.ok && scriptCompiled.ok === true && existsSync(scriptCompiled.path),
      scriptCompiled.path,
    );

    const guideResponse = await fetch(`${base}/api/script/guide`);
    const guideBody = await guideResponse.json();
    check(
      'HTTP Music Scripter guide works',
      guideResponse.ok && guideBody.ok === true && guideBody.patternMatrix?.length === 15,
      `${guideBody.recipes?.length ?? 0} recipes`,
    );

    const renderResponse = await fetch(`${base}/agent/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ song: composed.path, out: renders, name: 'server-render' }),
    });
    const rendered = await renderResponse.json();
    check('bridge render writes a WAV', renderResponse.ok && existsSync(rendered.wavPath), rendered.wavPath);
    check('bridge render is audible', rendered.analysis?.peak > 0.01, `peak ${rendered.analysis?.peak}`);

    const songsResponse = await (await fetch(`${base}/api/songs`)).json();
    check('library endpoint lists songs', songsResponse.songs?.length > 0, `${songsResponse.songs?.length}`);

    if (existsSync(join(root, 'dist', 'index.html'))) {
      const page = await fetch(`${base}/`);
      const html = await page.text();
      check('studio HTML is served', page.ok && html.includes('<div id="root">'));
    } else {
      process.stdout.write('  · dist/ missing — studio HTML check skipped (run npm run build)\n');
    }
  } finally {
    child.kill('SIGTERM');
    await delay(300);
  }
}

async function main() {
  process.stdout.write('PulseDeck — agent toolchain verification (v2.1)\n');

  if (!existsSync(cli)) {
    process.stdout.write('▶ building the toolchain first\n');
    execFileSync(node, [join(root, 'scripts', 'build-tool.mjs')], { cwd: root, stdio: 'inherit' });
  }

  rmSync(work, { recursive: true, force: true });
  mkdirSync(songs, { recursive: true });
  mkdirSync(renders, { recursive: true });

  cliSection();
  await mcpSection();
  await serverSection();

  process.stdout.write(
    `\n${passed} toolchain checks passed${failed > 0 ? `, ${failed} failed` : ''}\n`,
  );
  process.stdout.write(`VERSION 2.1 ${failed === 0 ? 'PASS' : 'FAIL'} ${passed}/${passed + failed}\n`);
  if (failed > 0) process.stdout.write(`  failed: ${failures.join('; ')}\n`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error) => {
  process.stdout.write(`\n✗ toolchain verification stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
