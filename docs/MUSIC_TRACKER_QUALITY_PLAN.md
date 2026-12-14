# PulseDeck — Music Playback & Tracker Quality Implementation Plan

**Companion Research:** [`docs/MUSIC_TRACKER_QUALITY_RESEARCH.md`](./MUSIC_TRACKER_QUALITY_RESEARCH.md)  
**Status:** Implemented (phases 1–4 shipped in v3.10; see the milestone tracker)  
**Goal:** Upgrade PulseDeck's live audio quality, instrument realism, mix clarity, and tracker expressiveness across four incremental, fully tested phases—while keeping 100% live-vs-offline WAV parity and backward compatibility with all existing schema v1/v2 songs, templates, and tests.

---

## 0. Architectural Invariants (Must Hold Across Every Phase)

1. **Single Source of Truth for Data Models:** Add any new optional step, note, or groove fields in `src/types/studio.ts` and `src/types/universal.ts` first, with safe defaults so every existing saved project, template, and share link loads losslessly.
2. **Pure, Deterministic Music & DSP Math:** Keep groove templates, ratchet/probability expansion, round-robin drift, voice leading, velvet-noise IR math, Karplus-Strong buffer synthesis, and offline limiting free of DOM/React side effects so unit tests in `tests/` stay fast and deterministic.
3. **Live & Offline WAV Parity:** Any shared bus or playback feature added to `src/audio/AudioEngine.ts` must reuse the exact same builder or pure helper inside `src/audio/wavExporter.ts` (`OfflineAudioContext`) and `server/render.ts` (headless bounce).
4. **Zero Regressions:** Every phase must pass `npm run typecheck`, `npm test` (all unit + browser E2E suites), `npm run templates:audit`, and `npm run build` before moving to the next phase.

---

## Phase 1 — Core Audio Graph, Space & Mix Clarity

**Objective:** Deliver an immediate, song-wide jump in punch, stereo clarity, low-end tightness, and reverb/delay polish with zero schema changes.

### 1.1 Fix Sidechain Double-Ducking & Add Tempo-Synced Exponential Pump
- **Files:** `src/audio/AudioEngine.ts`, `src/audio/channelRack.ts`, `src/audio/wavExporter.ts`
- **Changes:**
  - Route dynamic channels cleanly so they are ducked **once** using their per-channel `sidechainAmount` (connect dynamic non-drum channels to `masterDrive` via `ChannelRack` instead of both `sidechainGain` and per-channel `rack.duck()`, while keeping legacy lanes on `sidechainGain`).
  - Extract a shared pure helper `computeSidechainReleaseSec(bpm: number)` (clamped ~`0.11 s`–`0.28 s`, synced to ~half a beat / 8th note).
  - Replace hardcoded `0.164 s` linear ramps with fast `4 ms` attack into a smooth exponential/target recovery curve (`setTargetAtTime`) so overlapping kicks never click or step.

### 1.2 Shared Tempo-Synced Stereo Ping-Pong Delay Bus
- **Files:** `src/audio/fxBuses.ts` *(new)*, `src/audio/AudioEngine.ts`, `src/audio/wavExporter.ts`
- **Changes:**
  - Create `buildPingPongDelayBus(ctx, destination, bpm, subdivision = 'dotted8')` returning `{ input, setBpm, setSubdivision, dispose }`.
  - Graph: `input -> HPF (240 Hz) -> LPF (4.8 kHz) -> delayL -> panL (-0.75) -> wetReturn -> destination`, cross-fed `delayL -> feedbackLPF (3.6 kHz) -> fbGain (0.34) -> delayR -> panR (+0.75) -> wetReturn` and `delayR -> fbGain (0.34) -> delayL`.
  - Call `delayBus.setBpm(this.project.bpm)` on `setBpm()`, `loadProject()`, and `syncProject()` using smooth `setTargetAtTime` ramps.
  - Wire the identical `buildPingPongDelayBus` inside `wavExporter.ts`.

