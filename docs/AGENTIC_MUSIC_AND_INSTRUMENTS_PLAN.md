# PulseDeck — Agentic Architecture, Song Quality & Instrument Access Audit + Implementation Plan

**Date:** 2026-12-11  
**Baseline commit:** `d86bae2` (`main`)  
**Status:** **implemented in v3.9.0** (2026-12-10) and audited against the shipped code on 2026-12-10. See `CHANGELOG.md` and section 3. v3.10.0 followed with the post-plan tools (CI, one-click repair, MIDI import, the `useDeckHistory` split, versions, practice and reference tools); see the v3.10.0 changelog entry.  
**Scope:** Findings map and phased implementation plan to make PulseDeck:
1. **More agentic** (closed-loop audio/theory feedback, live studio sync, surgical editing, conversational co-production)
2. **Better at making songs** (voice leading, motif development, transition ear candy, anti-mud orchestration, loudness feedback)
3. **Faster and easier for instrument access** (`Cmd/Ctrl + K` auto-audition palette, semantic aliases/tags, multi-instrument prompt casting, inline role swap, sample pre-warming)

> **Baseline note:** All `v0.1`–`v3.6` roadmap and stabilization work is shipped and recorded in [`CHANGELOG.md`](../CHANGELOG.md) (the superseded `PLAN.md`, `docs/ROADMAP_V3.md`, `docs/AUDIT_AND_FIX_PLAN.md`, and `docs/P0-LISTENING.md` were retired). The one previously deferred architecture refactor—splitting `src/hooks/useStudioDeck.ts` into focused domain hooks—remains an optional cleanup alongside `v3.7`–`v3.9`.

---

## 0. Unused / Dead-File Audit (`d86bae2`)

Before mapping changes, the repository (`src/`, `server/`, `cli/`, `scripts/`, `skills/`, `tests/`) was scanned for unreferenced modules and orphan scripts:

- **`src/` and `server/` TypeScript/TSX modules:** **0 orphan files.** Every `.ts` / `.tsx` file under `src/` is imported in the live app/server/CLI dependency graph (`server/mcp.ts` and `server/standalone.ts` are the two server entrypoints invoked via `scripts/mcp.mjs` and `scripts/serve.mjs`).
- **`scripts/` and `skills/`:** All `.mjs` / `.sh` scripts are wired into `package.json` or `scripts/run-tests.mjs`.
  - **Note on duplicate skill names (resolved in v3.9.0):** `pulsedeck-scripter` and `pulsedeck-music-scripter` used to both exist. The duplicate was removed; [`skills/pulsedeck-scripter/SKILL.md`](../skills/pulsedeck-scripter/SKILL.md) is now the one authoritative skill, and both [`scripts/verify-tool.mjs`](../scripts/verify-tool.mjs) and [`README.md`](../README.md) point at it.

---

## 1. Master Findings & Architecture Map

### Pillar A — Making PulseDeck Truly Agentic (Closed-Loop & Live)

