# P0 — Listening & tuning guide

**Status:** P0 is implemented and verified structurally. **Listening is pending** —
the agent cannot hear the output. This file gives you everything needed to judge
it and fix it yourself.

- Sample: [`artifacts/band/live-room.wav`](../artifacts/band/live-room.wav)
- Song: [`artifacts/band/live-room.json`](../artifacts/band/live-room.json)
- Beat map: [`artifacts/band/live-room_beats.json`](../artifacts/band/live-room_beats.json)
- Live studio: `npm run dev` (opening the song from the library uses the browser's
  soundfont layer, not the headless sample packs).

## 1. What P0 changed

| Area | Before | After |
|---|---|---|
| Scheduler | `ChannelRack.scheduleStep` got a bar-local step, so multi-bar patterns only played bar 1 | Absolute song step; `noteFallsOnStep()` is the single shared definition (live + export) |
| Sections | Composer unioned every channel into every section | Ensemble cast lists are respected; parts enter/leave |
| Parts | 2–4 bar loops tiled for the whole song | Expanded to `loopTicks = song length`, with variation and fills |
| Lead | 4-bar loop (`sections.length` bars) | Whole-form line, A/B motifs, enters after the opening section |
| Rock kit | Only bar 1 of a 3-bar loop had notes | Complete 3-bar groove |
| Reporting | Note counts only | Per-section notes, notes/bar, cast, overall density |
| Edits | Section edits broke loop length | `syncSongLoops()` follows the new length, warns about silent added bars |

Measured sample (seed 2026, 24 bars, 126 BPM):

| Section | Bars | Notes | Notes/bar | Cast | Audio RMS |
|---|---:|---:|---:|---|---:|
| Verse | 7 | 145 | 20.71 | guitar, bass, kit | 0.144 |
| Chorus | 7 | 163 | 23.29 | + organ + lead | 0.200 |
| Solo | 3 | 58 | 19.33 | guitar, organ, kit, lead | 0.178 |
| Outro | 7 | 153 | 21.86 | + bass + lead | 0.203 |
| **Total** | **24** | **521** | **21.71** | 5 parts | peak 0.95 |

## 2. Listen checklist

Play the WAV end to end, then open `npm run dev` and play the same song from the
library for the full browser sound.

| # | Check | Expected | If it fails → knob |
|---|---|---|---|
| 1 | No obvious 1–2 bar loop | Groove evolves across 24 bars | §3.1 |
| 2 | Verse feels smaller than Chorus | Audible lift at ~13.3 s | §3.2 |
| 3 | Lead enters at the Chorus | First lead note around 33 % (15.3 s) | §3.3 |
| 4 | Solo drops the bass | Bottom end opens at ~26.7 s | §3.2 |
| 5 | Section transitions have a fill | Snare fill at bars 7, 14, 17 | §3.4 |
| 6 | Drums are steady, not machine-gun | Kick/snare every bar, hats consistent | §3.5 |
| 7 | Lead sits above the band | Clear but not piercing | §3.3 |
| 8 | Mix is not muddy or harsh | Bass/kick tight, guitars not fizzy | §3.6 |
| 9 | No clipping or dropouts | Peak ≤ 1.0, no silence mid-song | §3.6 |
| 10 | Ending feels intentional | Outro is full, last bar resolves | §3.2 |

Log your result in §7.

## 3. Tuning knobs (by symptom)

### 3.1 Still sounds looped
File: `src/music/composer.ts`

- `throughCompose()` — later loop passes drop off-beat notes with
  `if (pass > 0 && !onBeat && rng() < 0.1) continue;`. Increase `0.1` → `0.2`
  for more variation (risk: thinner groove).
- Velocity drift: `const jitter = (rng() - 0.5) * 0.04` — raise to `0.08` for a
  looser performance.
- Timing jitter: `maxJitterTicks = Math.round(TICKS_PER_STEP * 0.04)` — raise to
  `0.08` for a more human feel.