### 1.3 Velvet-Noise + Early-Reflection Convolution Reverb + Wet HPF
- **Files:** `src/audio/reverbImpulse.ts` *(new)*, `src/audio/channelRack.ts`, `src/audio/AudioEngine.ts`, `src/audio/wavExporter.ts`
- **Changes:**
  - Implement deterministic `createVelvetReverbImpulse(ctx, { decaySec, damping, preDelaySec, density, seed })`:
    1. **Pre-delay:** `10–35 ms` silence scaled by `decaySec` so dry transients remain clear.
    2. **Early reflections:** 14–18 decorrelated stereo L/R taps (`12–75 ms`) with alternating polarity and slight stereo time skew.
    3. **Late tail:** Filtered velvet noise (`~1500 pulses/sec`, sparse `±1` pulses in randomized grid slots) with dual-band damping (highs decay faster than lows) and deterministic RMS normalization.
  - Keep `createReverbImpulse()` in `channelRack.ts` delegating to the new builder so existing imports/tests remain intact.
  - Insert a `200 Hz` high-pass `BiquadFilterNode` on the reverb return bus and set `reverb.normalize = false` in both `AudioEngine.ts` and `wavExporter.ts`.

### 1.4 Master Bus Sub-Sonic HPF (`25 Hz`) & Bass-Mono Crossover (`<120 Hz`)
- **Files:** `src/audio/masterBus.ts` *(new)*, `src/audio/AudioEngine.ts`, `src/audio/wavExporter.ts`
- **Changes:**
  - Create `buildMasterConditioning(ctx)` inserted right before `masterDrive -> tapeShaper`:
    1. **DC / Sub-sonic HPF:** `highpass` at `25 Hz` (`Q = 0.707`).
    2. **Bass-Mono Split (`120 Hz`):**
       - Low branch: `BiquadFilterNode` (`lowpass`, `120 Hz`, `Q = 0.707`) -> `GainNode` with `channelCount = 1, channelCountMode = 'explicit', channelInterpretation = 'speakers'` (clean mono sum) -> sum node.
       - High branch: `BiquadFilterNode` (`highpass`, `120 Hz`, `Q = 0.707`) -> sum node (full stereo preserved).
  - Tune master glue compressor defaults gently (`threshold: -14 dB`, `ratio: 3.5`, `attack: 0.012`, `release: 0.14`, `knee: 12`) to let kick/snare transients punch through instead of squashing attacks at `3 ms`.

### 1.5 Voice Stealing (808) & Hi-Hat Choke Group (Drums)
- **Files:** `src/audio/voices/titan808.ts`, `src/audio/voices/drums.ts`, `src/audio/legacyLanes.ts`, `src/audio/HybridVoiceManager.ts`
- **Changes:**
  - **Titan808:** Store a reference to the active voice (`activeBodyGain`, `activeOscs`); when a new trigger fires at `time`, ramp `activeBodyGain` down to `0.0001` over `6 ms` and stop prior oscillators cleanly at `time + 0.008` so sub-bass notes never phase-cancel.
  - **Drums Choke Group:** Add a lightweight `DrumChokeGroup` tracker (per `BaseAudioContext` + destination or per voice unit) so firing a closed hi-hat at `time` smoothly chokes any ringing open hi-hat over `10 ms`.

### 1.6 Smart Default Role-Based Channel HPFs
- **Files:** `src/audio/instrumentCatalog.ts`, `src/audio/channelStrip.ts`
- **Changes:**
  - Give newly created channels clean default `strip.hpfHz` based on role (`bass`: `0`, `drums`: `0`, `pad`/`harmony`/`keys`: `115`, `melody`/`lead`: `150`, `percussion`: `280`), while preserving explicit user overrides and existing saved documents.
    - The table lives in `channelStrip.ts` as `ROLE_HPF_HZ`, applied by `defaultStripForRole()`; `universalProject.addTrackChannel()` uses it for every new channel, so `instrumentCatalog.ts` needs no change.

