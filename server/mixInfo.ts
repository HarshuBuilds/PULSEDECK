/**
 * PulseDeck v3.18 — mix/effects capability description shared by the bridge
 * handbook, the MCP tool and the CLI. Pure data, no audio context, no I/O.
 */

import {
  FX_DEFAULTS,
  FX_PRESET_LIST,
  FX_UNIT_TYPES,
  channelStripOf,
  compressorOf,
  masterFxOf,
  NEUTRAL_COMPRESSOR,
  SPATIAL_PRESET_LIST,
  SPATIAL_PRESETS,
  spatialOf,
  type SpatialConfig,
  type UniversalProject,
} from '../src/types/universal';

export const MIX_STRIP_RANGES = {
  lowDb: { min: -18, max: 18, unit: 'dB' },
  midDb: { min: -18, max: 18, unit: 'dB' },
  highDb: { min: -18, max: 18, unit: 'dB' },
  hpfHz: { min: 0, max: 20000, unit: 'Hz', note: '0 bypasses' },
  lpfHz: { min: 0, max: 20000, unit: 'Hz', note: '0 bypasses' },
  delaySend: { min: 0, max: 1, unit: 'ratio' },
  drive: { min: 0, max: 1, unit: 'ratio' },
} as const;

export const MIX_COMPRESSOR_RANGES = {
  thresholdDb: { min: -60, max: 0, unit: 'dB', default: NEUTRAL_COMPRESSOR.thresholdDb },
  ratio: { min: 1, max: 20, unit: ':1', default: NEUTRAL_COMPRESSOR.ratio },
  attackMs: { min: 0.1, max: 200, unit: 'ms', default: NEUTRAL_COMPRESSOR.attackMs },
  releaseMs: { min: 5, max: 2000, unit: 'ms', default: NEUTRAL_COMPRESSOR.releaseMs },
  makeupDb: { min: -12, max: 24, unit: 'dB', default: NEUTRAL_COMPRESSOR.makeupDb },
} as const;

export const MIX_FX_RANGES: Record<string, Record<string, { min: number; max: number }>> = {
  chorus: { rateHz: { min: 0.05, max: 8 }, depth: { min: 0, max: 1 }, mix: { min: 0, max: 1 }, voices: { min: 2, max: 3 }, stereoPhase: { min: 0, max: 180 } },
  phaser: { rateHz: { min: 0.05, max: 8 }, depth: { min: 0, max: 1 }, feedback: { min: 0, max: 0.9 }, mix: { min: 0, max: 1 }, stages: { min: 2, max: 8 } },
  tremolo: { rateHz: { min: 0.1, max: 20 }, depth: { min: 0, max: 1 }, stereo: { min: 0, max: 1 }, mix: { min: 0, max: 1 } },
  lofi: { toneHz: { min: 200, max: 20000 }, drive: { min: 0, max: 1 }, crackle: { min: 0, max: 1 }, mix: { min: 0, max: 1 } },
};

export const MIX_SPATIAL_RANGES = {
  azimuthDeg: { min: -90, max: 90, unit: 'deg' },
  width: { min: 0, max: 2, unit: 'ratio' },
  depth: { min: 0, max: 1, unit: 'ratio' },
  crossfeed: { min: 0, max: 1, unit: 'ratio' },
  orbitRateHz: { min: 0, max: 2, unit: 'Hz' },
  bassMono: { min: 0, max: 400, unit: 'Hz' },
} as const;

export const MIX_SPATIAL_PRESETS = Object.keys(SPATIAL_PRESETS);

export const MIX_ACTIONS = [
  'set_channel_strip { trackId, strip: { lowDb?, midDb?, highDb?, hpfHz?, lpfHz?, delaySend?, drive?, compressor?: {...}|null } }',
  'set_fx { op: "preset"|"set"|"bypass"|"clear", preset?, units?, index?, bypass? }',
  'set_spatial { clear?|preset?|mode?, azimuthDeg?, width?, depth?, crossfeed?, orbitRateHz?, orbitPattern?, bassMono?, syncToStage? }',
];

export interface MixInfo {
  stripRanges: typeof MIX_STRIP_RANGES;
  stripFields: string[];
  compressorRanges: typeof MIX_COMPRESSOR_RANGES;
  fxTypes: readonly string[];
  fxRanges: typeof MIX_FX_RANGES;
  fxDefaults: typeof FX_DEFAULTS;
  fxPresets: Array<{ id: string; name: string; detail: string }>;
  actions: string[];
  masterFx: ReturnType<typeof masterFxOf>;
  spatial: SpatialConfig | null;
  spatialPresets: Array<{ id: string; name: string; detail: string }>;
  spatialRanges: typeof MIX_SPATIAL_RANGES;
  channels: Array<{
    id: string;
    name: string;
    role: string;
    strip: ReturnType<typeof channelStripOf>;
    compressor: ReturnType<typeof compressorOf>;
  }>;
}

/** Describe the mix model and the current rack for one project. */
export function mixInfoFor(project: UniversalProject): MixInfo {
  return {
    stripRanges: MIX_STRIP_RANGES,
    stripFields: ['lowDb', 'midDb', 'highDb', 'hpfHz', 'lpfHz', 'delaySend', 'drive', 'compressor'],
    compressorRanges: MIX_COMPRESSOR_RANGES,
    fxTypes: FX_UNIT_TYPES,
    fxRanges: MIX_FX_RANGES,
    fxDefaults: FX_DEFAULTS,
    fxPresets: FX_PRESET_LIST.map((preset) => ({
      id: preset.id,
      name: preset.name,
      detail: preset.detail,
    })),
    actions: MIX_ACTIONS,
    masterFx: masterFxOf(project),
    spatial: spatialOf(project),
    spatialPresets: SPATIAL_PRESET_LIST.map((preset) => ({
      id: preset.id,
      name: preset.name,
      detail: preset.detail,
    })),
    spatialRanges: MIX_SPATIAL_RANGES,
    channels: project.tracks.map((channel) => {
      const strip = channelStripOf(channel);
      return {
        id: channel.id,
        name: channel.name,
        role: channel.role,
        strip,
        compressor: compressorOf(strip),
      };
    }),
  };
}
