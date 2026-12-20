# PULSEDECK

> **Status:** beta (testing) — current version `3.17.0-beta.1`.

A local-first Web Audio studio that **AI agents can use as a tool**. Give it a
brief — "smoky jazz quartet, 24 bars, F minor" — and it writes a complete
arrangement, saves it as JSON, and renders a real WAV plus a 60 fps
`beats.json`. Humans get the same studio in the browser.

```
npm install
npm run deck -- compose --style jazz --mood warm --bars 24 --key F --lead tenor_sax
npm run deck -- render .pulsedeck/songs/jazz-quartet.json
```

```
PULSEDECK · composed JAZZ QUARTET
  Jazz Quartet · 132 BPM · 4/4 · F_minor · 24 bars · 43.6s
  song: /…/.pulsedeck/songs/jazz-quartet.json
    · UPRIGHT BASS — upright_bass (8 notes)
    · RHODES COMP — rhodes (4 notes)
    · TENOR SAX — tenor_sax (7 notes)
    · BRUSH KIT — jazz_kit (16 notes)
    · TENOR SAX LEAD — tenor_sax (11 notes)

PULSEDECK · rendered jazz-quartet
  wav: /…/.pulsedeck/renders/jazz-quartet.wav
  beats: /…/.pulsedeck/renders/jazz-quartet_beats.json
  43.636s · 7982468 bytes · sha 7c1f…
  peak 0.93 · rms 0.17 · 44100 Hz
```

## Screenshots

Fresh screenshots from the current web build (1440 × 960).

### Studio and 3D club stage

![PulseDeck Studio workspace with transport, 2D stage, arrangement and tracks](docs/screenshots/01-studio.png)
*Studio workspace: transport, 2D stage, arrangement, bar automation and instrument tracks.*

![PulseDeck 3D club stage with a VRM avatar dancing](docs/screenshots/02-3d-stage.png)
*3D club stage: Three.js venue with a VRM avatar that dances with the song.*

### Mixer

![PulseDeck Mixer workspace with Mix Doctor spectrum, live loudness, mic take and channel strips](docs/screenshots/03-mixer.png)
*Mixer workspace: Mix Doctor spectrum, live loudness, mic take and channel strips.*

### Sonic DNA, sound library and projects

![PulseDeck Sonic DNA workspace with persona affinity and learned signals](docs/screenshots/04-sonic-dna.png)
*Sonic DNA: persona affinity, learned signals and measured preferences.*

![PulseDeck Sound library workspace with starter decks and engine voices](docs/screenshots/05-sound-library.png)
*Sound library: starter decks, kept motifs and engine voices.*

![PulseDeck Projects workspace with versions, reference track, IndexedDB library and disk sync](docs/screenshots/06-projects.png)
*Projects: versions, reference track import, IndexedDB library and disk sync.*

## Three ways to use it

### 1. As a human studio

```bash
npm run dev        # http://localhost:4400
```

Four drum/bass/hook/pad lanes, dynamic universal tracks, six persona skins, 56 instruments, thirteen curated ensembles, 96 keys (12 roots × 8 modes), piano roll (with marquee, grids, QWERTY & Web MIDI step recording), per-channel EQ/filter/saturation strip, bar automation, 2D & 3D VRM stage with custom `.vrm` upload and WebM capture, 6-lane play-along game (section loop, practice tempo, MIDI), unlimited IndexedDB library with two-way disk sync, named song versions, MIDI import, reference-track tempo/key analysis, mic takes, metronome & count-in, live LUFS, sharing, and multi-stem ZIP / `-14 LUFS` / small Opus export.

### 2. As agent tools (MCP)

Any MCP harness (Claude Code, Cursor, Codex, …) can call PulseDeck directly.
Copy [`.mcp.json.example`](.mcp.json.example) into your harness config, or run:

```bash
npm run mcp
```

Tools: `pulsedeck_styles`, `pulsedeck_instruments`, `pulsedeck_compose`,
`pulsedeck_templates`, `pulsedeck_script_guide`, `pulsedeck_validate_script`,
`pulsedeck_compile_script`, `pulsedeck_inspect`, `pulsedeck_edit`,
`pulsedeck_audit`, `pulsedeck_improve`, `pulsedeck_mix_doctor`, `pulsedeck_mix`,
`pulsedeck_push_to_studio`, `pulsedeck_action`, `pulsedeck_preview`,
`pulsedeck_measure` (live), `pulsedeck_revert`, `pulsedeck_render`,
`pulsedeck_list_songs`, `pulsedeck_load_song`.
Resources: `pulsedeck://guide` and `pulsedeck://templates`.