### Phase 1 Verification & Exit Criteria
- [x] New `tests/audioQualityPhase1.test.ts` covering:
  - Velvet-noise IR determinism, pre-delay silence window, stereo decorrelation, and finite bounded peak/RMS.
  - Tempo-synced delay time & sidechain release calculations across `70–180 BPM`.
  - Master bass-mono crossover verifying low-frequency L/R phase alignment and high-frequency stereo retention.
  - Non-silent WAV export parity check via `renderSongExport`.
- [x] `npm run typecheck`, `npm test`, `npm run templates:audit`, and `npm run build` pass.

---

## Phase 2 — Expressive Voices & High-Fidelity Sampling

**Objective:** Make every instrument—sampled and procedural—respond dynamically to velocity, articulation, chords, and sustain without clicks or formant distortion.

### 2.1 Wire Full `NoteEvent` Expression & Per-Pitch Velocities in `HybridVoiceManager`
- **Files:** `src/audio/HybridVoiceManager.ts`, `src/audio/channelRack.ts`, `src/audio/samplerVoice.ts`
- **Changes:**
  - Extend `HybridNote` to include `glide?: boolean`, `expression?: NoteExpression`, and `strumSec?: number`.
  - Trigger each pitch `note.pitches[i]` with its own velocity `note.velocities[i]` (with nonlinear loudness curve `v ** 1.5` and optional `expression.gain` trim) instead of averaging velocities across the chord.
  - Support chord strumming offsets (`time + i * strumSec`), `staccato` gate shortening (`0.45x`), `accent` boost (`+15%` velocity & brighter filter), `bendSemitones` pitch ramp, `vibratoDepth` subtle LFO (`5.5 Hz`) on pitch, and per-channel `lastHz` tracking for dynamic bass/lead `glide`.

### 2.2 Velocity-to-Timbre Mapping Across All Procedural Voices
- **Files:** `src/audio/voices/metallicHook.ts`, `src/audio/voices/titan808.ts`, `src/audio/voices/atmosPad.ts`, `src/audio/voices/drums.ts`
- **Changes:**
  - **`MetallicHook`:**
    - `saw`: scale initial filter peak by velocity (`0.45 + v * 1.1`), accept optional `durationSec` gate, and add subtle stereo detune width.
    - `fm`: scale FM modulation index by `0.38 + v * 0.92` so soft bell/EP hits stay warm and hard hits sparkle.
    - `cowbell`: scale bandpass center slightly and add velocity-weighted transient bite.
  - **`Titan808`:** Scale attack click brightness and subtle saturation pre-drive with velocity/accent.
  - **`drums.ts`:** Scale kick click brightness, clap bandpass brilliance, and hat high-pass/decay subtly with velocity + deterministic micro-variation (`±3%` cutoff/decay) to eliminate machine-gun repetition.

### 2.3 Upgrade `AtmosPad` to Per-Chord Filter & Animated LFO Chorus
- **Files:** `src/audio/voices/atmosPad.ts`
- **Changes:**
  - Create a lightweight per-trigger `BiquadFilterNode` per chord instead of mutating the shared bus filter, with velocity-driven brightness sweep (`1400 + level * 1800 Hz -> 900 + level * 950 Hz`).
  - Add a subtle dual-phase sine LFO (`0.26 Hz`, depth `±0.0022 s`) modulating the left/right chorus delay times (`0.018 s` / `0.026 s`) for lush stereo movement without static comb resonances.