| ID | Gap / Bottleneck | Related Files & Symbols | Why Fix It |
|---|---|---|---|
| **A1** | **Song audit exists in UI & template tests, but is invisible to MCP/CLI/Bridge agents** | [`src/music/analysis/analyze.ts`](../src/music/analysis/analyze.ts) (`analyzeProject`, `auditTemplate`, `auditFailures`, `LIVE_AUDIT_GATES`)<br>[`src/components/SongAuditBadge.tsx`](../src/components/SongAuditBadge.tsx)<br>[`server/tools.ts`](../server/tools.ts)<br>[`server/mcp.ts`](../server/mcp.ts)<br>[`cli/main.ts`](../cli/main.ts) | Agents currently compose or edit blind: they receive `notes` count and `warnings`, but cannot query `melodyCoverage`, `energyDelta`, `clash` (6-band spectral masking), `outOfRange`, or `silentBars`—nor audio peak/RMS headroom from `renderProjectToFiles`. |
| **A2** | **No autonomous self-repair loop after compose/compile** | [`server/tools.ts`](../server/tools.ts) (`composeTool`, `compileScriptTool`)<br>[`src/music/patternSearch.ts`](../src/music/patternSearch.ts) (`refineComposedProject`) | If an agent-generated song or `SongScript` fails an audit gate (`clash > maxClash`, `silentBars > 0`, `energyDelta < minEnergyDelta`, `outOfRange > 0`), the agent must manually guess fixes instead of letting the engine run bounded auto-repair passes and report the diff. |
| **A3** | **MCP (`server/mcp.ts`) and Live Studio (`server/agentBridge.ts`) are split brains** | [`server/mcp.ts`](../server/mcp.ts)<br>[`server/tools.ts`](../server/tools.ts)<br>[`server/agentBridge.ts`](../server/agentBridge.ts) (`POST /agent/action`, `GET /agent/stream`)<br>[`src/hooks/useStudioDeck.ts`](../src/hooks/useStudioDeck.ts) | MCP tools write `.pulsedeck/songs/*.json` on disk, while the browser studio listens to SSE on `/agent/stream`. An external MCP agent cannot compose/edit a song and immediately load, play, or animate it in the open 3D stage without manual user reload. |
| **A4** | **Agent edits are too coarse (`pulsedeck_edit` cannot edit music)** | [`server/tools.ts`](../server/tools.ts) (`editTool`)<br>[`server/mcp.ts`](../server/mcp.ts) (`pulsedeck_edit`)<br>[`src/agent/actions.ts`](../src/agent/actions.ts) (`normalizeAction`)<br>[`src/agent/session.ts`](../src/agent/session.ts) (`applyAction`) | `editTool` only supports metadata and whole-track operations (`set_bpm`, `set_meter`, `set_key`, `set_title`, `set_space`, `add_instrument`, `swap_instrument`, `mute_track`, `remove_track`, `add_section`, `set_section_bars`). Agents cannot transpose a section, regenerate one part, change section energy, add a fill, or edit notes surgically. |
| **A5** | **`PromptComposerBar` is one-shot regex; `AdaptivePreferences` isn't fed into composition** | [`src/components/PromptComposerBar.tsx`](../src/components/PromptComposerBar.tsx)<br>[`src/music/promptComposer.ts`](../src/music/promptComposer.ts) (`briefFromPrompt`, `composeFromPrompt`)<br>[`src/components/GhostProducerPanel.tsx`](../src/components/GhostProducerPanel.tsx)<br>[`src/dna/adaptivePreferences.ts`](../src/dna/adaptivePreferences.ts) (`AdaptivePreferences`, `favoriteInstruments`, `favoriteGenres`) | 1) Every prompt in the studio overwrites the entire project instead of supporting iterative edits (*"drop drums in intro, swap piano to rhodes"*).<br>2) `GhostProducerPanel` logs past actions, but offers no **Plan → Preview Diff → Apply / Rollback** workflow or proactive suggestions.<br>3) `AdaptivePreferences` already learns favorite instruments/genres/macros, yet `briefFromPrompt` and `composeSong` ignore it. |

---

### Pillar B — Making PulseDeck Better at Making Songs (Musicality, Mix & Arrangement)

