/**
 * PulseDeck — MCP stdio server (v2.1).
 *
 * Any harness that speaks the Model Context Protocol (Claude Code, Cursor,
 * Codex, and anything else with MCP support) gets PulseDeck as a tool: compose a
 * song from a brief, inspect it, edit it, render audio. The protocol is
 * newline-delimited JSON-RPC 2.0 over stdin/stdout; nothing except protocol
 * frames is written to stdout.
 *
 *   node dist-tool/server/mcp.js
 *
 * Harness config (see .mcp.json.example):
 *   { "mcpServers": { "pulsedeck": { "command": "npm", "args": ["run", "-s", "mcp"] } } }
 */

import process from 'node:process';
import { createInterface } from 'node:readline';
import {
  auditTool,
  mixDoctorTool,
  compileScriptTool,
  composeTool,
  editTool,
  inspectTool,
  improveTool,
  instrumentsTool,
  listTool,
  loadTool,
  measureTool,
  pushProjectToBridge,
  renderTool,
  scriptGuideTool,
  stylesTool,
  templatesTool,
  validateScriptTool,
  mixTool,
  liveActionTool,
  previewTool,
  liveMeasureTool,
  revertTool,
} from './tools';
import { genreTemplate } from '../src/music/recipes';
import { loadSongFile } from './songFiles';
import type { UniversalProject } from '../src/types/universal';

/**
 * Send a project to the open browser studio. A headless run has no studio, so
 * the push is best-effort and always says whether it landed.
 */
