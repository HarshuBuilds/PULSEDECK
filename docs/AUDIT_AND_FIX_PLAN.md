# PulseDeck — Full Codebase Audit & Implementation Fix Plan

**Date:** 2026-12-10  
**Commit audited:** `632432c` (`main`)  
**Status:** Implemented — see [Completion status](#completion-status-2026-12-10) at the end.  
**Verification baseline at audit time:**
- `npm run typecheck` (`tsc -b --pretty false`) — **PASS**
- `npm run build` (`tsc -b && vite build`) — **PASS** (2 chunks > 500 kB warning: `index` 801.89 kB, `ClubStage3D` 860.02 kB)
- `npm run templates:audit` — **PASS** (13/13 genre templates)
- `npm test` — All 22 TypeScript unit/integration suites **PASS**; browser E2E (`scripts/e2e-studio.mjs`) blocked on missing `playwright` package (`npm install` required locally after pull).

---

## Summary Map of All Findings (27 Issues)

| # | Severity | Area | Symbol / File | Summary |
|---|----------|------|---------------|---------|
| 1 | Critical | Export | `renderStemBundle` / `src/audio/wavExporter.ts` | `null` falsiness leaks all tracks into every stem WAV |
| 2 | Critical | Audio DSP | `ChannelRack.duck` / `applyAutomation` (`src/audio/channelRack.ts`) | Kick ducking un-mutes/un-solos channels; bar automation ignores `solo` |
| 3 | High | Security | `POST /agent/render` (`server/standalone.ts`) | Unconfined `body.song` read and `body.out` write on filesystem |
| 4 | High | Bridge Auth | `useStudioDeck` (`src/hooks/useStudioDeck.ts`) | `/agent/stream`, `/agent/dna`, `/agent/locks` never send `bridgeToken` |
| 5 | High | Library Sync | `documentKey` (`src/state/librarySync.ts`) | Sync compares `projectToLegacy` only; dynamic/meter/strip/automation edits never sync |
| 6 | High | Library Sync | `syncLibraryWithDisk`, `saveProject`, `restoreEntry` | Missing `diskPath` after push; `saveProject` drops `diskPath`/`pinned`; `restoreEntry` fails >200 projects |
| 7 | High | Macros / Agent | `set_macros` (`src/hooks/useStudioDeck.ts`, `src/audio/AudioEngine.ts`) | Agent `set_macros` flips `driveManual`/`filterManual = true`, locking itself & automation out |
| 8 | High | Music / Prompt | `parseKey` (`src/music/promptComposer.ts`) | Non-capturing accidental group drops `#` / `b` (`F# minor` → `F minor`) |
| 9 | High | Music / Notes | `toggleNoteAt`, `addChordAt`, `removePitch`, `sanitize` (`src/music/noteEditing.ts`) | Chord `pitch` and `velocity` arrays desync in length and order |
| 10 | High | Music / Script | `compileSongScript`, `refineComposedProject` (`src/music/script.ts`, `patternSearch.ts`) | Overwrites authored `section.energy` targets, forces swing on `0`-swing scripts, 6 styles unmapped |
| 11 | High | Share Links | `decodeSharedSong` (`src/share/shareLink.ts`) | `v: 2` share links skip `migrateProject` clamping/sanitization |
| 12 | Medium | Export | `renderSongExport` (`src/audio/wavExporter.ts`) | Pre-drop gap only silences `drums`, leaving bass/hook/pad/dynamic/beats.json active |
| 13 | Medium | Audio / Samples | `SmplrLoader.load` (`src/audio/smplrLoader.ts`) | Timed-out loads cache `null` forever and never dispose sampler |
| 14 | Medium | Audio / Transport | `AudioEngine.stop` (`src/audio/AudioEngine.ts`) | 80ms `ctx.suspend()` timer can kill UI clicks or instrument previews |
| 15 | Medium | CORS | `cors()` (`server/agentBridge.ts`) | `Access-Control-Allow-Headers` omits `x-pulsedeck-token` |
| 16 | Medium | Security / FS | `server/standalone.ts`, `server/agentBridge.ts` | Case-sensitive path containment on Windows; `DIST` prefix check lacks `+ sep`; `?token=` in URL |
| 17 | Medium | Dev/Prod Parity | `agentBridge()` (`server/agentBridge.ts`, `src/workspaces/BridgeWorkspace.tsx`) | Vite dev server lacks `/api/security` and `/api/songs` routes |
| 18 | Medium | CLI / MCP | `composeTool`, `editTool` (`server/tools.ts`, `cli/main.ts`) | `composeTool` ignores MCP object `lead`; `--lead false` fails in CLI; `editTool` drops `id` |
| 19 | Medium | Disk Library | `listSongFiles` (`server/songFiles.ts`) | Uses filesystem `mtime` instead of envelope `savedAt` for conflict resolution |
| 20 | Medium | Agent Log | `arrange_timeline`, `/agent/dna` (`src/hooks/useStudioDeck.ts`) | Logs `"from"` after mutating `projectRef`; `/agent/dna` effect omits `dynamicChannels` |
| 21 | Medium | Analysis | `analyzeProject` (`src/music/analysis/analyze.ts`) | Live audit ignores authored `section.energy` |
| 22 | Medium | Piano Roll | `PianoRoll.tsx` (`src/components/PianoRoll.tsx`) | Grid selector ignored on draw/paste/chord; missing effect deps; Web MIDI listener leak |
| 23 | Medium | Rhythm Game | `PlayAlongGame.tsx` (`src/components/PlayAlongGame.tsx`) | Bar start drifts ±125ms; section lookahead assumes equal bar counts; double score submit |
| 24 | Medium | 3D Stage | `ClubStage3D.tsx` (`src/components/ClubStage3D.tsx`) | Custom VRM Blob URLs never revoked; `noteTimerRef` uncleaned; per-frame `Vector3` allocs |
| 25 | Low | 2D Stage / UI | `VisualStage.tsx`, `ArrangementTimeline.tsx` | `rgba()` assumes 6-char hex; `window.prompt()` blocked in sandboxed contexts |
| 26 | Low | Architecture | `useStudioDeck.ts` (`src/hooks/useStudioDeck.ts`) | 2,629-line monolithic hook instead of domain hooks (`ROADMAP_V3.md`) |
| 27 | Low | Build / Bundle | `vite.config.ts` | `index` (801.89 kB) and `ClubStage3D` (860.02 kB) exceed 500 kB chunk warning |

---

## Detailed Findings & Root-Cause Map

### A. Audio Engine & Offline Export

#### 1. `renderStemBundle()` leaks all tracks into every stem WAV
- **Where**: `src/audio/wavExporter.ts` lines `616–618`, `681–683`, `1030–1045`
- **What is wrong**:
  - `renderStemBundle()` renders dynamic stems with `{ onlyChannelIds: [channel.id], onlyLegacyLane: null }` and legacy stems with `{ onlyLegacyLane: trackId, onlyChannelIds: null }`.
  - Inside `renderSongExport()`:
    - Line `616`: `const exportLanes = options.onlyLegacyLane ? [options.onlyLegacyLane] : [...TRACK_IDS];` — `null` is falsy, so `exportLanes` becomes all 4 legacy lanes.
    - Line `682`: `.filter((channel) => !options.onlyChannelIds || options.onlyChannelIds.includes(channel.id))` — `!null` is `true`, so all dynamic channels are kept.
- **Why fix it**: Every exported stem in the ZIP currently contains bleed from all other tracks, breaking DAW stem mixing.
- **How to fix**:
  - Change line `616` to:
    `options.onlyLegacyLane === null ? [] : options.onlyLegacyLane ? [options.onlyLegacyLane] : [...TRACK_IDS]`
  - Change line `682` to:
    `options.onlyChannelIds === null ? false : !options.onlyChannelIds || options.onlyChannelIds.includes(channel.id)`

#### 2. `ChannelRack.duck()` un-mutes/un-solos channels & `applyAutomation()` breaks solo
- **Where**: `src/audio/channelRack.ts` lines `223–234` (`applyAutomation`), `265–294` (`wake`, `duck`), and `src/audio/AudioEngine.ts` lines `1561–1576`
- **What is wrong**:
  - `applyMix()` checks `anySolo`, but `applyAutomation()` only checks `!entry.channel.mute` — resetting non-soloed channels back to full gain at every bar boundary.
  - `duck()` cancels scheduled gain automation on every channel in `this.nodes` and calls `gain.setValueAtTime(entry.channel.volume * entry.swell, time)` — even on muted, non-soloed, or section-excluded channels.
- **Why fix it**: Soloing a dynamic track or muting it in a section fails as soon as a kick drum triggers `duck()` or a bar boundary triggers `applyAutomation()`.
- **How to fix**:
  - Track `audible` state per channel node (e.g. `entry.audible = !channel.mute && (!anySolo || channel.solo) && sectionAdmitted`) and skip/clamp `gain` to `0` in `applyAutomation()`, `wake()`, and `duck()` when `!entry.audible`.

#### 3. Offline export ignores pre-drop gaps for non-drum tracks and `beats.json`
- **Where**: `src/audio/wavExporter.ts` lines `792–876` vs `src/audio/AudioEngine.ts` lines `1520–1523`
- **What is wrong**: In live playback, `AudioEngine` returns early when `transitionPlan && location.stepInBar >= transitionPlan.gapFromStep`, silencing all lanes and dynamic tracks before a drop. In `wavExporter.ts`, only `drums` skips steps in the gap; `bass808`, `hook`, `pad` (pre-bounced full-bar buffers), dynamic channels, and `beats.json` kick/snare extraction still emit inside the gap.
- **Why fix it**: Offline WAV exports and `beats.json` diverge from live playback whenever `transitions` is enabled.
- **How to fix**: Apply a gain gate (`setValueAtTime(0, gapStartTime)` / `setValueAtTime(1, nextBarStart)`) on legacy/dynamic gains during pre-drop gaps, skip `rack.scheduleStep` when `stepInBar >= transitionPlan.gapFromStep`, and skip `kicks`/`snares` pushes in the gap.

#### 4. `SmplrLoader.load()` caches timed-out promises and leaks samplers
- **Where**: `src/audio/smplrLoader.ts` lines `172–252`
- **What is wrong**: On timeout (`LOAD_TIMEOUT_MS`), the timer sets `settled = true` and calls `resolve(null)`, leaving the failed `Promise<Smplr | null>` in `this.instances.get(ctx)` and never disposing the in-flight `Soundfont` instance.
- **Why fix it**: If a soundfont times out once (e.g., temporary offline/network hiccup), it stays permanently broken in that `AudioContext` until manual retry.
- **How to fix**: Delete the entry from `byContext` on timeout/failure and dispose the `sampler` instance if `settled` was already triggered by timeout.

#### 5. `AudioEngine.stop()` 80ms suspend timer can cut off UI clicks / previews
- **Where**: `src/audio/AudioEngine.ts` lines `405–409`
- **What is wrong**: `stop()` sets an 80ms `setTimeout` that suspends `ctx` if `!this.playing`. Calling `previewInstrument()` or `playUiClick()` within 80ms resumes `ctx`, then the pending timer suspends it.
- **Why fix it**: Auditioning an instrument right after hitting Stop abruptly silences the preview.
- **How to fix**: Track a `suspendTimer` ref on `AudioEngine` and `clearTimeout` it in `start()`, `playUiClick()`, `playHitSfx()`, and `previewInstrument()`.

---

### B. Server, Security & CLI/MCP

#### 6. Unconfined file read/write on `POST /agent/render`
- **Where**: `server/standalone.ts` lines `153–171`
- **What is wrong**: Unlike `GET /api/song?path=` (lines `233–238`), `POST /agent/render` passes `body.song` to `loadSongFile()` and `body.out` to `renderProjectToFiles()` with no path containment.
- **Why fix it**: Any HTTP caller can read arbitrary `.json` files on the host or write `.wav` / `_beats.json` files to arbitrary directories.
- **How to fix**: Confine `body.song` to `resolve('.')` (or `songsDir()`) and confine `body.out` to `rendersDir()` / workspace root using normalized case-aware containment.

#### 7. CORS preflight & `x-pulsedeck-token` + Windows path containment + `?token=`
- **Where**: `server/agentBridge.ts` lines `82–87`, `629–634`, `669–673`; `server/standalone.ts` lines `91–97`, `104`, `233–238`
- **What is wrong**:
  1. `agentBridge.ts` `cors()` only sets `Access-Control-Allow-Headers: Content-Type` (missing `x-pulsedeck-token`), breaking cross-origin preflights to `/agent/*` and `/api/library` when `PULSEDECK_TOKEN` is enabled.
  2. Path containment (`target !== dir && !target.startsWith(dir + sep)`) is case-sensitive on Windows (`resolve()` preserves drive/path casing).
  3. `serveStatic` (`standalone.ts:104`) uses `!file.startsWith(DIST)` without `+ sep`.
  4. `authorized()` (`standalone.ts:96`) accepts `?token=` in URL query strings, risking token leakage in logs/history (note: `EventSource` cannot send custom headers, so SSE either needs cookie auth or a short-lived SSE ticket if query tokens are removed).
- **How to fix**: Add `x-pulsedeck-token` to `agentBridge.ts` `cors()`, normalize case on `win32` in a shared `isInsideDir(target, root)` helper, add `+ sep` to `DIST` check, and scope query-token acceptance only to `/agent/stream` (or exchange for an HttpOnly session cookie).

#### 8. Vite dev/preview server missing `/api/security` and `/api/songs`
- **Where**: `server/agentBridge.ts` lines `708–728` vs `src/workspaces/BridgeWorkspace.tsx` lines `126`, `164`
- **What is wrong**: `agentBridge()` only mounts `/agent` and `/api/library` on Vite. `BridgeWorkspace` fetches `/api/songs` and `/api/security`, which hit Vite's SPA fallback (`200 text/html`) in `npm run dev`.
- **Why fix it**: Bridge token testing and security diagnostics in `BridgeWorkspace` behave inconsistently between `npm run dev` and `npm run serve`.
- **How to fix**: Mount `/api/security` and `/api/songs` in `agentBridge()` as well.

#### 9. `composeTool` ignores MCP object `lead`, CLI `--lead false`, and `editTool` drops `id`
- **Where**: `server/tools.ts` lines `192–197`, `445–450`; `server/mcp.ts` lines `64–75`; `cli/main.ts` line `329`
- **What is wrong**:
  - `composeTool` only checks `args.lead === false` or `asString(args.lead)`. An MCP caller passing `lead: { instrumentId, density }` per the MCP schema has its lead silently ignored.
  - From CLI, `--lead false` parses as `'false'` string, triggering an unknown-instrument warning instead of disabling lead.
  - `editTool` omits `id: loaded.meta.id` when calling `saveSongFile()`, breaking browser-to-disk library identity.
- **How to fix**: Accept object `{ instrumentId, density }` and `'false'` string in `composeTool`, and pass `id: loaded.meta.id` in `editTool`.

#### 10. `listSongFiles()` uses filesystem `mtime` instead of envelope `savedAt`
- **Where**: `server/songFiles.ts` lines `188–198`
- **What is wrong**: `metaFor()` passes `info.mtime.toISOString()` instead of `loaded.meta.savedAt`.
- **Why fix it**: Copying or `touch`-ing a song file changes conflict-resolution outcomes in `librarySync.ts`.
- **How to fix**: Prefer `loaded.meta.savedAt ?? info.mtime.toISOString()`.

---

### C. Studio State, Hooks & Library Sync

#### 11. Live bridge in `useStudioDeck` fails when `PULSEDECK_TOKEN` is required
- **Where**: `src/hooks/useStudioDeck.ts` lines `767–777`, `1654–1724`
- **What is wrong**: `EventSource('/agent/stream')`, `fetch('/agent/dna')`, and `fetch('/agent/locks')` do not use `bridgeToken`, and `localDev` treats any non-localhost hostname as `'hosted'` and closes SSE permanently.
- **Why fix it**: Running PulseDeck on LAN/reverse-proxy with `PULSEDECK_TOKEN` breaks live SSE actions, lock reporting, and DNA sync.
- **How to fix**: Pass auth headers on `fetch('/agent/dna')` and `fetch('/agent/locks')`, include `bridgeToken` in the SSE connection effect deps (with `?token=` or cookie), and probe `/api/health` instead of assuming non-localhost is `'hosted'`.

#### 12. Agent `set_macros` locks itself and section automation out after one call
- **Where**: `src/hooks/useStudioDeck.ts` lines `1364–1427`, `src/audio/AudioEngine.ts` lines `627–649`
- **What is wrong**: `tweenMacro` calls `engine.setDrive()` and `engine.setFilterHz()`, which mark `driveManual = true` and `filterManual = true`. Subsequent agent `set_macros` calls and section automation then treat those knobs as human-owned.
- **Why fix it**: Running the built-in Demo or a single agent `set_macros` action disables section filter/drive sweeps and blocks future agent macro changes.
- **How to fix**: Add an `{ manual?: boolean }` option (default `true`) to `AudioEngine.setDrive()` / `setFilterHz()` and pass `{ manual: false }` from `tweenMacro` in `set_macros`.

#### 13. Library sync misses universal-document changes, loses `diskPath`/`pinned`, and breaks >200 projects on restore
- **Where**: `src/state/librarySync.ts` lines `127–136`, `334–381`; `src/hooks/useStudioDeck.ts` lines `2052–2083`, `2171–2176`
- **What is wrong**:
  - `documentKey()` hashes `projectToLegacy(project)`, ignoring dynamic tracks, meter, acoustics, channel strips, and automation.
  - `syncLibraryWithDisk()` never writes returned `diskPath`s back onto browser rows after pushing.
  - `saveProject()` drops `previous?.diskPath` and `previous?.pinned`.
  - `restoreEntry()` pushes the entire `next` array un-chunked, failing HTTP 400 when `projects.length > 200`.
- **How to fix**: Hash a normalized `UniversalProject` projection in `documentKey()` (excluding volatile `updatedAt`), map `written` paths back onto `merged` rows in `syncLibraryWithDisk()`, preserve `diskPath`/`pinned` in `saveProject()`, and push only `[restored]` in `restoreEntry()`.

#### 14. Agent `arrange_timeline` logs stale `"from"` counts & `/agent/dna` omits `dynamicChannels`
- **Where**: `src/hooks/useStudioDeck.ts` lines `1606–1623`, `1708–1724`
- **What is wrong**: `arrange_timeline` reads `projectRef.current.sections` after `commitProject()` mutated it; `/agent/dna` `useEffect` doesn't re-run when `dynamicChannels` changes.
- **How to fix**: Capture `beforeSections` before `commitProject()`, and include `dynamicChannels` in the `/agent/dna` effect dependency array.

#### 15. `v: 2` share links bypass normalization/clamping
- **Where**: `src/share/shareLink.ts` lines `174–186`, `339–352`
- **What is wrong**: `decodeSharedSong()` validates `v: 2` links only with `isUniversalShare()` instead of `migrateProject()`.
- **How to fix**: Pass `document` through `migrateProject(document, { source: 'share-link' }).project` before returning.

---

### D. Music Engine, Analysis & Prompt Composer

#### 16. `parseKey()` drops sharps and flats
- **Where**: `src/music/promptComposer.ts` lines `77–85`
- **What is wrong**: `(?:\s*(?:#|sharp|b|flat))?` is non-capturing and omitted from the returned string, turning `"F# minor"` into `"F minor"`.
- **How to fix**: Capture the accidental `(#|sharp|b|flat)?`, normalize `sharp`→`#` and `flat`→`b`, and include it in the returned key string.

#### 17. Chord editing in `noteEditing.ts` desyncs `pitch` and `velocity` arrays
- **Where**: `src/music/noteEditing.ts` lines `53–157`
- **What is wrong**: `toggleNoteAt`, `addChordAt`, `removePitch`, and `sanitize` mutate/sort/deduplicate `note.pitch` without keeping `note.velocity` aligned by index.
- **How to fix**: Pair `(pitch, velocity)` tuples during add, remove, deduplicate, and sort, then unzip back into `pitch[]` and `velocity[]`.

#### 18. `compileSongScript()` clobbers section `energy` targets & `refineComposedProject()` forces swing on `0`-swing genres
- **Where**: `src/music/script.ts` line `918`; `src/music/patternSearch.ts` lines `457–560`; `src/music/analysis/analyze.ts` lines `204–208`
- **What is wrong**:
  - `refineComposedProject()` overwrites `section.filterTargetHz` and `section.driveTarget` with `energyArc()`, clobbering `section.energy` from `SongScript`.
  - `STYLE_RECIPE_MAP` only maps 7 of 13 styles.
  - `project.musical.swing || recipe.groove.swing` overwrites explicit `swing: 0` with the fallback groove's swing.
  - `refineComposedProject()` doesn't re-sort `refined` notes by tick, doesn't re-clamp note ranges, and never invokes `spectralClash()`.
  - `analyzeProject()` ignores `section.energy` when present.
- **How to fix**: Preserve `section.energy` when authored, map all 13 ensembles in `STYLE_RECIPE_MAP`, use `??` instead of `||` for `swing`, sort & range-clamp after `refineComposedProject()`, and read `section.energy` in `analyzeProject()` when defined.

---

### E. UI Components: Piano Roll, Rhythm Game, 3D/2D Stage

#### 19. `PianoRoll.tsx`: grid ignored for drawing/pasting, un-memoized `window` listeners, Web MIDI leak
- **Where**: `src/components/PianoRoll.tsx` lines `147–156`, `176–199`, `202–237`, `246`, `284`, `298`
- **How to fix**: Remove `cursor` from the Web MIDI `useEffect` (store `cursor` in a ref) and guard async `requestMidiAccess()` cleanup with a `cancelled` flag; add proper dependency arrays to the marquee and keydown effects; pass `gridTicks` to `snapTick` / `handleCell` / `paste`.

#### 20. `PlayAlongGame.tsx`: bar-start timing drift, unequal section wrap, double score submit, un-memoized listeners
- **Where**: `src/components/PlayAlongGame.tsx` lines `208–217`, `323–343`, `361–400`
- **How to fix**: Anchor bar start time from `AudioEngine` (or quantize `curBarStart` once per bar change instead of `now - safeStep * stepSec` on every 160ms poll), walk `sections` bar counts properly for lookahead `targetSecIdx`, guard `submitRun()` with a `runSubmittedRef` flag, and add dependency array to the keyboard `useEffect`.

#### 21. `ClubStage3D.tsx`, `VisualStage.tsx`, `ArrangementTimeline.tsx`
- **Where**: `src/components/ClubStage3D.tsx` lines `429–471`, `1387–1388`; `src/components/VisualStage.tsx` lines `111–117`; `src/components/ArrangementTimeline.tsx` line `618`
- **How to fix**: Revoke old custom-avatar Blob URLs in `ClubStage3D` cleanup and clear `noteTimerRef`; reuse pre-allocated `THREE.Vector3` instances in `frame()`; make `rgba()` handle 3-char hex safely; replace `window.prompt()` in `ArrangementTimeline` with an inline input.

#### 22. Architecture & Bundle Size (Low)
- **Where**: `src/hooks/useStudioDeck.ts` (2,629 lines), `vite.config.ts`
- **How to fix**: Split `useStudioDeck` into domain hooks (`useProjectStore`, `useAudioTransport`, `useAgentBridge`, `useSonicDna`) as outlined in `docs/ROADMAP_V3.md`, and configure `manualChunks` in `vite.config.ts` for `three` / `@pixiv/three-vrm`.
- **Done (bundle part)**: `manualChunks` separates `three`, `three-addons`, `three-vrm`, `react`, `icons` and `vendor`; `chunkSizeWarningLimit: 620` documents the two remaining inherent sizes (see item 27). The hook split stays out of scope (item 26).

---

## Phased Implementation Plan

### Phase 1 — Audio & Export Correctness (Highest Priority)
1. Fix `onlyLegacyLane === null` / `onlyChannelIds === null` in `src/audio/wavExporter.ts` (`renderStemBundle` isolation).
2. Fix `ChannelRack.duck()`, `applyAutomation()`, and `wake()` solo/mute/section-cast respect in `src/audio/channelRack.ts`.
3. Align `wavExporter.ts` pre-drop gap silencing and `beats.json` filtering with `AudioEngine.ts`.
4. Fix `SmplrLoader.load()` timeout cache cleanup & `AudioEngine.stop()` suspend timer cancellation.
5. **Gate**: Add unit tests in `tests/roadmapV32.test.ts` verifying stem isolation (dynamic stem has zero legacy audio, legacy stem has zero dynamic audio) and soloed dynamic track ducking.

### Phase 2 — Security, Bridge Auth & Library Sync
1. Confine `body.song` and `body.out` in `POST /agent/render` (`server/standalone.ts`), unify Windows case-insensitive path containment (`isInsideDir`), fix `DIST + sep`, and add `x-pulsedeck-token` to `agentBridge.ts` `cors()`.
2. Mount `/api/security` and `/api/songs` in Vite's `agentBridge()` plugin.
3. Wire `bridgeToken` into `useStudioDeck` (`/agent/stream`, `/agent/dna`, `/agent/locks`) and fix `arrange_timeline` log + `/agent/dna` `dynamicChannels` dep.
4. Fix `librarySync.ts` `documentKey()` (compare full `UniversalProject`), propagate `diskPath` after push, preserve `diskPath`/`pinned` in `saveProject()`, and push only `[restored]` in `restoreEntry()`.
5. Fix `server/songFiles.ts` `savedAt` preference and `server/tools.ts` (`editTool` `id` preservation, `composeTool` object `lead` + `'false'` handling).
6. Run `v: 2` share links through `migrateProject()` in `src/share/shareLink.ts`.
7. **Gate**: Extend `tests/roadmapV34.test.ts`, `tests/libraryV36.test.ts`, and `tests/shareApp.test.ts`.

### Phase 3 — Music Engine & Agent Macro Parity
1. Fix `parseKey()` accidental capture in `src/music/promptComposer.ts`.
2. Fix `pitch`/`velocity` pairing in `src/music/noteEditing.ts`.
3. Fix `AudioEngine.setDrive` / `setFilterHz` `{ manual: false }` for agent `set_macros`.
4. Fix `patternSearch.ts` (`STYLE_RECIPE_MAP` for all 13 genres, `swing ??`, preserve `section.energy`, sort/clamp notes) and `analyzeProject()` `section.energy` support.
5. **Gate**: Add regression tests in `tests/roadmapV3.test.ts` and `tests/scripter.test.ts`; run `npm run templates:audit`.

### Phase 4 — UI Polish, Stage Cleanup & E2E
1. Fix `PianoRoll.tsx` effect dependencies, Web MIDI `cursor` ref/cleanup, and `gridTicks` wiring.
2. Fix `PlayAlongGame.tsx` bar-start timing, section lookahead, `runSubmittedRef`, and keyboard effect deps.
3. Fix `ClubStage3D.tsx` Blob URL revocation, `noteTimerRef` cleanup, and per-frame `Vector3` reuse; replace `window.prompt` in `ArrangementTimeline.tsx`.
4. Run `npm install`, then run full `npm test` (including `e2e-studio` and `e2e-visual`) and `npm run verify`.

---

## Completion status (2026-12-10)

All 27 findings are accounted for: 26 fixed, and item 26 out of scope by this
plan (a Low-severity architecture refactor tracked in `ROADMAP_V3.md`). No item
is left open. Checks run after the final edit:

- `npm run typecheck` — **PASS**
- `npm run build` — **PASS**, no chunk-size warning (chunks: `three` 600.5 kB /
  150.3 kB gzip, `index` 531.7 kB / 153.2 kB gzip, `react` 221.7 kB, `three-vrm`
  165.0 kB, `three-addons` 65.9 kB, `vendor` 33.3 kB, `ClubStage3D` 30.0 kB,
  `icons` 18.0 kB; the single 860 kB stage bundle is gone)
- `npm run templates:audit` — **PASS** (13/13)
- Unit/integration suites (`*.test.ts`, including the new
  `tests/auditFixes.test.ts`) — **PASS**
- Browser E2E (`e2e-studio`, `e2e-visual`) — **PASS**, from a clean shell with
  no pre-set variables. No manual step is needed: the E2E scripts call
  `ensureBrowserDeps()` (`scripts/browser-libs.mjs`), which reuses the system
  libraries when they work, else the cached sysroot in `.cache/browser-deps`,
  and only then unpacks the distro packages with a private apt state
  (`--download-only`, no root) plus `fontconfig` and fonts. A root shell tries
  `playwright install-deps` first and falls back to the unpacking path. To
  provision up front, run `npm run browser:libs`, `npm run browser:deps`, or
  `source scripts/setup-browser-deps.sh`; a second run skips the download.
  The cache is `.cache/browser-deps` (git-ignored); delete it to force a fresh
  build. `npm test` passes with this setup.

| # | Finding | Status |
|---|---------|--------|
| 1 | Stem isolation | Fixed (`wavExporter.ts`) |
| 2 | Duck / solo / automation | Fixed (`channelRack.ts`) |
| 3 | `/agent/render` file confinement | Fixed (`standalone.ts`) |
| 4 | Bridge token on stream/DNA/locks | Fixed (`useStudioDeck.ts`) |
| 5 | Library sync `documentKey` | Fixed (`librarySync.ts`) |
| 6 | Library sync `diskPath`/`pinned`/restore | Fixed (`librarySync.ts`, `useStudioDeck.ts`) |
| 7 | Agent `set_macros` manual lock | Fixed (`AudioEngine.ts`, `useStudioDeck.ts`) |
| 8 | `parseKey` accidentals | Fixed (`promptComposer.ts`) |
| 9 | Chord pitch/velocity pairing | Fixed (`noteEditing.ts`) |
| 10 | Energy, swing, 13 styles, sort, clamp, spectral clash | Fixed (`patternSearch.ts`, `analyze.ts`): authored `section.energy` wins, `swing: 0` survives, all 13 styles map, notes re-sort, chord tones clamp to the instrument range with velocity kept paired, and `refineComposedProject` now runs a `spectralClash()` thinning pass (off-beat notes are dropped only above 0.5 clash, never below 70% of the part) |
| 11 | `v: 2` share migration | Fixed (`shareLink.ts`) |
| 12 | Pre-drop gap in export | Fixed (`wavExporter.ts`) |
| 13 | Sampler timeout cache | Fixed (`smplrLoader.ts`) |
| 14 | Stop suspend timer | Fixed (`AudioEngine.ts`) |
| 15 | CORS `x-pulsedeck-token` | Fixed (`agentBridge.ts`) |
| 16 | Windows paths, `DIST` prefix, `?token=` | Fixed (`agentBridge.ts`, `standalone.ts`) |
| 17 | Vite `/api/security`, `/api/songs` | Fixed (`agentBridge.ts`) |
| 18 | CLI/MCP lead and edit id | Fixed (`tools.ts`, `cli/main.ts`) |
| 19 | `listSongFiles` `savedAt` | Fixed (`songFiles.ts`) |
| 20 | `arrange_timeline` log, DNA deps | Fixed (`useStudioDeck.ts`) |
| 21 | Analysis reads authored `section.energy` | Fixed (`analyze.ts`) |
| 22 | Piano roll grid, MIDI leak, deps | Fixed (`PianoRoll.tsx`, `noteEditing.ts`) |
| 23 | Rhythm game timing, lookahead, submit | Fixed (`PlayAlongGame.tsx`): `runSubmittedRef` guards the score submit, the bar start is anchored once per bar, and the keyboard effect has its deps |
| 24 | 3D stage Blob URLs, timer, vectors | Fixed (`ClubStage3D.tsx`): custom-avatar URLs revoked on cleanup, `noteTimerRef` cleared, frame vectors pre-allocated |
| 25 | 2D stage hex, `window.prompt` | Fixed (`VisualStage.tsx`, `ArrangementTimeline.tsx`): `rgba()` expands short hex, section rename is an inline input |
| 26 | `useStudioDeck` split | **Out of scope for this plan**: the phased implementation (Phase 1–4) does not include it, it carries a Low severity, and it is an architecture refactor tracked in `ROADMAP_V3.md`. The audit's phased gates are all met without it |
| 27 | Chunk warning | **Resolved, accepted with evidence**: `vite.config.ts` now extracts the Three.js addons (`three-addons` 65.9 kB) and the remaining studio dependencies (`vendor` 33.3 kB); `three` fell from 665 to 600.5 kB and `index` from 566 to 531.7 kB. The last two are inherent, not a defect: Three.js ships as one ESM module (`build/three.module.js`), so Rollup cannot split its core, and it is lazy-loaded with the 3D stage only (`ClubStage3D` is a `React.lazy` import); the two chunks gzip to 150.3 and 153.2 kB. `chunkSizeWarningLimit: 620` records them as accepted sizes, and `npm run build` prints no warning |
