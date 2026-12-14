# PulseDeck — Music Playback & Tracker Quality Research

> Deep technical audit of PulseDeck's current audio/music pipeline combined with modern Web Audio DSP, hardware/software tracker expressiveness (Renoise, Polyend Tracker, Dirtywave M8), and studio mixing/mastering practices. Use this document as the blueprint for upgrading PulseDeck's sound fidelity, groove feel, and tracker expressiveness while preserving live/offline WAV export parity.

## Implementation status (v3.10)

All four phases of [`MUSIC_TRACKER_QUALITY_PLAN.md`](./MUSIC_TRACKER_QUALITY_PLAN.md)
are implemented. The audit in section 1 describes the pipeline **before** this
work; the modules below are where each fix now lives:

| Area | Module |
| :--- | :--- |
| Tempo-synced stereo ping-pong delay, sidechain release maths | `src/audio/fxBuses.ts` |
| Pre-delay + early reflections + velvet-noise reverb | `src/audio/reverbImpulse.ts` |
| 25 Hz sub-sonic guard, <120 Hz bass-mono crossover, glue defaults | `src/audio/masterBus.ts` |
| −1.0 dBTP lookahead limiter and live soft ceiling | `src/audio/limiter.ts` |
| Micro-timing, probability, ratchets, humanise | `src/music/trackerExpression.ts` |
| Groove templates | `src/music/groove.ts` (`GROOVE_TEMPLATES`) |
| Voice-led chord voicings | `src/music/voiceLeading.ts` |
| PolyBLEP lead (worklet + native fallback) | `src/audio/voices/polyblepVoice.ts`, `public/worklets/polyblep-synth.js` |
| True-peak limiter worklet | `public/worklets/true-peak-limiter.js` |
| Live short-term LUFS + headroom | `src/audio/loudness.ts`, `src/components/LoudnessMeter.tsx` |

Verification status (what a test actually drives, not what the code claims):

| Item | Verified by | Result |
| :--- | :--- | :--- |
| PolyBLEP worklet loads and sounds | `tests/e2e/worklets-and-tracker.mjs` in Chromium | `usesWorklet === true`, audible output |
| Limiter worklet holds −1.0 dBTP | same suite, offline render of a +12 dB source | peak ≤ 0.891, signal present |
| Engine runs both worklets | same suite, real `AudioEngine` with the `saw` lead | `{ lead: 'worklet', limiter: 'worklet' }`, master peak ≤ 0.9 |
| Tracker controls reach stored data | same suite at 375 px and 1440 px | values autosaved and restored after reload |
| Groove + humanise controls | same suite, `MacroRack` selector and slider | stored, restored after reload, no overflow |
| Tracker columns survive the schema | `tests/trackerExpression.test.ts` | legacy → schema 2 → legacy keeps every column |
| Groove/humanise survive a deck sync | `tests/trackerExpression.test.ts` | `syncUniversalFromLegacy()` keeps both |
| Tracker columns reach the MIDI file | `src/audio/midiExporter.ts` (`trackerHits()`) | groove, probability, ratchet, strum and micro-timing expand with the same helper as playback |
| Composer chords are voice-led | `src/music/composer.ts` (`voiceLeadHarmony()`) | harmonic channels re-voiced after the ensemble pass |
| Live LUFS uses a 3 s window | `tests/masterLimiter.test.ts` | `shortTermLufs()` reads `SHORT_TERM_SEC` of audio, not one analyser frame |
| Worklet renders saw, square and pulse | `tests/e2e/worklets-and-tracker.mjs` | each shape is audible; the square is flat-topped where the saw is a ramp |

Note from section 4.3: the live short-term LUFS meter reads the master analyser
tap (kept in a rolling 3 s ring and measured with `shortTermLufs()`) rather than
the limiter worklet's message port. The plan allows either source, so this is a
design note, not an open item.

---

## 1. Current PulseDeck Pipeline Audit (Concrete Bottlenecks)

Every finding below was verified directly against PulseDeck's current source files:

