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
| `style` | string | Optional alias (`jazz`, `rock`, `lofi`, …) for persona, acoustics and swing defaults. |
| `bpm` | number | 60–200, default 110. |
| `meter` | `4/4` \| `3/4` \| `6/8` | Default `4/4`. |
| `key` | string | `D`, `F`, `A`, `C` or a mode name. Four scale roots only. |
| `seed` | number | Same script + seed = identical project. |
| `form` | section[] | 1–16 sections, total ≤ 256 bars. |
| `form[].name` | string | Display name. |
| `form[].bars` | number | 1–64. |
| `form[].energy` | number | 0–1; shapes velocity, density, filter and drive. |
| `form[].parts` | id[] | Cast list. Omitted = every part. |
| `form[].progression` | degree[] | Optional chord override for this section. |
| `harmony.progression` | degree[] | Diatonic scale degrees, one chord per entry (`[0,5,3,4]`). |
| `harmony.chordsPerBar` | 1 \| 2 \| 4 | Chord rhythm (`harmonicRhythm: 1 \| 2` is an alias). |
| `harmony.seventh` | boolean | Add the diatonic seventh. |
| `harmony.slashBassDegree` | degree | Hold this scale degree in the bass under every chord. |
| `harmony.borrowed` | boolean | Voice the II chord as a borrowed major colour. |
| `harmony.borrowedDegrees` | degree[] | Exact degrees that take the borrowed major quality. |
| `parts` | part[] | 1–16 unique ids. |
| `parts[].id` | string | Stable id used by casts. |
| `parts[].role` | role | `drums, bass, keys, melody, strings, brass, choir, pads, guitars, world`. |
| `parts[].instrumentId` | string | A real catalog id. |
| `parts[].pattern` | pattern | See below. |
| `parts[].octave` | −2…2 | Register shift; bass defaults to −1. |
| `parts[].density` | 0.1–1 | Probability of non-essential notes. |
| `parts[].volume/pan/reverbSend` | 0–1 / −1…1 / 0–1 | Per-channel mix. |
| `mix.space` | string | `dry`, `studio`, `room`, `hall`, `plate`, `cathedral` |
| `key` | string | any of the 96 keys (`root_mode`, 12 roots × 8 modes) or a spoken alias such as `A minor`, `F# dorian`, `Bb major` |
| `mix.filterHz` | 60–18 000 | Master low-pass. |
| `mix.drive` | 0–1 | Tape soft-clip. |
| `mix.sidechain` | 0–1 | Kick duck depth. |
| `mix.swing` | 0–1 | MPC 16th shuffle. |
| `humanize` | 0–1 | Seeded timing/velocity drift, default 0.35. |

## Patterns

| Pattern | Best for | Behaviour |
|---|---|---|
| `kick_snare` | drums | Kick on 1/3, snare on 2/4, eighth hats with density. |
| `four_on_floor` | drums | Kick every beat, snare 2/4, offbeat hats. |
| `breakbeat` | drums | Syncopated kicks, snare 2/4, 16th hats. |
| `shuffle` | drums | Sparse kick/snare for swing styles. |
| `root` | bass | One root per chord segment. |
| `eighths` | bass | Eighth-note root with a fifth pickup. |
| `walking` | bass | Root, third, fifth, approach per beat. |
| `comp` | keys/guitar | Chord stabs on beats 1 and 3. |
| `pad` | pads/keys | Sustained shell voicing for the bar. |
| `sustain` | strings/brass/choir | Long chord. |
| `arp` | keys | Eighth-note chord arpeggio. |
| `power` | guitars | Root + fifth + octave on 1 and 3. |
| `strum` | guitars | Chord on 2 and 4 with a rolled attack. |
| `lead` | melody | Chord-tone melody with contour and rests. |
| `counter` | melody | One sustained chord tone per bar. |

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

# compile and render in one pass
npm run deck -- script examples/rock-script.json --out artifacts/signal.json --render

# inspect the result (sections, casts, notes/bar)
npm run deck -- inspect artifacts/signal.json
```

`--json` works on every command.

## MCP

- `pulsedeck_validate_script` `{ script }` → normalized script, warnings, schema, example.
- `pulsedeck_compile_script` `{ script, out?, render? }` → saved path, summary, warnings.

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
- Notes are clamped to each instrument's playable range, and every clamp is
  reported as a warning.

## What the compiler guarantees

- One continuous arrangement (`loopTicks` = song length), no tiled loops.
- Section casts create silence, not hidden muted notes.
- Bass and comping follow the chord grid; the lead uses chord tones with
  scale-step contour.
- A five-hit fill at every section boundary on kit parts.
- Deterministic output: same script + seed compiles to the same project
  (timestamps excluded).
- `sectionStats()` reports notes, notes/bar and cast per section.
