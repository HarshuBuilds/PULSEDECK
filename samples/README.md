# PulseDeck Sample Tracks

Five complete, deterministic multi-section tracks authored with PulseDeck's
SongScript compiler (`npm run deck -- script ... --auto-repair`) and exported
with `npm run deck -- render ... --midi`.

[`20-track-album/`](20-track-album/README.md) holds a larger sample pack: twenty
original sample tracks (one niche each, all 56 instruments, 15 patterns, 8 modes,
3 meters and 6 spaces covered in the pack) with SongScripts, compiled songs,
briefs, reports, measured gate results and committed renders (WAV, `_beats.json`
and `.mid`) under `samples/20-track-album/renders/`. Rebuild them with the builder
(`samples/20-track-album/build-album.mjs`).

> **Note:** These are committed sample tracks showcasing five contrasting genres,
> keys, meters, and instrument families—separate from the minimal starters in
> [`examples/`](../examples) and the 13 built-in recipes in
> [`templates/genres/`](../templates/genres).

## Layout

- `samples/scripts/` — source SongScript JSON files (`01-*` through `05-*`)
- `samples/songs/` — compiled schema-2 PulseDeck project envelopes
- `samples/renders/` — rendered 44.1 kHz 16-bit stereo `.wav` audio, 60 fps
  `_beats.json` sync data, and `.mid` MIDI exports

## Track Catalog

| # | Title | Genre | Key | Meter | BPM | Bars (Sections) | Instruments |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **MIDNIGHT VELVET** | Jazz (`jazz`) | `A_dorian` | `4/4` | 124 | 40 (6) | `upright_bass`, `rhodes`, `jazz_kit`, `tenor_sax`, `trumpet`, `vibraphone` |
| 2 | **OBSIDIAN WALTZ** | Orchestral (`orchestral`) | `D_harmonic_minor` | `3/4` | 78 | 36 (5) | `concert_harp`, `slow_strings`, `string_ensemble`, `cello`, `double_bass`, `french_horn`, `choir_aah`, `timpani`, `violin` |
| 3 | **NEON DRIFT** | Phonk / Electronic DSP (`phonk`) | `D_phrygian` | `4/4` | 142 | 40 (6) | `titan_808`, `acid_303`, `atmos_pad`, `tr808_cowbell`, `fm_pluck`, `supersaw`, `trap_drums` |
| 4 | **IRON HORIZON** | Arena / Progressive Rock (`rock`) | `E_minor` | `6/8` | 128 | 44 (6) | `distortion_guitar`, `overdrive_guitar`, `pick_bass`, `rock_organ`, `mellotron_choir`, `rock_kit` |
| 5 | **SAFFRON MIRAGE** | World / Indo-Global Fusion (`world`) | `C_bhairav` | `4/4` | 106 | 40 (6) | `atmos_pad`, `cello`, `double_bass`, `world_percussion`, `marimba`, `koto`, `shamisen`, `sitar`, `pan_flute` |

## Inspect, Audit, and Re-Render

```bash
# Inspect sections, casts, channels, and note density
npm run deck -- inspect samples/songs/01-midnight-velvet-jazz.json

# Run quality gates + section/pan/register clash + temp audio peak/RMS audit
npm run deck -- audit samples/songs/01-midnight-velvet-jazz.json --audio

# Recompile a sample SongScript from scratch (deterministic via seed)
npm run deck -- script samples/scripts/04-iron-horizon-rock.json --out .pulsedeck/songs/iron-horizon.json --auto-repair

# Re-render WAV + beats.json + MIDI to a target directory
npm run deck -- render samples/songs/05-saffron-mirage-world.json --out .pulsedeck/renders --midi
```
