# Non-fixable bugs (to be fixed later by dev)

> **Status Update (2026-12-10):** All four items below were subsequently addressed or superseded in `v3.0`–`v3.4` (see [`docs/ROADMAP_V3.md`](docs/ROADMAP_V3.md) and [`PLAN.md`](PLAN.md)):
> 1. **v2.6 libraries**: Wired into default `composeSong()` / `compileSongScript()` in `v3.1` via `refineComposedProject()` (`src/music/patternSearch.ts`). Remaining gaps (6 unmapped styles, `swing ||` falsy bug, overwritten `section.energy`) are tracked in [`docs/AUDIT_AND_FIX_PLAN.md`](docs/AUDIT_AND_FIX_PLAN.md).
> 2. **Section casts on export**: `v3.0` introduced `renderUniversalExport(UniversalProject)` + `src/audio/sectionCasting.ts` as the primary export contract; `renderSongExport()` remains as a 1.0 compatibility overload.
> 3. **Browser verification**: `v3.4` added `tests/e2e/stage-and-studio.mjs` (`npm run e2e:visual`) in headless Chromium covering stage layering, edge-clamped menus, shortened-lane parity, meter ARIA/peak clear, and 360/375/1440 px layouts.
> 4. **Bridge security / path scope**: `BridgeWorkspace` and `server/securityInfo.ts` now surface `PULSEDECK_TOKEN` LAN/proxy guidance and `/api/song` workspace containment live in the UI.
>
> For the current post-v3.6 audit and 4-phase fix plan, see [`docs/AUDIT_AND_FIX_PLAN.md`](docs/AUDIT_AND_FIX_PLAN.md).

This pass fixed every defect in the audit that had a mechanical, behaviour-preserving
answer in the code. The items below were deliberately left open: each one needs a
product/design decision, a public-API change, or a real browser that this environment
does not have.

Date: 2026-11-22

---

## 1. The v2.6 harmony / groove / phrase / energy libraries are never used

**What is wrong**

`src/music/harmony/progressions.ts`, `src/music/rhythm/grooves.ts`,
`src/music/humanize.ts` (plus the phrase and energy modules) are fully implemented and
covered by `tests/engine.test.ts`, but no production module imports them. Only tests
reference those paths:

```
tests/engine.test.ts:11  import { GROOVES, getGroove } from '../src/music/rhythm/grooves';
tests/engine.test.ts:13  import { PROGRESSIONS, getProgression } from '../src/music/harmony/progressions';
```

The header of `src/music/recipes/index.ts` describes composing from those libraries,
but the file never imports them. Composition therefore never uses the curated
progressions, groove templates, phrase plans or energy arcs.

**Why it was not fixed here**

Wiring these libraries into `composeSong` / `compileSongScript` changes the notes every
existing style produces. That is a musical/design change (which progressions belong to
which genre, how phrase plans interact with the current through-composition pass, what
happens to the 13 templates and the seeded regression tests), not a defect repair. It
needs an owner to decide the intended integration before code is written.

**Suggested direction for the dev**

Pick one integration point (`src/music/recipes/index.ts` is the documented one), map
each ensemble to a progression + groove recipe, and add a regression fixture so seeded
output stays reproducible. Until then the modules are dead code and can be deleted if
the feature is no longer planned.

---

## 2. `renderSongExport` still defaults to mute-only casts for external callers

**What is wrong**

The export now accepts an optional `sectionActivity` (active channel ids per section)
and both in-repo callers pass it:

- `src/App.tsx` — `sectionActivity: document.sections.map((s) => s.activeTrackIds)` where
  `document` is freshly synced from the live legacy project immediately before the export.
- `server/render.ts` — the universal project's own `sections`.

A caller that does **not** pass `sectionActivity` keeps the old behaviour: every unmuted
dynamic channel plays in every section. That is safe for the existing tests, but it means
the fix is opt-in, and a third-party/older caller can still render a WAV whose arrangement
disagrees with live playback.

**Why it was not fixed here**

Making the field mandatory would break the documented `RenderExportOptions` contract and
the existing export tests that render a bare four-lane song. Deriving casts from a
`SongProject` alone is impossible: `projectToLegacy` maps `activeTrackIds` through
`legacyTrackId`, so dynamic-channel casts are not present in the 1.0 projection.

**Suggested direction for the dev**

Move `renderSongExport` to accept the `UniversalProject` (or make `sectionActivity`
required with an explicit `[]` for "no dynamic channels"), then keep a thin legacy
wrapper for compatibility.

---

## 3. Visual and interaction fixes still need a real browser pass

These were fixed in code and pass typecheck/tests, but the *visible* result cannot be
confirmed in this environment (no browser, no pixels, no pointer gestures). They are
verification tasks, not known-open defects — but if the checks below fail, they are bugs
for the next dev pass.

1. **Stage layering** — open Studio with the Synthwave skin (the grid visualiser),
   press Play. The oscilloscope trace must now be visible **on top of** the grid
   backdrop. Expected: a faint trace across the stage; if it is still hidden, the new
   draw order did not survive the skin renderer.
2. **Arrangement context menu** — right-click a section at the far right edge and at the
   bottom edge of the arrangement strip. All menu items must stay inside the viewport
   (the menu is now clamped to `innerWidth - 184` / `innerHeight - 240`).
3. **Playhead on a shortened lane** — click the hook lane's pattern-length chip until it
   reads `8`, press Play, and watch a 4/4 bar. The lit cell must be the step that is
   actually sounding (step 9 of the bar → cell 1 of the 8-step loop), and the 808 editor's
   `playhead NN` must agree with the lit cell.
4. **Meter accessibility** — with a loud lane playing, inspect the meter element in the
   accessibility tree. It must expose `aria-valuemin=-54`, `aria-valuemax=0` and a live
   `aria-valuenow` in dB. Stop playback: the peak marker must disappear immediately
   instead of sinking for several seconds.
5. **Narrow viewport** — at ~360 px width the stage footer (position readout, narration
   pills, four lane chips) still shares one non-wrapping row. If it collides, that is a
   layout bug that needs a design decision (stack the readout, drop chips, or move pills
   to a second row) rather than a mechanical patch.
6. **Sticky header offset** — scroll the studio after the mobile workspace tabs wrap; the
   deck TopBar sticks at `--app-header-h`, which `AppHeader` measures once with a
   `ResizeObserver`. Zooming text or rotating the device is the risky case.

---

## 4. Terminal-only checks that remain unverified

- The new standalone guard refuses to bind a non-loopback host without
  `PULSEDECK_TOKEN` and exits with a message. Confirm the intended deployment story
  (reverse proxy, tunnel, LAN demo) before shipping it; if a deployment relied on an open
  LAN bridge, it now needs an explicit token.
- `/api/song?path=` is now confined to the workspace root. If any workflow intentionally
  served song files from outside the project directory, it must move those files under
  the project (or the CLI must be used instead of the HTTP route).