- The underlying ensemble content is only 3 bars. For genuinely new material per
  section, edit the loops in `src/music/genreEnsembles.ts` or wait for the P2
  groove/pattern library.

### 3.2 Section contrast too weak / too strong
File: `src/music/composer.ts`

- Casts come from each ensemble's `sections[].tracks` in
  `src/music/genreEnsembles.ts`. Add or remove part keys there.
- Energy lift in `throughCompose()`:
  `const lift = sectionIndex === 0 ? -0.05 : sectionIndex === lastSection ? 0.05 : 0;`
  Make it `-0.1` / `+0.1` for more dynamics.
- Section filter/drive come from `UniversalSection.filterTargetHz` / `driveTarget`
  set by `applyEnsemble()` (`4200 → 18000`). Lower the first section's target for
  a darker intro.
- Mood presets (`applyMood()`) also set master filter/drive/sidechain and swing:
  `dark 6500/0.55`, `warm 8800/0.32`, `bright 16500/0.30`,
  `energetic 14000/0.60`, `calm 7200/0.20`.
- To change form ordering/length, pass `--bars` / `--structure` to `compose`, or
  edit section bars in the studio.

### 3.3 Lead is too sparse, too busy, too high or too low
File: `src/music/composer.ts`, `generatedLead()`

- `density` comes from the brief (`--density 0.7`). Try `0.4` (sparse) … `0.95`
  (busy).
- Section weights: `const weight = isFirst ? 0.55 : isLast ? 0.85 : 1;`
- Rests: `bar === 0 && rng() < 0.18` — raise for more air, lower to 0 for a
  continuous solo.
- Register: `degreeToMidiTheory(theory.rootMidi + 12, …)` then `+12` inside the
  slot branch. Change one `+12` to `0` or `+24` to move the whole line.
- Notes per bar are driven by `beatStep = stepsPerBar / 4`; use `stepsPerBar / 8`
  for eighth-note motion.
- Duration choice: `rng() < 0.22 ? 3 : rng() < 0.5 ? 2 : 1` steps.

### 3.4 Fills are missing, late or too busy
File: `src/music/composer.ts`, `throughCompose()`

- Fill hits: `for (let hit = 0; hit < 5; hit += 1)` and slots
  `barSteps - 5 + hit`. Use 3 hits for a subtler transition.
- Velocities: `0.48 + hit * 0.09` (0.48 → 0.84). Flatten for a softer fill.
- Only channels whose `instrumentId` matches `/kit|drum/` get fills. Add your
  instrument id if you use another kit.

### 3.5 Drums too busy or too empty
File: `src/music/genreEnsembles.ts`, `rockTracks` (the `kit` part)

- The P0 groove is 3 bars: kicks `[0, 1.5, 2.5]` beats (bar 2: `[0, 2]`), snares
  on beats 2 and 4, eight eighth hats per bar.
- Hats: `index % 2 === 0 ? 0.3 : 0.16` — raise the offbeat value for more energy.
- Remove the bar-2 crash if it feels repetitive.
- The genre loop repeats every 3 bars by design. Full per-genre grooves arrive
  in P2.

### 3.6 Mix is harsh, muddy, quiet or clipping
Files: `src/audio/wavExporter.ts`, `src/music/genreEnsembles.ts`,
`src/music/composer.ts`

- Master chain: tape soft-clip → DJ filter → limiter, peak-normalised only when
  peak > 0.95.
- Master filter/drive: brief `--mood`, or `applyMood()` values above.
- Per-channel balance: each ensemble track has `volume`, `pan`, `reverbSend`,
  `sidechainAmount` in `genreEnsembles.ts` (`volume` defaults to 0.9).
- Kick/bass ducking: `master.sidechain` (mood preset) × each channel's
  `sidechainAmount`.
