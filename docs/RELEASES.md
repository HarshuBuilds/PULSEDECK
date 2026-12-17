# PulseDeck Release Notes

Release notes for every roadmap version from **v0.1.0** to **v3.17.0-beta.1**.
The current version is **3.17.0-beta.1 (beta, testing)** and matches `package.json`.
For full commit-level detail and file names, see [CHANGELOG.md](../CHANGELOG.md).
For the current per-version verification table, run `npm run verify`.

| Line | Versions |
| --- | --- |
| v1 | 1.0.0 · 1.1.0 · 1.2.0 · 1.3.0 · 1.4.0 · 1.5.0 · 1.6.0 · 1.7.0 · 1.8.0 |
| v2 | 2.0.0 · 2.1.0 · 2.2.0 · 2.3.0 · 2.4.0 · 2.5.0 · 2.6.0 · 2.7.0 |
| v3 | 3.0.0 → 3.17.0-beta.1 |

## v0 — Early prototypes

### v0.1.0 – v0.5.0 — Early prototype line
The first prototype versions before v1.0. Full recorded detail is in the
`[0.1.0 – 0.5.0]` entry of [CHANGELOG.md](../CHANGELOG.md).

## v1 — The foundation

### v1.0.0 — Master Export, Remotion Sync & Hackathon Polish
First complete release. Four-lane drum, bass, hook and pad deck. Master WAV
export, 60 fps `beats.json` sync data for Remotion, share links, starter songs,
scale maths, groove timing and a demo agent.

### v1.1.0 — Universal Song Architecture (Foundation)
Schema 2 song document with dynamic tracks, polyphonic tick notes and real
meters. Every 1.0 preset migrates to schema 2 and projects back exactly.

### v1.2.0 — Instrument catalog and sample backend
56 playable instruments with local, deterministic, bounded fallbacks. A
sampled instrument routes its channel through the sampled backend.

### v1.3.0 — Dynamic channel rack
Add, swap, mute and remove dynamic channels from the rack. Vault favourites
and recents persist in order.

### v1.4.0 — Meter-aware editing
Tracks follow the active meter (4/4, 3/4, 6/8), and chords are written on the
musical grid.

### v1.5.0 — Acoustic spaces, modes and ensembles
Six acoustic spaces that survive reload, nine modes with real chords, and
thirteen curated ensembles that install notes, meter and a space.

### v1.6.0 — Sonic DNA and personas
Six persona skins with complete macro labels. Sonic DNA moves on Keep and
Listening, six scores persist, and adaptive preferences learn instruments.

### v1.7.0 — Agent handbook and demo agents
The live bridge handbook exposes the song, Sonic DNA, action schema and a
quick-start prompt. Three demo modes cover all six personas.

### v1.8.0 — Arrangement and channel mix in the schema
Arrangement length and playback offsets follow the meter. Channel mix, mute
and sends live in the schema, and dynamic content counts for export.

## v2 — Studio, agents and songs

### v2.0.0 — Universal Studio (released)
The full schema-2 studio. Dynamic 3/4 songs round-trip through share links,
with a warned, within-budget fallback for oversized songs. Legacy v1.0 links
still boot unchanged, and no shipped project loses a hit in migration.

### v2.1.0 — Agent Toolchain (released)
PulseDeck as a tool: `npm run deck` CLI, MCP stdio server, local HTTP Agent
Bridge, deterministic composer, validated action sessions, toolchain freshness
checks and `npm run verify:tool`.

### v2.2.0 — Through-composition (P0)
Composed songs are through-composed with real section contrast. Multi-bar
patterns play every bar, not only the first, and section edits keep loops in
sync.

### v2.3.0 — SongScript compiler (P1)
Plain-JSON SongScripts compile deterministically into complete songs. Harmony
drives bass and comping, `chordsPerBar` changes harmony inside the bar, section
casts are real, and every note stays inside its instrument range.

### v2.4.0 — Music Scripter pack (P3)
The scripter guide, skill and recipes. Every recipe compiles into a
through-composed song, every pattern is documented, and the guide payload is
ready for CLI, MCP and HTTP.

### v2.5.0 — Keys and polish (P4)
All 96 keys (12 roots × 8 modes) are legal and stable, humans and agents can
name any key, and extra instrument roles map to real instruments.

### v2.6.0 — Music engine (P2)
Harmony progressions, grooves built from real drum and bass patterns, phrase
plans that develop instead of loop, genre-aware bounded humanisation and
arrangement energy arcs.

### v2.7.0 — Genre templates and scripter skill (P3)
Thirteen deterministic genre templates, each compiled warning-free and checked
by the template quality gates (`npm run templates:audit`).

## v3 — Production studio

### v3.0.0 — One section-casting contract
Live playback and export read the same section-casting contract. The document
export matches the explicit-cast export byte for byte, and ChannelRack owns
legacy-lane DSP.

### v3.1.0 — Studio composition workflow
First slice of the studio composer and audit workflow (v3.0/v3.1).
- **v3.1.1** — Closed the v3.0 and v3.1 exit criteria.
- **v3.1.2** — Added a real-browser studio check and quoted exit-criterion record.

### v3.2.0 — Roadmap phase 3: pro DSP, automation, live input and stems
Per-channel EQ, filter and saturation strip, drawn automation, live mic input
and multi-stem ZIP export.

### v3.3.0 — Stage direction, avatars and capture
Stage direction, custom VRM avatar upload, WebM capture and play-along
difficulty tiers.

### v3.4.0 — IndexedDB library, disk sync and bridge security
Two-way library sync with disk, IndexedDB storage, bridge security facts and
the visual test suite.