export async function pushProject(project: UniversalProject): Promise<Record<string, unknown>> {
  return pushProjectToBridge(project);
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const BRIEF_PROPERTIES = {
  reference: {
    type: 'string',
    description: 'Optional path to a user-owned MIDI file used as a local reference guide for the melody.',
  },
  referenceAudio: {
    type: 'string',
    description:
      'Optional path to a user-owned WAV file transcribed locally into a melody guide (approximate monophonic pitch tracking).',
  },
  title: { type: 'string', description: 'Song title.' },
  style: {
    type: 'string',
    description:
      'Ensemble id or plain language: jazz, orchestral, classical, opera, ballad, lofi, phonk, trap, rock, world, indian.',
  },
  mood: { type: 'string', enum: ['dark', 'warm', 'bright', 'energetic', 'calm'] },
  persona: {
    type: 'string',
    enum: ['phonk', 'lofi', 'synthwave', 'jazz', 'orchestral', 'world'],
    description: 'Studio persona aesthetic and sound character.',
  },
  bpm: { type: 'number', minimum: 60, maximum: 200 },
  timeSignature: { type: 'string', enum: ['4/4', '3/4', '6/8'] },
  key: { type: 'string', description: 'Any of the 96 root_mode keys (12 roots × 8 modes) or an alias like "A minor".' },
  bars: { type: 'number', minimum: 1, maximum: 256 },
  structure: {
    type: 'array',
    items: { type: 'string' },
    description: 'Section names, e.g. ["intro","theme","solo","theme","outro"].',
  },
  instruments: { type: 'array', items: { type: 'string' }, description: 'Extra catalog instrument ids.' },
  lead: {
    oneOf: [
      { type: 'boolean' },
      {
        type: 'object',
        properties: {
          instrumentId: { type: 'string' },
          density: { type: 'number', minimum: 0.1, maximum: 1 },
        },
      },
    ],
    description: 'Add a generated lead line; false disables it.',
  },
  seed: { type: 'number', description: 'Same seed + brief = identical song.' },
};

const SONG_ARG = {
  song: { type: 'string', description: 'Song file path (or library title).' },
};

export const TOOLS: ToolDefinition[] = [
  {
    name: 'pulsedeck_styles',
    description: 'List compose styles, scales, moods, meters and the song-brief schema.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'pulsedeck_instruments',
    description: 'Search the 56-instrument catalog by text, category or genre.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        category: { type: 'string' },
        genre: { type: 'string' },
        limit: { type: 'number', minimum: 1, maximum: 200 },
      },
    },
  },
  {
    name: 'pulsedeck_compose',
    description:
      'Compose a complete song from a brief (style, mood, key, tempo, meter, bars, structure, lead) and save it as JSON. Set render=true to also produce a WAV.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BRIEF_PROPERTIES,
        out: { type: 'string', description: 'Target .json path (default .pulsedeck/songs/<title>.json).' },
        render: { type: 'boolean', description: 'Render the WAV immediately.' },
        autoRepair: { type: 'boolean', description: 'Run deterministic repair passes before saving.' },
        live: { type: 'boolean', description: 'Push the composed song into the open studio.' },
      },
    },
  },
  {
    name: 'pulsedeck_inspect',
    description: 'Read a song file and report tempo, key, sections, channels and note counts.',
    inputSchema: { type: 'object', properties: SONG_ARG, required: ['song'] },
  },
  {
    name: 'pulsedeck_edit',
    description:
      'Edit a saved song: set_bpm, set_meter, set_key, set_title, set_space, add_instrument, swap_instrument, mute_track, remove_track, add_section, set_section_bars, transpose_section, set_section_energy, regenerate_part, humanize_track, set_track_mix, edit_notes, thin_notes.',
    inputSchema: {
      type: 'object',
      properties: {
        song: { type: 'string' },
        operations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              op: {
                type: 'string',
                enum: [
                  'set_bpm',
                  'set_meter',
                  'set_key',
                  'set_title',
                  'set_space',
                  'add_instrument',
                  'swap_instrument',
                  'mute_track',
                  'remove_track',
                  'add_section',
                  'set_section_bars',
                  'transpose_section',
                  'set_section_energy',
                  'regenerate_part',
                  'humanize_track',
                  'set_track_mix',
                  'edit_notes',
                  'thin_notes',
                ],
              },
              bpm: { type: 'number' },
              timeSignature: { type: 'string' },
              meter: { type: 'string' },
              key: { type: 'string' },
              scale: { type: 'string' },
              title: { type: 'string' },
              space: { type: 'string' },
              instrumentId: { type: 'string' },
              trackId: { type: 'string' },
              name: { type: 'string' },
              bars: { type: 'number' },
              sectionId: { type: 'string' },
              mute: { type: 'boolean' },
              semitones: { type: 'number', description: 'Semitone delta (-24..24) for transpose_section.' },
              delta: { type: 'number', description: 'Alias for semitones in transpose_section.' },
              energy: { type: 'number', minimum: 0, maximum: 1, description: 'Target energy (0..1) for set_section_energy.' },
              seed: { type: 'number', description: 'Seed for regenerate_part, humanize_track, or thin_notes.' },
              amount: { type: 'number', minimum: 0, maximum: 1, description: 'Humanize amount (0..1) for humanize_track.' },
              volume: { type: 'number', minimum: 0, maximum: 1.5, description: 'Channel fader gain for set_track_mix.' },
              pan: { type: 'number', minimum: -1, maximum: 1, description: 'Stereo pan (-1..1) for set_track_mix.' },
              reverbSend: { type: 'number', minimum: 0, maximum: 1, description: 'Reverb send (0..1) for set_track_mix.' },
              sidechainAmount: { type: 'number', minimum: 0, maximum: 1, description: 'Sidechain duck depth (0..1) for set_track_mix.' },
              eqLowDb: { type: 'number', minimum: -18, maximum: 18, description: 'Low shelf EQ (-18..18 dB) for set_track_mix.' },
              eqMidDb: { type: 'number', minimum: -18, maximum: 18, description: 'Mid peak EQ (-18..18 dB) for set_track_mix.' },
              eqHighDb: { type: 'number', minimum: -18, maximum: 18, description: 'High shelf EQ (-18..18 dB) for set_track_mix.' },
              hpfHz: { type: 'number', minimum: 0, maximum: 1200, description: 'High-pass filter cutoff (Hz) for set_track_mix.' },
              lpfHz: { type: 'number', minimum: 0, maximum: 20000, description: 'Low-pass filter cutoff (Hz) for set_track_mix.' },
              delaySend: { type: 'number', minimum: 0, maximum: 1, description: 'Delay bus send (0..1) for set_track_mix.' },
              drive: { type: 'number', minimum: 0, maximum: 1, description: 'Channel saturation drive (0..1) for set_track_mix.' },
              mode: { type: 'string', enum: ['add', 'remove', 'shift'], description: 'Edit mode for edit_notes.' },
              bar: { type: 'number', minimum: 0, description: 'Zero-based bar index for edit_notes.' },
              step: { type: 'number', minimum: 0, description: 'Step index within bar for edit_notes.' },
              pitch: { type: 'number', minimum: 0, maximum: 127, description: 'MIDI pitch for edit_notes.' },
              deltaSteps: { type: 'number', description: 'Step shift amount for edit_notes mode=shift.' },
              keepRatio: { type: 'number', minimum: 0, maximum: 1, description: 'Fraction of notes to keep (0..1) for thin_notes.' },
            },
            required: ['op'],
          },
        },
      },
      required: ['song', 'operations'],
    },
  },
  {
    name: 'pulsedeck_render',
    description:
      'Render a saved song to a real WAV (44.1 kHz stereo) plus a 60 fps beats.json. Returns absolute paths, duration, peak, RMS and a checksum.',
    inputSchema: {
      type: 'object',
      properties: {
        ...SONG_ARG,
        out: { type: 'string', description: 'Output directory.' },
        name: { type: 'string', description: 'Base file name.' },
        seed: { type: 'number', description: 'Deterministic noise seed.' },
        beats: { type: 'boolean', description: 'Write beats.json (default true).' },
        midi: { type: 'boolean', description: 'Also write a Format-1 Standard MIDI (.mid) file.' },
        tailSec: { type: 'number', minimum: 0, maximum: 10, description: 'Extra release tail in seconds.' },
      },
      required: ['song'],
    },
  },
  {
    name: 'pulsedeck_script_guide',
    description:
      'Read the Music Scripter guide: when to use a brief versus a SongScript, the eight-step workflow, pattern matrix, complete lo-fi and cinematic recipes, arrangement and mix recipes, guardrails and troubleshooting. Call this before writing a SongScript.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'pulsedeck_templates',
    description:
      'List the 13 complete genre templates (jazz, orchestral, opera, acoustic, lo-fi, phonk, trap, rock, metal, pop, house, blues, world) with their signature, section plan, per-section rationale and full SongScript. Pass id to read one template.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Template id, e.g. jazz_smoke.' } },
    },
  },
  {
    name: 'pulsedeck_validate_script',
    description:
      'Validate a SongScript (form, harmony, parts, patterns) and return the normalized script plus warnings. Always run this before compiling.',
    inputSchema: {
      type: 'object',
      properties: { script: { type: 'object', description: 'SongScript object.' } },
      required: ['script'],
    },
  },
  {
    name: 'pulsedeck_compile_script',
    description:
      'Compile a SongScript into one through-composed song (chords → bass/comping/lead, section casts, energy, fills), save it as JSON, and optionally render a WAV. Run pulsedeck_validate_script first.',
    inputSchema: {
      type: 'object',
      properties: {
        script: { type: 'object', description: 'SongScript object.' },
        out: { type: 'string', description: 'Target .json path.' },
        render: { type: 'boolean', description: 'Render the WAV immediately.' },
        autoRepair: { type: 'boolean', description: 'Run deterministic repair passes before saving.' },
        live: { type: 'boolean', description: 'Push the compiled song into the open studio.' },
      },
      required: ['script'],
    },
  },
  {
    name: 'pulsedeck_audit',
    description:
      'Audit a saved song against the quality gates: notes, melody coverage, section energy, silent bars, out-of-range notes, 6-band spectral masking, actionable recommendations, and optional render peak/RMS/clipping (audio=true).',
    inputSchema: {
      type: 'object',
      properties: {
        ...SONG_ARG,
        audio: { type: 'boolean', description: 'Render the WAV and report peak/RMS/clipping.' },
      },
      required: ['song'],
    },
  },
  {
    name: 'pulsedeck_mix_doctor',
    description:
      'Run the Mix Doctor fault scan on a rendered bounce: hum, mud, harshness, sibilance and thin-body pins for the master and (with channelId or fix) per channel, each with its EQ fix patch and patch prompt. Set fix=true to apply the patches to the saved song and re-render.',
    inputSchema: {
      type: 'object',
      properties: {
        ...SONG_ARG,
        channelId: { type: 'string', description: 'Scan only this channel stem.' },
        fix: { type: 'boolean', description: 'Apply each pin fix to its channel strip and save.' },
        seed: { type: 'number', description: 'Deterministic render seed.' },
      },
      required: ['song'],
    },
  },
  {
    name: 'pulsedeck_measure',
    description:
      'Measure a saved song (or posted project) offline, or the open studio snapshot with live=true: integrated/short-term LUFS, sample peak, RMS, headroom, crest factor, clipping samples, stereo correlation/width, Mix Doctor pins, optional loudness-matched trim for a proposed strip fix (channelId) and optional audio-level ears (audio=true: note audibility, hook presence, masking pairs, silent bars, repeat similarity). Returns the measured snapshotHash.',
    inputSchema: {
      type: 'object',
      properties: {
        song: { type: 'string', description: 'Song file path (or library title).' },
        project: { type: 'object', description: 'A schema-2 project snapshot instead of a file.' },
        seed: { type: 'number', description: 'Deterministic render seed.' },
        normalizeLufs: { type: 'number', description: 'Also normalise to this LUFS target and report pre/post.' },
        channelId: { type: 'string', description: 'Propose the Mix Doctor strip fix for this channel and report its level-matched trim.' },
        audio: { type: 'boolean', description: 'Run the audio-level ears (stems, note audibility, masking, silent bars).' },
        live: { type: 'boolean', description: "Measure the open studio's latest synced snapshot instead of a saved song." },
        projectRevision: { type: 'number', description: 'Live only: fail if the synced revision moved.' },
        snapshotHash: { type: 'string', description: 'Live only: fail if the snapshot hash moved.' },
      },
    },
  },
  {
    name: 'pulsedeck_mix',
    description:
      'Read the mix/effects model (strip and compressor ranges, FX unit types, defaults, presets, actions) and the current master FX rack and channel strips of a saved song or project snapshot. Optional op=set_strip, set_fx, set_spatial or intent validates and applies one mix edit through the same normalized action pipeline as the studio.',
    inputSchema: {
      type: 'object',
      properties: {
        song: { type: 'string', description: 'Song file path (or library title).' },
        project: { type: 'object', description: 'A schema-2 project snapshot instead of a file.' },
        op: { type: 'string', enum: ['info', 'set_strip', 'set_fx', 'set_spatial', 'intent'], description: 'Operation; default info.' },
        trackId: { type: 'string', description: 'Channel id for set_strip.' },
        strip: { type: 'object', description: 'Strip/compressor patch for set_strip.' },
        fx: { type: 'object', description: 'set_fx fields: { op, preset?, units?, index?, bypass? }.' },
        spatial: { type: 'object', description: 'set_spatial fields: { preset?, clear?, mode?, azimuthDeg?, ... }.' },
        text: { type: 'string', description: 'Natural-language FX/spatial request for op=intent, e.g. "add a stereo chorus".' },
      },
    },
  },
  {
    name: 'pulsedeck_action',
    description:
      'Apply validated AgentActions to the open PulseDeck studio (the same normalizeAction pipeline as POST /agent/action). Accepts one action object or an actions array. Returns a clear error when no studio is open.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'object', description: 'One AgentAction, e.g. { type: "set_stage", bpm: 138 }.' },
        actions: { type: 'array', items: { type: 'object' }, description: 'Batch of up to 32 AgentActions.' },
      },
    },
  },
  {
    name: 'pulsedeck_preview',
    description:
      'Preview AgentActions on a cloned session without mutating or broadcasting the open studio. Returns a compact diff (tracks/strip/FX/spatial/notation/variation fields touched) and, with measure=true, before/after loudness, pins and matched trim from a deterministic offline render.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'object', description: 'One AgentAction to preview.' },
        actions: { type: 'array', items: { type: 'object' }, description: 'Batch of AgentActions to preview.' },
        measure: { type: 'boolean', description: 'Measure before/after loudness and Mix Doctor pins.' },
        seed: { type: 'number', description: 'Deterministic render seed.' },
        normalizeLufs: { type: 'number', description: 'Optional LUFS target for measured renders.' },
        audio: { type: 'boolean', description: 'Include audio-level ears in the preview measure.' },
        channelId: { type: 'string', description: 'Measure one channel stem.' },
      },
    },
  },
  {
    name: 'pulsedeck_revert',
    description:
      'Restore the open studio to a snapshot seq from the bounded ring (last 20 states), broadcast through SSE. Revert is subject to the current locks and never restores locks, tokens or DNA.',
    inputSchema: {
      type: 'object',
      properties: {
        toSeq: { type: 'number', description: 'Snapshot seq from GET /agent snapshots list.' },
      },
      required: ['toSeq'],
    },
  },
  {
    name: 'pulsedeck_improve',
    description:
      'Audit, deterministically repair and save a song in one call. Returns the repairs applied, before/after audits and remaining recommendations. Set live=true to push the improved song into the open studio.',
    inputSchema: {
      type: 'object',
      properties: {
        ...SONG_ARG,
        style: { type: 'string', description: 'Style id used by the refinement pass.' },
        seed: { type: 'number', description: 'Deterministic repair seed.' },
        live: { type: 'boolean', description: 'Push the improved song into the open studio.' },
      },
      required: ['song'],
    },
  },
  {
    name: 'pulsedeck_push_to_studio',
    description:
      'Load a saved song into the open PulseDeck browser studio (live 3D stage and playback). Best-effort: a headless run reports that no studio is listening.',
    inputSchema: { type: 'object', properties: SONG_ARG, required: ['song'] },
  },
  {
    name: 'pulsedeck_list_songs',
    description: 'List songs in the local library (.pulsedeck/songs).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'pulsedeck_load_song',
    description: 'Load a song by path and return its full structured summary.',
    inputSchema: { type: 'object', properties: SONG_ARG, required: ['song'] },
  },
];

