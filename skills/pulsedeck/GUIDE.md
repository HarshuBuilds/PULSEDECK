# PulseDeck — full guide

PulseDeck is a local-first Web Audio studio that agents can drive as a tool.
This guide is the long-form manual: the data model, the song format, the genre
templates, theory, grooves, mixing, every surface and the honest limits.

Contents
1. Mental model
2. Two paths: brief and script
3. SongScript reference
4. Genre templates
5. Theory and keys
6. Grooves and humanisation
7. Mix and master
8. CLI
9. MCP
10. HTTP and actions
11. Files, seeds and determinism
12. Verification
13. Troubleshooting
14. Honest limitations

## 1. Mental model

- **Project** — one song: musical settings, arrangement sections, dynamic tracks
  and metadata. Schema 2 is the canonical document; 1.0 four-lane decks migrate
  losslessly.
- **Ticks** — tempo-independent time. 960 ticks per quarter note; a 4/4 bar is
  3840 ticks, 3/4 and 6/8 are 2880 (3 quarter-beats; in `6/8` that equals two
  dotted-quarter pulses at beat `0` and `1.5`, so ~44 bars at 128 BPM reaches
  >60 s).
- **Channel** — a track with a role, instrument, mix and polyphonic note events.
  Notes carry an array of pitches, one velocity per pitch and a duration.
- **Section** — a named block with bars, a cast (`activeTrackIds`), filter and
  drive targets. Casts are the arrangement.
- **Acoustics** — one of `dry`, `studio`, `room`, `hall`, `plate`, `cathedral`.
- **Legacy lanes** — the original drums / bass808 / hook / pad projection. It is
  derived, never edited by the new engine, so 1.0 screens keep working.

## 2. Two paths

| Path | Use when | Entry point |
|---|---|---|
| Brief | "some jazz", "a calm loop", vague request | `pulsedeck_compose` / `deck compose` |
| Script | named form, chords, tempo, key or instruments | `pulsedeck_compile_script` / `deck compile` |

Both produce a schema-2 project and render through the same offline renderer.
The brief path picks a curated ensemble; the script path derives every part from
the chord grid.

## 3. SongScript reference

```jsonc
{
  "title": "NIGHT DRIVE",
  "style": "lofi",
  "bpm": 82,
  "meter": "4/4",
  "key": "F_minor",
  "seed": 831,
  "notes": "intent, kept for humans",
  "harmony": { "progression": [1, 4, 0, 5], "chordsPerBar": 2, "seventh": true },
  "form": [
    { "name": "INTRO", "bars": 4, "energy": 0.4, "parts": ["keys", "bass"], "why": "set the room" }
  ],
  "parts": [
    { "id": "keys", "role": "keys", "instrumentId": "rhodes", "pattern": "comp", "density": 0.6 }
  ],
  "mix": { "space": "room", "filterHz": 8200, "drive": 0.3, "sidechain": 0.12, "swing": 0.24 },
  "humanize": 0.55
}
```

| Field | Rule |
|---|---|
| `title` | required string |
| `style` | optional ensemble alias (jazz, orchestral, opera, ballad, lofi, phonk, rock, world); preserved on `metadata.style` alongside the 6 UI `persona` skins |
| `bpm` | 60–200, default 110 |
| `meter` | `4/4`, `3/4`, `6/8` (`6/8` = 2880 ticks, 2 dotted-quarter pulses/bar) |
| `key` | any of the 96 keys (12 roots × 8 modes), or a spoken alias (see §5) |
| `seed` | optional; the same script and seed give the same project |
| `harmony.progression` | diatonic degrees, 0 = tonic |
| `harmony.chordsPerBar` | 1, 2 or 4 |
| `harmony.seventh` | add the diatonic seventh |
| `harmony.slashBassDegree` | hold this scale degree in the bass under every chord |
| `harmony.borrowed` / `borrowedDegrees` | voice II (or listed degrees) as a borrowed major chord |
| `form` | 1–16 sections, each 1–64 bars, total ≤ 256; aim for 4–6 sections with energy Δ ≥ 0.2 |
| `form[].parts` | cast of part ids (normalized like `parts[].id`); omitted = everyone |
| `form[].progression` | optional per-section chord-degree override |
| `form[].why` | optional rationale string, preserved for agents |
| `parts[].role` | one of the 13 track roles |
| `parts[].instrumentId` | a real catalog id (49 sampled + 7 procedural DSP) |
| `parts[].pattern` | see the pattern table (`timpani` plays pitched root/fifth kettle drums) |
| `parts[].octave` | −2…2 (`upright_bass` −2/−1, `tenor_sax` −1/0, high leads +1) |
| `parts[].density` | 0.1–1 |
| `parts[].volume` / `pan` / `reverbSend` | 0–1 / −1…1 / 0–1 per-channel mix (`pan` spread reduces `clash`) |
| `mix.space` | an acoustic space id |
| `mix.filterHz` | 60–18 000 |
| `mix.drive`, `mix.sidechain`, `mix.swing` | 0–1 |
| `humanize` | 0–1, default 0.35 |