| ID | Gap / Bottleneck | Related Files & Symbols | Why Fix It |
|---|---|---|---|
| **B1** | **Chord voicings lack smooth voice leading and harmonic color** | [`src/music/theory.ts`](../src/music/theory.ts) (`buildChord`, `diatonicChord`)<br>[`src/music/harmony/progressions.ts`](../src/music/harmony/progressions.ts) (`PROGRESSIONS`)<br>[`src/music/script.ts`](../src/music/script.ts)<br>[`src/music/composer.ts`](../src/music/composer.ts) | Chords jump in root position across bar boundaries instead of choosing nearest inversions (minimal semitone movement). `PROGRESSIONS` also lacks borrowed chords, secondary dominants, and slash/pedal bass voicings that make pop, jazz, and orchestral progressions feel human. |
| **B2** | **Lead lines lack motif development across sections** | [`src/music/melody/phrase.ts`](../src/music/melody/phrase.ts) (`phrasePlan`, `PhraseRole`)<br>[`src/music/composer.ts`](../src/music/composer.ts)<br>[`src/music/script.ts`](../src/music/script.ts) | `phrasePlan` marks bars as `statement / response / rest / cadence` by weight, and `refineComposedProject` thins `rest` bars, but there is no shared **2–4 bar motif memory** transformed across sections (sequence, octave lift on chorus, rhythmic variation, counter-melody call-and-response). |
| **B3** | **Section transitions need automatic ear candy & phrasing cues** | [`src/music/composer.ts`](../src/music/composer.ts) (`SongBrief.transitions`)<br>[`src/audio/voices/transitions.ts`](../src/audio/voices/transitions.ts)<br>[`src/audio/AudioEngine.ts`](../src/audio/AudioEngine.ts)<br>[`src/audio/wavExporter.ts`](../src/audio/wavExporter.ts) | Great arrangements signal section changes with pre-drop snare rolls, reverse swells/risers, crash impacts, and 1-beat dropouts. Expanding structured transition metadata in `UniversalSection` ensures every genre template and prompt-composed song breathes naturally. |
| **B4** | **Anti-clash refinement only drops off-beat notes instead of orchestrating register & pan** | [`src/music/patternSearch.ts`](../src/music/patternSearch.ts) (`refineComposedProject`, `thinMaskedParts`, `spectralClash`)<br>[`src/audio/channelRack.ts`](../src/audio/channelRack.ts) | `thinMaskedParts` currently resolves `spectralClash > 0.5` by deleting up to 30% of off-beat notes. In real orchestration, mud between keys, pads, and guitars is solved better by **octave separation**, **chord thinning (dropping duplicated thirds/fifths)**, **L/R panning offsets**, and **HPF trimming** on non-bass parts. |
| **B5** | **Audio loudness/clipping stats exist only during offline export** | [`src/audio/loudness.ts`](../src/audio/loudness.ts)<br>[`src/audio/wavExporter.ts`](../src/audio/wavExporter.ts)<br>[`server/render.ts`](../server/render.ts) | Agents and users only discover clipping, weak RMS, or sub-heavy mud after manually inspecting WAV output. Surfacing quick render/headroom diagnostics in `audit` and export previews closes the mix quality loop. |

---

### Pillar C — Making Instruments Easily Accessible (UI, Prompt & Agent Discovery)

| ID | Gap / Bottleneck | Related Files & Symbols | Why Fix It |
|---|---|---|---|
| **C1** | **No keyboard-first quick instrument palette (`Cmd/Ctrl + K`)** | [`src/hooks/useStudioDeck.ts`](../src/hooks/useStudioDeck.ts) (`shortcutRef`, `vault` state)<br>[`src/components/InstrumentVault.tsx`](../src/components/InstrumentVault.tsx)<br>[`src/components/InstrumentRack.tsx`](../src/components/InstrumentRack.tsx) | `useStudioDeck` handles `Cmd/Ctrl+Z/Y/S`, `Space`, `1-4`, and `M`, but has no quick-launcher. Reaching one of the 56 instruments requires navigating to `InstrumentRack` and opening the `InstrumentVault` modal, then clicking audition manually. |
| **C2** | **Instrument matching is exact-substring and single-lead only** | [`src/types/instruments.ts`](../src/types/instruments.ts) (`InstrumentDefinition`)<br>[`src/audio/instrumentCatalog.ts`](../src/audio/instrumentCatalog.ts) (`INSTRUMENT_CATALOG`)<br>[`src/music/promptComposer.ts`](../src/music/promptComposer.ts) (`parseLeadInstrument`)<br>[`server/tools.ts`](../server/tools.ts) (`instrumentsTool`) | Asking for `"warm rhodes"`, `"sub bass"`, `"fiddle"`, or `"with cello and trumpet"` fails or picks only one lead because `InstrumentDefinition` lacks `aliases` and timbre `tags`, and `parseLeadInstrument` returns at most one string. |
| **C3** | **Slow multi-click track swapping & cold soundfont first-play** | [`src/components/InstrumentRack.tsx`](../src/components/InstrumentRack.tsx)<br>[`src/components/TrackMixer.tsx`](../src/components/TrackMixer.tsx)<br>[`src/audio/smplrLoader.ts`](../src/audio/smplrLoader.ts) | Swapping a bass/lead timbre opens the full 56-instrument vault instead of offering an inline role-filtered quick-swap menu. Furthermore, `smplr` soundfonts only start fetching on first note/audition, causing cold-start fallback to local samples during quick browsing. |

---

## 2. Phased Implementation Plan (`v3.7` – `v3.9`)

### Phase 1 (`v3.7`) — Closed-Loop Agent Tools & Live Studio Bridge
**Goal:** Give every agent (`MCP`, `CLI`, `HTTP Bridge`, `Ghost Producer`) eyes, surgical editing tools, and a direct pipe into the live browser studio.