### 2.4 Upgrade Procedural Drums (Metallic 6-Osc Hats & Warm Kick/Snare Saturation)
- **Files:** `src/audio/voices/drums.ts`
- **Changes:**
  - **Hi-Hats:** Layer the classic 6-oscillator inharmonic square cluster (`205.3, 304.4, 368, 522.9, 540, 800 Hz`) through a `9.5 kHz` bandpass + `7.5 kHz` high-pass alongside a subtle noise sheen layer.
  - **Snare/Clap:** Pair two tuned shell oscillators (`182 Hz` + `328 Hz` with slight pitch drop) with staggered bandpass noise bursts and gentle soft-clip glue.
  - **Kick:** Route body + click through a subtle shared soft-clipper curve for punchy analog weight.

### 2.5 Upgrade Offline Sample Packs (`localSamples.ts` & `samplerVoice.ts`)
- **Files:** `src/audio/localSamples.ts`, `src/audio/samplerVoice.ts`
- **Changes:**
  - **Harmonic-dependent exponential decay:** Decay each partial `k` faster than the fundamental (`exp(-t * decayRate * (1 + k * 0.42))`) so piano, guitar, bass, and mallet buffers darken naturally as they ring out.
  - **Offline Karplus-Strong pluck renderer:** For `guitar` and `world` plucked profiles, synthesize buffers via sample-accurate Karplus-Strong delay-line feedback with low-pass string damping for authentic string timbre at zero runtime CPU cost.
  - **Click-free loopable buffers:** For `loopable: true` profiles (`strings`, `choir`, `brass`, `sax`, `flute`, `organ`, `synth`), snap `loopStart`/`loopEnd` to upward zero-crossings and apply an equal-power crossfade across the loop splice window so sustained notes loop seamlessly with zero pops.
  - **Velocity-to-filter in `LocalSamplerVoice`:** Add a short per-note filter attack envelope on plucked/piano profiles so high-velocity attacks sparkle before settling.

### 2.6 Denser Soundfont Zone Sampling (`smplrLoader.ts`)
- **Files:** `src/audio/smplrLoader.ts`
- **Changes:**
  - Expand melodic `notesToLoad` from 6 octave notes (`C2–C7`) to major-3rd spacing (`C2, E2, G#2, C3, E3, G#3, C4, E4, G#4, C5, E5, G#5, C6, E6, G#6, C7` — 16 notes, max `±2` semitone stretch) while keeping IndexedDB caching and bounded load timeouts.

### Phase 2 Verification & Exit Criteria
- [x] New `tests/expressiveVoices.test.ts` verifying:
  - Per-pitch velocity independence and chord strum timing offsets.
  - Karplus-Strong buffer non-silence, pitch accuracy, and bounded peak.
  - Loopable `localSamples` zero-crossing continuity (no amplitude step discontinuity across `loopEnd -> loopStart`).
  - Harmonic spectral tilt (high harmonics decay faster than fundamental over time).
- [x] `npm run typecheck`, `npm test`, `npm run templates:audit`, and `npm run build` pass.

---

## Phase 3 — Tracker Expressiveness, Groove Templates & Voice Leading

**Objective:** Give PulseDeck true modern tracker expressiveness (micro-timing, probability, ratchets, chord strum, groove pockets, and smooth voice leading) in both the engine and studio UI.

### 3.1 Backward-Compatible Tracker Data Model Extensions
- **Files:** `src/types/studio.ts`, `src/types/universal.ts`, `src/state/migrations.ts`, `src/share/shareLink.ts`
- **Changes:**
  - Extend `StepEvent` with optional fields:
    - `microOffset?: number` (`-0.5` to `+0.5` of a 16th step)
    - `probability?: number` (`0` to `1`, default `1`)
    - `ratchet?: 1 | 2 | 3 | 4` (sub-step retrigger count, default `1`)
    - `ratchetSlope?: 'flat' | 'up' | 'down'`
    - `strumMs?: number` (`0`–`35 ms`, for chord lanes like `pad`)
  - Extend `NoteExpression` with optional `probability?: number`, `ratchet?: 1 | 2 | 3 | 4`, `ratchetSlope?: 'flat' | 'up' | 'down'`, and `strumMs?: number`.
  - Extend `MusicalConfig` & `SongProject` with optional `grooveTemplate?: GrooveTemplateId` and `humanize?: number` (`0`–`1`).
  - Preserve lossless v1 ↔ v2 round-trip in `migrations.ts` and compact encoding in `shareLink.ts`.