- Headless render uses local sample packs; the browser uses soundfonts. If the
  WAV is dull but the studio sounds good, that is the known headless-timbre gap,
  not a composition bug.

### 3.7 Tempo, key, bars or style are wrong
```bash
npm run deck -- compose --style rock --mood energetic --bpm 126 --bars 24 \
  --key F --lead distortion_guitar --density 0.7 --seed 2026 --title "LIVE ROOM" \
  --out artifacts/band/live-room.json
npm run deck -- render artifacts/band/live-room.json --out artifacts/band --name live-room
```
- `--bars` redistributes across sections (weights follow the ensemble).
- `--structure intro,verse,chorus,solo,outro` sets a custom form.
- Key support is limited to D Phrygian, F minor, A Dorian, C minor pentatonic.
- A different `--seed` gives a different variation of the same arrangement.

## 4. Reproduce the measurements

```bash
# note counts, density and casts
npm run deck -- inspect artifacts/band/live-room.json

# full verification gate (types, suites, bundle, toolchain, live bridge)
npm run verify

# through-composition regression + section-contrast suite only
npm test
```

Section RMS was measured directly from the 16-bit PCM:

```bash
node -e '
const fs=require("fs");
const b=fs.readFileSync("artifacts/band/live-room.wav");
const barSec=4*60/126; let start=0;
for (const bars of [7,7,3,7]) {
  const s=Math.round(start*44100), e=Math.round((start+bars*barSec)*44100);
  let sum=0, n=0;
  for (let i=s;i<e && i*4+46<b.length;i++){const l=b.readInt16LE(44+i*4)/32768,r=b.readInt16LE(46+i*4)/32768;sum+=(l*l+r*r)/2;n++;}
  console.log(bars,"bars",Math.sqrt(sum/n).toFixed(4));
  start+=bars*barSec;
}'
```

## 5. Known limitations (be honest when judging)

- **No ears.** Structure, timing, levels and determinism are verified; musical
  taste is not.
- **Headless timbre** comes from generated local sample packs, not the browser
  soundfonts. The WAV is a faithful arrangement, not the final studio mix.
- **3-bar source material.** P0 removed the scheduler/loop *bugs* and made the
  song continuous, but the ensemble riffs themselves still repeat. P2 replaces
  them with per-genre groove/harmony/melody generation.
- **Twelve roots × eight modes** since v2.5 (P4); the four 1.0 key ids are
  preserved as exact members of the table.
- **No true listening test** in CI; the gate checks measurable properties.

## 6. Files touched by P0 (for self-repair)

| File | Role |
|---|---|
| `src/audio/channelRack.ts` | Absolute-step scheduling; `scheduleStep` |
| `src/audio/AudioEngine.ts` | Passes `absoluteStep` to the rack |
| `src/audio/wavExporter.ts` | Export scheduling + beat map on absolute steps; per-section filter/drive |
| `src/music/groove.ts` | `noteFallsOnStep()` shared step contract |
| `src/music/composer.ts` | `throughCompose`, `generatedLead`, `sectionStats`, `syncSongLoops`, casts, density summary |
| `src/music/genreEnsembles.ts` | Complete 3-bar rock kit |
| `server/tools.ts` | Section stats in summaries; loop sync after edits |
| `cli/main.ts` | Inspect prints section notes/casts |
| `tests/toolchain.test.ts` | V2.2 regression tests |
| `scripts/verify-tool.mjs` | End-to-end density/section/lead checks |
| `scripts/verify-versions.mjs` | 2.2 roadmap gate |
| `CHANGELOG.md` | 2.2.0 entry |

Reverting is not one command: everything is currently uncommitted/untracked.
Keep a copy of this file and the WAV before changing knobs. The scheduler change
is the one not to revert — without it, multi-bar patterns silently lose their
later bars again.

## 7. Listening log

| Date | Seed / changes | Verdict | Notes |
|---|---|---|---|
|  | 2026 / baseline |  |  |
|  |  |  |  |