1. **Add `auditTool` + `pulsedeck_audit` + `deck audit`**
   - **Files:** `server/tools.ts`, `server/mcp.ts`, `cli/main.ts`, `src/music/analysis/analyze.ts`.
   - **Behavior:** Return `ProjectAudit` (`notes`, `drumHits`, `notesPerBar`, `melodyCoverage`, `energyDelta`, `clash`, `outOfRange`, `silentBars`), `auditFailures`, and actionable machine-readable `recommendations` (e.g. `{ action: 'shift_octave', trackId, delta: 12, reason: 'midrange clash 0.64' }`). Optional `audio: true` runs a fast render check via `server/render.ts` for `peak`, `rms`, clipping, quiet and headroom warnings.
2. **Add bounded self-repair (`autoFix` / `refine`)**
   - **Files:** `server/tools.ts`, `src/music/patternSearch.ts`.
   - **Behavior:** Optional `autoRepair: true` on `composeTool` / `compileScriptTool` runs `refineComposedProject` + deterministic fix passes (fill silent post-intro bars from neighboring bars, clamp/octave-fold out-of-range notes, widen section energy contrast if `< 0.2`) and reports every repair in `warnings` / `repairs`.
3. **Unify MCP & Live Studio Bridge**
   - **Files:** `src/types/studio.ts`, `src/agent/actions.ts`, `src/agent/session.ts`, `server/agentBridge.ts`, `server/tools.ts`, `server/mcp.ts`, `src/hooks/useStudioDeck.ts`.
   - **Behavior:**
     - Add validated `load_project` / `apply_universal` `AgentAction` (respecting `StudioLocks` or returning explicit lock refusals).
     - Add `POST /agent/compose` and `POST /agent/load` on `agentBridge.ts`, plus `live: true` / `pulsedeck_push_to_studio` in `mcp.ts` (forwarding to the local bridge when running on `:4400`, with clean offline fallback when headless).
4. **Surgical `pulsedeck_edit` operations**
   - **Files:** `server/tools.ts`, `server/mcp.ts`, `src/music/noteEditing.ts`.
   - **New ops:** `transpose_section`, `set_section_energy`, `regenerate_part`, `humanize_track`, `set_track_mix` (`volume`, `pan`, `eqLowDb`, `eqMidDb`, `eqHighDb`, `reverbSend`, `delaySend`), and `edit_notes` (add/remove/shift notes by bar/step).
5. **Skill & doc cleanup**
   - Update `scripts/verify-tool.mjs`, `README.md`, and `skills/` so `pulsedeck-scripter` and `pulsedeck-music-scripter` are consolidated into one authoritative skill without breaking `npm run verify:tool`.

**Phase 1 Exit Criteria & Tests:**
- New `tests/agentLoop.test.ts` verifying audit recommendations, `autoRepair` filling silent bars, folding out-of-range notes and widening energy, the note-edit helpers and `load_project`.
- `npm run verify:tool` drives `auditTool`, `autoRepair`, all six surgical `editTool` operations and the bridge compose/load routes.
- `npm run verify:tool`, `npm run typecheck`, `npm test` pass.

---

### Phase 2 (`v3.8`) — Smarter Songwriting, Mix Separation & Co-Producer UI
**Goal:** Make PulseDeck songs sound noticeably more musical, structured, and mixed—and let the in-app prompt bar iterate rather than overwrite.

1. **Voice Leading & Extended Harmony**
   - **Files:** `src/music/theory.ts`, `src/music/harmony/progressions.ts`, `src/music/script.ts`, `src/music/composer.ts`.
   - **Implementation:**
     - Add `voiceLeadChord(prevMidi: number[], targetChordPitchClasses: number[], range: [number, number]): number[]` in `src/music/theory.ts` to minimize total voice movement between bars.
     - Add optional `slashBassDegree`, `borrowed` / `borrowedDegrees` (major-quality borrowed colour), and `harmonicRhythm` (`1 | 2` chords/bar) support to `SongScript` harmony; `PROGRESSIONS` carries and exposes the same metadata through `progressionHarmony`.
