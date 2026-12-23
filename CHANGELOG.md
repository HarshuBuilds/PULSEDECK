# Changelog

All notable changes to PulseDeck. The app is a local-first Vite + React studio;
the current version is `3.17.0-beta.1` (beta, testing), matching `package.json`.

## [3.17.0-beta.2] — The Booth integration pass

### Changed
- **One accent fill per surface** — `Export master` in the transport is now a secondary button (`src/components/TopBar.tsx`), so Studio's `Compose` (`PromptComposerBar.tsx`), Mixer's Mix Doctor opener (`MixerWorkspace.tsx`), Bridge's `Copy` and Projects' `New project` each hold their surface's only accent fill.
- **Prose back on the body step** — explanatory sentences on Studio, Mixer, Sound library, Sonic DNA and Agent bridge moved from 12.5px `.pd-hint` to 14px body (`DnaWorkspace.tsx`, `BridgeWorkspace.tsx`, `MixerWorkspace.tsx`, `LibraryWorkspace.tsx`, `EnsembleBar.tsx`, `MacroRack.tsx`, `ArrangementTimeline.tsx`, `InstrumentRack.tsx`, `PracticeTools.tsx`, `LaneEditor.tsx`), and the library's BPM line leads at `pd-num-lg`.
- **Read-surface structure** — Sonic DNA's profile band has a real `h2`, Bridge gains the 24px Title tier and folds its server notes behind a disclosure, Projects' row meta drops mono for words, and the page gets one `h1` naming the open workspace (`src/App.tsx`).

### Fixed
- **Lo-fi hardware contrast** — `src/index.css` re-declares `--ink-3: #989dab` and `--accent-soft: #f0a84a` inside lo-fi panels, lifting ink-3 and accent-soft labels on anodised modules from 3.56–3.96:1 to ≥4.5:1.
- **Touch targets** — Mixer strip keys, the Versions delete button, hook-voice segments and the Humanise slider are 32px; automation cells and lane toggles are at least 28px (`MixerWorkspace.tsx`, `VersionsCard.tsx`, `LibraryWorkspace.tsx`, `MacroRack.tsx`, `arrangementLayout.ts`, `ArrangementTimeline.tsx`).
- **Song brief at 390px** — the composer input no longer collapses to 20px inside the stacked column (`PromptComposerBar.tsx`).
- **Sonic DNA guards** — `Reset profile` asks before erasing, the active skin is marked while following DNA, and key metrics are emphasised by weight instead of five accent borders (`DnaWorkspace.tsx`).
- **Piano roll** — velocity fills start at 56% instead of 38% so quiet notes stay visible (`PianoRoll.tsx`).

## [3.18.0] — Agentic Music Platform (Phases 1–10)

### Added
- **Audio ears & A/B preview (Phase 1)** — deterministic audio audit metrics, level-matched A/B monitoring and Mix Doctor recommendations (`src/audio/audioAudit.ts`, `src/audio/audioMetrics.ts`, `src/audio/levelMatch.ts`, `src/audio/mixDoctor.ts`).
- **Notation & score writing (Phase 2)** — compact note/drum/chord notation (`C4/F#3`, `C5+E5`, `:N`, `~`, `/`, `!`, `?`, `>`, `|`), `write_notation` action, SongScript `parts[].score` / `answer` and `harmony.chords` (`src/music/scoreNotation.ts`, `src/agent/notationAction.ts`).
- **Deterministic performance model (Phase 3)** — seeded per-part RNG, `humanizeDriftV2`, articulation shapes, velocity timbre and `performance: 'legacy'|'v2'` (new projects default `v2`, absent stays legacy) (`src/music/articulation.ts`, `src/music/random.ts`, `src/audio/velocityTimbre.ts`).
- **Arrangement variation (Phase 4)** — `develop_section` / `add_response` actions, `src/music/arrangement.ts` transforms, repeat-similarity recommendation and SongScript `form[].variation` / `answer`.
- **Mix FX rack & compressor (Phase 5)** — per-channel compressor on `ChannelStrip`, serial master FX rack (chorus/phaser/tremolo/lo-fi) with presets, `set_channel_strip` / `set_fx` actions, `GET /agent/mix`, `pulsedeck_mix`, MixerWorkspace FX/Space panels (`src/audio/masterFx.ts`, `src/agent/mixAction.ts`, `server/mixInfo.ts`).
- **Voice polish (Phase 6)** — pure ladder filter, Karplus-Strong pluck, saturation and FDN room-glue cores, optional `InstrumentSettings.polish`, native chain and `public/worklets/ladder-filter.js` worklet (`src/audio/dsp/*`, `src/audio/voices/voicePolishChain.ts`, `karplusVoice.ts`).
- **Spatial / 8D engine (Phase 7)** — pure spatial core (ITD/ILD/head shadow/crossfeed/bass-mono/early reflections/orbit), `set_spatial` action, presets, offline master post-pass, stage-sync phase helper and `THIRD_PARTY_NOTICES.md` for the AudTato MIT reference (`src/audio/spatialCore.ts`, `src/agent/spatialAction.ts`).
- **Closed agent loop (Phase 8)** — `POST /agent/preview` (cloned diff + optional measure, no mutation/broadcast/writes), revision/hash-guarded `POST /agent/measure`, bounded 20-state snapshot ring with lock-aware `POST /agent/revert`, route rate limits, and MCP `pulsedeck_action` / `pulsedeck_preview` / `pulsedeck_measure` (live) / `pulsedeck_revert` (`server/agentBridge.ts`, `server/tools.ts`, `server/mcp.ts`).
- **Reference-guided composition (Phase 9)** — MIDI reference guide extraction, contour/rhythm alignment and coverage gates, `applyReferenceGuide`, SongScript `reference`, CLI `--reference` and MCP compose `reference` (`src/music/referenceGuide.ts`, `src/music/analysis/analyze.ts`).
- **Later extensions (Phase 10)** — pure mic cleanup chain, natural-language FX intents (`mix.op='intent'`), stage show presets with `direct_show`, and per-channel spatial placement (`src/audio/micCleanup.ts`, `src/agent/fxIntent.ts`, `src/stage/showPresets.ts`, `src/audio/channelPlacement.ts`).
- **Optional Phase 10 — audio reference transcription** — pure local WAV/PCM decode and monophonic autocorrelation transcription into a `ReferenceGuide`, wired into CLI `compose --reference-audio` and MCP `referenceAudio` (`src/audio/wavDecoder.ts`, `src/audio/referenceTranscription.ts`, `server/tools.ts`, `cli/main.ts`, `server/mcp.ts`); covered by `tests/referenceTranscription.test.ts`.
- **Optional Phase 10 — WebSocket live meter stream** — browser studio posts analyser levels to `POST /agent/meters`; `GET /agent/meters` and a dependency-free RFC 6455 `WS /agent/meters` stream push 250 ms JSON meter snapshots with token auth, wired into Vite dev/preview and the standalone server (`server/meterStream.ts`, `server/agentBridge.ts`, `server/standalone.ts`, `src/audio/AudioEngine.ts`, `src/hooks/useAgentBridge.ts`); covered by `tests/meterStream.test.ts`.
- **Optional Phase 10 — music-quality CI** — `npm run quality:ci` renders a composed fixture headlessly and gates loudness window, peak ceiling, zero clipping, stereo correlation/width, crest factor and composition determinism (`scripts/quality-gates.mjs`, `tests/musicQualityGates.test.ts`, `.github/workflows/ci.yml`).

### Changed
- **Mixer** — channel strips gain compressor ratio/threshold/enable controls; master FX rack and Space preset panels drive the live document (`src/workspaces/MixerWorkspace.tsx`, `src/hooks/useStudioDeck.ts`).
- **SongScript & composer** — new scripts default to performance `v2`; `form[].variation` / `answer`, `parts[].score` / `answer` and `reference` are supported (`src/music/script.ts`, `src/music/composer.ts`).
- **Docs & skills** — README, `docs/SONG-SCRIPT.md`, `skills/pulsedeck/*` and the `GET /agent` handbook now describe the live loop, notation, presets, new routes and actions.

### Fixed
- **Project sanitisation** — `sanitizeUniversalProject` preserves `performance`, `masterFx`, `spatial`, `show`, compressor strips, voice `polish` and `spatialPlacement`.
- **Legacy renders** — absent/off optional fields keep legacy renders byte-identical (tests assert neutral spatial export bytes and bypassed FX/compressor paths).

## [3.17.0-beta.1] — 20-Track Album Replaces the 50-Track Sample Album (Beta / Testing)

