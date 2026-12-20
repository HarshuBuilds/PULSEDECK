---
name: pulsedeck-scripter
description: Write and compile PulseDeck SongScripts — precise JSON songs with named sections, chord progressions, casts and instrument patterns — then render a real WAV and beats.json. Use when the user asks for a specific structure, groove, key, tempo, instrumentation or arrangement, or wants a song revised rather than generated from a vague brief.
---

# PulseDeck Music Scripter

A SongScript is the precise path into PulseDeck. It is ordinary JSON: form,
harmony, parts, patterns and mix. The compiler derives bass, comping, pads,
arpeggios and lead from the chord grid and writes one continuous arrangement.

```
request → SongScript JSON → validate → compile → inspect → render → report
```

Use the plain `pulsedeck` skill and `pulsedeck_compose` when the user only wants
"some jazz" or "a calm loop". Use this skill when they name a form, a chord
feeling, a tempo, a key, an instrument combination or a revision.

## Tools

- `pulsedeck_script_guide` — the full authoring guide: workflow, pattern matrix,
  arrangement recipes, mix recipes, guardrails and troubleshooting.
- `pulsedeck_instruments` — the only valid source of instrument ids.
- `pulsedeck_validate_script` — normalize and validate (`parts[].id` and
  `form[].parts` both normalize to lowercase/hyphenated ids); read every warning.
- `pulsedeck_compile_script` — compile, save the song, optionally render.
- `pulsedeck_inspect`, `pulsedeck_render` — check and produce `.wav`,
  `_beats.json`, and optional `.mid` (`midi: true` / CLI `--midi`).
- `pulsedeck_audit` — measure the song (section-aware, pan- and
  register-attenuated `clash` targeting `<= 0.45`), list failed gates and
  actionable repairs (`audio: true` renders in a temp dir for peak/RMS/clipping
  without leaving stray files in `.pulsedeck/renders/`).
- `pulsedeck_improve` — audit, cast-aware repair, and save in one call; reports
  applied repairs and before/after audits (`live: true` pushes to the studio).
- `pulsedeck_push_to_studio` — load the saved song into the open browser studio.
- `pulsedeck_styles` — ensembles, moods, meters, 96 keys, and SongScript schema.

`pulsedeck_compose` and `pulsedeck_compile_script` accept `autoRepair: true`
(CLI `--auto-repair`), which runs cast-aware `fillSilentBars` (keeping
intentionally omitted section parts silent), range folding, energy widening, and
clash orchestration; read the `repairs` and `audit` fields they return.

If MCP is unavailable, the same operations exist as CLI commands:

```bash
npm run deck -- guide
npm run deck -- validate-script examples/rock-script.json
npm run deck -- script examples/rock-script.json --out songs/signal.json --auto-repair
npm run deck -- inspect songs/signal.json
npm run deck -- audit songs/signal.json --audio
npm run deck -- improve songs/signal.json --style rock
npm run deck -- render songs/signal.json --out renders --midi
```

## Workflow

1. **Extract the brief.** Style, mood, tempo, meter, key, length, required
   instruments and the emotional arc. Translate references into words first:
   "dusty, slow, brushed drums" is more useful than a genre label alone.
2. **Choose a key, meter, and tempo.** All **96 keys** (`12 roots × 8 modes`)
   are supported: `C…B` × `major`, `minor`, `dorian`, `phrygian`, `mixolydian`,
   `harmonic_minor`, `minor_pentatonic`, `bhairav` (e.g., `A_dorian`,
   `D_harmonic_minor`, `D_phrygian`, `C_bhairav`, or spoken aliases like
   `Bb major`). Tempo 60–200. Meter `4/4` (3840 ticks/bar), `3/4` (2880 ticks),
   or compound `6/8` (2880 ticks = 3 quarter-beats, two dotted-quarter pulses at
   `0` and `1.5`, so ~44 bars at 128 BPM reaches >60 s).
3. **Design the form.** 4–6 contrasting sections, 28–44 bars total (aim for
   60–120 s). Set section `energy` with a spread `>= 0.2` (e.g., 0.35–0.45
   intro/outro vs 0.85–0.95 climax), change `parts` casts at transitions, and
   use per-section `progression` overrides for bridges, solos, or choruses.
4. **Choose harmony.** Short diatonic progressions in scale degrees. Add
   `seventh: true` for jazz, lo-fi and soul; use `chordsPerBar: 2` for movement.
