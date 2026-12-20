# SongScript — the PulseDeck song format (P1 / v2.3)

A SongScript is the middle layer between “make me something like this” and a
rendered WAV. It is ordinary JSON, readable by a human and writable by an agent:

```
brief / reference analysis  →  SongScript  →  compileSongScript()  →  project  →  WAV + beats.json
```

The compiler derives every pitched part from the chord grid. It does **not** rely
on the short ensemble loops: it writes one continuous performance, bar by bar,
honouring section casts.

## Minimal example

```json
{
  "title": "NIGHT DRIVE",
  "bpm": 118,
  "meter": "4/4",
  "key": "F",
  "form": [
    { "name": "Verse", "bars": 8, "energy": 0.55, "parts": ["keys", "bass", "drums"] },
    { "name": "Chorus", "bars": 8, "energy": 0.9 }
  ],
  "harmony": { "progression": [0, 5, 3, 4] },
  "parts": [
    { "id": "keys", "role": "keys", "instrumentId": "rhodes", "pattern": "comp" },
    { "id": "bass", "role": "bass", "instrumentId": "titan_808", "pattern": "eighths", "octave": -1 },
    { "id": "drums", "role": "drums", "instrumentId": "trap_drums", "pattern": "kick_snare" },
    { "id": "lead", "role": "melody", "instrumentId": "tenor_sax", "pattern": "lead" }
  ],
  "mix": { "space": "studio", "drive": 0.35, "swing": 0.1 },
  "humanize": 0.4,
  "seed": 42
}
```

A complete example lives at [`examples/rock-script.json`](../examples/rock-script.json).

## Fields

| Field | Type | Notes |
|---|---|---|
| `title` | string | Required in practice; uppercased. |
| `style` | string | Optional alias (`jazz`, `rock`, `lofi`, …); preserved on `metadata.style` alongside the 6 UI `persona` skins. |
| `bpm` | number | 60–200, default 110. |
| `meter` | `4/4` \| `3/4` \| `6/8` | Default `4/4`. `6/8` is 2880 ticks/bar (3 quarter-beats, 2 dotted-quarter pulses; ~44 bars at 128 BPM reaches >60 s). |
| `key` | string | Any of the **96 keys** (`12 roots × 8 modes`: `major`, `minor`, `dorian`, `phrygian`, `mixolydian`, `harmonic_minor`, `minor_pentatonic`, `bhairav`) or a spoken alias such as `A minor`, `F# dorian`, `Bb major`, `C bhairav`. |
| `seed` | number | Same script + seed = identical project. |
| `form` | section[] | 1–16 sections, total ≤ 256 bars (4–6 contrasting sections with energy Δ ≥ 0.2 recommended). |
| `form[].name` | string | Display name. |
| `form[].bars` | number | 1–64. |
| `form[].energy` | number | 0–1; shapes velocity, density, filter and drive. |
| `form[].parts` | id[] | Cast list (normalized like `parts[].id`). Omitted = every part. |
| `form[].progression` | degree[] | Optional chord override for this section (bridges, solos, choruses). |
| `harmony.progression` | degree[] | Diatonic scale degrees, one chord per entry (`[0,5,3,4]`). |
| `harmony.chordsPerBar` | 1 \| 2 \| 4 | Chord rhythm (`harmonicRhythm: 1 \| 2` is an alias). |
| `harmony.seventh` | boolean | Add the diatonic seventh. |
| `harmony.slashBassDegree` | degree | Hold this scale degree in the bass under every chord. |
| `harmony.borrowed` | boolean | Voice the II chord as a borrowed major colour. |
| `harmony.borrowedDegrees` | degree[] | Exact degrees that take the borrowed major quality. |
| `parts` | part[] | 1–16 unique ids. |
| `parts[].id` | string | Stable id used by casts (normalized lowercase/hyphens). |
| `parts[].role` | role | `drums, bass, keys, melody, strings, brass, choir, pads, guitars, world, percussion, woodwinds, synth`. |
| `parts[].instrumentId` | string | A real catalog id (49 sampled + 7 procedural DSP). |
| `parts[].pattern` | pattern | See below (`timpani` plays pitched chord root/fifth hits in `[36, 57]`). |
| `parts[].octave` | −2…2 | Register shift; bass defaults to −1 (`upright_bass` −2/−1, `tenor_sax` −1/0). |
| `parts[].density` | 0.1–1 | Probability of non-essential notes. |
| `parts[].volume/pan/reverbSend` | 0–1 / −1…1 / 0–1 | Per-channel mix; spread `pan` to reduce `clash`. |
| `mix.space` | string | `dry`, `studio`, `room`, `hall`, `plate`, `cathedral` |
| `mix.filterHz` | 60–18 000 | Master low-pass. |
| `mix.drive` | 0–1 | Tape soft-clip. |
| `mix.sidechain` | 0–1 | Kick duck depth. |
| `mix.swing` | 0–1 | MPC 16th shuffle. |
| `humanize` | 0–1 | Seeded timing/velocity drift, default 0.35. |