async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case 'pulsedeck_styles':
      return stylesTool();
    case 'pulsedeck_instruments':
      return instrumentsTool(args);
    case 'pulsedeck_compose': {
      const result = await composeTool(args);
      if (args.live === true && typeof result.path === 'string') {
        const loaded = await loadSongFile(result.path);
        result.live = await pushProject(loaded.project);
      }
      return result;
    }
    case 'pulsedeck_audit':
      return auditTool(args);
    case 'pulsedeck_mix_doctor':
      return mixDoctorTool(args);
    case 'pulsedeck_measure':
      if (args.live === true || (!args.song && !args.project)) {
        return liveMeasureTool(args);
      }
      return measureTool(args);
    case 'pulsedeck_action':
      return liveActionTool(args);
    case 'pulsedeck_preview':
      return previewTool(args);
    case 'pulsedeck_revert':
      return revertTool(args);
    case 'pulsedeck_mix':
      return mixTool(args);
    case 'pulsedeck_improve': {
      const result = await improveTool(args);
      if (args.live === true && typeof result.path === 'string') {
        const loaded = await loadSongFile(result.path);
        result.live = await pushProject(loaded.project);
      }
      return result;
    }
    case 'pulsedeck_push_to_studio': {
      const target = typeof args.song === 'string' ? args.song : '';
      if (!target) throw new Error('pulsedeck_push_to_studio needs a song path.');
      const loaded = await loadSongFile(target);
      return { ok: true, song: loaded.path, pushed: await pushProject(loaded.project) };
    }
    case 'pulsedeck_script_guide':
      return scriptGuideTool();
    case 'pulsedeck_validate_script':
      return validateScriptTool(args);
    case 'pulsedeck_compile_script': {
      const result = await compileScriptTool(args);
      if (args.live === true && typeof result.path === 'string') {
        const loaded = await loadSongFile(result.path);
        result.live = await pushProject(loaded.project);
      }
      return result;
    }
    case 'pulsedeck_templates':
      return templatesTool(args);
    case 'pulsedeck_inspect':
      return inspectTool(args);
    case 'pulsedeck_edit':
      return editTool(args);
    case 'pulsedeck_render':
      return renderTool(args);
    case 'pulsedeck_list_songs':
      return listTool();
    case 'pulsedeck_load_song':
      return loadTool(args);
    default:
      throw new Error(`Unknown tool "${name}".`);
  }
}