### 1.1 Per-Note Expressive Data Is Dropped at Playback
- **Schema already supports expression (`src/types/universal.ts`):** `NoteEvent` includes per-pitch `velocity: number[]`, `glide?: boolean`, and `expression?: NoteExpression` (`articulation`, `bendSemitones`, `vibratoDepth`, `gain`).
- **Voice manager ignores it (`src/audio/HybridVoiceManager.ts`):** `ChannelInstrument.trigger()` averages `note.velocities` into one scalar `level` instead of triggering each chord tone with its own velocity (`note.velocities[i]`). It does not forward `glide`, `expression`, or chord strumming offsets.
- **Rack scheduler omits expression & portamento state (`src/audio/channelRack.ts`):** `scheduleStep()` does not pass `glide`, `expression`, or per-step micro-timing into `entry.instrument.trigger()`, and dynamic channels do not track previous pitch (`lastHz`) for monophonic bass/lead portamento.

### 1.2 Sidechain Double-Ducking & Untimed Recovery
- **Double ducking (`src/audio/channelRack.ts` & `src/audio/AudioEngine.ts`):** Dynamic non-drum channels connect into `this.routing.sidechain` (`sidechainGain`), *and* `AudioEngine.duck()` calls `this.rack.duck()`, which also ducks each channel's own `gain` node on the exact same kick hit—causing channels with `sidechainAmount > 0` to duck twice.
- **Fixed linear pump:** Both `AudioEngine.duck()` and `ChannelRack.duck()` use a hardcoded `4 ms` down / `160 ms` linear ramp regardless of BPM. At slow tempos (`75 BPM`) the pump releases too early; at fast tempos (`170 BPM`) it overlaps awkwardly. A BPM-synced exponential/S-curve release (e.g., 1/8th or dotted-16th note duration) breathes naturally with the groove.

### 1.3 Static Mono Delay & Muddy Reverb Tail
- **Shared delay bus (`src/audio/AudioEngine.ts`):** Uses a hardcoded mono `DelayNode` set to `0.28 s` with raw unfiltered feedback (`0.32`). It never syncs to project BPM, has no stereo width (ping-pong), and has no bandpass/low-pass damping in the feedback loop so harsh high frequencies repeat indefinitely.
- **Convolution reverb (`src/audio/channelRack.ts` & `src/audio/AudioEngine.ts`):** `createReverbImpulse()` generates raw exponentially-decayed white noise through a single 1-pole low-pass filter with:
  - No **pre-delay** (`10–35 ms`) to preserve dry transient clarity.
  - No **early reflections** to establish believable room size and stereo depth.
  - No **high-pass filter (`180–220 Hz`)** on the reverb send/return, allowing sub-bass and low-mid mud to wash into the stereo tail.

### 1.4 Sampler Fidelity & Offline Loop Clicks
- **Sparse Soundfont sampling (`src/audio/smplrLoader.ts`):** Currently specifies `notesToLoad: { notes: ['C2', 'C3', 'C4', 'C5', 'C6', 'C7'] }` — one sample every 12 semitones. Pitch-shifting acoustic instruments (piano, strings, guitar, brass, sax) by up to ±6 semitones introduces audible formant/chipmunk distortion. Sampling every minor or major 3rd (3–4 semitones apart) eliminates formant artifacts while staying fast via the existing IndexedDB + CacheStorage byte cache.
- **Static harmonic decay & loop boundary clicks (`src/audio/localSamples.ts` & `src/audio/samplerVoice.ts`):**
  - `renderSampleFrames()` decays every partial with the exact same amplitude envelope; real acoustic strings, pianos, guitars, and brass lose upper harmonics much faster than the fundamental.
  - Amplitude decay is linear instead of exponential.
  - Sustained (`loopable: true`) buffers fade at the file edges (`0` and `frames - 1`), whereas `LocalSamplerVoice` loops `0.40 * duration` to `0.85 * duration`. Because the interior loop boundaries are neither zero-crossing aligned nor crossfaded, long held chords can click at each loop wrap.

### 1.5 Procedural Voice Realism Gaps
- **808 Sub-Bass (`src/audio/voices/titan808.ts`):** Each trigger spawns a new `triangle + sine` pair without monophonic voice stealing or tail choking. Consecutive notes overlap in the sub band (`35–90 Hz`), causing destructive phase cancellation and muddy low end.
- **Drums (`src/audio/voices/drums.ts`):**
  - Hi-hats use pure 8.5 kHz high-passed white noise without the classic 6-oscillator inharmonic metallic square cluster (`205.3, 304.4, 368, 522.9, 540, 800 Hz`) that defines 808/909 cymbals.
  - No **hi-hat choke group** — a closed hi-hat does not silence a ringing open hi-hat.
  - Kick body is a clean sine drop without subtle harmonic saturation or optional key-root tuning.