## Patterns

| Pattern | Best for | Behaviour |
|---|---|---|
| `kick_snare` | drums | Kick on 1/3, snare on 2/4, eighth hats (`6/8`: 2-pulse grid, snare on 1.5, 6 hats). |
| `four_on_floor` | drums | Kick every beat, snare 2/4, offbeat hats (`6/8`: dotted-quarter kicks + 6 hats). |
| `breakbeat` | drums | Syncopated kicks, snare 2/4, 16th hats (`6/8`: syncopated 2-pulse kicks + 6 hats). |
| `shuffle` | drums | Sparse kick/snare for swing styles (`6/8`: swung 2-pulse ride/brush grid). |
| `root` | bass | One root per chord segment. |
| `eighths` | bass | Eighth-note root with a fifth pickup; `density` thins non-strong eighths. |
| `walking` | bass | Root, third, fifth, approach per beat. |
| `comp` | keys/guitar | Chord stabs on beats 1 and 3 (`6/8`: beats `[0, 1.5]` when `chordsPerBar: 1`). |
| `pad` | pads/keys | Sustained shell voicing for the bar. |
| `sustain` | strings/brass/choir | Long chord. |
| `arp` | keys | Eighth-note chord arpeggio; `density` thins non-downbeat steps. |
| `power` | guitars | Root + fifth + octave on 1 and 3 (`6/8`: beats `[0, 1.5]`). |
| `strum` | guitars | Chord on 2 and 4 with a rolled attack (`6/8`: beats `[0.5, 2]`). |
| `lead` | melody | Chord-tone melody with contour and rests. |
| `counter` | melody | One sustained chord tone per bar. |

> **Orchestral `timpani` (`instrumentId: "timpani"`):** Although `role` is `"drums"`, `timpani` compiles pitched chord roots and fifths folded into `[36, 57]` (plus cadence/roll accents at high section energy) instead of GM kit notes.

## Authoring best practices

- **Form & contrast:** Use 4–6 sections (e.g. Intro → Main → Bridge/Solo → Climax → Outro), keep energy contrast `≥ 0.2` (e.g. `0.38` intro vs `0.90` climax), vary section casts, and use `form[].progression` overrides to mark bridges/choruses.
- **Meter & `6/8` math:** `6/8` uses `3 * TICKS_PER_QUARTER` (2880 ticks/bar), so ~44 bars at 128 BPM reaches >60 s (`61.875 s`). Because `power`/`comp` hit twice per bar (`[0, 1.5]`) in `6/8`, keep `density` and casts balanced to stay within the 200–600 pitched-note gate.
- **Register & pan:** Scale roots anchor at `C2–B2` (MIDI 36–47). Place `upright_bass` / `double_bass` at `octave: -2` or `-1`, keep `tenor_sax` (`[44, 79]`) at `octave: -1` or `0`, and spread `pan` (`-0.65…0.65`) across harmonic instruments so `audit.clash` stays `≤ 0.45`.
- **Voice pairing:** Keep sampled acoustic/orchestral/jazz/rock/world voices (49 instruments) cohesive, or spotlight the 7 procedural DSP instruments (`titan_808`, `tr808_cowbell`, `acid_303`, `supersaw`, `fm_pluck`, `atmos_pad`, `trap_drums`) for phonk/electronic mixes.
- **Melody coverage:** Give the lead or counter part `"role": "melody"`. Other roles (for example `brass` for a tenor sax) are not counted toward the 0.70 melody-coverage gate.
- **Gate loop and improve:** Keep a 200–600 note budget. Dense `arp`/`eighths` lines and full-cast sections add up quickly; lower `density` or thin the cast. `improve` keeps the original song when the repair pass adds gate failures or breaks a passing song (`keptOriginal: true`, rejected audit in `rejected`). Run `audit --audio` on the final saved song after every edit, including `improve` and `mix-doctor --fix`, before `render --midi`.

## Music Scripter skill and guide

For agent authoring, start with the guide rather than this reference:

- Skill: [`skills/pulsedeck-scripter/SKILL.md`](../skills/pulsedeck-scripter/SKILL.md)
- MCP: `pulsedeck_script_guide` (workflow, patterns, recipes, guardrails)
- CLI: `npm run deck -- guide`
- HTTP: `GET /api/script/guide`

Complete starting points:

| File | Song | Shape |
|---|---|---|
| [`examples/rock-script.json`](../examples/rock-script.json) | SIGNAL FIRE | 32 bars, 4/4 rock, power chords and lead |
| [`examples/lofi-script.json`](../examples/lofi-script.json) | NIGHT TAPE | 32 bars, swung lo-fi, seventh chords |
| [`examples/cinematic-script.json`](../examples/cinematic-script.json) | FIRST LIGHT | 34 bars, 3/4 orchestral build |

## Commands