function send(message: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function reply(id: JsonRpcRequest['id'], result: unknown): void {
  if (id === undefined || id === null) return;
  send({ jsonrpc: '2.0', id, result });
}

function fail(id: JsonRpcRequest['id'], code: number, message: string): void {
  if (id === undefined || id === null) return;
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handle(request: JsonRpcRequest): Promise<void> {
  const method = request.method ?? '';

  switch (method) {
    case 'initialize': {
      const requested = request.params?.protocolVersion;
      reply(request.id, {
        protocolVersion: typeof requested === 'string' ? requested : '2025-06-18',
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
        serverInfo: { name: 'pulsedeck', version: '2.1.0' },
        instructions:
          'PulseDeck composes and renders music locally. Fast path: pulsedeck_styles → pulsedeck_compose (style, mood, key, bpm, bars) → pulsedeck_inspect → pulsedeck_render. Precise path: pulsedeck_script_guide → write a SongScript (form + harmony + parts + patterns) → pulsedeck_validate_script → pulsedeck_compile_script → pulsedeck_render. Use the returned absolute WAV path. Prefer compose/scripts over inventing note arrays; use pulsedeck_edit for small changes. Live closed loop: pulsedeck_measure (live) → pulsedeck_preview (measure=true) → pulsedeck_action → pulsedeck_measure (live) → pulsedeck_revert if worse; revert respects current locks.',
      });
      break;
    }

    case 'notifications/initialized':
    case 'notifications/cancelled':
      break;

    case 'ping':
      reply(request.id, {});
      break;

    case 'tools/list':
      reply(request.id, { tools: TOOLS });
      break;

    case 'resources/list':
      reply(request.id, {
        resources: [
          {
            uri: 'pulsedeck://guide',
            name: 'PulseDeck music guide',
            description: 'Authoring guide: workflow, patterns, recipes, guardrails.',
            mimeType: 'application/json',
          },
          {
            uri: 'pulsedeck://templates',
            name: 'PulseDeck genre templates',
            description: '13 complete genre SongScripts with per-section rationale.',
            mimeType: 'application/json',
          },
        ],
      });
      break;

    case 'resources/read': {
      const uri = String(request.params?.uri ?? '');
      const templatePrefix = 'pulsedeck://templates/';
      if (uri === 'pulsedeck://guide') {
        reply(request.id, {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(scriptGuideTool(), null, 2) }],
        });
      } else if (uri === 'pulsedeck://templates') {
        reply(request.id, {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(templatesTool(), null, 2) }],
        });
      } else if (uri.startsWith(templatePrefix) && genreTemplate(uri.slice(templatePrefix.length))) {
        const template = genreTemplate(uri.slice(templatePrefix.length))!;
        reply(request.id, {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify({ id: template.id, name: template.name, why: template.script.form.map((section) => section.why), script: template.script }, null, 2),
            },
          ],
        });
      } else {
        fail(request.id, -32602, `Unknown resource: ${uri}`);
      }
      break;
    }

    case 'tools/call': {
      const name = String(request.params?.name ?? '');
      const args =
        typeof request.params?.arguments === 'object' && request.params.arguments !== null
          ? (request.params.arguments as Record<string, unknown>)
          : {};
      try {
        const result = await callTool(name, args);
        reply(request.id, {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          isError: false,
        });
      } catch (error) {
        reply(request.id, {
          content: [
            {
              type: 'text',
              text: `PulseDeck error: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        });
      }
      break;
    }

    default:
      fail(request.id, -32601, `Method not found: ${method}`);
  }
}

const isMcpEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === 'string' &&
  /[\\/]mcp\.(?:js|ts|mjs|cjs)$/.test(process.argv[1]);

if (isMcpEntry) {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let request: JsonRpcRequest;
    try {
      request = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      process.stderr.write('PulseDeck MCP: received a non-JSON line.\n');
      return;
    }

    void handle(request).catch((error: unknown) => {
      fail(request.id, -32603, error instanceof Error ? error.message : 'Internal error');
    });
  });

  rl.on('close', () => {
    process.exitCode = 0;
  });
}