- **AtmosPad (`src/audio/voices/atmosPad.ts`):**
  - `trigger()` writes `this.filter.frequency.setValueAtTime(2600, time)` onto a **shared** `BiquadFilterNode`, so overlapping chords abruptly snap the previous chord's filter cutoff.
  - The stereo chorus uses two static delay taps (`19 ms` / `29 ms`) with no LFO pitch/time modulation, resulting in static comb-filtering instead of rich animated stereo chorus.
- **MetallicHook (`src/audio/voices/metallicHook.ts`):**
  - Velocity scales amplitude only — never filter cutoff (`saw`), bandpass resonance/brightness (`cowbell`), or FM modulation index (`fm`).
  - `saw` mode ignores note duration/gate length.

### 1.6 Master Bus Headroom & Low-End Mono Coherence
- **Master chain (`src/audio/AudioEngine.ts` & `src/audio/wavExporter.ts`):** Currently runs `masterDrive -> tapeShaper (4x) -> masterFilter -> compressor (-12 dB, 6:1) -> analyser -> masterGain`.
- **Missing studio safeguards:**
  - No **DC-offset / sub-sonic high-pass (`25–28 Hz`)** before the tape shaper and compressor to prevent inaudible rumble from consuming headroom or triggering compressor pumping.
  - No **bass-mono crossover (`<120 Hz`)** to guarantee phase-coherent sub-bass on phones, Bluetooth speakers, and club mono systems while preserving wide stereo mids and highs.
  - Native `DynamicsCompressorNode` lacks lookahead true-peak limiting (`-1.0 dBTP`), leaving hot transients vulnerable to inter-sample peaks / digital clipping at `0 dBFS`.

---

## 2. Modern Tracker Expressiveness Research (Renoise, Polyend Tracker, Dirtywave M8)

Classic step sequencers feel robotic because every event snaps to a rigid 16th-note grid with uniform timbre. Modern flagship trackers solve this with five core mechanisms:

| Capability | Industry Reference Pattern | PulseDeck Target Behavior |
| :--- | :--- | :--- |
| **Micro-timing** | Renoise `0xSn` tick delay; Polyend per-step offset (`-50%..+50%`); M8 fine tick shifts. | Per-step or per-note timing offset in ticks (`-120..+120` ticks around a 240-tick 16th) so snares can lay back (`+6–12 ms`) and hi-hats can push slightly ahead. |
| **Velocity & Dynamics** | Dedicated per-step velocity columns mapped to volume, filter cutoff, FM index, and envelope decay. | Nonlinear velocity curve (`v^1.6`) driving both gain and timbre (cutoff, FM index, attack snap) on every voice, plus independent per-pitch velocities inside chords. |
| **Probability & Conditionals** | Polyend step probability (`0–100%`); M8 table conditionals (`1:2`, `2:4`, `Fill`). | Optional `probability` (`0..1`) and `condition` (e.g., `every 2nd bar`, `last bar fill`) on steps/notes, evaluated deterministically from a song/bar seed so playback and offline WAV export match. |
| **Ratchets / Retriggers** | Tracker retrigger commands (`Rxy`: subdivide step into `2x/3x/4x` hits with volume slope). | Step `ratchet` (`1 | 2 | 3 | 4`) with optional velocity ramp (`up` / `down` / `flat`) for trap/phonk hi-hat rolls and snare builds. |
| **Chord Strumming & Round Robin** | Renoise multi-sample round-robin keyzones; staggered MIDI chord starts. | Configurable chord strum (`6–22 ms` per voice, up/down/alternate) plus subtle deterministic round-robin micro-drift (`±3–6 cents` pitch, `±4%` cutoff, `±5%` decay) per hit. |

---

## 3. Sound Engine & DSP Best Practices (Web Audio API + AudioWorklet)

### 3.1 Zero-Click Voice Management
- **Monophonic Voice Stealing (808 / Mono Bass / Mono Lead):** Maintain a handle to the currently sounding voice's envelope gain node; when a new note triggers at `time`, schedule a fast `5–8 ms` linear/exponential fade-out on the prior voice and stop its oscillators right after—preventing both clicks and low-end phase cancellation.
- **Drum Choke Groups:** Track active open hi-hat voices; whenever a closed hi-hat or pedal hat fires at `time`, ramp the open hat's gain down over `8–12 ms` and stop it.