The one authoritative scripter skill lives in
[`skills/pulsedeck-scripter/SKILL.md`](skills/pulsedeck-scripter/SKILL.md);
the full manual is [`skills/pulsedeck/GUIDE.md`](skills/pulsedeck/GUIDE.md).

Instructions for the agent live in [`skills/pulsedeck/SKILL.md`](skills/pulsedeck/SKILL.md).

### 3. As a command line

```bash
npm run deck -- styles
npm run deck -- compose --style orchestral --mood dark --meter 3/4 --bars 32 --out songs/film.json
npm run deck -- compose --style phonk --bars 16 --reference my-melody.mid --out songs/hooked.json
npm run deck -- compose --style phonk --bars 16 --reference-audio my-melody.wav --out songs/hooked.json
npm run deck -- render songs/film.json --out renders
npm run deck -- inspect songs/film.json
npm run deck -- guide
npm run deck -- edit songs/film.json --ops '[{"op":"set_bpm","bpm":96}]'
npm run deck -- audit songs/film.json --audio
npm run deck -- mix-doctor songs/film.json --fix
npm run deck -- improve songs/film.json --style jazz
npm run deck -- compose --style lofi --bars 16 --auto-repair --live --out songs/low.json
npm run deck -- validate-script examples/rock-script.json
npm run deck -- script examples/rock-script.json --out songs/signal.json --render
npm run deck -- compile examples/rock-script.json     # alias of script
npm run deck -- templates                             # 13 genre starting points
npm run deck -- templates jazz_smoke
npm run deck -- instruments --category brass
```

Add `--json` to any command for machine-readable output.

## SongScript (structured songs)

For precise control, write a SongScript: form + chord progression + parts +
patterns + mix, in plain JSON. The compiler derives bass, comping and lead from
the chord grid, respects section casts, and writes one continuous arrangement
instead of tiling loops.

```bash
npm run deck -- validate-script examples/rock-script.json
npm run deck -- script examples/rock-script.json --render
```

Read the full reference in [`docs/SONG-SCRIPT.md`](docs/SONG-SCRIPT.md). For
agent authoring, use the
[`pulsedeck-scripter` skill](skills/pulsedeck-scripter/SKILL.md),
the [full guide](skills/pulsedeck/GUIDE.md), or `pulsedeck_script_guide` /
`npm run deck -- guide`; complete starters live in [`examples/`](examples),
[`templates/genres/`](templates/genres), and five full multi-genre sample
tracks (SongScripts, compiled songs, and WAV/beats/MIDI renders) live in
[`samples/`](samples).

## Genre templates

Thirteen complete songs — jazz, orchestral, opera, acoustic, lo-fi, phonk, trap,
rock, metal, pop, house, blues and world — each with a `why` note on every
section, 60–120 s long and through-composed.

```bash
npm run templates:build     # regenerate templates/genres from the recipes
npm run templates:audit     # gates: duration, density, melody, contrast, range
npm run deck -- templates   # list them, with their section rationale
npm run deck -- compile templates/genres/jazz_smoke.json --render
```

## Self-hosting

One process serves the studio, the live agent bridge, the song library and the
renderer. Files live on disk; no database, no account, no cloud.

```bash
npm run serve                    # build + http://127.0.0.1:4400
PULSEDECK_HOST=0.0.0.0 PULSEDECK_PORT=8080 npm run serve
```

| Variable | Meaning |
| --- | --- |
| `PULSEDECK_HOST` | bind address (default `127.0.0.1`) |
| `PULSEDECK_PORT` | port (default `4400`) |
| `PULSEDECK_HOME` | data directory (default `.pulsedeck`) |
| `PULSEDECK_TOKEN` | optional shared secret for `/agent` and `/api` |
| `PULSEDECK_BRIDGE` | bridge origin used by `push` helpers |

Docker:

```bash
docker build -t pulsedeck .
docker run --rm -p 4400:4400 -v pulsedeck-data:/data pulsedeck
```

### HTTP surface