Patterns: `kick_snare`, `four_on_floor`, `breakbeat`, `shuffle`, `root`,
`eighths`, `walking`, `comp`, `pad`, `sustain`, `arp`, `power`, `strum`, `lead`,
`counter`. `density` thins the non-essential steps of `arp` and `eighths`
(the first arp step and strong eighth beats stay). Set `role: "melody"` on the
lead or counter part when melody coverage must pass.

Roles: `drums`, `bass`, `keys`, `melody`, `strings`, `brass`, `choir`, `pads`,
`guitars`, `world`, `percussion`, `woodwinds`, `synth`.

## 4. Genre templates

`templates/genres/` holds 13 committed SongScripts, each with a `why` on every
section:

| id | family | signature |
|---|---|---|
| jazz_smoke | jazz | swing ride, walking bass, ii–V–I, tenor solo |
| cinematic_rise | orchestral | 3/4, ostinato build, brass, timpani |
| opera_finale | opera | 6/8, choir + organ, harmonic minor |
| acoustic_dusk | acoustic | fingerpicked guitar, piano, cello |
| lofi_rain | lo-fi | brushed kit, sevenths, room |
| phonk_drift | phonk | cowbell hook, 808 glides, phrygian |
| trap_night | trap | hat rolls, sparse 808, dark pad |
| rock_anthem | rock | power chords, driving kit, chorus lift |
| metal_forge | metal | double kick, low riff |
| pop_sunrise | pop | I–V–vi–IV, four-on-the-floor, hook |
| house_afterhours | house | four-on-the-floor, offbeat bass, stabs |
| blues_midnight | blues | 12-bar, shuffle, dominant sevenths |
| world_monsoon | world | bhairav, tabla, sitar/koto |

`npm run templates:build` regenerates the JSON from the recipe module;
`npm run templates:audit` compiles all 13 and enforces 60–120 s, 200–600 pitched
notes, melody coverage ≥ 70 %, energy contrast ≥ 0.2, no silent bars and range
safety. Add `--render` to also render WAVs into `artifacts/templates/` and check
peak/RMS.

## 5. Theory and keys

- 12 roots × 8 modes = 96 keys: `C…B` × major, minor, dorian, phrygian,
  mixolydian, harmonic minor, minor pentatonic, bhairav.
- Ids are `root_mode` (`F#_dorian`). The four 1.0 ids (`D_phrygian`, `F_minor`,
  `A_dorian`, `C_minor_pentatonic`) are unchanged.
- Spoken aliases resolve: `A minor`, `F# dorian`, `Bb major`, `harmonic minor`,
  bare roots (`E` → E minor) and bare modes (`dorian` → A Dorian).
- Degrees are scale steps, not semitones.
- Chord qualities come from the scale: diatonic triads, optional sevenths.
- Voicing: bass root, comping mid-register chords, pads root+fifth, arp uses
  chord tones plus the octave.

## 6. Grooves and humanisation

Grooves pair a drum pattern with a bass pattern and a swing amount. In `6/8`,
drum patterns (`kick_snare`, `four_on_floor`, `breakbeat`, `shuffle`) map onto
the two dotted-quarter pulses (snare on beat `1.5`, 6 eighth-note hats), while
`power`/`comp` (`chordsPerBar: 1`) hit `[0, 1.5]` and `strum` hits `[0.5, 2]`.
Orchestral `timpani` (`noteRange: [36, 57]`) ignores GM kit notes and plays
pitched chord roots and fifths (with high-energy cadence/roll accents).

| id | drums | bass | swing |
|---|---|---|---|
| swing_ride | shuffle | walking | 0.28 |
| four_floor | four_on_floor | eighths | 0 |
| backbeat | kick_snare | eighths | 0 |
| boom_bap | kick_snare | walking | 0.20 |
| trap_rolls | breakbeat | root | 0 |
| double_kick | breakbeat | eighths | 0 |
| brushed_shuffle | shuffle | walking | 0.24 |
| tabla_pulse | four_on_floor | root | 0 |

Humanisation is seeded: per-note tick and velocity drift, bounded so a downbeat
can never drift back past its own bar line. Genre defaults range from 0.2 (house)
to 0.6 (ballad, blues).

## 7. Mix and master