### 3.2 Realistic Procedural & Physical-Modeling Voices
- **Velocity-to-Filter & FM Mapping:**
  - Subtractive voices: `cutoff = baseHz * (0.45 + velocity^1.4 * 1.15)` scaled gently by note pitch (key tracking).
  - FM voices: scale modulation index by `0.4 + velocity * 0.9` so soft notes stay bell-soft and hard hits bark with upper sidebands.
- **TR-808 / TR-909 Drum Upgrades:**
  - **Hi-Hats:** Sum 6 square oscillators at inharmonic ratios (`205.3, 304.4, 368, 522.9, 540, 800 Hz`), blend with a touch of white noise, route through a bandpass (`~10 kHz`) + high-pass (`7.5–8.5 kHz`), and apply sharp velocity-sensitive exponential VCA decay.
  - **Snare / Clap:** Layer dual-body tuned shell oscillators (`~185 Hz` + `~330 Hz` with subtle pitch drop) under staggered bandpass-filtered noise bursts (`1.1–2.4 kHz`), with subtle waveshaper snap.
  - **Kick:** Add subtle warm soft-clipping (`WaveShaperNode`) to the sine pitch-drop body (`150 Hz -> 42–55 Hz`), plus optional root-key tuning so the kick locks harmonically with the 808.
- **Lush Animated Pads (`AtmosPad`):**
  - Allocate an independent `BiquadFilterNode` per chord trigger so overlapping chords never hijack each other's filter envelopes.
  - Modulate the left/right chorus delay lines (`18 ms` / `26 ms`) with opposite-phase slow sine LFOs (`0.28 Hz`, depth `±2.2 ms`) for true moving stereo chorus without static comb peaks.
- **Offline Local Sample Packs (`localSamples.ts`):**
  - **Frequency-dependent harmonic decay:** Decay each partial `k` faster as harmonic order increases: `partialEnv = Math.exp(-t * decayRate * (1 + k * partialDamp))`.
  - **Karplus-Strong physical pluck:** For `guitar`, `world`, and plucked profiles, synthesize the buffer via an offline sample-accurate Karplus-Strong delay-line loop (noise excitation burst -> fractional delay `sampleRate / hz` -> 2-point averaging low-pass damping filter -> feedback `< 0.996`) for organic, lifelike string resonance with zero runtime CPU overhead.
  - **Click-free loop windows:** For `loopable` instruments (`strings`, `choir`, `brass`, `sax`, `flute`, `organ`, `synth`), apply an equal-power crossfade across the exact `loopStart..loopEnd` splice zone (and snap splice points to upward zero-crossings) so sustained notes loop seamlessly.
- **Denser Soundfont Zones (`smplrLoader.ts`):**
  - Expand `notesToLoad` from octave spacing (`C2..C7`, 6 notes) to minor-3rd or major-3rd spacing (e.g., `C, E, G#` per octave = 15–18 notes, or `C, Eb, Gb, A`) for melodic acoustic instruments so pitch-shift never exceeds `±2` semitones.

### 3.3 AudioWorklet Tier (High-Fidelity Next-Level DSP)
For advanced synthesis and mastering running off the main thread (`128`-sample render quanta):
- **Zero-GC Real-Time Discipline:** Pre-allocate voice pools, ring buffers, and typed arrays in the `AudioWorkletProcessor` constructor; never allocate objects or arrays inside `process()`. Sleep silent voices once below `-60 dB`.
- **PolyBLEP Anti-Aliased Oscillators:** Subtract/add the 2-sample polynomial residual (`polyBLEP(phase, dt)`) around phase discontinuities on sawtooth and pulse/square oscillators (`~6–10 FLOPs` per wrap) to eliminate harsh high-frequency digital aliasing. For heavy FM or wavefolding, pair with 2x–4x oversampling.
- **Lookahead True-Peak Limiter (`-1.0 dBTP`):** Buffer `2–5 ms` of stereo audio in a circular delay line inside an `AudioWorklet`, inspect peak envelope ahead of the delayed audio (optionally with 2x/4x oversampled peak detection), and apply fast attack + transparent program-dependent release so inter-sample peaks never clip digital-to-analog converters.

---

## 4. Studio Space, Mixing & Mastering Architecture