5. **Cast parts & registers intentionally.** Pair sampled (49 acoustic,
   orchestral, jazz, rock, world) and procedural DSP (7 electronic: `titan_808`,
   `tr808_cowbell`, `acid_303`, `supersaw`, `fm_pluck`, `atmos_pad`,
   `trap_drums`) voices coherently. Scale roots anchor at `C2–B2` (MIDI 36–47):
   - Set `upright_bass` (`[28, 67]`) / `double_bass` to `octave: -2` or `-1`
     for clean low-end separation from keys.
   - Keep `tenor_sax` (`[44, 79]`) at `octave: -1` or `0` to avoid hitting its
     ceiling; raise wider leads like `violin` / `flute` to `+1` only when in range.
   - `timpani` (`[36, 57]`, `role: "drums"`) compiles pitched chord roots &
     fifths (plus high-energy rolls) rather than GM snare/hi-hat hits.
   - Keep the lead out of the intro unless asked, and spread `pan` (`-0.65…0.65`)
     plus octaves across harmonic parts to minimize masking (`clash <= 0.45`).
6. **Mix the room.** Space, drive, sidechain, swing and filter. Match the style.
7. **Validate, compile, audit.** Run `validate-script` and fix warnings. Compile
   (use `--auto-repair` or `improve` as needed), inspect notes/bar (roughly 8–28;
   keep total pitched notes in 200–600—note `6/8` `power`/`comp` hit twice per
   bar, and dense `arp`/`eighths` parts also add up, so balance `density` and
   casts), and run `audit --audio` until gates pass. Give the lead/counter part
   `role: "melody"` or melody coverage stays 0. `improve` keeps the original
   song when its repair pass would regress (`pass: false` or `keptOriginal:
   true`); if that happens, lower density or thin the cast and recompile instead
   of shipping the regressed song. Run the final `audit --audio` after every last
   edit (`improve`, `mix-doctor --fix`).
8. **Render and report.** Run `render --midi`. Give absolute `.wav`, `_beats.json`,
   and `.mid` paths, duration, peak, RMS. Never claim you listened.

## Notation, variation and reference guide

- `parts[].score` / `answer` accept compact notation (`C4:2 D4 E4! F4? | G4> A4:2 Bb4:2~ C5/`), dyads
  (`C5+E5`), rests `.`/`_`, ties `~`, ornaments `/`, accents `!`, ghosts `?`, glides `>`, bars `|`.
  Drum parts use the alphabet `k r s t h o c y` with `!` / `?`.
- `harmony.chords` accepts chord symbols such as `Cmaj9`, `Am7`, `G/B`.
- `form[]` blocks accept `variation` (`repeat|answer|invert|octave|displace|thin`) and `answer: true`.
- `performance: 'v2'` opts into seeded performance articulation; new scripts default to `v2`.
- `reference` accepts a `ReferenceGuide` built from user-owned MIDI; the CLI `compose --reference path.mid`
  applies it to the melody. `compose --reference-audio path.wav` (MCP `referenceAudio`) transcribes a local WAV
  first with `transcribeWavToGuide` (approximate monophonic pitch tracking). Audits report
  alignment/coverage gates at 0.50.

## Minimal script

```json
{
  "title": "NIGHT DRIVE",
  "style": "lofi",
  "bpm": 118,
  "meter": "4/4",
  "key": "F",
  "seed": 42,
  "form": [
    { "name": "Verse", "bars": 8, "energy": 0.55, "parts": ["keys", "bass", "drums"] },
    { "name": "Chorus", "bars": 8, "energy": 0.9, "parts": ["keys", "bass", "drums", "lead"] }
  ],
  "harmony": { "progression": [0, 5, 3, 4], "chordsPerBar": 1, "seventh": true },
  "parts": [
    { "id": "keys", "role": "keys", "instrumentId": "rhodes", "pattern": "comp" },
    { "id": "bass", "role": "bass", "instrumentId": "upright_bass", "pattern": "walking", "octave": -1 },
    { "id": "drums", "role": "drums", "instrumentId": "jazz_kit", "pattern": "shuffle", "density": 0.6 },
    { "id": "lead", "role": "melody", "instrumentId": "vibraphone", "pattern": "lead", "octave": 0, "density": 0.5 }
  ],
  "mix": { "space": "room", "drive": 0.3, "sidechain": 0.15, "swing": 0.22 },
  "humanize": 0.5
}
```

## Fields that matter