### Added
- **Design contract** — `DESIGN.md` names the visual world ("The Booth": matte hardware, silkscreened legends, one lit object — the stage) and carries the normative tokens: colour roles (surfaces, three ink levels, accent, on-accent, fixed signal/status, a five-hue channel band), eight type roles, four radius roles, ten spacing steps, three elevation levels and five motion durations, plus the named rules and the Do's and Don'ts every surface is held to.
- **Product truth** — `PRODUCT.md` records the two first-class audiences (a human producer and a coding agent driving the same session over the bridge), positioning, operating context, capabilities and constraints, brand commitments and the accessibility floor.
- **Token role classes** — `.pd-panel`, `.pd-well`, `.pd-float`, `.pd-label`, `.pd-num`, `.pd-display` / `.pd-title` / `.pd-head` / `.pd-body` / `.pd-hint`, `.pd-lamp`, `.pd-on-page` and `.pd-btn{,-primary,-secondary,-ghost}` in `src/index.css`, so surfaces stop re-deriving the same Tailwind string.
- **20-track sample album** — `samples/20-track-album/` with 20 original tracks, one niche each: velvet-pocket (neo-soul), snowfall-caravan (Nordic folk lullaby, 3/4), mirage-runner (desert surf rock, A bhairav), cathedral-clockwork (baroque organ toccata, C harmonic minor), glass-rain (liquid drum & bass), morning-train (gospel soul, Bb major), midnight-carousel (jazz waltz noir, 3/4), mirchi-disco (Bollywood strings disco, D mixolydian), deep-blue-hush (ambient whale song, cathedral), sol-de-miami (Afro-Cuban son montuno), chrome-district (cyberpunk techno, G phrygian), creek-runner (bluegrass, dry room), blue-crowbar (spy thriller brass, G harmonic minor), starburst-lullaby (dream-pop waltz, 3/4), cordoba-ember (flamenco rumba, E phrygian), orbital-bossa (lo-fi cosmic bossa), cathedral-light (trance on plate), kyoto-rain-garden (Japanese koto & shamisen chamber, A minor pentatonic), flashpoint (melodic hardcore, D minor), river-of-drums (West African highlife 6/8, G major).
- **Full toolchain receipts and briefs** — `samples/20-track-album/build-album.mjs` (`write`, `check`, `build`, `briefs`, `gates`, `report`) drives validate-script, script `--auto-repair`, inspect, audit `--audio`, improve, mix-doctor `--fix`, final audit `--audio`, render `--midi` and compose + surgical `edit` briefs for every track.
- **Complete coverage** — `samples/20-track-album/coverage.json` covers all 56 instruments, 15 patterns, 8 modes, 3 meters and 6 spaces; `renders/` holds 20 WAV, 20 `_beats.json` and 20 `.mid` files.
- **Album listening guide** — `samples/20-track-album/LISTENING-GUIDE.md` gives the niche, key, meter, tempo, time and render path for all 20 tracks, linked from `samples/20-track-album/README.md`.
- **Launch-ready project files** — added `LICENSE` (MIT), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/` (bug report, feature request, config) and `.github/PULL_REQUEST_TEMPLATE.md`; `docs/RELEASES.md` gives release notes for every version from `v1.0` to `3.17.0`; `package.json` now carries the license, author, repository, homepage, bugs and description fields; `README.md` links the new files.

### Changed
- **Design tokens** — `src/index.css` is rebuilt around semantic roles (`--surface-{page,deep,panel,raised,well}`, `--ink-{1,2,3}`, `--ink-page-{1,2,3}`, `--signal-{live,warn,danger}`, `--ch-{drums,bass,hook,pad,aux}`, `--accent` / `--accent-soft` / `--on-accent`) exported to Tailwind through `@theme`; the legacy `deck-*` / `muted` / `ink` / `accent` names alias into the new layer so existing markup keeps compiling.
- **Skins re-point surfaces only** — all six persona skins and four finish variants now override surfaces, accent and page ink; signal colours and the channel band stay fixed, so "green means playing" and a lane's identity survive a skin change.
- **Matte page** — the decorative radial glow and scanline texture are gone (the stage is the only lit object), body text is 14px, focus rings use `accent-soft`, and range-input, scrollbar and selection chrome come from the palette.
- **Shell geometry tokens** — `--app-header-h`, `--master-bar-h` and `--stage-wash` are published so no surface hard-codes a sticky height.
- **Version aligned to the latest milestone** — `package.json` and `package-lock.json` now report `3.17.0`, matching this changelog and `docs/RELEASES.md`; the Agent Bridge toolchain version stays `2.1.0`.
- **README screenshots** — fresh screenshots of the current build in `docs/screenshots/` (Studio, 3D club stage, Mixer, Sonic DNA, Sound library, Projects) are embedded in a new `README.md` Screenshots section.
- **Release tags and beta status** — version tags from `v0.1.0` to `v3.17.0-beta.1` mark every release in `docs/RELEASES.md`; the current version is named `3.17.0-beta.1` (beta, testing) in `package.json`, `README.md` and the release notes.
- **Release tags workflow** — `.github/workflows/release-tags.yml` creates and pushes any missing tag from `v0.1.0` to `v3.17.0-beta.1` on GitHub (on push to `main` for that file, or by hand with `workflow_dispatch`), so the tags get published without local git credentials.
- **Release workflow** — `.github/workflows/release.yml` publishes the GitHub Release for `v3.17.0-beta.1` as a pre-release with the notes from `docs/RELEASES.md` and this changelog.

### Fixed
- **White on accent** — `--on-accent` resolves per skin (5.75–13.86:1) instead of a hard-coded white that failed AA in every persona (1.37–3.44:1).
- **Cream-skin legibility** — the `lofi` / `vintage-tape` page turns text dark wherever prose sits on the page itself (13.97 / 7.76 / 4.89:1), panels stay opaque over cream, and the page footer no longer renders light-on-light.

### Removed
- **50-track sample album** — deleted `samples/50-track-album/` (scripts, songs, briefs, reports, renders and builder) and updated `README.md`, `samples/README.md` and `skills/pulsedeck-scripter/SKILL.md` to point at the 20-track album.
- **Regression test fixture** — the improve-regression guard test in `tests/auditFixes.test.ts` now reads `tests/fixtures/improve-regression-song.json`, built from the neutral `tests/fixtures/improve-regression-script.json` (`BRASS WALL`) instead of a deleted sample-album song.
- **Agentic music & instruments plan** — deleted the old planning document and removed its link from `README.md`.

## [3.16.4] — 50-Track Sample Album Renders Rebuilt by the Builder

### Changed
- **Renders genuinely regenerated** — deleted `samples/50-track-album/renders/` and ran `samples/50-track-album/build-album.mjs build --from 1 --to 50 --force` (4 parallel ranges). It wrote all 150 files (50 WAV, 50 `_beats.json`, 50 `.mid`) fresh into `samples/50-track-album/renders/` with no writes to `.pulsedeck/renders/50/`; all 50 tracks passed the final `audit --audio` gate.
- **Album data refreshed from the rebuild** — regenerated songs, reports, `final-gates.json` and `README.md` from the new build (the ARP density fix changed the 18 arp-based sample tracks); the builder report command and tracked-renders wording stay in sync.

## [3.16.3] — 50-Track Sample Album Renders Tracked in Repo

### Changed
- **Renders committed with the sample album** — the 150 rendered files (50 WAV, 50 `_beats.json`, 50 `.mid`, about 701 MB) moved from the git-ignored `.pulsedeck/renders/50/` to `samples/50-track-album/renders/` so all sample music tracks and their audio live together in the repo.
- **Builder writes renders into the sample folder** — `RENDERS` in `samples/50-track-album/build-album.mjs` now points at `samples/50-track-album/renders`; `samples/50-track-album/README.md`, `samples/README.md` and report paths were updated to match.

## [3.16.2] — E2E Fixes: Clamped Menus, Stable Bridge Stream & Pin Persistence

### Fixed
- **Arrangement context menu overflow** — `ArrangementTimeline` (`src/components/ArrangementTimeline.tsx`) now measures the menu with `useLayoutEffect` and clamps its left/top with the real height and width (8 px margin) plus a viewport `maxHeight` and `overflow-y-auto`; the old fixed 260 px height estimate let the 400 px tall menu run past the bottom edge.
- **Bridge panel stuck at "connecting"** — `useStageNarration` (`src/hooks/stageNarration.ts`) and `useDeckHistory` (`src/hooks/useDeckHistory.ts`) returned fresh callbacks on every render, so the `useAgentBridge` effect closed and reopened `/agent/stream` in a loop and the security panel never loaded. Both hooks now return `useCallback`-stable functions; `tests/stableCallbacks.test.ts` guards the identities.
- **Stale library re-hydrate reverted edits** — `persistProjects` / `writeMergedLibrary` / purge and restore (`src/state/projectLibrary.ts`) now stamp local writes with a revision and send the merged record to `subscribeLibrary`; `deckEffects` (`src/hooks/deckEffects.ts`) applies the newest local merged record directly and only re-hydrates on remote tab notices, so a pin after undo is no longer overwritten by an older async hydrate.
- **Pin change lost in merge** — `togglePinnedProject` (`src/hooks/useProjectLibraryState.ts`) bumps `savedAt`, so `mergeSavedProjects` prefers the pinned copy over an older stored copy with the same timestamp.
- **E2E pin race** — `tests/e2e/stage-and-studio.mjs` now waits for the `Unpin` action before reading the row text instead of sampling between renders.

## [3.16.1] — Sample Album, Repair Regression Guard & ARP Density Fix

### Fixed
- **ARP density ignored** — `compileSongScript` (`src/music/script.ts`) now thins non-downbeat `arp` steps with the part `density` (the first step of each bar always stays), matching `eighths`; previously a low-density arp always emitted every other 16th note and could push songs past the 600-note gate.
- **`improve` saved regressed songs** — `improveTool` (`server/tools.ts`) now compares the repair result with the loaded song and keeps the original when repair adds gate failures or breaks a passing song (`keptOriginal: true`, rejected audit under `rejected`, `repairs: []`); the CLI `improve` output (`cli/main.ts`) reports the kept original and the rejected clash. This stops the phrase pass from shipping a song that fails `clash <= 0.45` or the note gate.

### Added
- **50-track sample album** — moved the album builder, 50 SongScripts, 50 compiled songs, 13 briefs, reports, discovery data, coverage and `final-gates.json` to `samples/50-track-album/` (renders stay local in `.pulsedeck/renders/50/`); updated `samples/50-track-album/build-album.mjs`, `samples/README.md` and the root `README.md` link.
- **Focused regression tests** — `tests/musicExpressiveness.test.ts` checks arp density thinning and downbeats; `tests/auditFixes.test.ts` checks `improveTool` keeps a passing song when repair regresses clash.

### Changed
- **Skills and guides updated from the album pass** — `skills/pulsedeck/SKILL.md`, `skills/pulsedeck/GUIDE.md`, `skills/pulsedeck-scripter/SKILL.md`, `src/music/scriptGuide.ts` and `docs/SONG-SCRIPT.md` now document `role: "melody"` for melody coverage, the 200–600 note budget with dense `arp`/`eighths` and 6/8 double-hit patterns, `improve`'s `keptOriginal` fallback, and the final `audit --audio` after all edits.

## [3.16.0] — Full-Stack Audio, Music, UI/3D Stage, Persistence, Security & Build Upgrades

### Fixed
- **Offline export parity & limiter/true-peak DSP** — `renderSongExport` (`src/audio/wavExporter.ts`) now calls `rack?.duck(time, project.sidechain)` for dynamic-channel sidechain pumping, avoids double peak attenuation when limiting is active, re-measures `loudnessLufs` post-limiter, routes `project.acoustics` via `renderUniversalExport`, and adds `dryStem` in `renderStemBundle` to bypass master tape/compressor/limiter/crackle; `TruePeakLimiter.peakOf` (`public/worklets/true-peak-limiter.js`) and `applyLookaheadLimiter` (`src/audio/limiter.ts`) now use 4× Catmull-Rom cubic inter-sample peak interpolation.
- **Worklet scheduling, per-channel ducking & node leaks** — `PolyBlepSynth` (`public/worklets/polyblep-synth.js`) queues future `message.time` events in a pre-allocated ring buffer and applies `message.accent`; `ChannelRack` (`src/audio/channelRack.ts`) isolates `duckUntil`/`lastDuckDepth` per channel and forwards `microOffset`; `AtmosPad.dispose()` (`src/audio/voices/atmosPad.ts`) cleans up chorus LFOs via `ChannelInstrument.teardownVoices()`, and `src/audio/voices/drums.ts` caches per-context `WaveShaperNode`s and the 6-oscillator cymbal cluster buffer.
- **Cross-boundary tick jitter, `arp` modulo & transitions parity** — Replaced raw `note.tick` jitter in `src/music/composer.ts` (`throughCompose`) and `src/music/patternSearch.ts` (`refineComposedProject`) with `musical.humanize`, `musical.grooveTemplate`, and `note.expression.microOffset`; fixed negative modulo indexing in `src/music/script.ts` (`arp`); updated `planBarTransition` (`src/audio/voices/transitions.ts`) with `hasDrumsOverride` and routed transition FX into `musicSum` in both `AudioEngine.ts` and `wavExporter.ts`.
- **IndexedDB trash purge/restore & disk sync safety** — Added `purgedIds`/`restoredAt` tombstones, serialized `runLibraryTransaction`/`enqueueLibraryOp`, awaited `hydrateLibrary()`, and `localStorage` trash/notification fallback in `src/state/projectLibrary.ts`; updated `pushLibraryToDisk()` and `syncLibraryWithDisk()` (`src/state/librarySync.ts`) to map `diskPath` by `id` instead of positional index, shared `buildIdByPath()` with `findDiskConflicts()`, and made `documentKey()` use deterministic sorted-key JSON (`canonicalJson`).
- **Migration clamping defaults & lane projection** — Fixed `sanitizeUniversalProject()` (`src/state/migrations.ts`) to supply sane defaults (`bpm: 120`, `filterHz: 18000`) and enum guards instead of clamping `NaN` to `60 BPM`/`60 Hz`, preserved v3.10 tracker expressions across `stepsToNoteEvents`/`noteEventsToSteps`, fixed `syncUniversalFromLegacy()` (`src/state/universalProject.ts`) to use `LEGACY_LANE_DEFINITIONS`, and updated `updateTrackChannel()` to bump `updatedAt` and wrap out-of-range ticks.
- **Bridge containment, auth, CORS & UTF-8 body parsing** — Added `isInsideDir()`, `checkWorkspaceSongPath()`, `safeTokenEqual()`, `isAuthorizedRequest()`, and `corsHeadersFor()` in `server/securityInfo.ts`; enforced workspace path containment and constant-time `PULSEDECK_TOKEN` / loopback CORS across `server/agentBridge.ts` and `server/standalone.ts`; buffered `Buffer[]` chunks in `readJson()`.
- **3D stage leaks, theme sync & PlayAlong 60Hz loop** — `ClubStage3D.tsx` now calls `VRMUtils.deepDispose` on avatar swap/unmount, disposes scene geometries/materials/textures, dynamically syncs skin `accent`/`accentAlt`, gates RAF with `document.hidden` + `IntersectionObserver`, throttles reduced-motion idle frames, and limits hard cuts to `drop`/`impact`; `PlayAlongGame.tsx` quantizes `onHypeChange`, syncs `loopTargetRef`, uses real `dt`, and adds `touch-none`.

### Added
- **Acid 303 & extended drum synthesis** — Added `Acid303Voice` (`src/audio/voices/acid303.ts`), wired `acid_303` (`src/audio/instrumentCatalog.ts`) and `glideFromHz`/`accent` (`HybridVoiceManager.ts`, `samplerVoice.ts`), and added `'rim'`, `'tom'`, `'ride'`, and `'crash'` voices in `src/types/universal.ts` and `src/audio/voices/drums.ts`.
- **Groove pockets, expression wiring, voice leading & musical arrangement** — Wired `grooveTemplate`/`humanize`, `glide`, `ratchet`, `probability`, `strumMs`, `vibratoDepth`, and `articulation` across `composer.ts`, `patternSearch.ts`, `script.ts`, and `src/music/recipes/index.ts`; added open/drop-2 mud penalties in `voiceLeading.ts`, guide-tone preservation in `thinMaskedParts`, chord-aware lead strong beats, rhythmic guide-tone `counter` answers, `turnaround` drum fills in `script.ts`, and `buildArrangementAutomation` + `transitions: true` across the 13 rebuilt `templates/genres/*.json`.
- **DAW ergonomics, shortcuts, command palette & accessibility** — Added `useEnginePlayhead`, `useModalFocusTrap`, `useStudioShortcuts`, `useExportActions`, `useAgentBridge`, and `useProjectLibraryState` alongside `useStudioDeck.ts`; upgraded `PianoRoll.tsx` (live playhead, duration resize handles, `Cmd/Ctrl+A`, arrow nudge/transpose, right-click delete), `ArrangementTimeline.tsx` (container-level automation drag, interactive section track-casting toggles, pointerup resize commit), `InstrumentPalette.tsx` (`>` command mode), `AppHeader.tsx` (`?` shortcuts cheatsheet), and inline strip preset naming + double-click slider resets in `MixerWorkspace.tsx` / `TrackMixer.tsx`.
- **Tests** — Added `tests/audioParityAndWorklets.test.ts` (9/9), `tests/musicExpressiveness.test.ts` (6/6), `tests/uiUpgrades.test.ts` (7/7), `tests/stateAndSyncFixes.test.ts` (6/6), and `tests/bridgeSecurityAndCli.test.ts` (5/5).

### Changed
- **Eliminated 16th-note app re-renders & reduced initial bundle** — Split playhead subscriptions into `useEnginePlayhead`, memoized `useStudioDeck` handlers/knobs, converted `MasterOutput`/`MasterStrip` meters to DOM refs without idle polling, lazy-loaded secondary workspaces/modals/PlayAlongGame (`src/App.tsx`, `VisualStage.tsx`), and added `manualChunks` in `vite.config.ts` (`index` 547.15 kB, zero chunk warnings).
- **MCP/CLI parity & faster test/version scripts** — Synced `server/mcp.ts` schema (`persona`, `tailSec`, all 7 surgical `editTool` ops, token forwarding via `pushProjectToBridge`), wired `--live` and `printHuman` formatting in `cli/main.ts`, extended `scripts/verify-versions.mjs` through `3.15` with Windows `taskkill` cleanup, and parallelized unit suites in `scripts/run-tests.mjs` (plus `--unit-only`).

## [3.15.0] — Music Composition & Audio Engine Upgrades

### Added
- **Genre-specific drum turnarounds & fills** — `turnaround` in `src/music/rhythm/grooves.ts` and `src/music/composer.ts` adds alternating section-end fills that preserve the kick pulse.
- **Kick-locked bass & melodic phrasing** — `developBass` (`src/music/composer.ts`) locks bass attacks to performed kicks with octave jumps, fifths, and scale-aware pickups; `phraseMotif` (`src/music/melody/phrase.ts`) and `generatedLead` (`src/music/composer.ts`) add call-and-response phrasing, inverted motifs, and melodic cadences.
- **Chord extensions & voice leading** — `colourChord` (`src/music/harmony/progressions.ts`) and `firstAtOrAbove` / `voiceLeadChord` (`src/music/voiceLeading.ts`) support sevenths, ninths, and `sus2`/`sus4` voicings.
- **Analog warmth & drum transient upgrades** — `src/audio/voices/drums.ts` (`triggerKick`, `triggerClap`, `triggerHat`, `saturationNode`, `drumCurve`) adds a 44 Hz sub-body kick, stronger snare shells, velocity-responsive hats, and per-hit saturation isolation; `src/audio/masterBus.ts` (`buildMasterConditioning`, `butterworth`, `warmthCurve`) adds a phase-aligned crossover and soft saturation with a sub-0 dBFS ceiling.
- **Tests** — `tests/compositionUpgrade.test.ts` (4/4) and expanded `tests/audioQualityPhase1.test.ts` (11/11).

## [3.14.x] — Follow-ups 1–10 after Mix Doctor

Ten ranked follow-ups, each committed separately with its own focused test.
Racksmith is the pattern source for items 2, 6, 9 and 10; it has no licence,
so only maths, rules and UI patterns were taken and written fresh.

### Fixed
- **DNA pill on phones (3.14.11)** — the Sonic DNA popover in
  `src/components/TopBar.tsx` ran past the bottom of the screen at phone width,
  so the Finish buttons and Reset were out of reach. The panel now caps its
  height (`max-h-[calc(100dvh-10rem)]`) and scrolls inside itself. Found by a
  visual pass over all four finish skins (Studio Dark, Winamp ’98, TE Silver,
  Vintage Tape) at 1440 px and 375 px: no text contrast failures, no
  horizontal overflow.
- **Export cast contract (item 1, 3.14.1)** — `renderSongExport` in
  `src/audio/wavExporter.ts` now throws when dynamic channels are present
  without a `sectionActivity` cast, and when the cast and section row counts
  differ, instead of silently bouncing a muted channel. `renderUniversalExport`
  stays the safe wrapper that derives the cast. `tests/exportCastContract.test.ts`.

### Added
- **Mix Doctor agent tool (item 2, 3.14.2)** — `mixDoctorTool` in
  `server/tools.ts` renders the song headlessly, decodes the WAV in
  `server/render.ts` (`decodeWavSamples`), and scans it with the same
  `analyzeMixFaults` rules. Exposed as MCP `pulsedeck_mix_doctor`, CLI
  `mix-doctor`, and `fix: true` applies patches, saves, and re-renders.
  `tests/mixDoctorTool.test.ts`.
- **Mix Doctor listen switch (item 3, 3.14.3)** — a live-only `stripPreview`
  override in `ChannelRack` lets the panel A/B the saved strip against the raw
  channel and the EQ-fixed preview; the saved project never changes.
  `AudioEngine.setChannelStripPreview`, `tests/stripPreview.test.ts`.
- **Master fault suspect (item 4, 3.14.4)** — the master scan sweeps every
  dynamic channel analyser with the same fault rules; `masterFaultSuspect`
  qualifies only channels showing that fault kind and the hottest Goertzel
  level wins, so the master pill becomes a "likely \<channel\>" button.
  `tests/mixDoctor.test.ts`.
- **EQ strip presets (item 7, 3.14.7)** — `StripPreset` in
  `src/audio/channelStrip.ts`: six built-ins (Flat, Kick pocket, Sub clean,
  Lo-fi soft, Vocal air, Pad wide), user presets in localStorage
  (`pulsedeck-strip-presets-v1`, max 24), `presetsForRole` puts role pockets
  first, and each dynamic channel card in `MixerWorkspace.tsx` applies them
  through `onDynamicStrip`. `tests/stripPresets.test.ts`.
- **Reference confidence gate (item 8, 3.14.8)** — `referenceMatchGate`
  (`ready | no-tempo | weak-tempo | weak-key`) at
  `REFERENCE_MATCH_MIN_CONFIDENCE = 0.35` locks Match with a reason chip in
  `ReferenceTrackCard.tsx`. Tempo confidence was recalibrated: the old formula
  read real beats at 0.18–0.27, so confidence is now normalised onset
  autocorrelation at the winning lag times onset strength (beats ~0.5+, pads
  and noise ~0). `tests/referenceGate.test.ts`.
- **Per-strip meters (item 9, 3.14.9)** — each dynamic channel's post-strip
  analyser (v3.13) now drives a meter: `rmsDbOf` / `analyserRmsDb` in
  `src/audio/loudness.ts`, `AudioEngine.getChannelLevelDb`, and
  `ChannelLevelMeter` in the dynamic cards. `tests/stripMeters.test.ts`.
- **Skin finish variants (item 10, 3.14.10)** — appearance-only variants
  (Studio Dark, Winamp ’98, TE Silver, Vintage Tape) over the learned persona:
  `effectiveSkin` in `src/dna/sonicDna.ts` swaps name/short/accent/chassis
  while the persona id, DNA scores, stage drawer and macro labels stay put.
  `data-skin-variant` CSS surfaces are scoped to the owning persona; the pin
  lives in localStorage only (`pulsedeck.skin-variant.v1`).
  `tests/skinVariants.test.ts`.

### Changed
- **Hook split (item 6, 3.14.6)** — narration (pills, cursor, feedback, flash)
  moved to `src/hooks/stageNarration.ts` and deck effects to
  `src/hooks/deckEffects.ts`; `useStudioDeck.ts` shrank 2,907 → 2,755 lines
  keeping all state, the dispatcher and public names. A browser smoke test of
  the studio shell was not run after the split (item 5) — typecheck and
  `tests/mixDoctor.test.ts` pass.

### Docs
- **Listening pass record (item 5, 3.14.5)** — `non fixable bugs(will be fixed
  later on by dev).md` records the 2026-12-14
  `tests/e2e/followups.mjs` run (14/14) and states honestly what a headless
  pass cannot verify: first-play stutter after reload, real microphone, and
  the subjective Opus-vs-WAV sound.

## [3.13.0] — Mix Doctor

Adds an audio-level inspector to the mixer: a live spectrum from each dynamic
channel's own strip tap, a local fault scan, and EQ fixes that write straight
into the channel strip the rack and the bounce already share.

### Added
- **Mix Doctor maths** — `src/audio/mixDoctor.ts` (`goertzelDb`,
  `analyzeMixFaults`, `faultFixPatch`, `eqTransferDbAt`, `fixMoveDb`,
  `faultVerdict`) measures five faults (hum, mud, 3.5 kHz harshness, sibilance,
  thin body) with a Hann-windowed Goertzel probe, and evaluates the strip's
  transfer curve with one generic RBJ `Audio EQ Cookbook` biquad builder at the
  same sections `channelStrip.ts` builds.
- **Post-strip analyser** — `ChannelRack` puts one `AnalyserNode` in series after
  every dynamic channel's strip (`getAnalyser`), exposed as
  `AudioEngine.getChannelAnalyser`; the master view reads
  `AudioEngine.getMasterAnalyser`. An analyser passes audio through unchanged,
  so the tap adds no output. The 180 Hz / 1.2 kHz / 5 kHz sections and their Q
  values live once in `channelStrip.ts` (`STRIP_*`) and both the strip and the
  Mix Doctor maths use them.
- **Mix Doctor panel** — `src/components/MixDoctorPanel.tsx` draws a log-frequency
  spectrum, the strip's EQ curve, draggable LOW / MID / HIGH handles (±18 dB) and
  fault pills with per-pin FIX and FIX ALL. It sits at the top of the Mixer for
  every dynamic channel.
- **Master view** — the Mix Doctor selector also offers the master bus. It reads
  `AudioEngine.getMasterAnalyser`, scans the whole mix and stays read-only (no
  strip to fix), so a fault on the sum names the problem without pretending to
  edit it. A removed channel falls back to this view instead of a blank panel.
- **Tests** — `tests/mixDoctor.test.ts` proves the tone level, the fault rules,
  the flat/cut/lift EQ curves, the HPF guard and the fix verdicts.

## [3.12.0] — Music playback & tracker quality (phases 1–4)

Implements `docs/MUSIC_TRACKER_QUALITY_PLAN.md`: a cleaner mix bus, expressive
voices, real tracker columns and a mastering ceiling, all shared by live
playback and the offline WAV so a bounce matches what the room hears.

### Added
- **Shared FX buses** — `src/audio/fxBuses.ts` (`buildPingPongDelayBus`,
  `delayTapSec`, `computeSidechainReleaseSec`) gives both paths a tempo-synced
  stereo ping-pong delay with a damped feedback loop.
- **Velvet reverb** — `src/audio/reverbImpulse.ts` (`createVelvetReverbImpulse`,
  `buildReverbBus`) adds a 10–35 ms pre-delay, 15 early reflections, a filtered
  velvet-noise tail and a 200 Hz wet high-pass; `createReverbImpulse` in
  `channelRack.ts` now delegates to it.
- **Master conditioning** — `src/audio/masterBus.ts` (`buildMasterConditioning`,
  `applyMasterGlue`) inserts a 25 Hz sub-sonic guard and a <120 Hz bass-mono
  crossover before the tape chain, with gentler glue compressor defaults.
- **Tracker expression** — `src/music/trackerExpression.ts`
  (`expandTrackerEvent`, `deterministicRoll`, `ratchetVelocities`) expands
  micro-timing, probability, ratchets and humanise deterministically;
  `src/music/groove.ts` gains six curated `GROOVE_TEMPLATES`.
- **Voice leading** — `src/music/voiceLeading.ts` (`voiceLeadChord`) searches
  every inversion and octave inside the register and keeps the closest voicing.
  It is the single implementation: `theory.ts` delegates to it for the composer
  and song script, and the pad lane (`legacyLanes.ts`) uses it directly.
- **Mastering** — `src/audio/limiter.ts` (`applyLookaheadLimiter`,
  `softCeilingCurve`, `prepareLimiterWorklet`) holds −1.0 dBTP offline and live.
  `AudioEngine` swaps its soft-ceiling shaper for the lookahead worklet as soon
  as the module loads and reports the result through `getVoicePaths()`, so a
  host without AudioWorklet keeps the shaper instead of losing the ceiling.
- **PolyBLEP lead** — `public/worklets/polyblep-synth.js` now drives the `saw`
  hook voice (`LegacyLaneUnit`), with `src/audio/voices/polyblepVoice.ts`
  falling back to the native saw lead offline and on old browsers. The worklet
  renders saw, square and pulse (`shape` / `pulseWidth` messages), all three
  proven in Chromium.
- **MIDI parity** — `src/audio/midiExporter.ts` (`trackerHits()`) expands
  groove, probability, ratchets, strum and micro-timing with the same
  `expandTrackerEvent()` the live rack and the WAV bounce use, for the four
  lanes and for dynamic channels.
- **Tests** — `tests/audioQualityPhase1.test.ts`, `tests/expressiveVoices.test.ts`,
  `tests/trackerExpression.test.ts`, `tests/voiceLeading.test.ts` and
  `tests/masterLimiter.test.ts`.
- **Browser proof** — `tests/e2e/worklets-and-tracker.mjs` loads both real
  worklet modules in Chromium (`npm test` runs it), asserts the worklet branch
  instead of the native fallback, and drives every new tracker control at
  375 px and 1440 px through the autosaved session and a reload.

### Changed
- **Note expression reaches the voices** — `HybridVoiceManager.ts` keeps one
  velocity per chord tone, honours strum, staccato, accent, bend, vibrato and
  glide; `channelRack.ts` forwards `NoteEvent.expression` and expands tracker
  columns for playback and export alike.
- **Velocity shapes timbre** — `metallicHook.ts`, `titan808.ts`, `atmosPad.ts`
  and `drums.ts` map velocity to filter, FM index, click and decay; the pad now
  uses a per-chord filter and LFO-modulated chorus, and the hats use the
  6-oscillator metallic cluster with a closed-hat choke group.
- **Sample packs** — `localSamples.ts` decays upper harmonics faster, renders
  plucked strings with Karplus-Strong and splices loops on zero crossings;
  `samplerVoice.ts` uses those loop points and a velocity filter attack;
  `smplrLoader.ts` loads 16 major-3rd zones instead of six octaves.
- **Composer voice leading** — `composer.ts` (`voiceLeadHarmony()`) re-voices
  consecutive chords in pads, keys, strings and choir through `voiceLeadChord()`
  after the ensemble/refine pass, inside one octave of where they were written.
- **Live LUFS window** — `LoudnessMeter.tsx` keeps a rolling 3 s ring of master
  analyser frames and measures it with `shortTermLufs()` (`SHORT_TERM_SEC`), so
  the short-term number integrates a phrase instead of one 46 ms frame.
- **Mastering cost** — `applyLookaheadLimiter` builds its lookahead envelope
  with a three-pass block max (`forwardMax`) instead of rescanning the window
  per sample: 1182 ms → 75 ms on a 30 s stereo bounce (identical output), and
  the limiter worklet keeps its required-gain values in a monotonic queue.
- **Schema** — `StepEvent` gains `microOffset`, `probability`, `ratchet`,
  `ratchetSlope` and `strumMs`; `NoteExpression` gains `probability`, `ratchet`,
  `ratchetSlope` and `strumMs`; `SongProject`/`MusicalConfig` gain
  `grooveTemplate` and `humanize`, preserved by `migrations.ts`.
- **Studio UI** — `LaneEditor.tsx` adds per-step ratchet, probability,
  micro-timing and pad strum; `PianoRoll.tsx` adds Glide/Strum/Probability/
  Ratchet toggles for the selection; `MacroRack.tsx` adds the groove template
  selector and the humanise slider next to the swing macro.

### Fixed
- **Double sidechain ducking** — dynamic channels are ducked once by their own
  `sidechainAmount`; the shared bus only ducks the four shipped lanes.
- **Linear sidechain pump** — the duck now recovers exponentially over a
  tempo-synced 8th note (110–280 ms) in `AudioEngine.ts`, `channelRack.ts` and
  `wavExporter.ts`.
- **808 phase cancellation** — `titan808.ts` steals the previous body over 6 ms
  instead of stacking sub notes.
- **Groove and humanise lost on autosave** — `syncUniversalFromLegacy()` now
  carries `musical.grooveTemplate` and `musical.humanize` from the deck
  projection, so a reload no longer resets the pocket to straight.
- **Tracker columns lost on load** — `normalizeLegacySteps()` now keeps
  `microOffset`, `probability`, `ratchet`, `ratchetSlope` and `strumMs`, so the
  four shipped lanes no longer forget their tracker settings after a save and
  reload. Default values still stay out of the document, so older projects read
  back byte-identical.
- **Delay feedback loop** — the delay and reverb returns feed a dedicated
  `musicSum` node, so the graph is not one long feedback cycle.

## [3.11.0] — Cast-aware repair, section clash, 6/8 grooves and toolchain freshness

Fixes composition, audit, repair, and CLI toolchain defects uncovered during
multi-genre SongScript production, and brings the agent skills and SongScript
documentation up to date with the 96-key engine.

### Added
- **Multi-genre sample tracks** — added `samples/` (`samples/README.md`,
  `samples/scripts/`, `samples/songs/`, `samples/renders/`) with five complete
  tracks across Jazz, Orchestral, Phonk/Electronic DSP, `6/8` Arena Rock, and
  World Fusion alongside `examples/` and `templates/genres/`, and linked them in
  `README.md`.
- **Toolchain freshness & lock helper** — `scripts/tool-freshness.mjs`
  (`newestToolInputMtimeMs`, `isToolchainStale`, `ensureToolchainBuilt`) keeps
  `dist-tool/` current across `scripts/deck.mjs` and `scripts/mcp.mjs`,
  redirecting rebuild output to stderr so JSON/MCP stdout stays clean.
- **Orchestral timpani compilation** — `foldToRange` and `emitTimpaniBar` in
  `src/music/script.ts` generate pitched chord roots and fifths in `[36, 57]`
  (with high-energy cadence/roll accents) instead of GM drum-kit notes.
- **Preserved style metadata** — optional `ProjectMetadata.style` in
  `src/types/universal.ts` is retained across `composeSong` (`src/music/composer.ts`),
  `compileSongScript` (`src/music/script.ts`), and `migrateProject`
  (`src/state/migrations.ts`) while keeping the six UI `persona` skins.
- **Regression tests** — new test cases in `tests/toolchain.test.ts`,
  `tests/auditFixes.test.ts`, and `tests/script.test.ts` covering stale/concurrent
  `dist-tool/` builds, cast-aware repair, section/pan/register clash, temp-dir
  audio audit, `6/8` grooves, pitched `timpani`, and part ID normalization.

### Changed
- **Section-, pan-, and register-aware `audit.clash`** — `analyzeProject` and
  `buildRecommendations` in `src/music/analysis/analyze.ts` (`notesInWindow`,
  `meanMidiPitch`, `sectionStepStrengths`, `pairAttenuation`,
  `sectionSpectralClash`) score clash per section over active pitched channels,
  attenuated by stereo pan separation and MIDI octave distance, and skip
  `shift_octave` recommendations for drums/percussion or instruments with `< 12`
  semitones of headroom.
- **Compound `6/8` grooves** — `src/music/script.ts` routes `power` and
  single-chord `comp` to `[0, 1.5]`, `strum` to `[0.5, 2]`, and drum patterns to
  a two-pulse `6/8` grid with six eighth-note hats.
- **Agent skills & SongScript docs** — updated `skills/pulsedeck/SKILL.md`,
  `skills/pulsedeck-scripter/SKILL.md`, `skills/pulsedeck/GUIDE.md`, and
  `docs/SONG-SCRIPT.md` for all 96 keys (12 roots × 8 modes), `6/8` timing,
  register/pan guidance, cast-aware `--auto-repair`/`improve`, `audit --audio`,
  and `render --midi`.

### Fixed
- **Cast-aware `fillSilentBars`** — `src/music/repair.ts` (`copyBarNotes`) now
  respects `section.activeTrackIds` so intentionally resting parts are not
  injected back into sections during `--auto-repair` or `improve`.
- **Clean `audit --audio` temp renders** — `auditTool` in `server/tools.ts`
  renders into an isolated `os.tmpdir()` directory (`mkdtemp`) and deletes it in
  `finally` instead of leaving stray `<title>.wav` files in `.pulsedeck/renders/`.
- **SongScript cast ID normalization** — `validateSongScript` in
  `src/music/script.ts` applies `normalizePartId` to `form[].parts` as well as
  `parts[].id`, eliminating false unknown-part warnings on camelCase IDs.
- **Concurrent `build-tool.mjs` race** — `scripts/build-tool.mjs` serializes
  parallel invocations with `.tmp/build-tool.lock`, compiles to a staging folder,
  and swaps atomically into `dist-tool/`.

## [3.10.0] — Repair, versions, import and practice tools

Closes the twelve follow-ups found after the v3.9 agentic plan: CI, one-click
repair, MIDI import, a smaller `useStudioDeck`, named versions, a metronome and
count-in, a mic take recorder, live loudness, reference-track analysis,
play-along practice tools, a compressed export and a one-call improve tool.

### Added
- **CI workflow** — `.github/workflows/ci.yml` runs `typecheck`, `npm test` and
  `build` on every push to `main` and every pull request.
- **One-click repair** — `SongAuditBadge` gains a **Fix song** button wired to the
  existing `autoRepairProject`; the repairs it applied are listed under the audit.
- **MIDI import** — `src/audio/midiImporter.ts` parses Format 0/1 files (tempo,
  meter, names, programs, PPQ scaling) and `importMidiIntoProject` adds channels;
  Projects offers **Import MIDI**.
- **Named versions** — `src/state/versions.ts` stores up to 20 full-document
  snapshots locally; the Projects workspace saves, restores and deletes them.
- **Reference-track analysis** — `src/audio/referenceAnalysis.ts` estimates BPM,
  major/minor key, confidence, peak and an eight-slice energy curve; the
  reference card can match the open song's tempo and key.
- **Practice tools** — a metronome that rides the transport and a one-bar
  count-in (`src/components/PracticeTools.tsx`).
- **Mic take recorder** — records a microphone to a local WebM/Opus file
  (`src/components/MicRecorderCard.tsx`), lists the last five takes with a
  player and a download button. Songs stay note-based; takes stay in the tab.
- **Live loudness** — `LoudnessMeter` shows short-term K-weighted LUFS, master
  peak and headroom while the song plays.
- **Play-along upgrades** — section loop, 70/85/100% practice tempo (restored on
  close) and MIDI keyboard input (`src/components/PlayAlongGame.tsx`).
- **Small Opus export** — `src/audio/compressedExport.ts` re-encodes the rendered
  WAV through the browser's Opus/WebM recorder; Export dialog gains **Small Opus**.
- **One-call agent improve** — `improveTool` / `pulsedeck_improve` /
  `npm run deck -- improve` audits, repairs and saves in one call.
- **Tests** — `tests/followUps.test.ts` covers MIDI parsing/import from a
  committed `.mid` fixture, versions, reference analysis on a committed WAV and
  compressed-file naming. `tests/e2e/followups.mjs` drives the real browser:
  MIDI upload, reference analysis, a fake-device microphone take (listed,
  decoded, downloaded) and an Opus/WebM encode decoded back to audio. It runs in
  `npm test` and as `npm run e2e:followups`; fixtures rebuild with
  `node scripts/fixtures-followups.mjs`.

### Changed
- **History hook split** — the undo/redo stack moved to
  `src/hooks/useDeckHistory.ts`; `useStudioDeck` keeps the engine side effects.
- **Docs corrected** — `non fixable bugs(will be fixed later on by dev).md` no
  longer cites retired plans or calls used libraries dead code; the only open
  defect left is the opt-in `sectionActivity` on `renderSongExport`.

### Fixed
- **Stale known-bugs list** — the four old items were already resolved; the file
  now records that and keeps only the real open compatibility gap.

## [3.9.0] — Closed-loop agents, musicality and instant instruments

Implements every phase of `docs/AGENTIC_MUSIC_AND_INSTRUMENTS_PLAN.md`
(`v3.7`–`v3.9`): agents can audit and repair a song, edit it surgically and push it
to the open studio; songs gain smooth voice leading, motif development,
transition ear candy and orchestrated anti-mud; and instruments are reachable by
`Cmd/Ctrl + K`, aliases, tags and a one-click role swap.

### Added
- **Audit tool** — `auditTool` in `server/tools.ts` returns `analyzeProject`
  measurements, `auditFailures`, `buildRecommendations` suggestions and optional
  render peak/RMS/clipping; exposed as `pulsedeck_audit` and
  `npm run deck -- audit`.
- **Bounded auto-repair** — `src/music/repair.ts` (`autoRepairProject`) runs the
  refinement pass, fills silent post-intro bars, folds out-of-range notes,
  widens flat section energy and orchestrates clash; `compose` / `compile-script`
  accept `autoRepair: true` (CLI `--auto-repair`) and report `repairs` + `audit`.
- **Live studio bridge** — `POST /agent/compose` and `POST /agent/load` in
  `server/agentBridge.ts` broadcast a `project` SSE frame that the studio loads;
  MCP gains `live: true` and `pulsedeck_push_to_studio` with a clean offline
  fallback; `load_project` is a validated `AgentAction`
  (`src/agent/actions.ts`, `src/agent/session.ts`, `src/hooks/useStudioDeck.ts`).
- **Surgical edits** — `editTool` now supports `transpose_section`,
  `set_section_energy`, `regenerate_part`, `humanize_track`, `set_track_mix`
  (volume, pan, EQ, HPF, sends) and `edit_notes` via `src/music/noteEditing.ts`.
- **Voice leading & harmony** — `voiceLeadChord` in `src/music/theory.ts`; the
  SongScript compiler voice-leads chord parts and accepts `slashBassDegree`,
  `harmonicRhythm` and new progressions (`pop_pedal`, `jazz_backdoor`,
  `pop_borrowed`, `cinematic_pedal`) in `src/music/harmony/progressions.ts`.
- **Motif engine** — `createMotif`, `developMotif`, `motifPlan` in
  `src/music/melody/phrase.ts`; generated leads develop one seed motif with
  sequence, inversion, rhythmic variation and an octave lift
  (`src/music/composer.ts`).
- **Transition ear candy** — section-entry crash/impact hits join the existing
  fill in `throughCompose` (`src/music/composer.ts`).
- **Orchestrated anti-mud** — `thinMaskedParts` now spreads pan, adds a 160 Hz
  high-pass and thins dense chords before any note drop (`src/music/patternSearch.ts`).
- **Iterative prompt editing** — `isEditPrompt`, `applyPromptEdits` and
  `parsePromptInstruments` in `src/music/promptComposer.ts`; `PromptComposerBar`
  shows a Plan → Diff → Apply / Cancel card and `useStudioDeck` applies the edit
  instead of replacing the song. `AdaptivePreferences` now breaks ties.
- **Semantic instrument catalog** — `aliases` and `tags` on every instrument
  (`src/types/instruments.ts`, `src/audio/instrumentCatalog.ts`) with
  `rankInstruments` / `searchInstruments` ranking used by the vault, palette and
  `instrumentsTool`; multi-instrument prompt casting uses the same data.
- **`Cmd/Ctrl + K` quick palette** — `src/components/InstrumentPalette.tsx` with
  fuzzy search, arrow keys and auto-audition; `Shift+Cmd/Ctrl+K` swaps the
  selected track; wired in `src/hooks/useStudioDeck.ts` and `src/App.tsx`.
- **Inline quick swap & pre-warming** — `InstrumentRack` offers a role-filtered
  one-click swap; `SmplrLoader.prewarm` and `AudioEngine.prewarmInstruments`
  cache a song's soundfonts before playback.
- **Verification** — `tests/agentLoop.test.ts`, `tests/songQuality.test.ts` and
  new CLI/MCP/bridge checks in `scripts/verify-tool.mjs`.

### Changed
- **SongScript develops one motif** — `lead` parts now follow a seeded 2-bar
  motif through `developMotif`, lift it in high-energy and final sections, and
  `counter` parts answer with short notes in phrase rests (`src/music/script.ts`).
- **Borrowed harmony is playable** — `harmony.borrowed` / `borrowedDegrees`
  voice a major-quality borrowed chord, and `progressionHarmony` exposes the
  progression's borrowed, slash-bass and harmonic-rhythm metadata.
- **Octave separation before panning** — `thinMaskedParts` first lifts or drops a
  clashing inner part by an octave inside its `noteRange`, then pans and
  high-passes it (`src/music/patternSearch.ts`).
- **Ensemble hover pre-warm** — `EnsembleBar` asks the engine to pre-warm an
  ensemble's soundfonts on hover; `AudioEngine` queues ids until the audio graph
  exists, then loads them (`src/audio/AudioEngine.ts`).
- **One scripter skill** — `skills/pulsedeck-music-scripter` was removed;
  `skills/pulsedeck-scripter/SKILL.md` is the single authoritative skill and
  `README.md` links to it. `npm run verify:tool` still checks it.
- **Compose/compile summaries** — repaired songs report the post-repair summary
  shape, so CLI and MCP consumers see the real bars, tracks and notes.
- **Mix strip patches** — `updateTrackChannel` now applies `strip` and no longer
  adds an `undefined` key (share links stay byte-identical).

### Fixed
- **Palette shortcut now toggles** — a second `Cmd/Ctrl+K` closes the open
  palette (Escape and the close button still work), matching the footer hint.
  The shortcut is handled before the text-input guard, so it also fires while
  the palette's own search box has focus; covered by `paletteWalk` in
  `tests/ui.test.ts` and the browser suite in `scripts/e2e-studio.mjs`.
- **Dev server ignores caches** — `vite.config.ts` keeps `.cache` and `.tmp` out
  of the watcher, so the recursive browser-deps symlinks cannot crash `npm run dev`.
- **Mix strip never applied** — `set_track_mix` / channel strip patches were
  silently dropped by `updateTrackChannel`; they now reach the channel.
- **Instrument role swap** — a prompt swap keeps the part's role (a rhodes lead
  stays the lead) instead of changing it to the new instrument's default role.

## [3.6.4] — Document agentic, musicality, and instrument access roadmap

Audits the `d86bae2` codebase across unused files, agentic feedback loops,
composition/mix quality, and instrument accessibility, and maps the phased
implementation plan (`v3.7`–`v3.9`).

### Added
- **Architecture map & implementation plan** —
  `docs/AGENTIC_MUSIC_AND_INSTRUMENTS_PLAN.md` maps exact files and symbols for
  closed-loop `auditTool` / `pulsedeck_audit`, live MCP-to-bridge studio sync,
  surgical `editTool` operations, smooth voice leading (`theory.ts`), motif
  development (`melody/phrase.ts`), orchestrated anti-mud balancing
  (`patternSearch.ts`), and `Cmd/Ctrl + K` quick instrument access + semantic
  aliases/tags (`instrumentCatalog.ts`, `promptComposer.ts`).

### Changed
- **Documentation index** — `README.md` links
  `docs/AGENTIC_MUSIC_AND_INSTRUMENTS_PLAN.md` alongside `docs/SONG-SCRIPT.md`
  and `CHANGELOG.md`, and drops retired doc links.

### Removed
- **Completed planning docs & old milestone artifacts** — Retired
  `PLAN.md`, `docs/ROADMAP_V3.md`, `docs/AUDIT_AND_FIX_PLAN.md`, and
  `docs/P0-LISTENING.md` (already shipped and recorded in `CHANGELOG.md`),
  along with old milestone verification captures under `artifacts/`
  (`artifacts/band/`, `v0.*`, `v1.*`, `fix-*`, `repro*`, `ui-*`,
  `card-zoom*`), keeping `artifacts/templates/` for `npm run templates:audit`.

## [3.6.3] — Split the last large chunks and close the audit

`npm run build` no longer prints the chunk-size advisory, and the audit plan has
no open item.

### Changed
- **Vite chunking** — `vite.config.ts` extracts the Three.js addons
  (`three-addons` 65.9 kB) and the remaining studio dependencies (`vendor`
  33.3 kB); `three` drops from 665 to 600.5 kB and the entry chunk from 566 to
  531.7 kB, with React, icons and VRM still separate.
- **Chunk-size limit** — `chunkSizeWarningLimit: 620` records the two remaining
  chunks as accepted sizes. The Three.js core is one ESM module with no further
  split point and lazy-loads with the 3D stage (`React.lazy` in
  `src/components/VisualStage.tsx`); the two chunks gzip to 150.3 and 153.2 kB.

### Fixed
- **Audit item 27** — `docs/AUDIT_AND_FIX_PLAN.md` records the split, the
  measured sizes and the rationale, so no audit item is left open.

## [3.6.2] — The browser checks provision their own libraries

`npm test` now runs both Chromium suites on a bare image with no manual setup,
no root and no hand-built `/tmp` state.

### Added
- **Checked-in deps entry point** — `scripts/setup-browser-deps.sh` (and
  `npm run browser:deps`) provisions `.cache/browser-deps` and exports
  `LD_LIBRARY_PATH`, `FONTCONFIG_FILE`, `FONTCONFIG_PATH` and `XDG_DATA_DIRS`;
  running it again with a ready cache skips the download.
- **Fonts in the sysroot** — `scripts/browser-libs.mjs` downloads `fontconfig`
  and font packages, writes `fonts.conf` for the extracted tree and exports it,
  so Skia can build a font manager on an image with no `/etc/fonts`.

### Changed
- **`ensureBrowserDeps()` before Chromium** — `scripts/e2e-studio.mjs` and
  `tests/e2e/stage-and-studio.mjs` call it, so `npm test` provisions what the
  browser needs. It prefers working system libraries, then the cached sysroot,
  then `playwright install-deps` when root, then the rootless unpacking path;
  a half-extracted cache is rebuilt instead of trusted.
- **Cache lives in the repo** — `.cache/browser-deps` (git-ignored) replaces the
  home-directory sysroot and the hand-built `/tmp` paths; the E2E Vite servers
  ignore `.cache` so their watcher does not follow the sysroot.

## [3.6.1] — Audit fixes: stems, sync, security and the studio edges

Implements the 2026-12-10 audit (`docs/AUDIT_AND_FIX_PLAN.md`). Every phased
finding has a fix; the one deferred item is the `useStudioDeck` split, which is
an architecture refactor with no phase gate.

### Fixed
- **Stem isolation** — `renderSongExport` now treats `onlyLegacyLane: null` and
  `onlyChannelIds: null` as "none" rather than "all"; a dynamic stem carries no
  shipped-lane audio and a lane stem carries no dynamic channel
  (`src/audio/wavExporter.ts`).
- **Ducking and solo** — `ChannelRack` keeps one mute/solo/section verdict per
  channel and `duck()`, `applyAutomation()`, `wake()` and `scheduleStep()` all
  respect it, so a kick duck cannot un-mute a muted track or lift a solo
  (`src/audio/channelRack.ts`).
- **Pre-drop gap in export** — full-bar lane buffers stop at
  `transitionPlan.gapFromStep` and dynamic steps inside the gap are skipped, so
  a bounced WAV and `beats.json` match live playback (`src/audio/wavExporter.ts`).
- **Sample loader retry** — a timed-out or failed soundfont is dropped from the
  cache and its sampler disposed, so the next prepare retries
  (`src/audio/smplrLoader.ts`).
- **Stop no longer cuts previews** — a pending 80 ms `ctx.suspend()` is cancelled
  by `start()`, `playUiClick()`, `playHitSfx()` and `previewInstrument()`
  (`src/audio/AudioEngine.ts`).
- **Bridge security** — `POST /agent/render` confines `song` and `out` to the
  workspace, `x-pulsedeck-token` is an allowed CORS header, path containment is
  case-insensitive on Windows (`isInsideDir`), the static check uses a separator,
  and a query token is accepted only on `/agent/stream`
  (`server/standalone.ts`, `server/agentBridge.ts`).
- **Dev/prod parity** — the Vite plugin mounts `/api/security` and `/api/songs`
  (`server/agentBridge.ts`).
- **Library sync** — `documentKey` compares the whole schema-2 document, a push
  writes each `diskPath` back onto its row, `saveProject` keeps `diskPath` and
  `pinned`, and a restore pushes one row instead of the whole library
  (`src/state/librarySync.ts`, `src/hooks/useStudioDeck.ts`).
- **Bridge auth in the studio** — `/agent/dna` and `/agent/locks` send the token,
  SSE passes it in the query, and a non-local host probes `/api/health` before
  reporting `hosted` (`src/hooks/useStudioDeck.ts`).
- **Agent macros** — `set_macros` tweens with `{ manual: false }`, so it no longer
  locks itself and section automation out (`src/audio/AudioEngine.ts`).
- **Agent timeline log** — `arrange_timeline` captures the old section and bar
  counts before the commit, and the `/agent/dna` effect re-runs on
  `dynamicChannels` (`src/hooks/useStudioDeck.ts`).
- **Share links** — a `v: 2` payload runs through `migrateProject()` before it is
  trusted (`src/share/shareLink.ts`).
- **CLI / MCP** — `composeTool` accepts an object `lead` and the string `'false'`,
  and `editTool` keeps the project id (`server/tools.ts`); `listSongFiles`
  prefers the envelope `savedAt` (`server/songFiles.ts`).
- **Music** — `parseKey` keeps sharps and flats (`src/music/promptComposer.ts`);
  chord edits keep `pitch` and `velocity` paired (`src/music/noteEditing.ts`);
  all 13 ensembles have a recipe, `swing: 0` survives, an authored
  `section.energy` wins over the arc, and `refineComposedProject` now re-sorts,
  clamps every chord tone to its instrument range and runs a `spectralClash()`
  thinning pass that keeps at least 70% of a part
  (`src/music/patternSearch.ts`); `analyzeProject` reads that energy
  (`src/music/analysis/analyze.ts`).
- **Studio UI** — the piano roll draws/pastes on the chosen grid and no longer
  leaks MIDI listeners; the rhythm game anchors each bar once, walks section
  lengths for lookahead, and submits one score per run; the 3D stage revokes
  custom avatar URLs and reuses camera vectors; the 2D stage accepts 3-digit hex;
  the timeline renames sections inline instead of `window.prompt`.
- **Bundle** — `vite.config.ts` splits `three`, `three-vrm`, React and icons into
  their own chunks.

### Added
- **Audit regression tests** — `tests/auditFixes.test.ts` covers key accidentals,
  chord velocity pairing, grid paste, authored energy, range/sort invariants,
  spectral-clash thinning and migration clamping.

## [3.6.0] — A library that survives two tabs, a reload and a disk conflict

Closes the ten follow-ups left after phase 5, and carries the v3.5 groundwork
(bridge token, disk delete, delete undo) that shipped without its own entry. The
saved library is now one record with its trash, a change in one tab reaches the
others, and a sync writes only what changed and names every disagreement.

### Added
- **One library record with a trash** — `src/state/projectLibrary.ts` stores
  `{ projects, trash }` as the single IndexedDB record; an older plain-array
  record still reads. `mergeLibrary` keeps the newest copy per id and hides any
  id in the trash, unless the row was saved after its deletion. `pruneTrash`
  keeps the newest deletions for a week (`TRASH_TTL_MS`) at most
  `TRASH_LIMIT = 12` rows, and a second delete of the same song updates one
  entry instead of adding two.
- **Cross-tab refresh** — `subscribeLibrary` keeps a listener set per page and
  one shared `BroadcastChannel`, because a channel never delivers to itself.
  A write lands in one readwrite transaction, so a stale tab cannot drop a row
  it never saw; the other tabs re-read the record and repaint.
- **Disk conflicts** — `mergeDiskLibrary` returns `conflicts` beside the merged
  rows: a song whose document differs on both sides is reported with the side
  the merge kept (`disk` or `browser`) and the song name, and the Projects panel
  lists them under `Disk conflicts`.
- **Changed-only sync, in batches** — `selectChangedProjects` skips a row whose
  file already holds the same document, and `chunkProjects` splits a long push
  into `MAX_PUSH_BATCH = 200` rows per request.
- **Restore points** — `saveProject(name, { restorePoint: true })` snapshots the
  deck as a normal saved project; the Bridge panel lists them under
  `Restore points` and can open one.
- **Locks on the bridge** — `POST /agent/locks` takes the studio's track and
  arrangement locks, and `GET /agent` reports them in `locks` with the live
  `listeners` count, so an agent sees a lock before it writes.
- **Bridge token test** — the Bridge panel has a `Test a token` field and a
  `Check token` button; the value is tried against a guarded read and never
  stored. The panel also states how many listeners the action stream holds.
- **Pins and a saved view** — `SavedProject.pinned` lifts a row above every
  sort, and `loadProjectView` / `saveProjectView` keep the search text and sort
  under `pulsedeck.projects.view`, so the Projects panel reopens as it was left.
- **`tests/libraryV36.test.ts`** — 7 `[V3.6]` checks: merge across tabs, the
  tombstone and a later save, the trash limit and expiry, conflicts and their
  winner, changed-only push and batching, pins plus the saved view, and a disk
  delete that carries the id and reports the file it removed.
- **`tests/e2e/stage-and-studio.mjs`** gains 7d and 7e — pin, rename, a second
  delete, a reload and a trash restore; then two pages on one library (live
  refresh, a stale save, a cross-tab delete) with no uncaught page errors.

### Changed
- **A disk delete finds the file after a rename** — `deleteDiskProject(path,
  token?, id?)` sends the project id beside the path and returns `removedPath`;
  the server tries the path first and then scans `songFileWithId`, so a file
  renamed on disk is still removed and the row keeps the right path.
- **Renaming a row is a rename, not a duplicate** — `renameProject` edits the
  row in place and writes the new title to its song file when the row has one.
- **The Projects panel reads disk on open** — visiting Projects re-reads the
  disk library, so a file changed outside the studio shows up without a sync.
- **An import or update says what it replaced** — the undo bar names the action
  (`replacedReason`) instead of a bare undo, so an overwritten row is clear.

### Verified
- `npm run verify` — exit 0, **29/29**, with `3.6 ✓ PASS 7/7 suite · bridge 1/1`
  and `3.4 ✓ PASS 7/7 suite · bridge 3/3`; every earlier version still green.
- `npm test` — every suite green, 257 `✓`, 0 `✗`, including the real-browser
  run. The two-page check opens a normal second page and a deliberately deaf
  page (its `BroadcastChannel` removed before load), so the stale-tab case is
  deterministic instead of a race.
- A test control proved the first version of the stale-save check was vacuous:
  a broken merge passed it. The check was rewritten until a broken merge failed
  it.

### Limits
- The browser checks read DOM values, file contents and IndexedDB; they do not
  judge the design. Nothing here was listened to by ear.

## [3.4.0] — Roadmap phase 5: IndexedDB library, disk sync, bridge security, visual suite

Lands `docs/ROADMAP_V3.md` phase 5: the project library moves to IndexedDB with
two-way `.pulsedeck/songs/` sync, the bridge exposes its real security and LAN
facts, and a headless visual-regulation suite is added.

### Added
- **IndexedDB library** — `src/state/projectLibrary.ts` keeps the whole library
  as one atomic record, so the old 24-entry cap is gone. `localStorage` becomes
  a boot mirror/fallback, trimmed only by quota. `hydrateProjects()` merges the
  mirror with the stored list and keeps the newest copy per id.
- **`.pulsedeck.json` files** — `serializeProjectFile` / `parseProjectFile` are
  the only encoder and decoder; the Projects workspace can import a file and
  export any saved project.
- **`/api/library`** — `GET` (with `?full=1`) and `POST` in `server/agentBridge.ts`
  bridge the browser library and `.pulsedeck/songs/`. A disk row carries its
  `diskPath` and writes back in place; every write must resolve inside the
  songs directory; each file keeps its library `id` so a re-sync cannot clone it.
- **`server/securityInfo.ts`** — reports token requirement, bind host, loopback
  status, the `/api/song` path scope and the songs directory, never the token
  value. Served at `GET /api/security` (standalone) and `GET /agent/security`
  (Vite). `BridgeWorkspace` shows it with a live auth probe, the exact LAN
  command and a reverse-proxy example.
- **`tests/e2e/stage-and-studio.mjs`** — the v3.4 visual-regulation suite, run
  by `npm test` and `npm run e2e:visual`. Test hooks added: `data-live` on the
  sounding step, `data-vrm-motion`, `data-stage-skin`, `data-stage-paint-order`.
- **`tests/roadmapV34.test.ts`** — 7 unit checks for the library, files and sync
  merge.

### Verification
- `npm run verify` — exit 0, 28/28, with the browser steps actually running.
- `tests/e2e/stage-and-studio.mjs` — all assertions passed in real headless
  Chromium: paint order and canvas ink, edge-clamped menus, 8-step lane parity,
  live meter dB plus the stop clear, 2D ↔ 3D, VRM IDLE ↔ DANCE, performance-mode
  sizing, 360/375/1440 px overflow, the Bridge security panel without overflow,
  and a UI save that reloads from IndexedDB after the localStorage mirror was
  cleared. No console errors.
- `scripts/e2e-studio.mjs` — 33/33 again.
- Reproduced from a clean clone of the branch with a from-scratch sysroot:
  `npm ci` → `npm run browser:libs` → `npm run verify` exits 0 with both
  browser suites loading pages. Negative controls (paint order swapped,
  `data-live` removed) failed the matching assertions, then were reverted.

### Added for the verification
- **`scripts/browser-libs.mjs`** (`npm run browser:libs`) — builds a user-local
  sysroot for a bare image: it downloads the Debian packages with a private apt
  state (`--download-only`, no root) and extracts them outside the workspace;
  `applyBrowserLibs()` points `LD_LIBRARY_PATH`/`XDG_DATA_DIRS` at it. Both
  browser suites call it and ignore `.tmp` in the Vite watcher.

### Limits
- The suite reads DOM values, canvas pixels and audio meters; it does not judge
  the design, and nothing here was listened to by ear.

## [3.3.0] — Roadmap phase 4: stage direction, custom avatars, video capture

Lands `docs/ROADMAP_V3.md` phase 4 (L96–L107): one section-driven director for
the 2D/3D stage, user `.vrm` avatars kept in IndexedDB, synced WebM capture of
the stage, and a play-along with difficulty tiers, Web Audio hit SFX and saved
per-song scores.

### Added
- **`src/stage/stageDirector.ts`** — one pure decision per block: which of the
  four shots (Hero, Booth Close, Crowd Orbit, Drop Wide), the key-light colour
  temperature, the strobe rate, the dance intensity and the bloom. Cues outrank
  energy, so a drop cuts wide and strobes even in a short song. Also carries
  `sectionEnergy()` (authored value first, otherwise derived from the block's
  filter, drive and cast), `cueForSectionName()`, `strobeLevel()` and
  `kelvinToRgb()`.
- **`src/stage/avatarLibrary.ts`** — validates an uploaded `.vrm` (glTF binary
  magic, 24 MB cap), names it from the file, keys it by a hash of its bytes and
  stores it in IndexedDB; a browser without IndexedDB keeps the same records in
  memory instead of throwing.
- **`src/stage/stageRecorder.ts`** — one `MediaStream` with the stage canvas at
  60 fps plus a `MediaStreamAudioDestinationNode` tap on the master bus, encoded
  by `MediaRecorder` to WebM (VP9 → VP8 → plain, first the browser supports).
  Refuses with a readable message where the API is missing.
- **`src/game/rhythmScores.ts`** — per-song, per-difficulty best run. The best
  score, combo and accuracy each keep their own high-water mark, storage is
  `localStorage` with a memory fallback.
- **`tests/roadmapV33.test.ts`** — `[V3.3]` 6/6.

### Changed
- **`UniversalSection.energy`** is part of the document: `compileSongScript`
  writes its authored block energy, `migrateProject` clamps it to 0–1, the 1.0
  projection carries it and a deck sync keeps it. Older documents keep working
  through the derived value.
- **`ClubStage3D`** takes its shot, key-light temperature, ambient/rim intensity,
  strobe, bloom and dance intensity from the direction instead of a fixed shot
  list and a section-name test. The directed shot and temperature show in the
  shared stage header, so the default 2D stage is directed too. Custom avatars
  appear as chips beside SUDO and OPTIMUS, load from a file picker or a drop on
  the stage, and can be removed; the upload note clears after four seconds so it
  cannot hide the loader status.
- **`tests/fixtures/stage/fixture.vrm` is a real VRM avatar.** It is a 4.7 kB
  VRM 1.0 file — one box mesh on a 17-bone humanoid rig, with the meta block a
  VRM needs — rebuilt by `node scripts/stage-fixture-vrm.mjs`. The browser check
  can therefore prove the model loads and stands in as the DJ, not only that a
  bad file reaches the loader and falls back to the silhouette. `ClubStage3D`
  reports `data-vrm-status`, `data-vrm-meshes` and `data-vrm-height` on the 3D
  canvas for that check.
- **The 2D stage is directed too.** The canvas applies the same direction the
  3D club uses: the shot becomes a framing transform (`shotFraming` — the booth
  close pushes in, the crowd orbit sweeps side to side, the drop wide opens the
  frame), the block's energy sets a bloom halo, and each strobe flash lights the
  whole frame. Reduced motion keeps the framing and the bloom but never flashes.
  The stage element reports `data-stage-shot`, `data-stage-strobe` and
  `data-stage-bloom`, so a browser check can prove the canvas is driven.
- **`VisualStage`** computes the direction from the playing section and gains a
  `REC` control that records the stage picture with the master audio, then
  downloads `pulsedeck-stage-<song>-<stamp>.webm`.
- **`PlayAlongGame`** gains Chill / Club / Master tiers (chart density, hit
  windows, score multiplier), a short judged-hit SFX through the audio clock, a
  saved `BEST` line for the open song and a live combo/miss callback that the
  VRM dancer answers with a gesture.
- **`rhythmChart`** exports `RHYTHM_DIFFICULTIES`, `hitWindowsFor()`,
  `chartGapFor()`, `HIT_SFX` and `hitSfxFor()`; `buildRhythmBarChart` and
  `judgeHitDelta` take the tier, defaulting to the shipped `club` behaviour.
- **`AudioEngine`** exposes `getAudioContext()` / `getMasterOutput()` for stage
  capture and `playHitSfx()` for the play-along.

### Verified
- `npm test` — every earlier suite still green plus `[V3.3]` 7/7 (director
  decisions, the 2D paint that both renderers share, authored/derived energy
  with a document round-trip, avatar validation and memory storage, recorder
  naming and refusal, tier density and hit windows, saved scores). The
  real-browser check is now 32 checks and drives each v3.3 part through the
  mounted app: the 2D canvas holds the hero shot while stopped, cuts the shot
  and starts a strobe when the arrangement reaches a drop, and its measured
  brightness swings on every flash; the 3D stage shows a directed shot and
  temperature; the committed `tests/fixtures/stage/fixture.vrm` is uploaded
  through `+ VRM`, becomes a selectable chip, reaches the VRM loader, survives a
  reload from IndexedDB and is removed for good; a recording made while the
  transport runs carries `A_OPUS` as well as the video codec; and a played run is
  written to `localStorage` and shown again as `BEST` after a reload. The
  committed `.vrm` must load as a drawn model (`FIXTURE · VRM ready`, 15 meshes)
  at the DJ height on the stage, so the silhouette fallback fails the check.
- `npm run verify` — **25/25**, with `3.3 ✓ PASS 7/7 suite` and every earlier
  version still green.
- Not verified here: watching the recorded video back, listening to the hit SFX,
  a real VRM upload drawn by the GPU, touch on a phone.

## [3.2.0] — Roadmap phase 3: pro DSP, automation, live input, stems

Starts and lands `docs/ROADMAP_V3.md` phase 3 (L74–L92): per-channel mix strips,
drawable bar automation, piano-roll ergonomics, Web MIDI/QWERTY step recording,
a zero-dependency stem ZIP with 24-bit and −14 LUFS options, and an IndexedDB
SoundFont cache.

### Added
- **`src/audio/channelStrip.ts`** — one graph builder (HPF · low shelf · mid peak
  · high shelf · LPF · drive pre · soft saturator · delay send) used by
  `ChannelRack` and the offline renderer. Cutoffs are clamped under the context's
  Nyquist, which fixes silent low-sample-rate bounces.
- **`src/audio/automation.ts`** — bar envelopes for the master filter, the master
  drive and per-channel volume swells, plus clamping/normalising helpers.
  `AudioEngine.setArrangementAutomation` applies them on the audio clock and
  `renderSongExport` schedules the same values per bar.
- **`src/audio/loudness.ts`** — K-weighted integrated loudness (400 ms blocks,
  −70 LUFS absolute and −10 LU relative gates) and a peak-capped −14 LUFS
  normaliser.
- **`src/audio/zipExport.ts`** — stored ZIP writer and reader with CRC-32 and a
  real central directory, so a bundle is valid for any extractor.
- **`renderStemBundle`** — per-channel dry stems through their own strips, one
  per shipped lane, plus `master.wav`, `beats.json`, a Format-1 `.mid` and a
  `manifest.json` (bpm, meter, bars, bit depth, shared lead-in, frame counts).
- **`src/audio/liveInput.ts`** — QWERTY note layout, Web MIDI access with honest
  status, MIDI decoding, and step recording into the active channel.
- **`src/audio/soundfontCache.ts`** — IndexedDB byte cache for soundfonts,
  wired in front of smplr's CacheStorage and feature-detected everywhere.
- **`tests/roadmapV32.test.ts`** — `[V3.2]` 8/8: strip/automation in the written
  WAV, one contract for live and offline, −14 LUFS target, beat-aligned stem
  ZIP, piano-roll operations, QWERTY/MIDI recording, SoundFont cache fallback,
  and document round-trip.

### Changed
- **`TrackChannel.strip`** (3-band EQ, HPF/LPF, delay send, drive) and
  **`UniversalProject.automation`** are part of the canonical document: they are
  sanitised on load, preserved by deck syncs, carried by undo/redo and exported.
- **`src/music/noteEditing.ts`** keeps every v1.4 operation and adds the editable
  grids (with triplets), marquee selection, clipboard, transposition, velocity
  ramps and chord-progression stamping.
- **`PianoRoll`** gains the grid selector, marquee drag-select, copy/paste,
  transpose buttons, ramp, progression stamp and a Record toggle; **`ArrangementTimeline`**
  gains drawable Filter/Drive/Swell lanes; **`MixerWorkspace`** shows each
  dynamic channel's `SMPLR`/`LOCAL`/`DSP` backend, its strip summary, six strip
  controls and a Retry button; **`ExportDialog`** gains 16/24-bit, −14 LUFS and
  the stem ZIP.

### Fixed
- **Piano-roll marquee** — a drag used to draw a note instead of selecting. The
  grid cells captured the pointer, so the rectangle never grew and the release
  fell through to click-to-draw. The drag is now tracked on the grid container
  from the cell under the pointer: a press that crosses cells selects the
  rectangle and swallows the click, while a press that stays on one cell still
  draws. Releasing outside the grid also ends the drag.
- **Loudness measurement** — `renderSongExport` measured K-weighted loudness on
  every bounce even when no LUFS target was set, which cost a full filter pass
  over every sample for a number nothing read. The measurement now runs only
  when `normalizeLufs` is set (the normaliser measures while it works), so
  `MasterExport.loudnessLufs` and the stem manifest are populated only then.
- **Piano-roll toolbar** — the controls were 8–9 px and 22 px high, the `−1`/`+1`
  and octave buttons showed only a glyph or two, and at 854 px the bar wrapped to
  four rows with Record stranded next to the hint. The bar now groups controls by
  task, uses 9–12 px type and 1.5 units of padding, labels every transpose button,
  dashes disabled buttons, and hides the pointer hint below `xl`.
- **Piano-roll grid width** — sixteen steps at 24 px used 390 px of a 1152 px
  modal. The step grid now fills the modal (each step grows to `1fr`, with a
  24 px floor and horizontal scroll past it), so the roll no longer looks empty.
- **Marquee highlight** — the box used the same solid accent as real notes, so a
  covered note disappeared and the rectangle had no edge. The box is now a light
  tint with a 1 px outline per covered cell, keeps note colour visible, and the
  header shows a live `N notes in box` count while dragging.
- **Export dialog** — `−14 LUFS` sat in the same row as `16-bit`/`24-bit` and read
  as a third depth. It is now a labelled **Loudness target** group (`Off` /
  `−14 LUFS`) with a filled selected state. Body text moves from 6 px to 9 px, the
  panel scrolls inside a 92vh cap, the footer is two rows, and the two stem paths
  are named differently (`Include stems in this export` vs `Stems only`).
- **Mixer strip** — labels were 5–6 px, values had no units, the channel name
  printed twice and the backend badge sat against an unlabelled `flat` word.
  Labels are now 8–9 px, values carry `%`, `dB` or `Hz`, the name prints once, and
  the state line reads `Chain · …`.
- **Text contrast** — every changed text/background pair in the piano roll, the
  export dialog and the mixer strip was measured from computed styles at 1440 px
  and 854 px. Disabled piano-roll buttons used `opacity: 0.3`, which left their
  labels at 2.39:1; they now keep a `#a1a1aa` label (7.41:1) and stay visibly
  inactive through a dashed border instead of fading out. The lowest passing pair
  is now 4.69:1 (a selected export hint) and the rest run 4.71–15.5:1.

### Verified
- `npm run verify` — **25/25**, with `3.2 ✓ PASS 8/8 suite` and every earlier
  version still green.
- `npm test` — all suites plus the real-browser Chromium round-trip, now 12
  checks: the original mount → add → undo → redo, plus the piano-roll grids and
  Record toggle, click-to-draw, a marquee drag that shows a live count and selects
  without drawing, the export dialog's 24-bit option, its labelled −14 LUFS
  target and both stem paths, and a dynamic channel's mixer strip.
- `npm run templates:audit` — 13/13. `npm run build:tool` — pass.
- Colours were measured live in the preview host at 1440 px and 854 px, and the
  controls were viewed at both widths. Not verified here: listening by ear, a
  real external DAW import, MIDI hardware, and touch use on a phone.

## [3.1.2] — Real-browser studio check & quoted exit-criterion record

Turns the v3.0 undo/redo criterion into a browser-driven check that runs in
`npm test`, and records every v3.0/v3.1 exit criterion with the line it is quoted
from.

### Added
- **`scripts/e2e-studio.mjs`** — boots Vite, launches real Chromium through
  Playwright, mounts the studio, adds a dynamic instrument, undoes it, redoes it,
  and asserts the instrument rack after each step. It runs as the last step of
  `npm test`, so the round-trip cannot silently rot; `PULSEDECK_E2E_URL` points
  it at an already-running origin (e.g. the preview host).
- **`playwright`** as a dev dependency (browser binary installed by
  `npx playwright install chromium`).

### Changed
- **`tests/roadmapV3.test.ts`** gained `[V3.0] App.tsx stays a workspace shell
  under 600 lines`, so the line-budget criterion is guarded by a test rather than
  by a measurement in prose.
- `docs/ROADMAP_V3.md` now quotes each exit criterion with its line number
  (v3.0 L49–L51, v3.1 L69–L70) and names its backing check. The four domain
  hooks are quoted as **Scope** (L43–L44) and recorded as undone, instead of
  being described as a criterion the phase does not meet.
- `PLAN.md` and this file record the browser check and the quoted criteria.

## [3.1.1] — v3.0 and v3.1 exit criteria closed

Closes every written exit criterion in [`docs/ROADMAP_V3.md`](docs/ROADMAP_V3.md)
for phases 1 and 2; the 3.1.0 entry below records the first slice.

### Changed
- **`src/App.tsx` is a 563-line workspace shell** — the deck's state, effects
  and handlers moved verbatim into `src/hooks/useStudioDeck.ts`; `App.tsx`
  destructures that hook and renders the editor. Hook order and behaviour are
  unchanged (UI suite: every persona × 4/4, 3/4, 6/8).
- **Undo/redo restores the canonical document** — history entries now carry
  both the 1.0 `SongProject` and the `UniversalProject`, so notes, macros,
  channels, dynamic mixes and arrangement all round-trip, including tracks the
  agent, mixer or ensemble composer added or swapped. `tests/ui.test.ts`
  asserts add → undo → redo.
- **Legacy four-lane DSP moved behind `ChannelRack`** — new
  `src/audio/legacyLanes.ts` owns drums, Titan 808, Metallic Hook and Atmos Pad;
  `ChannelRack.attachLegacyLanes`/`triggerLegacy` dispatch each 16th while the
  engine resolves swing, cast and transition fills. Glide, 808 cutoff
  automation, hook voice and pad hold are unchanged.
- **The v2.6 theory libraries are the default composer body** — `composeSong`
  runs `refineComposedProject` unless `evolve: false`, and `compileSongScript`
  runs it always, so `PROGRESSIONS`, `GROOVES`, `phrasePlan`, `energyArc` and
  `humanizeFor` drive every brief, script and template with seeded determinism.
- **`GENRE_ENSEMBLES` 7 → 13** — `lofi_den`, `trap_night`, `metal_stack`,
  `pop_stage`, `house_club`, `blues_hall` added with distinct parts;
  `STYLE_ALIASES` and `STYLE_PERSONA` retargeted; README, skill, version
  verifier and count assertions updated.
- **Templates regenerated** — `templates/genres/*.json` now come out of the
  refined compiler; all thirteen still pass every audit gate.

### Verification
- `npm run typecheck`, `npm test`, `npm run verify` (25/25), `npm run
  templates:audit` (13/13), `npm run build:tool` — all pass in one run.
- `tests/roadmapV3.test.ts`: `[V3.0]` 4/4 (App under 600 lines, casting
  contract, byte-identical document/explicit-cast WAV, rack-owned legacy lanes)
  and `[V3.1]` 5/5 (brief parsing, deterministic prompt compose, live audit,
  thirteen real ensembles, default-body theory pass).

### Still open
- The four domain hooks named in the roadmap's v3.0 **Scope** (L43–L44:
  `useProjectStore`, `useAudioTransport`, `useAgentBridge`, `useSonicDna`). The
  phase's **Exit Criteria** (L49–L51) do not mention hooks: L49 asks only that
  `src/App.tsx` drop below 600 lines as a clean workspace shell, which it does
  (563 lines) with the logic in `src/hooks/useStudioDeck.ts`. The four-file split
  is therefore recorded as undone scope, not as an unmet criterion.
- Phases 3–5 (per-channel FX/automation, MIDI recording, stems ZIP, IndexedDB
  SoundFonts, stage choreography, video capture, disk sync, e2e suite).
- Not verifiable here: listening by ear, pixel layout, real pointer gestures.

## [3.1.0] — Studio composition workflow (v3.0/v3.1, first slice)

The first slice of [`docs/ROADMAP_V3.md`](docs/ROADMAP_V3.md): one casting
contract for playback and export, the renderer taking the canonical document,
and the composer plus song audit reachable from the studio.

### Added
- **One section-casting contract** — `src/audio/sectionCasting.ts`
  (`sectionActivity`, `laneActivity`, `audibleDynamicIds`) is now the only place
a  block's cast is resolved. `AudioEngine.setDynamicSectionCasts` and the live
dynamic rack read the same shape the exporter uses, so mute always outranks a
cast and an empty cast really is silent.
- **Document-native export** — `renderUniversalExport(universalProject, options)`
in `src/audio/wavExporter.ts` derives meter, persona, dynamic channels, casts and
transition FX from the document itself. The browser export and
`server/render.ts` both call it; the 1.0 `renderSongExport` overload remains for
compatibility. This closes the deferred bug “`renderSongExport` still defaults to
mute-only casts for external callers”.
- **Prompt composer** — `src/components/PromptComposerBar.tsx` +
  `src/music/promptComposer.ts`: a plain-English brief (“dark phonk 140 bpm
  24 bars F minor with trumpet lead”) compiles into the open project through the
  same `composeSong` the CLI and MCP server use. Deterministic, hyphen/underscore
  insensitive, and readable with undo.
- **Live song audit** — `src/components/SongAuditBadge.tsx` +
  `analyzeProject()` / `LIVE_AUDIT_GATES` in `src/music/analysis/analyze.ts`:
  notes/bar, melody coverage, energy contrast, 6-band spectral clash, range and
  silent-bar health for the document currently open in the studio.
- **Verification** — `tests/roadmapV3.test.ts` with two `[V3.0]` and three
  `[V3.1]` checks, including a byte-identical parity test between the
  document-native and explicit-cast WAV renders. The UI suite now asserts both
  new panels mount for all six personas across 4/4, 3/4 and 6/8.

### Still open in v3.0–v3.1
- `src/App.tsx` is still the 2.5k-line shell: `useProjectStore`,
  `useAudioTransport`, `useAgentBridge` and `useSonicDna` are not extracted yet,
  so the “under 600 lines” exit criterion is not met.
- The four legacy lanes still schedule through the engine's own DSP path rather
  than behind `ChannelRack` (their casts are unified; their routing is not).
- `GENRE_ENSEMBLES` is still 7, not the 13 the roadmap asks for, and
  `PROGRESSIONS`/`GROOVES`/`phrasePlan`/`energyArc` are wired through
  `refineComposedProject` rather than through the default composer body.

_All four items above are closed by [3.1.1](#311--v30-and-v31-exit-criteria-closed),
except the four-hook split, which remains open as v3.0 scope._

## [2.7.0] — Genre templates & scripter skill (P3)

Thirteen complete genre songs, each with a reason for every section, plus the
skill, guide, template surfaces and audit that make them reusable.

### Added
- **13 genre templates** — `templates/genres/*.json` (jazz, orchestral, opera,
  acoustic, lo-fi, phonk, trap, rock, metal, pop, house, blues, world), generated
  from `src/music/recipes/` and committed as agent-readable SongScripts. Every
  section carries a `why` note.
- **Template audit** — `npm run templates:audit` compiles all 13 and enforces
  60–120 s, 200–600 pitched notes, melody coverage ≥ 70 %, energy contrast
  ≥ 0.2, no silent bars, in-range notes; `--render` also checks peak 0.85–1.0 and
  RMS 0.12–0.28 on real WAVs. `npm run templates:build` regenerates the JSON.
- **Surfaces** — CLI `deck templates [id]` and `deck compile` (alias of
  `script`), MCP `pulsedeck_templates` plus `resources/list`/`resources/read`
  (`pulsedeck://guide`, `pulsedeck://templates`, `pulsedeck://templates/<id>`),
  and HTTP `GET /api/templates`.
- **Skills and docs** — `skills/pulsedeck-music-scripter/SKILL.md` (worksheet,
  word-to-parameter mapping, template picker, three worked examples, recovery
  table) and `skills/pulsedeck/GUIDE.md`, the long-form manual served as an MCP
  resource.
- **Verification** — four `[V2.7]` checks (13 templates with rationale, every
  template warning-free and gate-clean, determinism, committed JSON matches the
  recipe library), plus CLI/MCP/HTTP/resource checks in the toolchain gate.

## [2.6.0] — Music engine (P2)

The composition vocabulary the templates are built from, replacing hand-tuned
one-offs with shared, tested modules.

### Added
- **Harmony library** (`src/music/harmony/progressions.ts`) — ten named diatonic
  progressions (ii–V–I, pop axis, cinematic climb, Andalusian, 12-bar blues, rock
  open, modal vamp, house loop, opera cadence, raga cell).
- **Groove library** (`src/music/rhythm/grooves.ts`) — eight drum/bass grooves
  with swing amounts and a kick/bass interlock flag.
- **Melody phrasing** (`src/music/melody/phrase.ts`) — deterministic four-bar
  phrase plans (statement, response, rest, cadence) with coverage and weight.
- **Arrangement energy** (`src/music/arrangement/energy.ts`) — rise, arch,
  verse/chorus and wave arcs with measured contrast.
- **Humanisation** (`src/music/humanize.ts`) — per-genre defaults and bounded
  deterministic jitter.
- **Song audit** (`src/music/analysis/analyze.ts`) — duration, pitched notes,
  drum hits, density, melody coverage, energy delta, silent bars and range
  safety, plus the roadmap gate thresholds.
- **Humanisation fix** — jitter can no longer drag a downbeat back before its own
  bar line, which previously left phantom silent bars in audits.
- **Verification** — five `[V2.6]` checks for every library contract.

## [2.5.0] — Keys & polish (P4)

The studio stops being limited to four hard-coded scales. Every legal key is
now `root_mode` over the twelve chromatic roots and eight modes, with the four
1.0 ids preserved exactly.

### Added
- **96 keys** — 12 roots × 8 modes (major, minor, dorian, phrygian,
  mixolydian, harmonic minor, minor pentatonic, bhairav) in `src/music/scales.ts`,
  each with a full −14…+14 degree table, tonic and mode metadata. Root MIDI is
  `36 + pitch class`, so C2 = 36 and every key lives in the old register.
- **Key parsing** — `resolveScaleName()` accepts exact ids (`F#_dorian`), spaced
  or hyphenated names (`A minor`, `F# dorian`), sharps and flats (`Bb major`),
  bare roots (`E` → E minor) and bare modes (`harmonic minor` → A harmonic
  minor) while keeping every 1.0 alias (`dorian` → A Dorian, `C` → C minor
  pentatonic).
- **Theory mapping** — `theoryForLegacyScale()` now understands all eight modes;
  the four 1.0 ids keep their original theory registers (D 50, F 53, A 57, C 60).
- **Three new instrument roles** — `percussion` (world percussion), `woodwinds`
  (flute) and `synth` (supersaw), with defaults, script patterns and catalog
  instruments, so 13 roles are addressable from the studio, SongScript and the
  agent surfaces.
- **Verification** — six `[V2.5]` checks (all 96 keys legal and ascending,
  legacy ids byte-identical, alias parsing, pitch classes, role wiring) and a
  2.5 line in the roadmap gate.

### Compatibility
- The four legacy key ids resolve to the same root MIDI, intervals and labels
  as 2.4, so 1.0–2.4 projects, share links and presets are unchanged.

## [2.4.0] — Music Scripter pack (P3)

Makes SongScript authoring reusable by agents instead of tribal knowledge: one
guide, two complete starting points and a dedicated skill, reachable from every
surface.

### Added
- **`pulsedeck-scripter` skill** — a standalone agent skill covering when to use
  a brief versus a script, the eight-step authoring workflow, fields, pattern
  matrix, style recipes, guardrails, troubleshooting and reporting.
- **Guide data module** — `src/music/scriptGuide.ts` is the single source for the
  workflow, 15-pattern matrix, four arrangement recipes, five mix recipes,
  guardrails and QA. No surface owns a private copy.
- **Guide surfaces** — CLI `npm run deck -- guide` (human and `--json`), MCP
  `pulsedeck_script_guide`, and HTTP `GET /api/script/guide`.
- **Two new complete scripts** — `examples/lofi-script.json` (NIGHT TAPE, 32
  bars, swung, seventh chords) and `examples/cinematic-script.json` (FIRST
  LIGHT, 34 bars of 3/4 orchestral build). Both compile with zero warnings.
- **Verification** — six `[V2.4]` checks (guide completeness, every supported
  pattern documented, recipes compile through-composed, casts valid,
  determinism, payload shape), plus CLI/MCP/HTTP and skill checks in the
  toolchain gate. The roadmap gate now includes 2.4.

### Fixed
- **Docs advertised a non-existent `tape` acoustic space.** The real ids are
  `dry`, `studio`, `room`, `hall`, `plate` and `cathedral`; the SongScript docs,
  lo-fi recipe and example now use `room`.
- **The guide still recommended spaces that do not exist.** The `Wide stage`
  mix recipe used `stage` (silently fell back on compile) and the lo-fi
  arrangement recipe still said "tape space"; it now uses `hall` and `room`.
  `SONG_SCRIPT_SCHEMA.spaces` now lists the real ids, and a `[V2.4]` check fails
  if any guide recipe names a space outside `ACOUSTIC_SPACES`.

## [2.3.0] — SongScript compiler (P1)

A validated, human-readable song format between an agent's analysis and the
renderer, with a compiler that derives parts from harmony instead of tiling
loops.

### Added
- **SongScript schema** — `form` (sections, bars, energy, casts, per-section
  progression), `harmony` (degrees, chords per bar, sevenths), `parts`
  (instrument, role, pattern, register, density, mix), `mix`, `humanize` and
  `seed`. Full reference in `docs/SONG-SCRIPT.md`; complete fixture in
  `examples/rock-script.json`.
- **Validator** — structural mistakes throw a readable `ScriptError` (unknown
  instrument, duplicate part id, empty form/parts); recoverable problems become
  warnings with legal fallbacks (unknown style/key/pattern/space, clamped values,
  unknown cast ids).
- **Compiler** — `compileSongScript()` derives bass, comping, pads, arpeggios,
  power chords and lead from the chord grid; honours section casts and energy;
  supports 1, 2 or 4 chord changes per bar; writes through-composed channels,
  humanises timing/velocity, adds section fills, clamps to instrument ranges and
  reports every substitution.
- **Surfaces** — CLI `validate-script` and `script` (with `--out`, `--render`),
  MCP `pulsedeck_validate_script` / `pulsedeck_compile_script`, HTTP
  `POST /api/script/validate` and `POST /api/script/compile`, and the schema +
  example in `pulsedeck_styles`.
- **Verification** — six `[V2.3]` suite checks (determinism, chord-derived bass
  and comping, real casts/energy, validation, ranges, half-bar harmony) plus CLI
  and HTTP end-to-end checks; the roadmap gate now includes 2.3.

## [2.2.0] — Through-composition (P0)

Composed songs stop being looped ensembles and become one continuous
performance with real section contrast.

### Fixed
- **Multi-bar patterns only played their first bar.** `ChannelRack.scheduleStep`
  received a bar-local step (0–15) and folded it into the pattern loop, so any
  ensemble loop longer than one bar silently dropped everything after bar 1 —
  the root cause of the “everything is a 1–3 bar loop” feel. The live engine and
  the offline exporter now pass the absolute song step, and both share the pure
  `noteFallsOnStep()` definition (with a regression test that pins bar 2 to
  absolute step 16).
- **Section casts were erased.** The composer unioned every channel into every
  section, so Verse/Chorus/Solo differed only in length and filter. It now keeps
  each ensemble's cast list, so parts enter and leave.
- **The generated lead was a 4-bar loop.** It now spans the whole form, enters
  after the opening section, alternates A/B motifs, holds back in the first
  section, lifts in the last, includes seeded rests, and is anchored so no
  arranged section is left without it.
- **Rock kit loop was incomplete.** It only wrote bar 1 of its 3-bar loop; with
  the scheduler fixed that exposed two empty bars. The groove now covers all
  three bars.

### Added
- **Through-composition pass** — parts are expanded to `loopTicks = song length`,
  notes outside a section's cast are omitted, later passes get seeded tick and
  velocity humanisation, off-beat notes thin occasionally, and kit channels get
  a five-hit fill at every section boundary.
- **Section analytics** — `sectionStats()` reports notes, notes-per-bar and cast
  per section; `inspect` prints them and the summary carries `notesPerBar`.
- **Edit-safe loops** — `syncSongLoops()` follows section/meter length changes,
  with an explicit warning that newly added bars are silent until recomposed.
- **Verification** — three `[V2.2]` suite checks plus five end-to-end CLI
  assertions; the roadmap gate now includes 2.2.

### Sample
- `LIVE ROOM` (rock band, 24 bars, 126 BPM, seed 2026): **521 note events,
  21.71/bar**, sections **145 / 163 / 58 / 153** notes, measured audio RMS
  **0.144 / 0.200 / 0.178 / 0.203**; lead **37 notes**, 33 % → 99 % of the song.

## [2.1.0] — Agent Toolchain (released)

PulseDeck becomes a tool an agent can actually use to make music: compose from a
brief, render a real file, no browser required.

### Added
- **Shared action core** — `src/agent/actions.ts` (validation) and
  `src/agent/session.ts` (state machine). The HTTP bridge, CLI and MCP server all
  run the same pipeline, so an action accepted by one is accepted by all.
- **Headless renderer** — `server/render.ts` installs the pure-JS
  `OfflineAudioContext`, renders the existing master chain with local sample
  packs only (no network), writes WAV + `beats.json`, and proves the result:
  RIFF/WAVE, stereo, 44.1 kHz, 16-bit, peak/RMS, duration and sha256. Seeded
  noise makes the same song render byte-identically.
- **Song files** — `server/songFiles.ts` writes `.pulsedeck/songs/*.json`
  envelopes (schema-2 document + brief + seed), reads 1.0/schema-2/wrapped
  documents through `migrateProject`, and lists the library.
- **Structured composer** — `src/music/composer.ts` turns a `SongBrief`
  (style, mood, key, tempo, meter, bars, structure, instruments, lead, seed)
  into a complete song using the seven curated ensembles and real theory. Key
  changes transpose and snap to the target scale; notes are clamped to catalog
  ranges; every substitution is reported in `warnings`.
- **CLI** — `npm run deck -- compose|render|inspect|edit|list|styles|instruments`,
  with `--json` output for shell-driven agents.
- **MCP stdio server** — `npm run mcp`, eight tools
  (`pulsedeck_compose`, `pulsedeck_render`, `pulsedeck_edit`, …), handshake,
  discovery and per-call errors that do not kill the server.
- **Self-hosted process** — `npm run serve`: studio, `/agent` bridge, song
  library, `/api/compose`, `/api/inspect` and `POST /agent/render` on one port,
  files on disk, localhost by default, optional `PULSEDECK_TOKEN`.
- **Agent skill** — `skills/pulsedeck/SKILL.md` plus `.mcp.json.example`, so a
  harness learns the compose → inspect → render loop and never invents ids.
- **Dockerfile / compose.yaml** for a NAS or VPS deployment.

### Fixed
- **Composed songs now fill `beats.json`.** The beat map only read the four 1.0
  drum lanes, so a band/orchestral song (where those lanes are silent) exported
  a WAV with an empty kick/snare grid. Dynamic drum channels are now scheduled
  into the same 60 fps map (kick/snare classified by MIDI drum voice), with the
  composer's own arrangement producing 72 kicks / 48 snares / 4 drops for a
  24-bar rock sample.

### Compatibility
- No studio behavior was removed. The 1.0–2.0 surfaces, share links, saved
  projects and four-lane deck are unchanged; the bridge handbook keeps
  `version: 2.0.0` and reports `toolchain: 2.1.0` additively.

### Verification
- `npm test` — adds 8 tagged `[V2.1]` checks (determinism, every style,
  in-range notes, key transposition, structure/mood, leads, action pipeline,
  aliases). All earlier suites stay green.
- `npm run verify:tool` — 40 end-to-end checks: CLI compose/inspect/edit/render,
  a non-silent stereo WAV, byte-identical second render, MCP handshake and every
  tool, and the self-hosted server's handbook/styles/compose/render/library.
- `npm run verify` now prints an explicit `2.1` line alongside 1.0–2.0.
- Honest limits: headless rendering uses `web-audio-engine`, which approximates
  Chrome's compressor/convolver/pan; timbre uses local packs rather than the
  browser's soundfont layer. No listening or pixel check is possible here.

## [2.0.0] — Universal Studio (released)

### Added
- **Hybrid sampler** (v1.2): 56-instrument catalog, smplr behind an internal
  adapter, CacheStorage caching, deterministic local packs for instant/offline
  playback, progress/failure/retry status and shared routing for live and offline
  rendering.
- **Instrument Vault** (v1.3): search, genre/family filters, favourites, recents,
  audition, add/swap, sample badges and a full dynamic InstrumentRack.
- **Universal notation** (v1.4): MelodyStrip + PianoRoll with chords, velocity,
  length, delete, quantise and scale-locked rows; meter-aware scheduler, playhead
  and export for 4/4, 3/4 and 6/8.
- **Theory and ensembles** (v1.5): 9 modes, chord/diatonic helpers, seven curated
  ensembles with real arrangements, meter, tempo and acoustic space; acoustic
  spaces rebuild the convolution return.
- **Six personas** (v1.6): Blue Note (jazz) and Maestro (orchestral) join Redline
  Phonk, Warm Sampler and Cyber-Analog, plus Global Voyager (world); each has a
  skin, visualizer, macro labels and learned affinity. Adaptive instrument/genre
  preferences are visible and reversible.
- **Agent Bridge v2.0** (v1.7): add_instrument, swap_instrument, load_ensemble,
  set_meter and set_acoustics actions; `/agent/instruments` and
  `/agent/ensembles`; three built-in demo modes.
- **Expanded mixer/export** (v1.8): dynamic channel strips with fader, pan, send,
  mute/solo; export follows meter and preloads sampled voices.
- **Second test suite** (v1.9): 12 checks for catalog, packs, theory, notation,
  ensembles, preferences and six personas; 39 checks total.
- **Headless UI suite** (v2.0): jsdom mounts the real App 18 times across six
  personas × three meters, walks every workspace, exercises vault, piano roll,
  ensembles, dynamic mixer faders and export, and fails on any React/DOM error.
  It also asserts the top bar follows each meter (4/4, 3/4, 6/8) and its
  steps-per-bar tooltip.
- **2.0 UI truthfulness pass** (v2.0): the top bar now reads the live meter
  instead of hardcoded 4/4; after a successful copy the share button says
  “Full link” or “4 lanes” rather than a blanket “Copied”; and the export and
  workspace copy name the dynamic tracks, meter, space and persona.
- **Full-document share links** (v2.0): `#s=` encodes the whole schema-2
  document — dynamic tracks, polyphonic tick notes, meter, arrangement,
  acoustics and persona — and restores it losslessly. Links above the 32,000
  character budget fall back to the four-lane 1.0 link with an explicit warning;
  existing 1.0 links still decode.
- **Headless offline render proof** (v2.0): `web-audio-engine` supplies a real
  `OfflineAudioContext` under node, so the export test renders actual samples,
  validates the WAV header, RMS/peak, tempo/meter duration and the 60 fps beat
  grid for 4/4 and 3/4.
- **Migration fidelity fixes** (v2.0): dynamic channels keep `steps: []` on
  reload instead of gaining 16 empty slots, and jazz/orchestral/world personas
  survive schema-2 reloads (previously they collapsed to phonk).

### Compatibility
- 1.0 and 1.1 projects, sessions, library entries and share links still open
  losslessly. The four-lane projection is byte-identical; dynamic tracks remain
  additive. No existing file or workflow was removed.

### Verification
- `npm run verify` — version-by-version gate, pass: typecheck, all suites,
  production build, 20 live bridge checks on an isolated port (the app open on
  4400 is untouched), and a green line for each of 1.0–1.8 and 2.0.
- `npx tsc -b --pretty false` — pass.
- `npm test` — 37 version checks (`tests/versions.test.ts` plus the 4 App-level
  `tests/shareApp.test.ts` checks, V1.0→V2.0), 39 feature checks, plus the
  headless UI suite pass.
- `npm run build` — pass.
- Dev server + bridge smoke test: handbook 2.0.0/schema 2, 56 instruments,
  7 ensembles, ensemble load applies.
- The offline bounce now executes for real under node: both a 4/4 and a 3/4
  render are byte-inspected (RIFF/WAVE, stereo 44.1 kHz/16-bit, non-zero RMS and
  peak, duration from tempo/meter) and their kicks/snares/drops match the 60 fps
  beat grid. Listening by ear, pixel layout and real pointer gestures are still
  not verifiable here.
- Share links are proven lossless for a dynamic 9-track 3/4 song with a concert
  hall space, both in the pure codec and by booting the real App from the link.
  An oversized song (179,747-char full URL) is loaded into the App, shared via
  the real button, and proven to write a 964-char 1.0 fallback that decodes to
  intact four-lane content, stays inside the 32,000-char budget and surfaces the
  explicit warning. A legacy 1.0 link still boots unchanged.
- `npm run verify` re-checks each milestone in release order: 1.0 decks, scales,
  groove maths, share links and export contract; lossless migration and dynamic
  tracks; catalog and local packs; vault/rack; notation and meter defaults;
  theory, ensembles and spaces; six personas and DNA; demo modes and the live
  v2 actions; mixer/export; and a full 2.0 round trip for every shipped deck.

## [1.1.0] — Universal Song Architecture (Foundation)

### Added

- **Schema 2 song document** (`UniversalProject`) with an explicit
  `schemaVersion`, musical configuration (tempo, 4/4 · 3/4 · 6/8 meter, key,
  scale, swing), arrangement sections addressed by channel id, acoustic space
  and project metadata.
- **Dynamic tracks** — `TrackChannel[]` with stable ids, instrument id,
  category, role, volume, pan, reverb send, sidechain amount, mute, solo,
  polyphonic events, instrument settings and display order. Tracks can be added,
  removed, duplicated, reordered and patched at runtime, with no four-track
  architectural limit (guard at 64; ten recommended).
- **Polyphonic `NoteEvent`s** in tempo-independent ticks (960 per quarter):
  multiple pitches per event, per-note velocity, variable duration, glide and
  expression. A four-note chord is a single event; sustained notes hold for
  their full duration.
- **Lossless 1.0 migration** in both directions: old projects, autosaved
  sessions, saved library entries and exported project JSON open automatically;
  every 1.0 lane, section, track length, seed and macro is preserved, and
  `projectToLegacy()` reproduces the shipped deck exactly. Re-migration is
  idempotent and malformed documents fall back safely.
- **Dynamic channel playback** — a new `ChannelRack` reuses the existing
  procedural voices (Titan 808, MetallicHook, AtmosPad, drum stack), adds
  per-channel gain/pan, an acoustic convolution send, per-channel sidechain
  ducking and polyphonic/sustained scheduling on the existing lookahead grid.
- **Dynamic channels in WAV export** — `renderSongExport` renders tracks beyond
  the four lanes with the same voices, routing and swing.
- **Agent Bridge v1.1** — handbook exposes schema version, meter, key,
  acoustics and the full channel list; new validated `add_track` and
  `remove_track` actions; `/agent/dna` accepts either a 1.0 or a schema-2
  project and migrates it.
- **Test suite** — 27 zero-dependency checks (`npm test`) and raw 1.0 fixtures.
- `PLAN.md` now records the 1.1 implementation checklist, architecture,
  migration contract and verification.

### Preserved

- Phonk, Lo-Fi, Synthwave and Hard Trap decks, patterns, arrangements, sequencer,
  mixer, macros, Sonic DNA, Ghost Producer, share links and the 1.0 export
  deliverables all behave as before. The shipped UI was not redesigned.

### Not included (later milestones)

- 1.2: `smplr`, sampled instruments, lazy loading, hybrid audio routing.
- 1.3: Instrument Vault and catalog UI.
- 1.4: melody/piano-roll editors and meter-aware sequencing/UI. (Meters are
  stored and validated in project data in 1.1; the live deck still runs its
  fixed 16-step 4/4 grid.)
- Share links still encode only the four 1.0 lanes; dynamic tracks travel through
  autosave, saved projects, project export and the Agent Bridge. (Superseded in
  2.0 by full-document links with a warned fallback for oversized songs.)

## [1.0.0] — Master Export, Remotion Sync & Hackathon Polish

- Offline `.WAV` master export with the shared voice/sidechain/tape chain.
- `{title}_beats.json` with kick, snare and drop frames at 60 fps.
- URL share links, tactile UI micro-audio, keyboard shortcuts and hosted-mode
  fallbacks.

## [0.1.0 – 0.5.0]

- Project scaffold, music theory core, procedural DSP engine and lookahead
  sequencer, tactile studio UI and 60 fps stage, local Agent Bridge with Ghost
  Producer, and the adaptive Sonic DNA persona engine.