### 4.1 Tempo-Synced Stereo Ping-Pong Delay
Replace the static `0.28 s` mono delay bus with a musical stereo ping-pong bus:
- **BPM-synced tap time:** Default to dotted 1/8th (`(60 / bpm) * 0.75`), configurable to `1/8`, `dotted 1/8`, `1/4`, or `triplet 1/8`, updated smoothly via `setTargetAtTime` whenever BPM changes.
- **Filtered cross-feedback loop:** `delaySend -> inputHPF (240 Hz) -> inputLPF (4.8 kHz) -> delayL (time) -> panL (-0.75) -> return` and `delayL -> feedbackGain -> delayR (time) -> panR (+0.75) -> return` with `delayR -> feedbackLPF (3.6 kHz) -> feedbackGain -> delayL`. Keeps vocals/leads/chords clear while creating wide rhythmic depth.

### 4.2 Velvet-Noise + Early-Reflection Convolution Reverb
Upgrade `createReverbImpulse()` (used in both live `AudioContext` and offline `OfflineAudioContext`):
1. **Pre-delay (`10–35 ms`, scaled by room size):** Keeps initial note attacks dry and punchy before the room blooms.
2. **Early reflections (`15–80 ms`):** Inject 12–18 sparse, decorrelated stereo taps (with alternating polarity and subtle L/R timing offsets) to model walls, floor, and ceiling geometry.
3. **Filtered Velvet Noise late tail (`~1500 pulses/sec`):** Generate sparse `±1` pulses randomized inside fixed grid windows, shaped by a dual-band exponential decay envelope (faster decay for highs than lows to simulate air/wall absorption). Velvet noise sounds dramatically smoother and less grainy/metallic than raw white noise.
4. **Reverb bus conditioning:** Place a `180–220 Hz` high-pass filter before or after the `ConvolverNode` so sub-bass never muddies the stereo tail, and set `convolver.normalize = false` (with deterministic RMS scaling inside the IR builder) so room switching doesn't cause abrupt volume jumps.

### 4.3 Recommended Master Bus Chain (Live & Offline Export Parity)
```text
[Legacy Lanes + Dynamic Channels + FX Returns]
    ↓
[Sub-Sonic / DC-Offset High-Pass Filter (25 Hz, Q = 0.707)]
    ↓
[Bass-Mono Crossover (< 120 Hz summed to Center; > 120 Hz full Stereo)]
    ↓
[Master Drive Gain → Warm Tape Soft-Clipper (4x oversample)]
    ↓
[Performance DJ Low-Pass Filter (masterFilter)]
    ↓
[Musical Glue Compressor (Threshold -14 dB, Ratio 3:1, Attack 12 ms, Release 140 ms, Knee 12 dB)]
    ↓
[True-Peak Limiter (-1.0 dBTP ceiling, 3 ms lookahead)]
    ↓
[Master Analyser / L-R Meters / Live LUFS Tap]
    ↓
[Master Volume Fader → AudioContext.destination]
```

### 4.4 Frequency Pocket Separation (Mix Clarity Defaults)
- **Sub & Low End (`< 120 Hz`):** Reserved exclusively for Kick, 808, and Bass channels—kept strictly mono.
- **Automatic Default Channel HPFs (`channelStrip.ts` / `instrumentCatalog.ts`):**
  - Pads, Strings, Choir, Keys: default `110–140 Hz` HPF.
  - Leads, Hooks, Guitars, Brass, Winds: default `140–180 Hz` HPF.
  - Hi-Hats, Shakers, Percussion: default `300–500 Hz` HPF.
- **Smart Stereo Width:** Keep Kick, Snare body, and Bass dead center (`pan = 0`); gently spread harmonic instruments (`±0.15` to `±0.45`) and percussion/hats (`±0.20` to `±0.35`) to reduce 6-band spectral masking (`analyze.ts` clash score).

---

## 5. Musicality & Composition Upgrades (`src/music/`)

1. **Smooth Voice-Led Chord Voicings:**
   - Replace parallel root-position chord jumps (`[root, root+2, root+4]`) with nearest-inversion voice leading: for each next chord in a progression, test inversions within the instrument's comfortable register and pick the voicing that minimizes total semitone movement while holding shared common tones stationary.
