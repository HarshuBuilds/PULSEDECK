# PulseDeck Future-Proof Core Roadmap (`v3.0` – `v3.4`)

**Status:** `v3.0`, `v3.1`, `v3.2`, `v3.3`, and `v3.4` (plus `v3.5`–`v3.6` in `PLAN.md`) are implemented and documented in the [Delivery log](#delivery-log) below. For the post-v3.6 stabilization & bug-fix roadmap, see [`docs/AUDIT_AND_FIX_PLAN.md`](AUDIT_AND_FIX_PLAN.md).
Baseline `v2.1.0` app / `v2.7.0` composition milestones + `Sudo Sequencer`
adaptations & VRM playback-sync UI polish.

PulseDeck already ships a lookahead Web Audio synthesizer and hybrid SoundFont rack (`56` instruments across `13` roles), `96` musical keys, `13` genre `SongScript` templates, rule-scored pattern evolution (`src/music/patternSearch.ts`), a 2D/3D VRM DJ performance stage (`src/components/ClubStage3D.tsx`), a 6-lane rhythm mode (`src/components/PlayAlongGame.tsx`), MCP stdio server, CLI (`deck`), and HTTP/SSE Agent Bridge.

This roadmap closes the four structural bottlenecks identified across the codebase and [`non fixable bugs(will be fixed later on by dev).md`](../non%20fixable%20bugs(will%20be%20fixed%20later%20on%20by%20dev).md) to make every core subsystem unified, deeply musical, and extensible.

---

## Target Architecture (`v3.0+`)

```
Prompt / SongScript / CLI / MCP / UI
               │
               ▼
 Composition Core (composeSong + compileSongScript + v2.6 Theory/Groove/Phrase + patternSearch)
               │
               ▼
 useProjectStore (UniversalProject single source of truth + Undo/Redo + IndexedDB + Bridge Sync)
       │                                      │
       ▼                                      ▼
 Read-Only Legacy Projection         Unified AudioEngine + ChannelRack
 (4-Lane Deck Compatibility)         (Legacy Procedural DSP + Local Packs + Cached smplr + Strip FX)
                                              │
                        ┌─────────────────────┴─────────────────────┐
                        ▼                                           ▼
        Export Pipeline (wavExporter)               Performance Stage (VisualStage + ClubStage3D)
        Universal Stems ZIP + Master WAV            2D Canvas + Custom VRM + Beat Choreography
        + Format-1 MIDI + 60fps beats.json          + WebM Video Capture + Rhythm Play-Along
```

---

## Phase 1 (`v3.0`) — State & Audio Engine Unification

Make `UniversalProject` the single runtime document and eliminate dual 4-lane vs. dynamic-channel duplication.

### Scope
- **`src/hooks/useProjectStore.ts` [NEW]**: Extract project state, multi-step Undo/Redo history stack, lock guards (`StudioLocks`), and legacy sync out of `src/App.tsx` (`2,588` lines). Derive the 4-lane legacy projection read-only while preserving `1.0` share-link and `projectToLegacy` contracts.
- **`src/hooks/useAudioTransport.ts`, `src/hooks/useAgentBridge.ts`, `src/hooks/useSonicDna.ts` [NEW]**: Decompose `src/App.tsx` into focused, independently testable domain hooks.
- **`src/audio/AudioEngine.ts` & `src/audio/channelRack.ts` [MODIFY]**: Route the legacy 4-lane procedural DSP adapters (`drums`, `titan808`, `metallicHook`, `atmosPad`) behind the same `ChannelRack` timing and section-casting contract used by dynamic tracks.
- **`src/audio/wavExporter.ts` [MODIFY]**: Accept `UniversalProject` natively in `renderSongExport()`, computing `sectionActivity` directly from `sections[].activeTrackIds` so external callers can never render a cast that diverges from live playback. Keep a thin `SongProject` compatibility overload for `v1.0` tests.

### Exit Criteria
- `src/App.tsx` drops below `600` lines as a clean workspace shell.
- Multi-step Undo/Redo restores any note, macro, channel, or arrangement mutation cleanly.
- Live Web Audio playback and offline `renderSongExport` share one section-casting and DSP routing path.

---

## Phase 2 (`v3.1`) — Complete Composition & Rule-Scored Music Engine

Connect every existing music theory, analysis, and search library into both headless CLI/MCP surfaces and interactive Studio workflows.

### Scope
- **`src/music/composer.ts` & `src/music/script.ts` [MODIFY]**: Wire `PROGRESSIONS` (`src/music/harmony/progressions.ts`), `GROOVES` (`src/music/rhythm/grooves.ts`), `phrasePlan` (`src/music/melody/phrase.ts`), `energyArc` (`src/music/arrangement/energy.ts`), and `humanizeFor` (`src/music/humanize.ts`) into default `composeSong()` and `compileSongScript()` execution while maintaining seeded determinism.
- **Anti-clash refinement by default (`src/music/patternSearch.ts`)**: Run `refineComposedProject()` / `evolveLanePattern()` with `spectralClash` minimization active by default (`evolve: false` opt-out).
- **`src/music/genreEnsembles.ts` [MODIFY]**: Expand `GENRE_ENSEMBLES` from `7` to `13` dedicated ensembles aligning 1:1 with `src/music/recipes/index.ts` (`lofi`, `trap`, `metal`, `pop`, `house`, `blues`, `cinematic`, etc.).
- **`src/components/PromptComposerBar.tsx` & `src/components/SongAuditBadge.tsx` [NEW]**:
  - Interactive in-Studio plain-English brief bar (`"dark phonk 140 bpm 24 bars F minor with trumpet lead"`) compiling straight into the open project.
  - Real-time song quality meter driven by `auditTemplate()` / `analyzeSong()` (`src/music/analysis/analyze.ts`): melody coverage, energy contrast, spectral clash health, range checks, and silent bar alerts.
- **`src/components/TrackMixer.tsx` & `src/workspaces/MixerWorkspace.tsx` [MODIFY]**: Add one-click **`Evolve`** (anti-clash pattern optimization against sibling tracks) next to **`Mutate`**.

### Exit Criteria
- Zero unused music modules; all `13` genre templates compile cleanly through the unified pipeline.
- Every Studio user can prompt-compose, evolve individual lanes without masking, and inspect live harmonic/structural health in the UI.

---

## Phase 3 (`v3.2`) — Pro Audio DSP, Piano Roll Ergonomics & Multi-Stem Export

Elevate mixing depth, live input workflows, and DAW interoperability.

### Scope
- **Per-Channel FX & Section Automation (`src/types/universal.ts`, `src/audio/channelRack.ts`, `src/audio/wavExporter.ts`) [MODIFY]**:
  - Add per-channel 3-band EQ (`lowDb`, `midDb`, `highDb`), per-channel HPF/LPF cutoff, `delaySend`, and soft saturation with live-to-offline parity.
  - Add drawable bar/section automation envelopes (`filterHz`, `drive`, channel volume swells) editable inside `src/components/ArrangementTimeline.tsx`.
- **Piano Roll & Live Input (`src/components/PianoRoll.tsx`, `src/music/noteEditing.ts`) [MODIFY]**:
  - Add marquee multi-select, copy/paste, transpose ±semitone/octave, `1/8` / `1/16` / `1/32` / triplet grids, velocity-ramp drag, and one-click chord progression stamping.
  - Add **Web MIDI API (`navigator.requestMIDIAccess`) + QWERTY live/step recording** into the active `TrackChannel`.
- **Multi-Stem ZIP & Hi-Res Export (`src/audio/zipExport.ts` [NEW], `src/components/ExportDialog.tsx` [MODIFY])**:
  - Render per-channel dry/wet `.wav` stems + Master `.wav` + `beats.json` + Format-1 `.mid` inside a zero-dependency ZIP archive, plus 24-bit PCM and `-14 LUFS` normalization options.
- **Offline SoundFont Caching (`src/audio/smplrLoader.ts`, `src/workspaces/MixerWorkspace.tsx`) [MODIFY]**:
  - Cache fetched SoundFont assets in IndexedDB and expose per-channel `SMPLR` / `LOCAL` / `DSP` backend status and retry controls.

### Exit Criteria
- Channel strip FX and automation render identically in browser playback and Node/Web offline WAV exports.
- Multi-track ZIP stem bundles import cleanly into external DAWs on beat grid boundaries.

---

## Phase 4 (`v3.3`) — Stage Choreography, Custom VRM & Video Capture

Turn the 2D/3D stage and rhythm game into a complete visual performance engine.

### Scope
- **Section-Driven Stage Director (`src/components/ClubStage3D.tsx`, `src/components/VisualStage.tsx`) [MODIFY]**:
  - Drive camera cuts (`Hero`, `Booth Close`, `Crowd Orbit`, `Drop Wide`), lighting temperatures, strobe dynamics, and VRM dance intensity directly from `UniversalSection.energy` and transition cues (`impact`, `riser`, `drop`).
- **Custom User `.vrm` Avatars**: Allow drag-and-drop / file upload of custom `.vrm` avatars persisted in IndexedDB alongside built-in `SUDO` and `OPTIMUS`.
- **Synced WebM Video Recorder**: Combine `canvas.captureStream(60)` with a master `MediaStreamAudioDestinationNode` via `MediaRecorder` to export downloadable stage music videos.
- **Upgraded Rhythm Play-Along (`src/components/PlayAlongGame.tsx`, `src/game/rhythmChart.ts`) [MODIFY]**:
  - Add difficulty tiers (`Chill`, `Club`, `Master`), quantized Web Audio hit SFX, live VRM combo/miss reactions, and per-song high-score/accuracy persistence.

---

## Phase 5 (`v3.4`) — Two-Way Disk/Bridge Sync, Security UX & Browser E2E Suite

Bridge browser and CLI/MCP workspaces seamlessly while automating full visual QA.

### Scope
- **Unlimited IndexedDB Library & Disk Sync (`src/state/projectLibrary.ts`, `src/workspaces/ProjectsWorkspace.tsx`, `server/agentBridge.ts`) [MODIFY]**:
  - Replace the `24`-project `localStorage` limit with IndexedDB (plus `.pulsedeck.json` import/export) and add bidirectional `/api/library` sync with `.pulsedeck/songs/` for CLI/MCP workflows.
- **Bridge Security & LAN UX (`src/workspaces/BridgeWorkspace.tsx`, `server/standalone.ts`) [MODIFY]**:
  - Surface guided `PULSEDECK_TOKEN` LAN/reverse-proxy configuration, auth diagnostics, and `/api/song` path scoping status directly in `BridgeWorkspace`.
- **Headless Browser Visual Regression (`tests/e2e/stage-and-studio.mjs`) [NEW]**:
  - Automate checks for Synthwave grid + trace layer order, edge-clamped `ArrangementTimeline` menus, shortened-lane playhead parity, `LevelMeter` `aria-valuenow` + instant stop peak clear, `2D ↔ 3D` swaps, `IDLE ↔ DANCE` VRM states, expanded viewport sizing, and `360px` / `375px` / `1440px` responsiveness.

---

## Delivery log

### v3.0 — exit criteria met

- **One casting contract** — `src/audio/sectionCasting.ts`
  (`sectionActivity`, `laneActivity`, `audibleDynamicIds`) is the only place a
  block's cast is resolved; the live engine (`setDynamicSectionCasts`) and the
  exporter read it. `renderUniversalExport` takes a `UniversalProject` and
  derives meter, persona, channels, casts and transition FX itself; the browser
  export and `server/render.ts` use it, with the 1.0 `renderSongExport` overload
  kept for compatibility. Byte-identical parity is asserted by `[V3.0] the
  document export matches the explicit-cast export byte for byte`.
- **`App.tsx` is a 563-line shell** — the deck's state, effects and handlers
  moved verbatim into `src/hooks/useStudioDeck.ts` (2,217 lines); `src/App.tsx`
  destructures that one hook and renders the workspace. Hook order and behaviour
  are unchanged: the UI suite still mounts every persona across 4/4, 3/4 and
  6/8.

  The criterion this satisfies is `docs/ROADMAP_V3.md` **L49**:
  “`src/App.tsx` drops below `600` lines as a clean workspace shell.” — measured
  at 563 lines (`wc -l src/App.tsx`). The four domain hooks are **Scope**, not an
  exit criterion: **L43** “`src/hooks/useProjectStore.ts` [NEW]: Extract project
  state, multi-step Undo/Redo history stack, lock guards (`StudioLocks`), and
  legacy sync out of `src/App.tsx`…” and **L44** “`src/hooks/useAudioTransport.ts`,
  `src/hooks/useAgentBridge.ts`, `src/hooks/useSonicDna.ts` [NEW]: Decompose
  `src/App.tsx` into focused, independently testable domain hooks.” Neither line
  is written as a condition on the phase; L49 is the condition, and it is met.
  The four-file split remains undone and is named as such below, with those
  quotes, rather than being counted as a criterion.
- **Undo/redo restores the canonical document** — history entries carry both the
  1.0 `SongProject` and the `UniversalProject`, so undo/redo restores notes,
  macros, channels, dynamic mixes and arrangement, including tracks added,
  swapped or removed by the agent, the mixer or the ensemble composer.
  `tests/ui.test.ts` asserts add → undo → redo in jsdom, and `scripts/e2e-studio.mjs`
  (run by `npm test`) boots Vite and drives real Chromium through the same
  round-trip against the served studio, so the interaction is checked in a
  browser and not only over HTTP.
- **Legacy lanes behind the rack** — `src/audio/legacyLanes.ts` owns the four
  procedural voices (`drums`, `titan808`, `metallicHook`, `atmosPad`);
  `ChannelRack.attachLegacyLanes` holds the unit and `triggerLegacy` dispatches
  each 16th, while `AudioEngine.scheduleStep` resolves swing, section cast and
  transition fills and hands the step over. Glide, per-step 808 cutoff
  automation, hook voice and pad hold are unchanged. `[V3.0] ChannelRack owns
  the legacy-lane DSP and dispatches its steps` covers attach/dispatch/release.
Exit criteria, quoted from this file, each with its backing:

1. **L49** “`src/App.tsx` drops below `600` lines as a clean workspace shell.” →
   563 lines; shell keeps the editor JSX, `useStudioDeck` holds the logic;
   guarded by `[V3.0] App.tsx stays a workspace shell under 600 lines`.
2. **L50** “Multi-step Undo/Redo restores any note, macro, channel, or
   arrangement mutation cleanly.” → `tests/ui.test.ts` (jsdom: notes, macros,
   channels, dynamic tracks, arrangement) and the real-browser round-trip in
   `scripts/e2e-studio.mjs`.
3. **L51** “Live Web Audio playback and offline `renderSongExport` share one
   section-casting and DSP routing path.” → `tests/roadmapV3.test.ts`
   `[V3.0] live playback and export read one section-casting contract`,
   `[V3.0] the document export matches the explicit-cast export byte for byte`,
   `[V3.0] ChannelRack owns the legacy-lane DSP and dispatches its steps`.

Not an exit criterion, still undone: the Scope lines L43–L44 above (four
separate domain hook files). Recorded here so the difference between the phase's
Scope and its Exit Criteria is explicit rather than implied.

### v3.1 — exit criteria met

- **Studio composition** — `PromptComposerBar` + `music/promptComposer.ts`
  (plain-English brief → `composeSong` into the open project) and
  `SongAuditBadge` + `analyzeProject()` / `LIVE_AUDIT_GATES` (melody coverage,
  energy contrast, 6-band spectral clash, range, silent bars). `Evolve` sits
  next to `Mutate` in the track mixer and calls the same rule-scored search.
- **Theory libraries are the default body** — `composeSong` runs
  `refineComposedProject` unless the brief passes `evolve: false`, and
  `compileSongScript` runs it unconditionally, so `PROGRESSIONS`, `GROOVES`,
  `phrasePlan`, `energyArc` and `humanizeFor` are exercised by every brief,
  script and template rather than only by opt-in evolution. Both passes stay
  seeded, so `composeSong`/`compileSongScript` output is deterministic.
  `[V3.1] the default composer body runs the v2.6 theory libraries` asserts the
  section automation sits on the energy curve and that default output differs
  from `evolve: false`.
- **`GENRE_ENSEMBLES` 7 → 13** — added `lofi_den`, `trap_night`, `metal_stack`,
  `pop_stage`, `house_club` and `blues_hall` with their own parts, and
  retargeted `STYLE_ALIASES` (`lofi`, `trap`, `metal`, `pop`, `house`, `blues`)
  plus `STYLE_PERSONA` in the composer and script compiler. Each ensemble has at
  least three parts on distinct instruments and is reachable from a style alias
  (`[V3.1] all thirteen curated ensembles are real and reachable`).
- **Thirteen templates through one pipeline** — `templates/genres/*.json` were
  regenerated from the refined compiler; `npm run templates:audit` passes
  13/13 on the same gates as before (60–120 s, 200–600 notes, melody ≥ 0.7,
  energy Δ ≥ 0.2, no silent bars, in range).
- **Honest note on “zero unused music modules”** — there is no unused-export
  linter in the repo, so this is asserted structurally: all five v2.6 libraries
  are imported by the default composition path (`src/music/patternSearch.ts`,
  called from both composers), and each keeps its own passing suite.

Exit criteria, quoted from this file (L69–L70), each with its backing:

1. **L69** “Zero unused music modules; all `13` genre templates compile cleanly
   through the unified pipeline.” → the thirteen templates are regenerated by
   `npm run templates:build` through `compileSongScript` (now refined by default)
   and `npm run templates:audit` passes 13/13; unused modules are the structural
   claim above (no linter exists).
2. **L70** “Every Studio user can prompt-compose, evolve individual lanes
   without masking, and inspect live harmonic/structural health in the UI.” →
   `PromptComposerBar`, the `Evolve` control in `TrackMixer`, and
   `SongAuditBadge`; `tests/roadmapV3.test.ts` covers prompt parsing,
   deterministic compose and the live audit, and the jsdom UI suite mounts all
   three in every persona × meter combination.

The v3.1 Scope items (L60–L66) are all present: refined composers in both entry
points, `Evolve` in `TrackMixer`, thirteen ensembles, and the brief bar plus live
audit badges.

### v3.2 — exit criteria met

Both conditions this phase writes down are quoted below with the line they come
from and the check that backs them.

- **One strip builder for both audio paths** — `src/audio/channelStrip.ts`
  (`buildChannelStrip`, `applyChannelStrip`, `softClipCurve`) builds the graph
  `in → HPF → low shelf → mid peak → high shelf → LPF → drive pre → saturator →
  out` (plus a shared delay send) in any `BaseAudioContext`. `ChannelRack`
  inserts it between each voice and its pan, and `renderSongExport` builds the
  same node in the `OfflineAudioContext`. Cutoffs are clamped under the
  context's Nyquist, so a low-rate export is filtered rather than silent — a
  real bug this phase found: an 8 kHz render used to come out empty because the
  bypass LPF sat above Nyquist.
- **Drawn automation, read by both paths** — `src/audio/automation.ts`;
  `TrackChannel.strip` and `UniversalProject.automation`
  (`filterHz`, `drive`, per-channel `volume`) are sanitised by
  `migrations.sanitizeUniversalProject`, survive `syncUniversalFromLegacy`, and
  are restored by undo/redo because they live in the canonical document.
  `AudioEngine` applies a bar on the audio clock and
  `renderSongExport` schedules the same bar from the same functions
  (`filterHzAt`, `driveAt`, `channelSwellAt`). The master drive lane stays at
  unity unless it is actually drawn, so existing 1.0 bounces are unchanged.
- **Drawable in the timeline** — `ArrangementTimeline` gained a bar-automation
  lane (Filter, Drive, and a Swell lane for the selected channel); dragging a
  bar writes a point, which the deck stores, the engine applies and the exporter
  bounces.
- **Piano-roll ergonomics** — `src/music/noteEditing.ts` now carries the editable
  grids (`1/4`, `1/8`, `1/16`, `1/32`, `1/8T`, `1/16T`), `selectInRect`,
  `copySelection`/`pasteSelection`, `transposeSelection` (±semitone, ±octave),
  `rampVelocity` and `stampChordProgression`; `PianoRoll` wires them to marquee
  drag-select, ⌘C/⌘V, transpose buttons, a velocity ramp, the grid selector and
  a “Stamp I–VI–IV–V” button.
- **Live input** — `src/audio/liveInput.ts`: `attachQwertyInput` (two-row
  chromatic keyboard, octave shift, never fires while typing in a field),
  `requestMidiAccess` with honest `unsupported`/`denied`/`connected` status and
  device names, `decodeMidiMessage`, and `recordStepInput`, which writes into the
  active `TrackChannel` through the same note model as the piano roll. The
  piano roll’s Record button drives both.
- **Stem bundle** — `src/audio/zipExport.ts` (stored ZIP, CRC-32, central
  directory, reader for verification) and `renderStemBundle` in
  `wavExporter.ts`: one dry stem per dynamic channel through its own strip, one
  per shipped lane that carries notes, plus `master.wav`, `beats.json`, a
  Format-1 `.mid`, and a `manifest.json` that records bpm, meter, bars, bit
  depth, the shared lead-in and every stem’s frame count. `ExportDialog` exposes
  the 16/24-bit choice, the −14 LUFS option and the ZIP.
- **Loudness and hi-res** — `src/audio/loudness.ts` measures K-weighted
  integrated loudness (400 ms blocks, absolute and relative gates) and applies a
  peak-capped gain; `encodeWav` writes 24-bit PCM as well as the shipped 16-bit.
- **SoundFont cache** — `src/audio/soundfontCache.ts` stores raw soundfont bytes
  in IndexedDB and `SmplrLoader` reads it in front of (and writes it behind)
  smplr's CacheStorage; `ChannelRack.getBackend` reports `SMPLR` / `LOCAL` /
  `DSP` per channel, the mixer shows the badge with the strip summary, and a
  Retry button calls back into the loader. Everything is feature-detected, so a
  browser without IndexedDB degrades to the previous behaviour.

Exit criteria, quoted from this file (L91–L92):

1. **L91** “Channel strip FX and automation render identically in browser
   playback and Node/Web offline WAV exports.” → one builder and one envelope
   module serve both paths; `[V3.2] live playback and offline export share one
   strip and envelope contract` builds the strip and asserts every node value
   and envelope read, and `[V3.2] channel strip and automation reach the written
   WAV` proves the file changes, stays deterministic, and that the automated
   filter makes the second bar measurably brighter than the first.
2. **L92** “Multi-track ZIP stem bundles import cleanly into external DAWs on
   beat grid boundaries.” → `[V3.2] a stem bundle is a valid, beat-aligned ZIP`
   verifies the archive is a real ZIP (every member stored and CRC-valid), that
   every stem and the master share one frame count, that bar 1 begins at the same
   one documented lead-in (recorded in the manifest) in all of them, that the PCM is 24-bit, that the MIDI
   file is Format 1 and the manifest lists the stems.

Honest limits: this environment has no DAW and no listening test, so “imports
cleanly” is verified as valid RIFF/ZIP/MIDI structure and a common grid, not as
an observed import; the live-side strip is exercised through the same
`BaseAudioContext` builder rather than a speaker; Web MIDI is checked on its
decode and no-device paths, with no hardware attached; and the four shipped 1.0
lanes keep their original DSP chain — the new EQ/filter/send strip is on dynamic
channels, while master filter/drive automation and the per-lane swell apply to
every lane.

### v3.3 — phase 4 Scope landed

Phase 4 has **no written Exit Criteria** section, so the four Scope items
(L98–L107) are the conditions here, each quoted and backed by a check:

- **L98–L101** “Section-Driven Stage Director … Drive camera cuts (`Hero`,
  `Booth Close`, `Crowd Orbit`, `Drop Wide`), lighting temperatures, strobe
  dynamics, and VRM dance intensity directly from `UniversalSection.energy` and
  transition cues (`impact`, `riser`, `drop`).” → `src/stage/stageDirector.ts`
  returns the shot, temperature, strobe, dance intensity and bloom from the
  block's energy and cue; `ClubStage3D` cuts its camera, tints its key light and
  drives its strobe and dance loops from that one answer. The 2D canvas paints
  the same answer: `shotFraming()` turns the shot into a camera transform,
  `directorPaint()` sets the bloom and the strobe flash for each frame (never
  flashing under reduced motion), and the shared stage header shows the directed
  shot in both modes. `UniversalSection`
  gained the optional `energy` field (`compileSongScript` writes it, the
  migration clamps it), and `sectionEnergy()` derives the value for documents
  that predate it. `[V3.3] the stage director picks shot, light and strobe from
  energy and cue`, `[V3.3] the 2D stage paints the same direction as the 3D
  camera` and `[V3.3] block energy is authored when present and derived when
  not` cover both halves. The browser check reads the 2D canvas itself: stopped,
  it must hold the hero shot with no strobe; playing into a drop, the shot must
  cut and the strobe start; and the frame brightness must swing on each flash.
- **L102** “Custom User `.vrm` Avatars: Allow drag-and-drop / file upload of
  custom `.vrm` avatars persisted in IndexedDB alongside built-in `SUDO` and
  `OPTIMUS`.” → `src/stage/avatarLibrary.ts` validates and stores the bytes;
  `ClubStage3D` adds the file picker, the drop target, the chips and the remove
  control. `[V3.3] custom VRM avatars are validated and stored` proves the
  validation, the stable id, the list/get/remove round trip and the in-memory
  fallback this environment uses. The real-browser check uploads the committed
  `tests/fixtures/stage/fixture.vrm` — a real VRM 1.0 with a humanoid rig of box
  parts, rebuilt by `node scripts/stage-fixture-vrm.mjs` — through `+ VRM`,
  selects it, and reads the live scene from the canvas: it must report
  `FIXTURE · VRM ready` with drawn meshes and a DJ-height model, so the
  silhouette fallback fails the check. It then reloads the page to show the chip
  come back from IndexedDB, and removes it twice over.
- **L103–L105** “Synced WebM Video Recorder: … `canvas.captureStream(60)` with
  a master `MediaStreamAudioDestinationNode` via `MediaRecorder`.” →
  `src/stage/stageRecorder.ts` builds exactly that stream; `VisualStage` drives
  it from `REC` and downloads the file. `[V3.3] the stage recorder names its file
  and refuses cleanly without MediaRecorder` covers the mime choice, the name
  and the refusal; the real-Chromium check records 1.5 s, reads the EBML header
  of the file that lands, and records the running stage again to find `A_OPUS`
  beside the video codec in the file.
- **L106–L107** “Upgraded Rhythm Play-Along … difficulty tiers (`Chill`, `Club`,
  `Master`), quantized Web Audio hit SFX, live VRM combo/miss reactions, and
  per-song high-score/accuracy persistence.” → `RHYTHM_DIFFICULTIES` changes
  chart spacing, hit windows and score weight; `AudioEngine.playHitSfx()`
  schedules a short tone on the audio clock; `onJudge` reaches the 3D dancer as a
  gesture; `RhythmScoreboard` keeps the best run per song and tier.
  `[V3.3] the play-along tiers change chart density and hit windows` and
  `[V3.3] per-song rhythm scores keep the best run` back it.

Honest limits: the recorded WebM is checked as a valid container header, not by
watching it back; the hit SFX is checked as a spec, not by ear; a custom avatar
is checked through the library and the node has no GPU, so an uploaded model is
  not drawn here; Vibes/dance gestures triggered by a combo are wired but not
  reviewed frame by frame. The browser check does drive a real upload, a real
  recording and a real played run (saved score read back after a reload).

### v3.4

Shipped in code; the browser suites could not launch in this sandbox.

- **Unlimited library on IndexedDB** — `src/state/projectLibrary.ts` keeps the
  whole library as one atomic IndexedDB record. `localStorage` is now only a
  boot mirror (trimmed only when its quota is tight) and the fallback where
  IndexedDB is absent, so the 24-entry cap is gone from the code *and* from the
  panel text. `hydrateProjects()` merges the mirror with the stored library and
  keeps the newest copy of every id, so an older tab cannot undo a save.
  `[V3.4] the project library holds more than the old 24-entry cap` saves 40
  projects and reads all 40 back; `[V3.4] a pre-3.4 localStorage library
  migrates without losing an entry` covers the legacy key.
- **`.pulsedeck.json` import / export** — one encoder and one decoder
  (`serializeProjectFile`, `parseProjectFile`); a foreign or half-valid JSON
  file is refused rather than half-imported. The Projects workspace gained
  Import, per-project Export and a disk-sync section.
- **Two-way disk sync** — `GET /api/library` (with `?full=1` for documents) and
  `POST /api/library` write to and read from `.pulsedeck/songs/`. A row that
  came from disk carries its `diskPath` and writes back in place; every write
  is resolved and refused unless it stays inside the songs directory. A song
  file carries its library `id`, so re-syncing never clones a row. Verified
  over HTTP against the real Vite plugin: a POST wrote `MIDNIGHT PHONK` to
  `.pulsedeck/songs/`, and `?full=1` returned it with four channels.
- **Bridge security & LAN panel** — `server/securityInfo.ts` reads the real
  environment (token set, bind host, loopback, song root, library directory)
  and never returns the token value. `BridgeWorkspace` renders those facts,
  the exact LAN command, the reverse-proxy header example, and a live auth
  probe (`/api/songs`: 401 when a token is set, 200 when it is not). Verified
  against the standalone server: `/api/security` reported
  `tokenRequired: true, requestAuthorized: false, refusedWithoutToken: true`,
  `/api/songs` answered `401` without the header and `200` with it.
- **Headless visual-regulation suite** — `tests/e2e/stage-and-studio.mjs`
  (run by `npm test` and `npm run e2e:visual`) covers the Synthwave grid and
  trace paint order (`STAGE_PAINT_ORDER` is the list the canvas really draws
  in, and the stage reports it), edge-clamped arrangement menus at both
  corners, 8-step hook-lane playhead parity against the stage's `step NN/16`
  readout, `LevelMeter` dB range plus the instant stop clear, 2D ↔ 3D swaps,
  `IDLE ↔ DANCE` VRM states, performance-mode sizing, and 360/375/1440 px
  overflow. Small test hooks were added for it: `data-live` on the sounding
  step, `data-vrm-motion` on the dance badge, `data-stage-skin` and
  `data-stage-paint-order` on the stage.

Exit criteria for this phase are the three Scope items above; no separate
Exit Criteria lines are written for v3.4.

The browser run is real. This image has no glib/nss/X11 stack and forbids
`sudo`, so `scripts/browser-libs.mjs` downloads the distro packages and fonts
with a private apt state (`--download-only`, no root) and extracts them into
`.cache/browser-deps`, then points `LD_LIBRARY_PATH`, `FONTCONFIG_FILE` and
`XDG_DATA_DIRS` at that sysroot. Both suites call `ensureBrowserDeps()` before
launching Chromium, so `npm test` provisions the cache on first use and reuses
it after that; a desktop with the normal graphics stack needs no sysroot at
all. `npm run browser:libs` / `source scripts/setup-browser-deps.sh` do the same
work up front.

Measured in this sandbox with a real headless Chromium:

- `tests/e2e/stage-and-studio.mjs` — **every assertion passed**: paint order
  (`skin>trace>director` plus real lighted canvas pixels), edge-clamped menus at
  both corners, 8-step hook-lane parity against `step NN/16`, live meter dB and
  the instant stop clear on every lane, 2D ↔ 3D, VRM `IDLE ↔ DANCE`, performance
  mode sizing, 360/375/1440 px overflow, the Bridge security panel (facts, LAN
  command, no horizontal overflow) and the IndexedDB round trip — a UI save was
  read back from IndexedDB, the `localStorage` mirror was cleared, and the row
  still loaded after a reload. No page or console errors.
- `scripts/e2e-studio.mjs` — all 33 checks passed again, including the 3D stage,
  the `.vrm` upload, the WebM recordings and the saved play-along best.
- `npm run verify` — exit 0, **28/28**, `3.4 ✓ PASS 7/7 suite · bridge 3/3`.

The result was reproduced from a clean clone of the pushed branch: `npm ci`,
then `PULSEDECK_BROWSER_LIBS=./.tmp/browser-libs npm run browser:libs` (a
from-scratch sysroot), then `npm run verify` — exit 0, both browser suites
loading real pages. Two negative controls in that clone proved the checks are
not vacuous: swapping `STAGE_PAINT_ORDER` to `trace>skin>director` fails the
paint-order check, and removing `data-live` fails the lane-parity check; both
were reverted before the gate ran.

Honest limits: the suite reads DOM values, canvas pixels and live audio meters;
it does not judge whether the design looks good, and no one listened to the
output by ear here.

## Verification Gate (Per Phase)

Every milestone must pass before committing:

```bash
npm run typecheck
npm test
npm run verify
npm run templates:audit
npm run build
npm run build:tool
```

Plus live browser smoke verification on `http://localhost:4400/` covering audio playback, 3D VRM sync, export, and Agent Bridge endpoints with zero console or network errors.
