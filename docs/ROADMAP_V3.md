# PulseDeck Future-Proof Core Roadmap (`v3.0` – `v3.4`)

**Status:** Planned architectural & core feature evolution (baseline `v2.1.0` app / `v2.7.0` composition milestones + `Sudo Sequencer` adaptations & VRM playback-sync UI polish).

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