2. **Groove Templates Beyond Straight Swing:**
   - Extend `src/music/groove.ts` with selectable per-project or per-track micro-groove templates (16-step timing & velocity accent maps):
     - `Straight` (0 ms)
     - `MPC 54% / 58% / 62%` (classic hip-hop/house swing)
     - `Laid-Back / Dilla Pocket` (snare `+8–12 ms` late, alternating hats slightly pushed/pulled)
     - `Triplet / Shuffle` (jazz/blues/phonk bounce)
3. **Ghost Notes & Accent Hierarchy:**
   - Separate musical hits into three dynamic tiers: **Downbeat/Accent (`0.85–1.0`)**, **Groove/Off-beat (`0.58–0.76`)**, and **Ghost (`0.22–0.38`)**—paired with velocity-to-filter darkening so ghost snares and quiet chords feel natural instead of merely quiet copies.

---

## 6. Phased Implementation Roadmap

### Phase 1 — Core Audio, Space & Mix Clarity (Immediate Global Lift)
- Fix dynamic channel double-ducking and make sidechain release tempo-synced with a smooth exponential curve.
- Upgrade shared delay bus to a BPM-synced stereo filtered ping-pong delay (in both live `AudioEngine` and offline `wavExporter`).
- Upgrade `createReverbImpulse()` to Pre-Delay + Early Reflections + Filtered Velvet Noise + `200 Hz` wet HPF.
- Add `25 Hz` DC/sub-sonic HPF and `< 120 Hz` bass-mono crossover on the master bus.
- Add monophonic voice stealing to `Titan808` and open-hat → closed-hat choke group to `drums.ts`.
- Apply sensible role-based default HPFs on non-bass channel strips.

### Phase 2 — Expressive Voices & High-Fidelity Sampling
- Update `ChannelInstrument` & `ChannelRack` to preserve per-pitch `velocity[]`, honor `glide`, `expression` (`articulation`, `bendSemitones`, `vibratoDepth`, `gain`), and support chord strumming.
- Map velocity to filter cutoff, FM modulation index, and attack sharpness across `MetallicHook`, `Titan808`, `AtmosPad`, `LocalSamplerVoice`, and `drums.ts`.
- Upgrade `AtmosPad` to per-chord filters and LFO-modulated stereo chorus.
- Upgrade `drums.ts` hi-hats to the 6-oscillator inharmonic metallic cluster + noise layer, and add subtle saturation to kick/snare.
- Upgrade `localSamples.ts` with harmonic-dependent partial decay, offline Karplus-Strong pluck synthesis for plucked strings, and zero-crossing crossfaded loop points.
- Expand `smplrLoader.ts` `notesToLoad` to 3–4 semitone spacing for melodic acoustic instruments.

### Phase 3 — Tracker Expressiveness & Musical Feel
- Extend step/note models & UI (Lane Editor / Piano Roll) with per-step **Micro-timing**, **Probability**, **Ratchet (`2x/3x/4x`)**, and **Chord Strum**.
- Add live **Groove Templates** and deterministic **Round-Robin Humanize** micro-variation (shared by live playback and offline WAV export).
- Add smooth **Voice-Led Chord Inversions** to the harmony/pad engine (`src/music/`).

### Phase 4 — AudioWorklet Pro DSP & Mastering Polish
- Implement an `AudioWorklet` **PolyBLEP** anti-aliased synth voice engine (with offline fallback parity).
- Implement an `AudioWorklet` **Lookahead True-Peak Limiter (`-1.0 dBTP`)** and live **Short-Term / Integrated LUFS** metering on the master output.

---

## 7. Parity & Verification Checklist (For Implementation Phases)

- **Live vs. Offline Parity:** Every bus upgrade (delay, reverb IR, bass-mono crossover, DC HPF, voice stealing, groove/humanize/ratchet/strum) must be shared between `AudioEngine` (`AudioContext`) and `wavExporter` (`OfflineAudioContext`) using pure seeded helpers so live playback and exported WAVs sound identical.
- **Deterministic Tests:** Keep pure DSP/music math (groove templates, voice leading, velvet-noise IR generator, Karplus-Strong buffer renderer, bass-mono/filter math, step ratchet/probability expansion) in pure functions covered by unit tests in `tests/`.
- **Regression Safety:** Verify all existing unit tests (`npm test`), TypeScript checks (`npm run typecheck`), template audits (`npm run templates:audit`), and browser E2E suites (`e2e-studio`, `e2e-followups`, `e2e-visual`) pass after each phase.