- Space: dry, studio, room, hall, plate, cathedral.
- Filter: master low-pass, 60–18 000 Hz; sections move it with energy.
- Drive: tape soft clip; 0.1–0.2 orchestral, 0.3–0.4 pop/jazz, 0.5+ rock/phonk.
- Sidechain: kick duck; high for house and phonk, near zero for orchestral.
- Swing: 0 for straight styles, 0.18–0.3 for jazz/lo-fi/blues.
- Master chain: tape soft clip → DJ filter → limiter; peak-normalised only above
  0.95.

## 8. CLI

```
npm run deck -- compose --style jazz --mood warm --bars 24 --key F --lead tenor_sax --auto-repair
npm run deck -- render song.json --out renders --midi
npm run deck -- inspect song.json
npm run deck -- audit song.json --audio
npm run deck -- improve song.json --style jazz
npm run deck -- templates [id]
npm run deck -- validate-script script.json
npm run deck -- script script.json --out song.json --auto-repair --render
npm run deck -- compile script.json          # alias of script
npm run deck -- edit song.json --ops '[{"op":"set_bpm","bpm":96}]'
npm run deck -- list | styles | instruments | guide
```

Add `--json` for machine-readable output. `deck.mjs` and `mcp.mjs` check source
timestamps against `dist-tool/` and rebuild automatically (serialized via a
lock in `.tmp/build-tool.lock` with build logs redirected to stderr).

## 9. MCP

Tools: `pulsedeck_styles`, `pulsedeck_instruments`, `pulsedeck_compose`,
`pulsedeck_templates`, `pulsedeck_script_guide`, `pulsedeck_validate_script`,
`pulsedeck_compile_script`, `pulsedeck_inspect`, `pulsedeck_edit`,
`pulsedeck_audit`, `pulsedeck_improve`, `pulsedeck_mix_doctor`, `pulsedeck_mix`,
`pulsedeck_push_to_studio`, `pulsedeck_action`, `pulsedeck_preview`,
`pulsedeck_measure` (pass `live: true` or no song/project for the open studio),
`pulsedeck_revert`, `pulsedeck_render`, `pulsedeck_list_songs`, `pulsedeck_load_song`.

Resources: `pulsedeck://guide` (this manual) and `pulsedeck://templates` (the
library index; read `pulsedeck://templates/<id>` for one script).

## 10. HTTP and actions

| Route | Purpose |
|---|---|
| `GET /agent` | live handbook |
| `GET /agent/styles`, `/agent/instruments`, `/agent/ensembles` | discovery |
| `GET /agent/song`, `GET /agent/stream` | state and SSE |
| `GET /agent/mix` | mix strip/compressor/FX/spatial info and current rack |
| `POST /agent/action` | validated actions (including `write_notation`, `set_channel_strip`, `set_fx`, `set_spatial`, `develop_section`, `add_response`, `direct_show`) |
| `POST /agent/preview` | cloned apply + compact diff (+ optional `measure:true`), never mutates |
| `POST /agent/measure` | measure open studio snapshot; returns `projectRevision` + `snapshotHash`, 409 on stale guards |
| `POST /agent/revert` | restore snapshot `toSeq` through SSE, subject to current locks |
| `POST /agent/render` | project → WAV + beats.json |
| `GET /api/songs`, `/api/song?path=` | library |
| `POST /api/compose`, `/api/inspect` | brief path |
| `GET /api/templates` | genre template library |
| `GET /api/script/guide` | authoring guide |
| `POST /api/script/validate`, `/api/script/compile` | script path |

## 11. Files, seeds, determinism

- `PULSEDECK_HOME` (default `.pulsedeck`) holds `songs/` and `renders/`.
- Song files are envelopes: `{ kind, version, savedAt, title, persona, brief, seed, project }`.
- Same script + seed = identical project; same song + seed = byte-identical WAV.
- Renders write 44.1 kHz stereo 16-bit WAV plus a 60 fps `beats.json`, and
  optional `.mid` (`render --midi` / `midi: true`).
- `audit --audio` renders into a temporary directory and deletes it immediately
  after measuring `peak`, `rms`, `clipping`, `quiet` and `headroomDb`, leaving
  `.pulsedeck/renders/` clean.

## 12. Verification

```
npm run verify            # typecheck, suites, build, toolchain, live bridge, per-version table
npm run verify:tool       # CLI, MCP and self-hosted HTTP end to end
npm run templates:audit   # the 13 templates against the quality gates
npm test                  # tagged unit/integration suites
```

`audit` scores `clash` per section (bar-weighted across active pitched channels,
attenuated by stereo pan separation and MIDI octave distance, targeting `≤ 0.45`)
and checks the template gates (`60–120 s`, `200–600` pitched notes, melody
coverage `≥ 0.70`, energy Δ `≥ 0.20`, `0` silent post-intro bars, `0`
out-of-range notes). `autoRepairProject` (`--auto-repair` / `improve`)
respects section `activeTrackIds` casts so intentionally resting parts stay
silent. `improve` never saves a regression: when the repair pass adds gate
failures or breaks a passing song it keeps the loaded song, returns
`keptOriginal: true` and puts the rejected audit under `rejected`. Always run
`audit --audio` on the exact song you render; do not trust an earlier audit
after `improve` or `mix-doctor --fix`. Every roadmap milestone 1.0–2.7 gets an
explicit PASS line. Listening, pixel layout and real pointer gestures cannot be
verified headlessly.