### v3.5.0 — Symmetric delete and undo
Delete and undo stay symmetric on disk.

### v3.6.0 — A library that survives tabs, reloads and conflicts
Cross-tab and reload-safe library with disk conflict handling.
- **v3.6.1** — Audit fixes for stems, sync, security and studio edges.
- **v3.6.2** — Browser checks provision their own Chromium libraries.
- **v3.6.3** — Final chunk split and audit close.
- **v3.6.4** — Roadmap docs for agentic music and instrument access.

### v3.7.0 — Agent audit, repair and surgical edit loop
Closed the agent loop for `audit`, `improve` and surgical `edit` operations.

### v3.8.0 — Cast contracts and arrangement polish
Hardened section-cast contracts and polished arrangement behavior.

### v3.9.0 — Closed-loop agents, musicality and instant instruments
Ranked catalog search, stronger agent ergonomics, musicality improvements and
instant instrument loading.

### v3.10.0 — Repair, versions, import and practice tools
Tracker expressions, groove templates, voice leading, repair and practice
tools, plus the PolyBLEP worklet, true-peak limiter and LUFS metering.

### v3.11.0 — Cast-aware repair, section clash and 6/8 grooves
Cast-aware repair, section clash checks, 6/8 drum and bass grooves, pitched
timpani and fresher toolchain builds.

### v3.12.0 — Music playback and tracker quality (phases 1–4)
Tracker expression controls, groove templates, voice-led voicings,
velvet-noise reverb, tempo-synced ping-pong delay, master conditioning, a
lookahead true-peak limiter, a PolyBLEP synth worklet and live LUFS metering.

### v3.13.0 — Mix Doctor
Spectrum analysis and mix fault detection (MUD, ESS, HUM), Goertzel tone
reading, a high-pass guard and EQ fixes that move the fault.

### v3.14.x — Follow-ups after Mix Doctor (3.14.0–3.14.11)
- **3.14.0** — Mix Doctor agent tool, strip presets, per-channel meters and skin variants.
- **3.14.1** — Export requires a section cast for dynamic channels.
- **3.14.2** — `mix-doctor` agent tool can render, scan and fix.
- **3.14.3** — Mix Doctor listen switch: saved, raw and fixed preview.
- **3.14.4** — Master faults name the likely bad channel.
- **3.14.5** — Listening pass results recorded.
- **3.14.6** — Narration and deck effects split out of `useStudioDeck`.
- **3.14.7** — Save and apply EQ strip presets.
- **3.14.8** — Reference analysis needs confidence before Match.
- **3.14.9** — Per-strip meters for dynamic channels.
- **3.14.10** — Pinned finish variants per persona.
- **3.14.11** — DNA pill height capped so Finish stays reachable on phones.

### v3.15.0 — Music composition and audio engine upgrades
Genre drum turnarounds and fills, kick-locked bass, melodic phrasing, chord
extensions and voice leading, analogue warmth, drum transient upgrades and
master conditioning. Also hardened state sync, bridge security and MCP/CLI
parity.

### v3.16.0 — Full-stack audio, music, UI, stage, persistence and security
Offline export parity, worklet timing, sidechain and voicing fixes, IndexedDB
trash purge and restore, bridge path containment and CORS, 3D stage cleanup,
Acid 303 and extra drum voices, DAW ergonomics, new tests and a smaller
initial bundle.
- **v3.16.1** — Arp density fix, `improve` regression guard and the sample album.
- **v3.16.2** — E2E fixes: clamped menus, stable bridge stream and pins that persist.
- **v3.16.3** — Sample album renders tracked in the repository.
- **v3.16.4** — Sample album renders rebuilt by the builder.

### v3.17.0-beta.1 — 20-track album replaces the 50-track sample album (beta, testing)
The 50-track album is removed. A new 20-track album in
[`samples/20-track-album/`](../samples/20-track-album/README.md) has one niche
per track, all 56 instruments, 15 patterns, 8 modes, 3 meters and 6 spaces. It
ships SongScripts, compiled songs, reports, briefs, committed WAV/beats/MIDI
renders, a rebuild script, measured gates and a
[listening guide](../samples/20-track-album/LISTENING-GUIDE.md). The
improve-regression test now uses a neutral fixture.

## Release tags

Every release from `v0.1.0` to the current beta has a git tag with a `v`
prefix: `v0.1.0` … `v3.16.4`, and `v3.17.0-beta.1` for the current beta
(testing) release. The repository history does not keep a separate commit for
each older milestone, so all of these tags mark versions on the current release
snapshot.

The workflow [`.github/workflows/release-tags.yml`](../.github/workflows/release-tags.yml)
publishes any missing tag from this list on GitHub. It runs on every push to
`main` that touches the workflow file, and it can be started by hand from the
Actions tab (`workflow_dispatch`). It skips tags that already exist, so it is
safe to run again.

The workflow [`.github/workflows/release.yml`](../.github/workflows/release.yml)
publishes the GitHub Release for `v3.17.0-beta.1` as a pre-release. It uses the
notes in this file and in [CHANGELOG.md](../CHANGELOG.md), and it also runs on
pushes to `main` that touch the workflow file or by hand (`workflow_dispatch`).

## Release checklist

1. `npm run typecheck`, `npm test` and `npm run build` pass.
2. Living docs match the code (`README.md`, `docs/`, `skills/`, `AGENTS.md`).
3. The top entry of [CHANGELOG.md](../CHANGELOG.md) has the new version and format.
4. `npm run verify` is green for every tracked milestone.
5. Tag the release commit and publish these notes on GitHub Releases.