### 3.2 Pure Tracker Expression & Groove Engine (`src/music/`)
- **Files:** `src/music/groove.ts`, `src/music/trackerExpression.ts` *(new)*, `src/music/humanize.ts`
- **Changes:**
  - Add curated **Groove Templates** in `groove.ts`:
    - `straight` (neutral grid)
    - `mpc54`, `mpc58`, `mpc62` (classic swing feels with subtle off-beat velocity feel)
    - `dilla_pocket` (snare/backbeat laid back `+9 ms`, alternating hats pushed/pulled)
    - `triplet_bounce` (jazz/blues/phonk shuffle)
  - Implement pure `expandTrackerEvent(event, context)` in `trackerExpression.ts`; the bounded seeded drift it applies comes from `humanize.ts`:
    - Deterministically evaluates `probability` from `(songSeed, barIndex, stepIndex, trackId)` so live playback and WAV export agree 100%.
    - Expands `ratchet` (`2x/3x/4x`) into evenly spaced sub-triggers inside the step window with `up`/`down`/`flat` velocity ramps.
    - Applies `grooveTemplate` + `microOffset` + bounded seeded `humanize` timing/velocity drift.
  - Wire `expandTrackerEvent()` into both `AudioEngine.ts` / `ChannelRack.ts` and `wavExporter.ts` + `midiExporter.ts`.

### 3.3 Smooth Voice-Led Chord Voicings
- **Files:** `src/music/voiceLeading.ts` *(new)*, `src/music/theory.ts`, `src/music/composer.ts`, `src/music/script.ts`, `src/audio/legacyLanes.ts`
- **Changes:**
  - Implement pure `voiceLeadChord(previousMidi: number[] | null, nextPitchClasses: number[], range: [number, number]): number[]` that searches valid inversions/octaves inside `range` and selects the voicing minimizing total voice-movement distance while keeping common tones stationary.
  - Integrate into `composer.ts`, `script.ts`, and `legacyLanes.ts` (for consecutive pad chords) so chord progressions glide smoothly without jarring parallel jumps.
    - `composer.ts` calls `voiceLeadHarmony()` after the ensemble/refine pass: every chord in a harmonic channel (pads, keys, strings, choir) is re-voiced inside one octave either side of where it was written.
    - `script.ts` voices each part through `voiceLeadChord()` per part register, `legacyLanes.ts` keeps the previous pad voicing for the next chord.

### 3.4 Tracker Expression Controls in Studio UI
- **Files:** `src/components/LaneEditor.tsx`, `src/components/PianoRoll.tsx`, `src/components/MacroRack.tsx` (or `TopBar.tsx`)
- **Changes:**
  - **`LaneEditor.tsx`:** Add clean per-step controls for **Ratchet (`1x / 2x / 3x / 4x`)**, **Probability (`100% / 75% / 50% / 25%`)**, **Micro-timing nudge (`-25%` to `+25%`)**, and **Chord Strum** (on `pad`).
  - **`PianoRoll.tsx`:** Expose selected-note **Strum**, **Probability**, **Ratchet**, and **Glide** toggles in the existing inspector toolbar (compact, hardware-styled, zero clutter).
  - **Groove & Humanize Controls:** Add a compact **Groove** template selector and **Humanize** knob/slider alongside Swing so users can feel groove changes live while transport plays.