2. **Motif Engine & Call-and-Response Counter-Melody**
   - **Files:** `src/music/melody/phrase.ts`, `src/music/composer.ts`, `src/music/script.ts`.
   - **Implementation:**
     - Generate a 2-bar seed motif in `melody/phrase.ts` (`createMotif`, `developMotif`) with deterministic transforms (`repeat`, `sequence`, `invert`, `rhythmic_var`, `octave_lift`).
     - In `composer.ts` and `script.ts`, have high-energy sections lift or ornament the motif; scripted `counter` parts answer with short notes during `rest` slots and otherwise hold the chord root.
3. **Transition Ear Candy**
   - **Files:** `src/music/composer.ts`, `src/audio/voices/transitions.ts`, `src/audio/AudioEngine.ts`, `src/audio/wavExporter.ts`.
   - **Implementation:** Ensure `UniversalSection` transitions emit deterministic drum fills (`bar` final 2–4 beats), crash/impact hits on section entry, and subtle HPF/riser sweeps before high-energy drops—with strict live-to-offline parity.
4. **Orchestrated Anti-Mud Balancing**
   - **Files:** `src/music/patternSearch.ts`, `src/audio/channelRack.ts`.
   - **Implementation:** Before dropping notes in `thinMaskedParts`, attempt non-destructive fixes:
     1. Octave-shift colliding inner parts (`+12` / `-12`) within `instrument.noteRange`.
     2. Thin chord density (omit doubled root/fifth in busy sections).
     3. Apply deterministic L/R pan spread (`±0.2` to `±0.45`) and gentle HPF (`140–220 Hz`) on non-bass pitched tracks.
5. **Iterative In-Studio Co-Producer & Taste Memory**
   - **Files:** `src/music/promptComposer.ts`, `src/components/PromptComposerBar.tsx`, `src/components/GhostProducerPanel.tsx`, `src/dna/adaptivePreferences.ts`, `src/hooks/useStudioDeck.ts`.
   - **Implementation:**
     - Detect **edit vs. compose** intent in `promptComposer.ts` (e.g., *"make it faster"*, *"darker"*, *"swap lead to sax"*, *"add cello"* → emits targeted `AgentAction[]` instead of wiping the whole song).
     - Add a **Plan / Diff Preview** card in `PromptComposerBar.tsx` (the in-studio prompt surface) before applying multi-step edits; agent-driven changes still pass through `GhostProducerPanel` and `StudioLocks`.
     - Feed `favoriteInstruments` and `favoriteGenres` from `AdaptivePreferences` as soft tie-breakers in `briefFromPrompt` when the user omits specific instruments/styles.

**Phase 2 Exit Criteria & Tests:**
- Unit tests for `voiceLeadChord`, `developMotif`, `thinMaskedParts` octave/pan resolution, and iterative `promptComposer` action diffs.
- `npm run templates:audit` passes all 13 templates with improved `clash` scores.

---

### Phase 3 (`v3.9`) — Instant Instrument Access & Zero-Friction Sound Discovery
**Goal:** Make all 56+ instruments discoverable in <1 second by keyboard, natural language, or inline channel controls.

1. **Semantic Catalog Metadata (`aliases` & `tags`)**
   - **Files:** `src/types/instruments.ts`, `src/audio/instrumentCatalog.ts`, `server/tools.ts`.
   - **Implementation:**
     - Extend `InstrumentDefinition` with `aliases?: string[]` and `tags?: string[]` (e.g., `rhodes` → `['epiano', 'fender', 'neo soul', 'warm']`; `titan_808` → `['808', 'sub', 'phonk', 'trap', 'heavy']`; `violin` → `['fiddle', 'strings', 'bowed', 'expressive']`).
     - Upgrade `instrumentsTool` (`server/tools.ts`) and `InstrumentVault` search to rank exact ID/name hits first, then alias/tag matches.
2. **Multi-Instrument & Natural-Language Prompt Casting**
   - **Files:** `src/music/promptComposer.ts`, `src/music/composer.ts`.
   - **Implementation:**
     - Replace single-match `parseLeadInstrument` with `parsePromptInstruments(prompt)` returning `{ lead?, extraInstruments: string[], excludeInstruments?: string[] }` using the new `aliases` + `tags`.
     - Prompts like *"warm lofi with rhodes, upright bass, and flute lead"* cast every named instrument into its matching `TrackRole`.