## 13. Troubleshooting

| Symptom | Fix |
|---|---|
| Silent section | cast ids wrong or empty; read the warnings |
| Clamped notes | move the part octave toward 0 or choose a wider-range instrument |
| Sounds looped | more bars, different casts per section, through-composed lead |
| Lead missing | add the lead part to the cast of late sections |
| Too dense | drop a doubling part; lower densities |
| Muddy | lower drive, open filter, choose a smaller space |
| Stiff | raise swing and humanize |
| Render refused | the song is silent; add notes before rendering |
| Improve made gates worse | `improve` now keeps the original (`keptOriginal: true`); lower `arp`/`eighths`/lead density or thin the full-cast section, then recompile with `--auto-repair` and audit |
| Melody coverage is 0 | Set `role: "melody"` on the lead or counter part; other roles do not count |
| Too many notes (over 600) | Dense `arp`, `eighths`, 6/8 `power`/`comp`, and full-cast sections add up; lower `density` or remove a doubling part |

## 14. Honest limitations

- Deterministic producer, not a model that hears a reference. No audio upload
  analysis, no source separation, no automatic mix by ear.
- Headless timbre uses generated local packs, not the browser soundfonts.
- Four root letters are no longer a limit (12 roots × 8 modes since 2.5), but
  microtonal and non-Western tuning systems beyond bhairav are not modelled.
- The gate proves structure and levels; a human still has to listen.


## 15. Agentic music features (v3.18)

- **Mix rack**: per-channel compressor on `ChannelStrip`; master FX rack presets (`wide-chorus`,
  `classic-phaser`, `stereo-autopan`, `wobble-tremolo`, `tape-lofi`). Actions `set_channel_strip` and `set_fx`;
  `pulsedeck_mix` (`op: info|set_strip|set_fx|set_spatial|intent`) and `GET /agent/mix`.
- **Space**: spatial/8D master stage presets (`spatial-3d`, `concert-hall-3d`, `audiophile-crossfeed`,
  `orbit-8d`), `set_spatial`; orbit phase can sync to stage orbit; offline render post-pass.
- **Voices**: optional `InstrumentSettings.polish` (ladder, Karplus-Strong, saturation, room glue) with pure
  cores and worklet/native paths; absent polish keeps legacy renders unchanged.
- **Agent loop**: `compose → audit → measure → preview → apply → measure → revert if worse → render`.
  Snapshots keep the last 20 states; revert never restores locks/tokens/DNA; preview never mutates or writes.
- **Reference guide**: user-owned MIDI or WAV → `ReferenceGuide`; MIDI via `buildReferenceGuideFromMidi`
  (CLI `compose --reference file.mid`), WAV via `transcribeWavToGuide` (CLI `compose --reference-audio
  file.wav`, MCP compose `referenceAudio`, approximate monophonic autocorrelation); SongScript `reference`;
  audit alignment/coverage gates (0.50).
- **Live meters & quality CI**: browser posts analyser levels to `POST /agent/meters`; `GET /agent/meters`
  returns the latest snapshot; `ws://localhost:4400/agent/meters` pushes 250 ms JSON frames (minimal RFC 6455,
  `PULSEDECK_TOKEN` via header or `?token=`). `npm run quality:ci` renders a composed fixture headlessly and
  gates loudness window, peak ceiling, zero clipping, stereo sanity and seed determinism.
- **Extras**: mic cleanup chain (`processMicCleanupBlock`), natural-language FX intents, `direct_show`
  presets (`opening`, `hero`, `booth`, `orbit`, `build`, `drop`, `finale`) and per-channel `spatialPlacement`.

### Honest limitations

- Headless offline rendering uses pure-core/native fallbacks for worklet DSP; parity is deterministic but not
  bit-identical to a browser AudioWorklet run.
- Audio reference transcription is local and approximate: monophonic autocorrelation on PCM/WAV (8/16/24/32-bit
  PCM and 32-bit float). Polyphonic mixes, drums and heavy effects degrade accuracy — review the guide before
  relying on it. MIDI reference guides are exact. Only user-owned local files are read.
- The meter WebSocket follows the bridge's local auth model and is served by Vite dev/preview and the standalone
  server; hosted static deployments without the bridge receive no meter stream. SSE `/agent/stream` remains the
  live action/event channel.