### Phase 3 Verification & Exit Criteria
- [x] New `tests/trackerExpression.test.ts` verifying probability determinism, ratchet subdivision timing/velocity slopes, micro-timing clamping, and groove template offsets.
- [x] New `tests/voiceLeading.test.ts` verifying voice-leading minimizes semitone distance vs. root-position chords across `ii–V–I`, `I–V–vi–IV`, and `Andalusian` progressions.
- [x] Existing migration (`tests/universal.test.ts`, `tests/universal2.test.ts`), share-link (`tests/shareApp.test.ts`), and MIDI (`tests/midi.test.ts`) round-trip tests pass with the new fields.
- [x] Browser visual check (Playwright) confirming clean layout at `375px`, `1024px`, and `1440px` with zero overflow or console errors.

> **UI note:** per-step Ratchet / Probability / Micro-timing / Chord Strum live in
> `LaneEditor.tsx`, the selected-note Glide / Strum / Probability / Ratchet
> toggles live in the `PianoRoll.tsx` toolbar, and the **Groove** template
> selector plus the **Humanise** slider sit in `MacroRack.tsx` under the swing
> macro (`changeGroove` / `changeHumanize` in `useStudioDeck.ts`).
>
> `tests/e2e/worklets-and-tracker.mjs` clicks every one of those controls at
> 375 px and 1440 px, checks for no page overflow, and proves the values reach
> the autosaved session and come back after a reload. The same suite caught two
> real bugs: `normalizeLegacySteps()` dropped the tracker columns on load, and
> `syncUniversalFromLegacy()` dropped the groove and humanise on every autosave.
> `tests/trackerExpression.test.ts` now locks both round trips.
>
> `midiExporter.ts` runs the same `expandTrackerEvent()` through its
> `trackerHits()` helper for both the four lanes and the dynamic channels, so a
> groove offset, a probability roll, a ratchet and a strum land on the same
> beats in the MIDI file as in the room. The LaneEditor micro-timing control
> nudges in 1/8 steps inside the plan's −25%…+25% range.

---

## Phase 4 — AudioWorklet Pro DSP & Broadcast Mastering

**Objective:** Add studio-grade anti-aliased synthesis and true-peak mastering protection off the main thread, with automatic graceful fallback in offline/headless/non-Worklet environments.

### 4.1 Offline & Worklet Lookahead True-Peak Limiter (`-1.0 dBTP`)
- **Files:** `src/audio/limiter.ts` *(new)*, `public/worklets/true-peak-limiter.js` *(new)*, `src/audio/masterBus.ts`, `src/audio/wavExporter.ts`
- **Changes:**
  - Implement a shared 3 ms lookahead brickwall limiter algorithm (`-1.0 dBTP` ceiling, fast lookahead attack, smooth release, zero allocation in render loop):
    - Live path: `AudioWorkletNode` loaded from `/worklets/true-peak-limiter.js` (with automatic silent fallback to native soft-ceiling `WaveShaperNode` if `audioWorklet` is unavailable).
    - Offline path: Pure `applyLookaheadLimiter(channels, sampleRate, ceilingDb = -1.0)` applied right after `normalizeToLufs()` in `wavExporter.ts` so exports hit `-14 LUFS` targets cleanly without overshooting `-1.0 dBTP`.

### 4.2 PolyBLEP Anti-Aliased Synth Worklet Engine
- **Files:** `public/worklets/polyblep-synth.js` *(new)*, `src/audio/voices/polyblepVoice.ts` *(new)*, `src/audio/HybridVoiceManager.ts`
- **Changes:**
  - Build a pre-allocated 8-voice `AudioWorkletProcessor` with PolyBLEP saw/square/pulse oscillators, per-voice resonant low-pass filter, velocity-to-filter envelope, and voice-sleep threshold (`-60 dB`) for zero-aliasing synth leads and pads.
  - Keep existing native-oscillator path as automatic fallback for `OfflineAudioContext` or browsers without Worklet support.