3. **Global `Cmd/Ctrl + K` Quick Instrument Palette with Auto-Audition**
   - **Files:** `src/components/InstrumentPalette.tsx` [NEW], `src/hooks/useStudioDeck.ts`, `src/App.tsx`.
   - **Implementation:**
     - Bind `Cmd/Ctrl + K` in `useStudioDeck.ts` shortcut handler (when not focused in an input, or cleanly toggling the palette).
     - Support fuzzy search across name/alias/tag/genre, Up/Down keyboard navigation, optional **auto-audition on highlight** (`previewInstrument`), and `Enter` to **Add Track** (or **Swap Selected Track** when `Shift+Enter` or swap mode is active).
4. **Inline Role-Filtered Quick-Swap & Ensemble Pre-Warming**
   - **Files:** `src/components/InstrumentRack.tsx`, `src/components/TrackMixer.tsx`, `src/audio/smplrLoader.ts`.
   - **Implementation:**
     - Add a compact inline popover/dropdown on each track card showing same-`role` instruments + user favorites (`vaultPrefs` / `AdaptivePreferences`) for 1-click swapping without opening the full `InstrumentVault`.
     - Add `SmplrLoader.prewarm(ctx, definitions)`, wrapped by `AudioEngine.prewarmInstruments(ids)` with a pending queue that flushes when the graph starts, triggered when loading a song/ensemble or hovering an ensemble template, so soundfont samples are cached before the user clicks play or audition.

**Phase 3 Exit Criteria & Tests:**
- Unit tests for `aliases`/`tags` search ranking and multi-instrument `briefFromPrompt`.
- Playwright E2E coverage in `tests/e2e/stage-and-studio.mjs` (or `scripts/e2e-studio.mjs`) for `Cmd/Ctrl + K` palette open, search, and add-track flow.
- `npm run typecheck`, `npm test`, and `npm run build` pass.

---

## 3. Implementation Status (v3.9.0)

Every phase below is implemented and verified. The map from plan item to code:

| Plan item | Code |
|---|---|
| A1 audit in every agent surface | `auditTool` / `buildRecommendations` (`server/tools.ts`, `src/music/analysis/analyze.ts`), `pulsedeck_audit`, `deck audit` |
| A2 bounded self-repair | `autoRepairProject` (`src/music/repair.ts`), `autoRepair: true` / `--auto-repair` |
| A3 unified bridge | `POST /agent/compose`, `POST /agent/load`, SSE `project`, `load_project`, `pulsedeck_push_to_studio` |
| A4 surgical edits | `transpose_section`, `set_section_energy`, `regenerate_part`, `humanize_track`, `set_track_mix`, `edit_notes`, `thin_notes` (`server/tools.ts`, `src/music/noteEditing.ts`) |
| A5 iterative prompts & taste | `applyPromptEdits`, `isEditPrompt`, Plan/Diff card (`src/music/promptComposer.ts`, `src/components/PromptComposerBar.tsx`) |
| B1 voice leading & harmony | `voiceLeadChord` (`src/music/theory.ts`), slash bass/harmonic rhythm and borrowed major colour in `SongScript`, four new progressions |
| B2 motif development | `createMotif`, `developMotif`, `motifPlan` (`src/music/melody/phrase.ts`), `generatedLead`, script lead + `counter` answers |
| B3 transition ear candy | section-entry crash/impact + fills (`throughCompose`) |
| B4 orchestrated anti-mud | octave separation, pan spread, 160 Hz HPF and chord thinning before any drop (`thinMaskedParts`) |
| B5 loudness feedback | `auditTool({ audio: true })` reports peak, RMS, clipping and headroom |
| C1 Cmd/Ctrl+K palette | `src/components/InstrumentPalette.tsx`, shortcut in `useStudioDeck` |
| C2 aliases/tags & multi-cast | `aliases`/`tags`, `rankInstruments`, `parsePromptInstruments` |
| C3 inline swap & pre-warm | `InstrumentRack` quick swap, hover pre-warm in `EnsembleBar`, `SmplrLoader.prewarm` via `AudioEngine.prewarmInstruments` |

Verification: `npm run typecheck`, `npm test`, `npm run build`,
`npm run templates:audit` (13/13) and `npm run verify:tool` (82/82) pass.

## 4. Quick Verification Checklist (After Each Phase)

```powershell
npm run typecheck
npm test
npm run build
npm run templates:audit
npm run verify:tool
```