```bash
# validate without writing anything
npm run deck -- validate-script examples/rock-script.json

# compile to .pulsedeck/songs/SIGNAL_FIRE.json
npm run deck -- script examples/rock-script.json

# compile and render in one pass (with cast-aware --auto-repair)
npm run deck -- script examples/rock-script.json --out artifacts/signal.json --auto-repair --render

# inspect, audit (with temp audio peak/RMS check), improve, and export MIDI
npm run deck -- inspect artifacts/signal.json
npm run deck -- audit artifacts/signal.json --audio
npm run deck -- improve artifacts/signal.json --style rock
npm run deck -- render artifacts/signal.json --out renders --midi
```

`--json` works on every command. `scripts/deck.mjs` and `scripts/mcp.mjs` auto-rebuild stale `dist-tool/` outputs safely under `.tmp/build-tool.lock` with build logs sent to stderr.

## MCP

- `pulsedeck_validate_script` `{ script }` → normalized script, warnings, schema, example.
- `pulsedeck_compile_script` `{ script, out?, render?, autoRepair?, live? }` → saved path, summary, warnings, optional `repairs` and `audit`.
- `pulsedeck_audit` `{ song, audio? }` → quality gates, section/pan/register-aware `clash`, recommendations, and optional temp-rendered `audio` stats (`peak`, `rms`, `clipping`, `headroomDb`).
- `pulsedeck_improve` `{ song, style?, seed?, live? }` → cast-aware auto-repair and before/after audit.
- `pulsedeck_render` `{ song, out?, name?, seed?, beats?, midi? }` → `.wav`, `_beats.json`, and optional `.mid`.

## HTTP (self-hosted)

```bash
curl -s localhost:4400/api/script/validate \
  -H 'content-type: application/json' \
  -d '{"script": '"$(cat examples/rock-script.json)"'}'

curl -s localhost:4400/api/script/compile \
  -H 'content-type: application/json' \
  -d '{"script": '"$(cat examples/rock-script.json)"', "out": "artifacts/signal.json"}'
```

## Validation behaviour

- Structural mistakes **throw** `ScriptError`: missing form/parts, empty parts,
  unknown `instrumentId`, duplicate part id, form over 256 bars with no room.
- Recoverable mistakes become **warnings** and legal fallbacks: unknown style,
  key, pattern, role, space; clamped bpm/density/bars; unknown cast ids.
  Both `parts[].id` and `form[].parts` are normalized via `normalizePartId`
  (lowercase + hyphens) before matching, so camelCase cast ids resolve cleanly.
- Notes are clamped to each instrument's playable range, and every clamp is
  reported as a warning.

## What the compiler guarantees

- One continuous arrangement (`loopTicks` = song length), no tiled loops.
- Section casts create silence, not hidden muted notes, and `--auto-repair` /
  `improve` (`fillSilentBars`) respects `activeTrackIds` so resting instruments
  stay silent.
- `metadata.style` is preserved alongside the 6 UI `persona` skins.
- Bass and comping follow the chord grid; the lead uses chord tones with
  scale-step contour.
- A five-hit fill at every section boundary on kit parts.
- Deterministic output: same script + seed compiles to the same project
  (timestamps excluded).
- `sectionStats()` reports notes, notes/bar and cast per section.


## Agentic additions (v3.18)

### Score notation on parts

`parts[].score` (call) and `parts[].answer` (response) accept the compact notation format:

- Pitches: `C4`, `F#3`, `Bb5`, dyads `C5+E5`, rests `.` / `_`.
- Timing: `:N` holds, `~` ties to the next note, `|` separates bars.
- Expression: `!` accent, `?` ghost, `/` ornament, `>` glide/legato.
- Drum alphabet (drum parts): `k` kick, `r` rim/snare, `s` snare, `t` tom, `h` hat, `o` open hat, `c` crash, `y` clap with `!` / `?`.
- Chord symbols under `harmony.chords`: `Cmaj9`, `Am7`, `G/B` (slash bass).

### Form variation and response

`form[]` blocks accept `variation` (`repeat | answer | invert | octave | displace | thin`) and `answer: true`
to generate the next block as a response to the previous one. The `develop_section` and `add_response`
actions apply the same transforms live.

### Performance

`performance: 'v2'` enables the deterministic seeded performance model (per-part RNG, accent/staccato/
ghost/legato/tenuto articulation, velocity timbre, glide). New scripts default to `v2`; documents without
the field render with the legacy model. `humanize` still controls timing/velocity depth.

### Reference guide

A SongScript may carry `reference: ReferenceGuide` (built from user-owned MIDI with
`buildReferenceGuideFromMidi`). Compilation applies its melody contour and rhythm to the melody channel
in the project register. The audit reports `reference.alignment` / `reference.coverage` and adds
`referenceAlignment` / `referenceCoverage` gates (thresholds 0.50). The CLI accepts `--reference path.mid`
or `--reference-audio path.wav` on `compose` (WAV is transcribed locally with `transcribeWavToGuide`, an
approximate monophonic pitch tracker); the MCP compose brief accepts `reference` and `referenceAudio`.
