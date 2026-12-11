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
- `pulsedeck_validate_script` — normalize and validate; read every warning.
- `pulsedeck_compile_script` — compile, save the song, optionally render.
- `pulsedeck_inspect`, `pulsedeck_render` — check and produce files.
- `pulsedeck_audit` — measure the song, list failed gates and read actionable
  repair recommendations (`audio: true` adds peak/RMS/clipping).
- `pulsedeck_improve` — audit, repair and save in one call; reports the repairs
  and the before/after audits (`live: true` also pushes it into the studio).
- `pulsedeck_push_to_studio` — load the saved song into the open browser studio.
- `pulsedeck_styles` — ensembles, moods, meters and the SongScript schema.

`pulsedeck_compose` and `pulsedeck_compile_script` accept `autoRepair: true`
(CLI `--auto-repair`); read the `repairs` and `audit` fields they return.

If MCP is unavailable, the same operations exist as CLI commands:

```bash
npm run deck -- guide
npm run deck -- validate-script examples/rock-script.json
npm run deck -- script examples/rock-script.json --out songs/signal.json --render
npm run deck -- inspect songs/signal.json
npm run deck -- improve songs/signal.json --style jazz
```

## Workflow

1. **Extract the brief.** Style, mood, tempo, meter, key, length, required
   instruments and the emotional arc. Translate references into words first:
   "dusty, slow, brushed drums" is more useful than a genre label alone.
2. **Choose a key and tempo.** Supported roots: D, F, A, C. Tempo 60–200.
   Choose a meter: 4/4, 3/4 or 6/8.
3. **Design the form.** Four to six sections, 24–40 bars total. Give each a job
   and an energy. Change the cast at every transition.
4. **Choose harmony.** A short diatonic progression in scale degrees. Add
   sevenths for jazz, lo-fi and soul. Use two chords per bar for movement.
5. **Cast the parts.** One drums, one bass, one comping, optional pad/strings,
   optional lead. Keep the lead out of the opening unless asked.
6. **Mix the room.** Space, drive, sidechain, swing and filter. Match the style.
7. **Validate, compile, inspect.** Fix warnings and silent sections. Check
   notes/bar (roughly 8–28 is musical; much lower is empty, much higher is
   cluttered).
8. **Render and report.** Absolute WAV and beats.json paths, duration, peak,
   RMS. Never claim you listened.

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
| `parts[].pattern` | Must be one of the supported patterns. |
| `parts[].octave` | −2…2. Bass usually −1; lead often +1. |
| `parts[].density` | 0.1–1; low for pads and counterlines, higher for drums. |
| `mix.space` | `dry`, `studio`, `room`, `hall`, `plate`, `cathedral` |
| `seed` | Same script + seed = identical project. |

Supported patterns: `kick_snare`, `four_on_floor`, `breakbeat`, `shuffle`,
`root`, `eighths`, `walking`, `comp`, `pad`, `sustain`, `arp`, `power`, `strum`,
`lead`, `counter`.

## Recipes

- **Lo-fi:** 76–88 BPM, `shuffle` drums, `walking` upright bass, Rhodes `comp`,
  seventh chords, `room` or `plate` space, swing 0.2–0.3, vibraphone `lead`.
- **Rock:** 120–150 BPM, `kick_snare` kit, `eighths` pick bass, `power` guitar,
  organ `comp`, `studio` space, drive 0.5, lead enters in the chorus.
- **Cinematic:** 66–80 BPM, `sustain` strings/horns, harp `arp`, `root` double
  bass, optional timpani, `hall` space, slow harmony and a cast-driven build.
- **Club:** 118–128 BPM, `four_on_floor`, `eighths` bass, short chord stabs,
  filter opening across the build, lead only in the drop.

Complete scripts: `examples/rock-script.json`, `examples/lofi-script.json`,
`examples/cinematic-script.json`.

## Guardrails

- Never invent instrument ids; call `pulsedeck_instruments`.
- Only D, F, A and C roots exist. Report a fallback instead of hiding it.
- Every cast id must exist in `parts`.
- Validate before compiling; warnings are part of the result.
- Do not hand-edit compiled notes; edit the script and recompile.
- Do not overwrite a user's song unless asked.
- Never claim the audio was listened to.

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
the absolute `.wav` and `_beats.json` paths. Mention any warnings and say plainly
that the render was checked structurally, not by ear.