| Route | Purpose |
| --- | --- |
| `GET /agent` | live handbook: state, Sonic DNA, action schema, curls |
| `GET /agent/styles` | compose styles, scales, moods, brief schema |
| `GET /agent/instruments` | 56-instrument catalog |
| `GET /agent/ensembles` | 13 curated ensembles |
| `GET /agent/song` | current schema-2 document |
| `GET /agent/security` | bridge host/auth/CORS posture |
| `GET /agent/stream` | SSE stream of applied actions |
| `GET /agent/meters` | latest live meter snapshot (channels, tracks, master peak/LUFS) |
| `POST /agent/meters` | browser → bridge live meter snapshot |
| `WS /agent/meters` | RFC 6455 meter stream, 250 ms JSON frames (`PULSEDECK_TOKEN` auth) |
| `POST /agent/compose` | compose from brief and optionally load live |
| `POST /agent/load` | load a saved song JSON into the live session |
| `GET /agent/mix` | mix strip/compressor/FX/spatial ranges, presets and current rack |
| `POST /agent/action` | validated `AgentAction` (one, array, or `{actions}`) |
| `POST /agent/preview` | cloned action diff (+ optional measure), no mutation/broadcast/writes |
| `POST /agent/measure` | offline measure of the open studio snapshot (revision/hash guarded) |
| `POST /agent/revert` | restore a snapshot seq via SSE, subject to current locks |
| `POST /agent/dna` | browser → bridge sync |
| `POST /agent/locks` | browser → bridge write-lock state |
| `POST /agent/render` | `{song}` or `{project}` → WAV + beats.json |
| `GET /api/health` | standalone server liveness and toolchain version |
| `GET /api/security` | bridge auth/host/scope diagnostics |
| `GET /api/library`, `POST`, `DELETE` | two-way `.pulsedeck/songs/` ↔ IndexedDB sync |
| `GET /api/songs`, `GET /api/song?path=` | song library |
| `GET /api/templates` | 13 curated genre SongScript templates |
| `POST /api/compose`, `POST /api/inspect` | composer + analysis |
| `GET /api/script/guide` | Music Scripter workflow, patterns and recipes |
| `POST /api/script`, `POST /api/script/validate`, `POST /api/script/compile` | SongScript validation + compilation |

## How it works

- **Audio**: native Web Audio in the browser; the same DSP chain rendered
  headlessly under node via `web-audio-engine` (pure JS). One renderer, two
  hosts.
- **Song document**: schema 2 — dynamic tracks, polyphonic tick notes, meter,
  sections, acoustics, persona. 1.0 documents migrate losslessly and project back
  to the four-lane deck.
- **Composer**: curated ensembles + real theory. Key changes transpose and snap
  to the target scale; out-of-range notes are clamped and reported; same brief +
  seed = same song.
- **Guardrails**: every action is validated and clamped, instrument ids must
  exist, and a silent song is refused instead of exporting an empty file.

## Verification

```bash
npm run verify           # typecheck, suites, build, toolchain, live bridge, per-version table
npm run verify:tool      # CLI + MCP + self-hosted server end to end
# CI runs typecheck, quality:ci, npm test and build on every PR (.github/workflows/ci.yml)
npm run quality:ci       # headless render quality gates: loudness, peak, clipping, stereo, determinism
npm run templates:audit  # the 13 templates against the quality gates
npm run e2e:visual       # headless Chromium visual-regulation & stage/library suite
npm run e2e:followups    # real MIDI/reference uploads, fake-mic take, Opus decode
npm test                 # unit/integration suites + e2e-studio + e2e-followups + e2e-worklets-and-tracker + e2e-visual
node scripts/run-tests.mjs --unit-only   # fast parallel unit/integration suites only
```

`npm run verify` prints an explicit PASS/FAIL line for tracked roadmap milestones (`1.0–3.15`)
and the 2.1 toolchain. The toolchain gate asserts a real non-silent WAV, a
byte-stable second render, the MCP handshake and every tool, and the
self-hosted server's API.

Note: `npm test` runs headless Chromium checks via Playwright (`npm install`
required). On a bare Linux image the first run unpacks what Chromium needs into
`.cache/browser-deps`; run `npm run browser:libs` (or source
`scripts/setup-browser-deps.sh`) to do it up front. Listening by ear and
subjective design judgement remain outside automated checks.

## Roadmap & Changelog

- [`docs/SONG-SCRIPT.md`](docs/SONG-SCRIPT.md) — SongScript reference manual
- [`docs/RELEASES.md`](docs/RELEASES.md) — release notes and git tags for every version from `v0.1.0` to `3.17.0-beta.1`
- [`samples/README.md`](samples/README.md) — five committed multi-genre sample tracks (`scripts/`, `songs/`, `renders/`) plus the 20-track sample album in [`samples/20-track-album/`](samples/20-track-album/README.md)
- [`CHANGELOG.md`](CHANGELOG.md) — release-by-release history

## Contributing, security & license

- [`CONTRIBUTING.md`](CONTRIBUTING.md) — setup, test commands, coding rules and pull request steps
- [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) — community standards (Contributor Covenant 2.1)
- [`SECURITY.md`](SECURITY.md) — how to report a vulnerability and how the local bridge is secured
- [`LICENSE`](LICENSE) — MIT license