| Field | Rule |
|---|---|
| `form` | 1–16 sections, each 1–64 bars, total ≤ 256. `parts` is the cast. |
| `harmony.progression` | Scale degrees, not semitones. `[0,5,3,4]` = I–vi–IV–V. |
| `harmony.chordsPerBar` | `1`, `2` or `4`; changes the bass/comping rhythm. |
| `form[].progression` | Optional per-section scale-degree override (e.g. solo/bridge lift). |
| `parts[].pattern` | Must be one of the supported patterns. |
| `parts[].octave` | −2…2. Bass usually −1 or −2; `tenor_sax` −1 or 0; high leads +1. |
| `parts[].density` | 0.1–1; low for pads and counterlines, higher for drums. |
| `parts[].pan` | −1…1; spread harmonic parts left/right to reduce `clash`. |
| `mix.space` | `dry`, `studio`, `room`, `hall`, `plate`, `cathedral` |
| `seed` | Same script + seed = identical project. |

Supported patterns: `kick_snare`, `four_on_floor`, `breakbeat`, `shuffle`,
`root`, `eighths`, `walking`, `comp`, `pad`, `sustain`, `arp`, `power`, `strum`,
`lead`, `counter`.

## Recipes

- **Lo-fi:** 76–88 BPM, `shuffle` drums, `walking` upright bass, Rhodes `comp`,
  seventh chords, `room` or `plate` space, swing 0.2–0.3, vibraphone `lead`.
- **Rock:** 120–150 BPM, `kick_snare` kit, `eighths` pick bass, `power` guitar
  (hits `[0, 1.5]` in `6/8`, `[0, 2]` in `4/4`), `rock_organ` `comp`, `studio` or
  `plate` space, drive 0.5, lead enters in the chorus.
- **Cinematic:** 66–80 BPM (`3/4` or `4/4`), `sustain` strings/horns, harp `arp`,
  `root` double bass, pitched `timpani` (root/fifth in `[36, 57]`), `hall` space,
  slow harmony and a cast-driven build.
- **Phonk / Electronic:** 130–146 BPM, procedural stack (`titan_808`,
  `tr808_cowbell`, `acid_303`, `supersaw`, `fm_pluck`, `atmos_pad`, `trap_drums`),
  high sidechain, `studio` or `room` space, phrygian or minor key.
- **World / Modal:** 96–116 BPM, `bhairav` or `dorian`, `sitar`/`koto`/`shamisen`
  + `pan_flute` or `marimba`, `world_percussion`, `cello` drone, `hall`/`plate`.

Complete scripts: `examples/rock-script.json`, `examples/lofi-script.json`,
`examples/cinematic-script.json`. For a wider set of working scripts with all
96 keys, 15 patterns and 56 instruments in use, see
`samples/20-track-album/` (20 original sample tracks with scripts, songs and
per-track toolchain receipts).

## Guardrails

- Never invent instrument ids; call `pulsedeck_instruments`.
- All 96 keys (12 roots × 8 modes) are supported; unknown keys fall back with a
  warning—report fallbacks instead of hiding them.
- Every cast id must exist in `parts` (both `parts[].id` and `form[].parts`
  normalize via lowercase/hyphens, though lowercase kebab-case is clearest).
- Validate before compiling; warnings are part of the result.
- Do not hand-edit compiled notes; edit the script and recompile.
- Do not overwrite a user's song unless asked.
- Never claim the audio was listened to.
- Set `role: "melody"` on lead/counter parts; a saxophone or violin with a
  type role counts as 0 melody coverage.
- `density` thins `arp` and `eighths`; if a song is over 600 notes, lower those
  densities, lower the lead density, or remove a doubling part from the
  full-cast section.
- Trust only the audit of the exact song you render. `improve` now keeps the
  original song if repair regresses a gate; read `pass`, `keptOriginal` and
  `rejected`, and re-audit with `--audio` after the last edit.

## Failure handling

| Symptom | Fix |
|---|---|
| Silent section | Cast names no parts or wrong ids. |
| Clamped/missing notes | Part outside instrument range; move octave toward 0. |
| Sounds looped | Too few bars or casts never change; add sections and contrast. |
| Lead fights the mix | Lower lead density, raise its octave, remove it from the intro. |
| Harsh/muddy | Lower drive, open filter, reduce sends, choose a smaller space. |
| Stiff groove | Raise swing slightly and humanize to 0.4–0.6. |

## Report

Give the user: title, style, key, tempo, meter, bars, duration, peak/RMS, and
the absolute `.wav`, `_beats.json`, and (if exported) `.mid` paths. Mention any
warnings and say plainly that the render was checked structurally, not by ear.
