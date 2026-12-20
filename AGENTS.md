# PULSEDECK — Agent Instructions

## Overview
PulseDeck is a local-first Vite + React 19 + TypeScript + Three.js (`@pixiv/three-vrm`) music studio with a local Agent Bridge server (`http://localhost:4400`), CLI, and template system.

## Architecture & Module Boundaries
- `src/types/` — Single source of truth for data models (`studio.ts`, `instruments.ts`, `universal.ts`). Update types here first before changing consumers.
- `src/music/` — Pure music theory, scales, groove, harmony, notation, arrangement, reference guide and composition logic. Keep this layer free of DOM/React/Web Audio side effects so unit tests stay fast and deterministic.
- `src/audio/` — Web Audio API engine (`AudioEngine.ts`), synth/sampler voices (`voices/`, including `acid303.ts` and `karplusVoice.ts`), pure DSP cores (`dsp/`), master FX (`masterFx.ts`), spatial core (`spatialCore.ts`), mic cleanup (`micCleanup.ts`), audio reference transcription/WAV decode (`referenceTranscription.ts`, `wavDecoder.ts`), and exporters (`wavExporter.ts`, `midiExporter.ts`, `zipExport.ts`).
- `src/state/` — IndexedDB persistence, migrations, and cross-tab/disk sync (`projectLibrary.ts`, `librarySync.ts`, `migrations.ts`).
- `src/stage/` & `src/components/ClubStage3D.tsx` — Three.js / VRM 3D stage and director.
- `src/agent/` — Agent action dispatcher, session, and demo agent.
- `src/hooks/` — Studio state orchestration (`useStudioDeck.ts`) and focused hooks (`useEnginePlayhead.ts`, `useModalFocusTrap.ts`, `useStudioShortcuts.ts`, `useExportActions.ts`, `useAgentBridge.ts`, `useProjectLibraryState.ts`, `useDeckHistory.ts`, `stageNarration.ts`, `deckEffects.ts`).
- `src/workspaces/` & `src/components/` — Studio UI and workspaces.
- `server/` — Local Agent Bridge (`agentBridge.ts`), MCP (`mcp.ts`), live meter WebSocket (`meterStream.ts`), and standalone server.
- `cli/` — CLI entrypoints (`dist-tool/` is its build output).
- `templates/` — Built and audited via `npm run templates:build` / `npm run templates:audit`.
- `tests/` — Unit tests (`*.test.ts`) and Playwright E2E suites (`scripts/e2e-studio.mjs`, `tests/e2e/followups.mjs`, `tests/e2e/worklets-and-tracker.mjs`, `tests/e2e/stage-and-studio.mjs`).

## Tech Stack Rules (Do Not Violate)
- **Tailwind CSS v4:** Uses `@tailwindcss/vite` and `@import "tailwindcss";` in `src/index.css`. **Never** create `tailwind.config.js` or a PostCSS config.
- **Dev Server & Port:** Vite runs on port `4400` and mounts `server/agentBridge.ts`. Preserve hosted static fallback compatibility when touching bridge code.
- **Environment:** Windows PowerShell — use `;` (not `&&`) when chaining shell commands.

## Do Not Touch / Do Not Commit
- `sudo-sequencer/` — Cloned reference repo (read-only reference; never edit or commit).
- `dist/`, `dist-tool/`, `.pulsedeck/`, `.tmp/`, `node_modules/` — Build/local artifacts.
- `non fixable bugs(will be fixed later on by dev).md` — Do not edit unless explicitly asked.
- Never commit secrets, API keys, or bridge tokens.

## Commands
- `npm run typecheck` — TypeScript check (`tsc -b --pretty false`)
- `npm test` — Run test suite (`node scripts/run-tests.mjs`; pass `--unit-only` for unit/integration suites only)
- `npm run quality:ci` — Headless render music-quality gates (`scripts/quality-gates.mjs`)
- `npm run build` — Typecheck + Vite production build
- `npm run e2e:visual` — Playwright visual E2E
- `npm run browser:libs` / `npm run browser:deps` — provision the libraries and
  fonts Chromium needs into `.cache/browser-deps` (no root; `npm test` does it
  automatically on first use)
- `npm run templates:audit` — Audit templates (run after editing `templates/`)
- `npm run verify` / `npm run verify:tool` — Version & tool checks

## Testing & Verification Rules
- For any logic or state change, add or update a focused test in `tests/` (matching existing `*.test.ts` conventions).
- For UI/3D stage changes, verify with `npm run typecheck`, `npm test`, and `npm run build` (plus `npm run e2e:visual` when stage/studio layout or interactions change).
- Never claim tests or builds pass unless you ran them **after** your final edit.

## Automatic Documentation Sync (`*.md`)
- Regularly check living documentation (`README.md`, `CHANGELOG.md`, `docs/*.md`, `skills/*/SKILL.md`, and this `AGENTS.md`) after completing a feature, changing scripts/commands, or adding/moving modules.
- If any `.md` file is out of date compared to the current codebase, automatically update it to match reality (exact file paths, symbols, commands, and behavior).
- **Exceptions:** Do **not** auto-edit `non fixable bugs(will be fixed later on by dev).md`, `sudo-sequencer/**/*.md`, or historical entries in `CHANGELOG.md` / `PLAN.md` unless explicitly asked.

## Git & Commit Workflow
1. **Commit every ~100 changed lines (or logical milestone):** After finishing each subtask, run `git diff --stat`. If changes reach ~100+ lines (or a self-contained feature/fix is complete), run `npm run typecheck` and `npm test`, then commit with a clear, concise message.
2. **Never commit broken code:** Only commit when `npm run typecheck` and `npm test` pass.
3. **Never rewrite shared history:** Never run `git push --force` or `git reset --hard` without explicit user confirmation.

## Pre-Push Checklist (Mandatory)
Before running `git push`:
1. Run `npm run typecheck`, `npm test`, and `npm run build` and confirm all pass.
2. **Sync `.md` files & update `CHANGELOG.md`:** Verify all living `.md` docs are current, and add/update the top `CHANGELOG.md` entry matching the repo's exact format:
   - `## [X.Y.Z] — Short summary`
   - `### Added` / `### Changed` / `### Fixed`
   - Bullet items with `**Bold title** — description referencing exact files/symbols`.
3. Commit the documentation and `CHANGELOG.md` updates before pushing.