### 4.3 Live Short-Term & Integrated LUFS Metering
- **Files:** `src/audio/loudness.ts`, `src/audio/AudioEngine.ts`, `src/components/LoudnessMeter.tsx`
- **Changes:**
  - Add a rolling 3-second K-weighted Short-Term LUFS estimator using a pre-allocated ring buffer (or tapping the limiter worklet's `MessagePort` throttled to `10 Hz`) so `LoudnessMeter.tsx` shows real-time LUFS and true-peak headroom during playback—not just after offline export.

### Phase 4 Verification & Exit Criteria
- [x] New `tests/masterLimiter.test.ts` verifying:
  - Peak output never exceeds `-1.0 dBTP` (`~0.891`) even under `+12 dB` transient bursts.
  - Quiet signals below threshold pass transparently (`< 0.05 dB` gain error).
  - PolyBLEP residual math reduces high-register aliasing compared to naive sawtooth waves.
- [x] New `tests/e2e/worklets-and-tracker.mjs` (real Chromium) verifying the worklet branch, not the fallback:
  - `PolyBlepVoice.prepare()` reports `usesWorklet` and its note is audible through an analyser.
  - The limiter worklet, rendered offline with a +12 dB source, holds the −1.0 dBTP ceiling and still passes signal.
  - A real `AudioEngine` with the `saw` lead reports `{ lead: 'worklet', limiter: 'worklet' }`, plays above silence and keeps the master peak under the ceiling.
- [x] Full verification suite: `npm run typecheck`, `npm test` (unit + `e2e-studio` + `e2e-followups` + `e2e-worklets-and-tracker` + `e2e-visual`), `npm run templates:audit`, and `npm run build`.

> **Live LUFS source:** `LoudnessMeter.tsx` keeps a rolling 3 s ring of the
> newest master-analyser frames (pre-allocated `Float32Array`) and measures it
> with `shortTermLufs()` in `loudness.ts` (`SHORT_TERM_SEC = 3`), so the number
> integrates a phrase instead of one 46 ms frame. It reads the analyser tap, not
> the limiter worklet's message port; the plan allows either source.
>
> **PolyBLEP shapes:** the worklet renders saw, square and pulse (`shape` and
> `pulseWidth` messages from `PolyBlepVoice.trigger()`); `tests/e2e/worklets-and-tracker.mjs`
> renders all three through the real worklet and checks the square is
> flat-topped where the saw is a ramp.

---

## Summary Milestone Tracker

| Phase | Target Deliverable | Key New Modules | Primary Test Suite | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1** | Clean mix bus, ping-pong delay, velvet reverb, 808 mono-steal, hat choke, sidechain fix | `src/audio/fxBuses.ts`, `src/audio/reverbImpulse.ts`, `src/audio/masterBus.ts` | `tests/audioQualityPhase1.test.ts` | Done |
| **Phase 2** | Full note expression, velocity-to-timbre, metallic hats, animated pad, Karplus-Strong + loopable local samples, denser `smplr` zones | Updates across `src/audio/voices/*`, `localSamples.ts`, `samplerVoice.ts`, `HybridVoiceManager.ts`, `smplrLoader.ts` | `tests/expressiveVoices.test.ts` | Done |
| **Phase 3** | Micro-timing, probability, ratchets, chord strum, groove templates, voice-led chords + Studio UI | `src/music/trackerExpression.ts`, `src/music/voiceLeading.ts` | `tests/trackerExpression.test.ts`, `tests/voiceLeading.test.ts`, `tests/e2e/worklets-and-tracker.mjs` (UI) | Done (UI verified at 375 px and 1440 px) |
| **Phase 4** | AudioWorklet PolyBLEP synth, lookahead true-peak limiter (`-1.0 dBTP`), live LUFS meter | `src/audio/limiter.ts`, `public/worklets/true-peak-limiter.js`, `public/worklets/polyblep-synth.js` | `tests/masterLimiter.test.ts`, `tests/e2e/worklets-and-tracker.mjs` (worklet path) | Done (worklet lead + limiter verified in Chromium; LUFS reads the analyser tap) |
