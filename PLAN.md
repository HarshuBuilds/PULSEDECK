Global Tech Stack & Repo Architecture
Use this exact stack and directory structure across all versions so the coding agent never invents conflicting files:

Framework & Styling: Vite + React + TypeScript + Tailwind CSS v4 (@tailwindcss/vite plugin, @import "tailwindcss"; in src/index.css — no tailwind.config.js or PostCSS config) + lucide-react

Audio & Visuals: Native Web Audio API (AudioContext, OfflineAudioContext, AnalyserNode, WaveShaperNode) + HTML5 2D Canvas

Local Agent Server: Custom Vite Dev Server middleware (server/agentBridge.ts) running on http://localhost:4400 using HTTP REST + Server-Sent Events (SSE) for zero-dependency real-time browser streaming (plus an automatic static fallback for hosted hackathon deployment)

Plaintext
pulsedeck/
├── PLAN.md
├── vite.config.ts               # Port 4400 + mounts local Agent Bridge middleware
├── server/
│   └── agentBridge.ts           # GET /agent, POST /agent/action, GET /agent/stream (SSE)
└── src/
    ├── types/
    │   └── studio.ts            # SongProject, Track, Step, Section, SonicDNA, AgentAction
    ├── music/
    │   ├── scales.ts            # Phrygian, Minor, Dorian, Pentatonic frequency tables
    │   ├── groove.ts            # Euclidean rhythm generator + MPC swing math
    │   └── presets.ts           # 3 studio-grade starter tracks (Phonk, Lo-Fi, Synthwave)
    ├── audio/
    │   ├── AudioEngine.ts       # Lookahead 16th-note scheduler + Sidechain + Master Tape Bus
    │   ├── voices/
    │   │   ├── drums.ts         # Kick, multi-pulse Clap/Snare, velocity Hi-Hats
    │   │   ├── titan808.ts      # Click + pitch drop + portamento glide + tanh distortion
    │   │   ├── metallicHook.ts  # 1:1.4815 TR-808 cowbell & FM lead synth
    │   │   └── atmosPad.ts      # Detuned polyphonic chords + low-pass filter
    │   └── wavExporter.ts       # OfflineAudioContext .WAV encoder + Remotion beats.json
    ├── dna/
    │   └── sonicDna.ts          # Taste scoring, localStorage persistence, persona morphing
    ├── agent/
    │   ├── actionDispatcher.ts  # Executes AgentActions with Ghost Producer animation queue
    │   └── demoAgent.ts         # Built-in autonomous demo script for hosted mode / judges
    ├── components/
    │   ├── TopBar.tsx           # Brand, Agent status badge, Sonic DNA meter, Export button
    │   ├── VisualStage.tsx      # 60fps Canvas visualizer + floating plain-English agent pills
    │   ├── GhostCursor.tsx      # Animated glowing cursor that moves to knobs/pads on actions
    │   ├── TrackMixer.tsx       # 4-track visual pads (Mute, Solo, Keep DNA, Mutate)
    │   ├── MacroRack.tsx        # 4 rotary hardware knobs (auto-labeled per Sonic DNA persona)
    │   └── ArrangementBar.tsx   # Multi-section blocks (Intro → Drop → Break → Outro)
    └── App.tsx
Version 0.1 — Project Scaffold, Music Theory Core & Studio Shell
Objective: Initialize the project cleanly on port 4400, define the single source of truth for all TypeScript data models, and build the music theory utilities so neither humans nor agents can ever generate invalid or out-of-key beats.

Tasks for the Agent
Scaffold Vite (react-ts), install tailwindcss, @tailwindcss/vite, and lucide-react, and configure vite.config.ts to run on port: 4400 with strictPort: true.

Create src/types/studio.ts defining:

ScaleName: 'D_phrygian' | 'F_minor' | 'A_dorian' | 'C_minor_pentatonic'

PersonaId: 'phonk' | 'lofi' | 'synthwave'

TrackId: 'drums' | 'bass808' | 'hook' | 'pad'

StepEvent: { step: number; active: boolean; degree?: number; velocity: number; glide?: boolean; accent?: boolean }

SongSection: { id: string; name: string; bars: number; activeTracks: TrackId[]; filterTargetHz: number; driveTarget: number }

SongProject: { title: string; bpm: number; scale: ScaleName; swing: number; sidechain: number; drive: number; filterHz: number; tracks: Record<TrackId, StepEvent[]>; sections: SongSection[] }

SonicDNA: weighted scores for phonk, lofi, and synthwave (0 to 100), favorite BPM range, preferred scale, and locked pattern memory.

AgentAction: discriminated union for set_stage, sculpt_drums, lay_bassline, add_hook, add_pad, set_macros, arrange_timeline, transport, and narrate.

Create src/music/scales.ts mapping scale degrees (including negative octaves for sub-bass) to exact Hz frequencies.

Create src/music/groove.ts implementing a Bjorklund Euclidean rhythm generator (generateEuclidean(pulses, steps)) and an MPC swing offset calculator (getSwingOffsetSec(stepIndex, bpm, swingAmount)).

Create src/music/presets.ts containing 3 complete, genuinely musical 16-step multi-section starter tracks (Dark 134 BPM Phonk, 86 BPM Dusty Lo-Fi, 120 BPM Cyber Synthwave).

Render a clean dark placeholder hardware layout in src/App.tsx displaying the loaded preset metadata.

Completion Goal (v0.1 Definition of Done)
Running npm run dev opens PulseDeck at http://localhost:4400 with zero TypeScript or console errors.

Tailwind v4 styles render properly.

Switching between the 3 starter presets updates the displayed BPM, scale, and step arrays accurately, and unit-checking scales.ts confirms all scale degrees resolve to valid frequencies.

Version 0.2 — High-Punch Web Audio DSP Engine & Lookahead Sequencer
Objective: Build the zero-dependency procedural audio engine so the 3 starter tracks sound punchy, warm, and studio-mixed before designing the heavy visuals.

Tasks for the Agent
Build src/audio/voices/drums.ts:

Kick: Tight sine pitch drop (150Hz to 42Hz over 45ms) layered with a 12ms high-passed click transient.

Clap / Snare: 3 staggered micro-bursts of bandpass-filtered noise spaced 14ms apart over a 185Hz punch body.

Hi-Hat: High-pass filtered noise (8500Hz) with velocity-sensitive decay (30ms closed, 160ms open) and slight pitch randomization for realism.

Build src/audio/voices/titan808.ts:

Layer a 15ms 1.4kHz attack click + triangle/sine sub body with exponential pitch drop.

Implement true portamento pitch glide when step.glide is true.

Route through a custom asymmetric tanh WaveShaperNode (controlled by the drive macro) followed by an 850Hz low-pass filter to keep sub-bass aggressive yet clean.

Build src/audio/voices/metallicHook.ts:

Implement the classic dual-square metallic cowbell/pluck using the exact 1 : 1.4815 frequency ratio routed through a resonant bandpass filter (Q = 4.5) with a snappy decay envelope (plus a softer FM bell/EP mode for Lo-Fi and sawtooth lead mode for Synthwave).

Build src/audio/voices/atmosPad.ts:

3-voice chord synthesizer pulling triad/7th intervals directly from scales.ts, routed through a gentle low-pass filter and stereo delay/chorus feel.

Build src/audio/AudioEngine.ts:

Implement a rock-solid Web Audio Lookahead Scheduler (25ms timer scheduling notes 100ms ahead using audioCtx.currentTime) so timing never stutters even during heavy UI rendering.

Build the Automated Sidechain Ducking Bus: route bass808, hook, and pad through sidechainGain; every time a Kick triggers at time t, automate sidechainGain down to 1 - (sidechain * 0.85) in 4ms and recover smoothly over 160ms.

Build the Master Tape Bus: WaveShaperNode warm soft-clipper → BiquadFilterNode (master DJ sweep) → DynamicsCompressorNode (limiter) → AnalyserNode (for live visuals) → destination.

Support multi-section playback (automatically advancing through Intro → Drop → Break → Outro, muting inactive tracks and ramping filter/drive targets per section).

Completion Goal (v0.2 Definition of Done)
Clicking Play in the browser plays all 3 presets with zero audio crackling, zero timing drift, and clearly audible kick-driven sidechain pump.

Adjusting BPM, Swing, 808 Drive, Sidechain, and Master Filter changes the live sound smoothly without restarting playback.

The sequencer automatically transitions across song sections (Intro to Drop to Break) with audible filter sweeps and track mutes.

Version 0.3 — Tactile Visual Studio UI & 60fps Audio-Reactive Stage
Objective: Replace all developer test controls with the polished, non-codey hardware deck and 60fps beat-reactive center canvas so any non-technical user or judge immediately understands what is happening.

Tasks for the Agent
Build src/components/VisualStage.tsx:

Full-width HTML5 2D Canvas reading live FFT frequency data and bass energy from AudioEngine.getAnalyserData() at 60fps via requestAnimationFrame.

Render a crisp, hardware-grade beat visualizer (bass shockwave rings + spectrum bars + live active beat step indicator) that reacts violently to kicks and 808 glides.

Overlay a sleek, non-intrusive Live Action Banner Pill in the top-center of the canvas (e.g., "Grooving at 134 BPM • D Phrygian • Section: MAIN DROP").

Build src/components/TrackMixer.tsx:

4 side-by-side tactile instrument cards (01 KICK & PERC, 02 TITAN 808, 03 LEAD HOOK, 04 ATMOS PAD).

Each card shows a visual 16-step illuminated pad strip (users can click/drag to toggle hits, right-click or Shift-click to toggle 808 glide), Mute/Solo LED buttons, a 🎲 Mutate button (generates a fresh scale-locked musical variation for just that track), and a 🔥 Keep button (signals taste preference).

Build src/components/MacroRack.tsx:

4 custom SVG/Canvas Rotary Hardware Knobs with tick marks, indicator LEDs, and vertical click-and-drag interaction (plus double-click to reset).

Wire knobs directly to AudioEngine macros (808 Drive, Sidechain Pump, Groove Swing, DJ Filter) with smooth visual needle animation.

Build src/components/ArrangementBar.tsx:

Horizontal clickable timeline blocks (01 INTRO (4B) → 02 MAIN DROP (8B) → 03 BREAK (4B) → 04 OUTRO (4B)) with a live progress fill sweeping across the active block and one-click section jumping.

Build src/components/TopBar.tsx:

Studio logo, Play/Pause transport, BPM tap/scrub readout, Scale selector, and quick Preset loader.

Completion Goal (v0.3 Definition of Done)
Zero raw JSON or code appears anywhere on the screen.

Users can build, mutate, mute, and tweak a full beat entirely by clicking pads, dragging rotary knobs, and jumping between arrangement blocks.

The center canvas runs at a smooth 60fps and visibly pulses in sync with every kick and melody note.

Version 0.4 — Universal Local Agent Bridge & Visual Ghost Producer
Objective: Enable any AI agent in any harness (OpenCode CLI, Claude Code, Cursor, Python, curl) to connect to http://localhost:4400/agent, discover the studio, and build beats step-by-step while the user watches the Ghost Producer operate the UI live.

Tasks for the Agent
Build server/agentBridge.ts and mount it as a Vite plugin inside vite.config.ts:

GET /agent: Returns a clean, agent-friendly JSON handbook containing:

Current SongProject summary (BPM, scale, active sections)

User's current SonicDNA profile (with plain-English guidance on what genre/vibe the user loves)

Exact schema and examples for POST /agent/action commands

A short quickStartPrompt so any LLM immediately knows how to compose a multi-step beat.

GET /agent/stream: Opens a Server-Sent Events (SSE) channel pushing incoming agent actions to the browser in real time (text/event-stream).

POST /agent/action: Validates an incoming single AgentAction (or batch of actions), updates server-side state, broadcasts it over SSE to the browser, and returns { ok: true, applied: action.type }.

POST /agent/dna: Allows the browser to sync updated SonicDNA back to the local bridge so newly connected agents always read the latest user taste.

Enable permissive local CORS headers so external local scripts never hit browser blocks.

Build src/agent/actionDispatcher.ts and src/components/GhostCursor.tsx:

Maintain an animated visual queue so when an agent sends 5 rapid actions, the browser spaces them out smoothly (~900ms apart) so the user can actually watch the beat come together.

Animate a glowing Ghost Producer Cursor (data-agent-target="knob-drive", data-agent-target="track-bass808", etc.) gliding to the exact pad, knob, or section block being edited.

Display plain-English toast pills on the visual stage ("🤖 Agent connected • Locking D Phrygian at 134 BPM", "🔊 Sculpting gliding 808 bassline", "🎬 Arranging 16-bar drop timeline").

Smoothly animate rotary knobs turning to their target values instead of snapping instantly.

Build src/agent/demoAgent.ts and add a ⚡ Run Demo Agent button + 🔌 Connect Agent modal in TopBar.tsx:

Clicking ⚡ Run Demo Agent runs a choreographed 6-step autonomous producer session directly inside the browser (using the exact same actionDispatcher + GhostCursor), ensuring the hosted hackathon version works identically even without a local terminal.

Clicking 🔌 Connect Agent opens a clean 1-click copy card showing the exact prompt to paste into any agent harness ("Connect to PulseDeck at http://localhost:4400/agent and build a beat matching my Sonic DNA").

Completion Goal (v0.4 Definition of Done)
Running curl http://localhost:4400/agent in a terminal returns the live studio state, Sonic DNA, and action spec.

Sending a POST http://localhost:4400/agent/action request from a terminal (or real AI agent harness) visibly moves the Ghost Cursor on the open webpage, pops up a plain-English status pill, updates the pads/knobs, and changes the live playing music within 1 second.

Clicking ⚡ Run Demo Agent in the browser builds a complete beat step-by-step visually with zero backend dependency.

Version 0.5 — Adaptive "Sonic DNA" Engine (Auto-Morphing Studio Personas)
Objective: Make PulseDeck genuinely adapt to the user over time—morphing its physical hardware skin, visualizer style, macro knob labels, audio engine character, and agent defaults to match the music they love.

Tasks for the Agent
Build src/dna/sonicDna.ts:

Track and persist (localStorage + POST /agent/dna) behavioral signals:

BPM Gravity: Moving average of tempos played for more than 10 seconds.

Macro Bias: Tracks whether the user favors heavy Drive/Sidechain (Phonk/Bass), high Swing/Warm Filter (Lo-Fi), or wide Pads/Medium Tempo (Synthwave).

Explicit Training (🔥 Keep button): Clicking 🔥 Keep on any track boosts the active style's DNA score (+12 points), flashes a subtle DNA pulse animation, and saves that pattern as a reference motif for the agent.

Calculate dominant persona (phonk, lofi, or synthwave) plus percentage confidence (e.g., 🔥 Phonk / Bass DNA • 84%).

Implement 3 full Dynamic Hardware Skins via CSS custom properties (data-persona="phonk" | "lofi" | "synthwave" on the root container) with smooth 500ms transitions:

phonk (Redline Carbon Deck): Matte obsidian #0C0D10, international orange #FF4500 & crimson LEDs, aggressive radial bass shockwave visualizer, macro labels tuned to 808 DRIVE / PUMP / GRIT / CUT.

lofi (Warm Sampler Deck): Brushed cream #EDE8DF & anodized aluminum #2A2825, amber #E89B2D VU needles, circular vinyl/tape oscilloscope visualizer, macro labels tuned to TAPE WARMTH / DUCK / MPC SWING / LOW-PASS (plus subtle vinyl crackle layer enabled in AudioEngine).

synthwave (Cyber-Analog Deck): Deep midnight #090B1A, cyan #00E5FF & magenta phosphor CRT perspective grid visualizer, macro labels tuned to ANALOG DRIVE / PULSE / GROOVE / RESONANCE.

Add a DNA Status Pill in TopBar.tsx that shows live adaptation (and lets users/judges preview or reset their Sonic DNA in one click so hackathon judges can test all 3 studio transformations immediately).

Feed the live SonicDNA summary directly into GET /agent so any connecting AI agent automatically adopts the user's preferred BPM, scale, and vibe without being told.

Completion Goal (v0.5 Definition of Done)
Clicking 🔥 Keep on Phonk tracks or cranking BPM above 128 + Drive above 65% shifts the Sonic DNA meter toward Phonk and smoothly morphs the entire studio into the Redline Carbon skin and shockwave visualizer.

Lowering BPM to 85 and dialing in Swing morphs the studio into the Warm Sampler skin with circular tape visuals and audible vinyl warmth.

Hitting GET http://localhost:4400/agent reflects the updated Sonic DNA profile immediately.

Version 1.0 — Master .WAV Export, Remotion beats.json Sync & Hackathon Polish
Objective: Deliver real creator utility (exporting mastered instrumentals + video-sync data), lock down zero-friction availability, and polish every micro-interaction for hackathon judging.

Tasks for the Agent
Build src/audio/wavExporter.ts:

Instantiate an OfflineAudioContext matching the exact full length of song.sections (in seconds at 44100Hz stereo).

Reuse the exact same voice synthesizers, sidechain ducking bus, and section filter/drive automation from AudioEngine.ts to render the entire multi-section song faster than realtime.

Encode the resulting AudioBuffer into a standard 16-bit PCM .WAV Blob and trigger download ({title}.wav).

Simultaneously generate and export {title}_beats.json containing:

bpm, fps: 60, durationSec

kicks: exact { timeSec, frame60, velocity }[]

snares: exact { timeSec, frame60 }[]

drops: exact { section, timeSec, frame60 }[] (ready for Remotion camera cuts and text pops).

Add URL State Sharing:

Add a Share Link button that compresses the current SongProject into a URL hash (#s=...) so opening the link loads that exact beat and Sonic DNA persona instantly.

Add Subtle Tactile UI Micro-Audio:

Synthesize ultra-short 8ms mechanical switch clicks when toggling pads, clicking Mute/Solo, or switching sections (with a clean mute toggle).

Hosted Mode & Hackathon Bulletproofing:

Gracefully detect when running as a static hosted site (e.g., Vercel/Netlify for the Freebuff hackathon link) vs. localhost:4400: hide connection errors if /agent/stream is unavailable on static hosting, and highlight ⚡ Run Demo Agent + 🔌 Run Locally for Terminal Agents cleanly.

Add keyboard shortcuts (Space to Play/Pause, 1–4 to mute tracks, M to mutate).

Verify npm run build succeeds with zero TypeScript warnings and zero runtime console errors in an incognito browser window.

Completion Goal (v1.0 Definition of Done)
Clicking Export Master (.WAV + Remotion Sync) renders the full multi-section track in less than 3 seconds and downloads both a crisp, distortion-free .WAV file and a valid beats.json timestamp file.

Opening a shared URL in an incognito tab loads the exact beat immediately with zero login walls.

npm run build passes cleanly, the hosted static preview works flawlessly via the built-in Demo Agent, and running npm run dev locally lets any external AI agent connect and produce beats live on screen.

---

# Version 1.1 — Universal Song Architecture

**Release name:** Foundation · **Status:** Implemented and verified · **Schema:** 2

1.0 remains the shipped live deck. 1.1 adds a canonical schema-2 song document
behind it, with a lossless migration in both directions. No sampler, no
Instrument Vault, no editor redesign and no later milestone was started.

## Implementation checklist

- [x] **1.1.1 Audit the 1.0 application** — schema, audio engine, patterns,
      export, save/load and Agent Bridge inspected; representative raw 1.0
      fixtures committed in `tests/fixtures/v1-projects.ts`.
- [x] **1.1.2 Dynamic track model** — `TrackChannel[]` with stable id, name,
      instrument id, category, role, volume, pan, reverb send, sidechain amount,
      mute, solo, events, step projection, instrument settings and order. Ten
      simultaneous tracks supported; guard at 64 (no architectural cap of four).
- [x] **1.1.3 Polyphonic NoteEvents** — `NoteEvent` carries `pitch[]`,
      `velocity[]`, tempo-independent ticks (960/quarter), variable
      `durationTicks`, glide and expression. Chords are one event; sustained
      notes hold beyond a step.
- [x] **1.1.4 Musical configuration** — tempo, meter (4/4, 3/4, 6/8 plus an
      extensible numerator/denominator form), key, scale, swing, arrangement
      sections and acoustic space live on the project.
- [x] **1.1.5 Migration** — explicit `schemaVersion`, automatic 1.0 → 2 upgrade,
      lossless projection back to 1.0, wrapper support (saved projects,
      sessions, export documents), idempotent re-migration and safe fallback.
- [x] **1.1.6 Completion criteria** — verified by the suite below and by the
      bridge smoke tests.

## Architecture

```
schema 2 (canonical)                         1.0 deck (projection)
UniversalProject                              SongProject
  musical { bpm, timeSignature, key, scale }    bpm, scale, swing
  master  { drive, sidechain, filterHz }         drive, sidechain, filterHz
  tracks: TrackChannel[]                        tracks: Record<TrackId, StepEvent[16]>
    ├ notes: NoteEvent[]  (polyphonic, ticks)     └ legacy lanes read channel.steps
    ├ steps: StepEvent[]  (exact 1.0 grid)
    ├ volume/pan/reverbSend/sidechainAmount
    └ instrumentSettings { backend, voice, params }
  sections: UniversalSection[] { activeTrackIds }
  acoustics: AcousticSpace
  metadata { createdAt, updatedAt, persona, migratedFrom, source }
```

New files:

- `src/types/universal.ts` — schema, ticks, meters, note/channel/section types,
  acoustic spaces, chord and audibility helpers.
- `src/state/migrations.ts` — 1.0 ↔ 2 conversion, sanitising, detection,
  `projectToLegacy`, `channelMixFromUniversal`.
- `src/state/universalProject.ts` — add/remove/update/duplicate/reorder tracks,
  `syncUniversalFromLegacy`.
- `src/audio/channelRack.ts` — dynamic-channel voices, per-channel gain/pan,
  reverb send, sidechain amount, polyphonic scheduling.
- `tests/` + `tsconfig.test.json` + `scripts/run-tests.mjs` — zero-dependency
  suite (`npm test`).

Changed: `AudioEngine` (dynamic channel rack + reverb bus), `wavExporter`
(dynamic channels rendered offline), `actionDispatcher`/`studio.ts` (add/remove
track actions), `App.tsx` (canonical document behind the legacy deck, migration
at every entry point), `projectLibrary` (schema-aware saves), `agentBridge`
(schema-2 handbook, add/remove track, universal sync).

## Migration contract

- A 1.0 lane becomes a channel with `legacyTrackId`, the verbatim 16-slot step
  pattern, its loop length in ticks, and a generated polyphonic note view.
- Sections, active lanes, tempo, key, swing, drive, sidechain, filter, track
  lengths, variation seed and persona all survive; `schemaVersion` is added.
- `projectToLegacy()` reproduces the 1.0 document exactly, which is what keeps
  Phonk, Lo-Fi, Synthwave and Trap playback, editing, export and sharing intact.
- Unknown, future-version or corrupt documents never throw: they open a valid
  project with a warning.

## Verification (executed)

- `npx tsc -b --pretty false` — passes, zero errors.
- `npm test` — **27/27** checks, covering lossless migration for two independent
  1.0 fixtures and all four shipped starter decks, idempotence, wrappers,
  garbage input, add/remove of 10+ dynamic tracks, polyphonic chords, sustained
  durations, meter maths, key derivation, mixer sync, audibility and stable ids.
- `npm run build` — passes (Vite production build).
- `npm run dev` + Agent Bridge smoke test: handbook reports `schemaVersion: 2`,
  4/4, key D, 4 channels; `add_track` produced a 5th strings channel with a
  3-note chord and 1920-tick note; `remove_track` returned to 4; a raw 1.0
  project posted to `/agent/dna` synced as schema 2 with key F.

## Deliberately not in 1.1

- `smplr`, sampled instruments, lazy loading, hybrid routing/offline sample
  rendering — version 1.2.
- Instrument Vault, catalog UI, audition, dynamic rack UI — version 1.3.
- MelodyStrip/piano roll and meter-aware editors/sequencing — version 1.4.
  Meters are fully modelled in project data now; the live 1.0 deck still
  sequences its fixed 16-step 4/4 grid.
- Dynamic channels persist through autosave, saved projects and project export
  JSON, and are carried by the Agent Bridge; legacy share links (`#s=`) still
  encode only the four 1.0 lanes. (2.0 supersedes this: links carry the full
  schema-2 document when it fits the URL budget.)

---

## 1.2 – 2.0 delivery log

### 1.2 — Hybrid Audio Engine (shipped)
- `smplr@1.2.0` is installed behind the internal `SmplrLoader` adapter; no UI or
  type outside `src/audio/smplrLoader.ts` imports the third-party API.
- `InstrumentCatalog` defines **56 validated instruments** across drums, bass,
  keys, melody, strings, brass, choir, pads, guitars, world and electronic.
  A PulseDeck instrument id is canonical; soundfont names never leak into
  projects.
- Every sampled instrument has a deterministic, locally generated PCM pack
  (`localSamples.ts`) so it is playable instantly and offline even when the
  soundfont CDN is unreachable. Soundfonts are cached in CacheStorage and
  upgrade the same voice once ready; failures expose status/retry instead of
  silence.
- `ChannelInstrument` (HybridVoiceManager) routes each channel to smplr, the
  local pack, or the procedural 1.0 DSP voices. `ChannelRack` and both live and
  offline playback use it, and WAV export preloads sampled voices (bounded, with
  local fallback) so a project sounds the same bounced and live.

### 1.3 — Instrument Vault (shipped)
- Full vault overlay: search, 8 genre filters, family filter, favourites,
  recents, audition through the live master chain, add-track and swap-voice
  modes, per-instrument sample status badges.
- `InstrumentRack` shows every dynamic channel with volume, mute, solo,
  audition, swap, remove and note editing; the vault writes through the schema-2
  document, so changes survive autosave, library saves and export JSON.
- Favourites/recents are device-local; learned instrument usage feeds the
  transparent v1.6 preference memory.

### 1.4 — Universal Notation (shipped)
- `MelodyStrip` compact editor and a full `PianoRoll` modal: scale-locked rows,
  click-to-draw, chords, note selection, length, velocity, delete, quantise and
  keyboard delete. Pure operations live in `music/noteEditing.ts`.
- The engine is meter-aware: `setTimeSignature` changes the scheduler, playhead,
  arrangement maths and export bar length (16/12/12 steps for 4/4 · 3/4 · 6/8).
  Existing 16-slot patterns keep their data and simply play the first 12 steps
  in a shorter meter.

### 1.5 — Orchestration, theory and acoustics (shipped)
- `music/theory.ts`: 9 modes, scale degrees/octaves, chord qualities, inversions,
  diatonic triads and progressions — all pure and tested.
- Seven curated ensembles (romantic orchestra, opera house, jazz quartet,
  acoustic ballad, phonk rig, rock band, world ensemble) with real notes, meter,
  tempo, swing, space and four-section arrangements. Add is non-destructive;
  Replace clears only dynamic tracks and mutes the legacy lanes by clearing their
  patterns (recoverable through undo and the universal document).
- Acoustic spaces now rebuild the real convolution return per space; meter,
  space and ensemble are one control surface.

### 1.6 — Six personas (shipped)
- Six complete characters: Redline Phonk, Warm Sampler, Cyber-Analog, Blue Note,
  Jazz Club DNA; Maestro, orchestral; Global Voyager, world. Each has its own
  palette/CSS skin, visualizer, macro labels/hints, default scale and learned
  affinity. Scores persist through the old 3-persona parser and the bridge.
- A separate adaptive preference memory records instrument usage, loaded genres
  and macro use, shown transparently in the DNA workspace.

### 1.7 — Universal Agent Bridge (shipped)
- New validated actions: `add_instrument`, `swap_instrument`, `load_ensemble`,
  `set_meter`, `set_acoustics` alongside the 1.1 track actions. Both the bridge's
  authoritative state and the open browser handle them.
- `GET /agent/instruments` and `GET /agent/ensembles` expose the catalog and
  ensembles so an external agent never invents an id. The handbook is version
  2.0.0 with examples and guardrails.
- Three built-in demo modes (phonk drop, romantic score, jazz club), selected
  from Sonic DNA when no external agent is connected.

### 1.8 — Mixer and export expansion (shipped)
- Mixer now carries every dynamic channel strip: fader, pan, reverb send, mute,
  solo, remove, alongside the four legacy lanes and master strip. Live mix uses
  a no-rebuild path so faders never cut a sustaining sample.
- WAV export follows the active meter, preloads samples, and includes all dynamic
  channels, chords, durations and acoustic space. beats.json uses the same grid.

### 1.9 — Release candidate checks (executed)
- `npx tsc -b --pretty false` — pass, zero errors.
- `npm test` — **39/39** checks across two suites: 1.0 ↔ schema-2 migration,
  dynamic tracks, chords/durations, catalog/pack determinism, notation,
  ensembles, preferences and six-persona persistence.
- `npm run build` — pass (Vite production build; 619.73 kB JS / 183.79 kB gzip,
  existing >500 kB advisory only).
- **Headless UI suite** (`tests/ui.test.ts`, part of `npm test`) mounts the real
  `App` in jsdom **18 times** (six personas × 4/4, 3/4, 6/8), visits every
  workspace for each mount, opens the vault and piano roll, installs an ensemble,
  moves a dynamic mixer fader, opens/closes export and switches/releases a
  persona skin. The piano roll is checked at 16/12/12 steps for the three
  meters. Any React/DOM `console.error` fails the suite.
- Dev server + bridge smoke test after the release build: handbook reports
  version 2.0.0/schema 2; `/agent/instruments` returns 56 rows; `/agent/ensembles`
  returns 7; `load_ensemble` applies and reports the new track count.

### 2.0 — Universal Studio (released)
- Every roadmap capability ships together: curated instruments, hybrid audio,
  vault, notation, theory/ensembles/acoustics, six personas, universal bridge and
  expanded mixer/export.
- 1.0/1.1 compatibility is unchanged: migration is lossless, the four-lane deck
  still projects exactly, old share links and saved projects open.
- **Full-document share links (2.0 repair)** — `#s=` now carries the canonical
  schema-2 document (dynamic tracks, polyphonic tick notes, meter, arrangement,
  acoustics and persona) and restores it losslessly. The budget is 32,000 URL
  characters; larger songs fall back to the four-lane 1.0 link with an explicit
  warning instead of dropping data silently. Existing 1.0 links still load.
- **Real offline export proof** — the `OfflineAudioContext` path is executed
  headlessly against the pure-JS `web-audio-engine`: the produced WAV is
  parsed (RIFF/WAVE, stereo, 44.1 kHz, 16-bit), checked non-silent (RMS/peak),
  measured against the tempo/meter duration, and its kicks/snares/drops are
  checked against the 60 fps `beats.json` grid at 4/4 and 3/4.
- **Migration fidelity repairs** — reload no longer inflates a dynamic
  channel's empty 1.0 step projection to 16 slots, and all six personas
  (including jazz, orchestral and world) survive schema-2 reloads instead of
  collapsing to phonk.
- Honest limitation: this environment has no browser audio output. The bounce
  now genuinely renders and is byte-inspected, but it was not judged by ear.
  The real App is mounted headlessly in jsdom across six personas and three
  meters; pixel layout, real pointer gestures and listening remain unverified.

## Version-by-version verification (2.0)

`npm run verify` walks the roadmap in release order and stops at the first
broken gate:

1. **V1.0 → V2.0 typecheck** — `tsc -b`, every milestone's types together.
2. **V1.0 → V2.0 suites** — `npm test`: `tests/versions.test.ts` (33 milestone
   checks, tagged `[V1.0]`…`[V2.0]`), `tests/shareApp.test.ts` (3 jsdom App
   mounts plus a console-error check, 4 checks tagged `[V2.0]`: lossless
   full-link boot, oversized Share click, legacy-link boot, and no console
   errors), `universal` (27), `universal2` (12) and the headless
   jsdom UI suite (18 App mounts). The harness prints a `VERSION <x> PASS|FAIL
   n/n` line per milestone; the verifier sums every suite that tags a version.
3. **V1.0 → V2.0 production build** — the Vite bundle.
4. **V0.4 → V2.0 live bridge** — an isolated dev server on port 4401 (the app
   open on 4400 is never touched), 20 checks: handbook 2.0.0/schema 2, DNA,
   action schema, 56 instruments, 7 ensembles, `set_meter` 3/4 and 6/8 (12-step
   grid), `set_acoustics`, `add_instrument`, `swap_instrument`,
   `load_ensemble`, then every pre-existing channel, the meter and the space
   are confirmed restored and only the verifier's own channels are removed.

`npm run verify` ends with an explicit per-version table (`1.0` … `1.8`, `2.0`),
combining that version's milestone checks with the live bridge checks mapped to
it. A missing or red version fails the command.

`tests/versions.test.ts` re-checks earlier milestones at each stage rather than
trusting the feature suites: 1.0 decks, scales, Euclidean/swing maths, share
links, export naming/gating, and the demo agent; lossless 1.0 ↔ 2 migration and
ten extra tracks; 56 instruments with local packs and sampled routing; vault
favourites/recents and rack swap/remove; meter-defaulted new tracks and note
grid edits; nine theory modes, seven ensembles and six acoustic spaces; six
personas with DNA learning and preference memory; three demo modes with valid
actions; dynamic mix/mute/export and meter-aware arrangement maths; and a full
2.0 round trip for every shipped deck (ensemble + instrument + mix + reload +
share) with byte-identical 1.0 projection. The 1.0 group also renders two real
bounces: a 4/4 master and a 3/4 master, checking WAV structure, non-silence,
duration and the 60 fps beat grid; the 2.0 group proves a dynamic 3/4 song with
a hall space round-trips through a share URL losslessly, and that an oversized
song falls back to a working 1.0 link with a warning. The App-level share
suite drives the real Share button: an oversized song (full URL measured at
179,747 chars) writes a 964-char fallback, surfaces the budget warning, and
still decodes to intact four-lane content; a normal full-document link is
measured at 17,279 chars (budget 32,000) and boots a 3/4 jazz/hall song with
dynamic polyphonic tracks losslessly, while a legacy 1.0 link still boots
unchanged.

**Result:** 37/37 milestone checks (2.0 is 8/8), 39/39 feature checks, the UI
suite, the production build and all 20 live bridge checks pass, and the
verifier prints a green line for every version 1.0–1.8 and 2.0. What still
cannot be verified here: listening by ear, pixel layout and real pointer
gestures.

---

# Version 2.1 — Agent Toolchain (shipped)

**Release name:** Agent Toolchain · **Status:** Implemented and verified

2.0 made PulseDeck a complete studio. 2.1 makes it a tool: an agent composes from
a brief, renders a real file, and never needs a browser. The studio is unchanged.

## Implementation checklist

- [x] **2.1.1 Shared action pipeline** — `src/agent/actions.ts` (validation,
      schema, clamping) and `src/agent/session.ts` (state machine, batch apply,
      DNA/project sync, read models). `server/agentBridge.ts` is now only HTTP,
      SSE and the handbook; the CLI and MCP server call the same functions.
- [x] **2.1.2 Headless renderer** — `server/render.ts` + `OfflineAudioContext`
      from `web-audio-engine` (now a runtime dependency), `headless` and `seed`
      options on `renderSongExport`, seeded crackle/reverb, local-pack-only
      sample path, WAV analysis (header, peak, RMS, duration) and sha256.
- [x] **2.1.3 Song library** — `server/songFiles.ts` envelope
      `{ kind: "pulsedeck/song", version: 2, savedAt, title, persona, brief,
      seed, project }`, atomic writes, 1.0/schema-2/wrapper loading and listing.
- [x] **2.1.4 Composer** — `src/music/composer.ts`: `SongBrief` →
      `UniversalProject`. Seven curated ensembles with aliases, scale/key
      resolution, transposition + snap, section rescaling and a structure plan,
      mood presets, extra catalog instruments, generated lead lines, range
      clamping and explicit warnings. Deterministic identity from the seed.
- [x] **2.1.5 CLI** — `cli/main.ts`, `npm run deck`, `scripts/deck.mjs` with a
      first-use build; compose/render/inspect/edit/list/styles/instruments and
      `--json`.
- [x] **2.1.6 MCP server** — `server/mcp.ts`, newline-delimited JSON-RPC over
      stdio, `initialize` / `tools/list` / `tools/call` / `ping`, eight tools,
      tool errors returned as `isError` content.
- [x] **2.1.7 Self-hosting** — `server/standalone.ts`, `npm run serve` builds
      the UI and toolchain, serves `dist/`, mounts the bridge, adds
      `/api/compose`, `/api/inspect`, `/api/songs`, `/api/song` and
      `POST /agent/render`. Localhost default, `PULSEDECK_TOKEN`, Dockerfile and
      compose.yaml.
- [x] **2.1.8 Agent skill and docs** — `skills/pulsedeck/SKILL.md`,
      `.mcp.json.example`, README usage/API/self-hosting sections.

## Design decisions

- **Node renders, the browser monitors.** The browser keeps the live instrument
  and the exact soundfont layer; the tool path renders the same DSP chain
  headlessly with local packs so no network can gate a bounce.
- **One pipeline, no parallel truth.** A CLI call and an HTTP action normalize
  through `normalizeAction` and apply through `applyAction`.
- **Structured intent, not raw notes.** The composer owns music theory; the
  agent chooses style, mood, key, tempo, bars, structure and instruments.
- **No new runtime deps beyond moving `web-audio-engine` to dependencies.** MCP
  framing is implemented directly, in keeping with the project's zero-dependency
  web surface.

## Verification (executed)

- `npx tsc -b --pretty false` — pass.
- `npm test` — all suites plus **8/8** `[V2.1]` checks.
- `node scripts/verify-tool.mjs` — **40/40** end-to-end checks: CLI compose is
  deterministic, edit applies, render produces a stereo 44.1 kHz 16-bit WAV
  (peak 0.95, non-silent) with a populated 60 fps beat map, a second render is
  byte-identical, MCP negotiates and exposes 8 tools, and the self-hosted server
  serves composition, rendering and the library.
- `npm run verify` — every version 1.0–2.0 still green, with an added 2.1 line.

## Sample output

`artifacts/band/live-room.json` (song), `.wav` (45.7 s, 8.1 MB) and
`_beats.json` (72 kicks, 48 snares, 4 drops) are a real composed rock band:
distortion guitar, pick bass, rock organ, rock kit and a generated lead guitar,
24 bars at 126 BPM in F minor with Verse/Chorus/Solo/Outro.

## Deliberately not in 2.1

- No cloud deployment, accounts, database or multi-user auth.
- No browser-driven render path from the CLI (the open studio is still the
  reference monitor; headless output is the tool).
- No AI model inside the composer: it is a deterministic template + theory
  arranger, and says so.

---

# Version 3.0–3.1 — Roadmap phases 1–2 (exit criteria met)

Phases 1 and 2 of [`docs/ROADMAP_V3.md`](docs/ROADMAP_V3.md) now meet every exit
criterion the roadmap writes down. The finer scope items that are still open are
listed at the end; phases 3–5 remain planned.

## Shipped

- **`src/audio/sectionCasting.ts`** — one resolved-cast contract
  (`sectionActivity`, `laneActivity`, `audibleDynamicIds`). Mute always outranks
  a cast; an empty cast is silent.
- **`renderUniversalExport(project, options)`** — `src/audio/wavExporter.ts`
  derives meter, persona, channels, casts and transition FX from the schema-2
  document. App export and `server/render.ts` use it; `renderSongExport` stays as
  the 1.0 compatibility overload. Closes deferred bug #2.
- **`AudioEngine.setDynamicSectionCasts`** — the live rack and the exporter read
  the same cast shape.
- **`App.tsx` → `useStudioDeck.ts`** — 2,217 lines of deck state, effects and
  handlers moved out verbatim; `src/App.tsx` is a 563-line shell that
destructures the hook and renders the workspace. Hook order and behaviour are
  unchanged.
- **Universal undo/redo** — history entries carry the 1.0 `SongProject` *and* the
  `UniversalProject`, so notes, macros, channels, dynamic mixes and arrangement
  round-trip through undo/redo, including agent/mixer/ensemble track mutations.
- **`src/audio/legacyLanes.ts`** — the four shipped lanes' procedural DSP now
  lives in a `LegacyLaneUnit` held by `ChannelRack`; the rack dispatches each
  16th (`triggerLegacy`) and the engine resolves swing, cast and transition
  fills. Byte-identical export parity still holds.
- **Studio composition** — `PromptComposerBar` + `music/promptComposer.ts`
  (brief → `composeSong`, deterministic, undoable) and `SongAuditBadge` +
  `analyzeProject()` / `LIVE_AUDIT_GATES` in `music/analysis/analyze.ts`
  (melody coverage, energy contrast, spectral clash, range, silent bars).
- **`GENRE_ENSEMBLES` 7 → 13** — `lofi_den`, `trap_night`, `metal_stack`,
  `pop_stage`, `house_club`, `blues_hall`, with aliases, personas and count
  assertions updated.
- **Theory libraries in the default body** — `composeSong` refines unless
  `evolve: false`; `compileSongScript` always refines, so `PROGRESSIONS`,
  `GROOVES`, `phrasePlan`, `energyArc` and `humanizeFor` drive every brief,
  script and template. Seeded determinism is preserved; templates regenerated.

## Verification (executed)

- `npm run typecheck` — pass.
- `npm test` — pass, including `tests/roadmapV3.test.ts`:
  `[V3.0]` 4/4 (App under 600 lines, casting contract, byte-identical
  document/explicit-cast WAV, rack-owned legacy lanes) and `[V3.1]` 5/5 (brief
  parsing, deterministic prompt compose, live audit, thirteen real ensembles,
  default-body theory pass).
- `npm run verify` — **25/25** checks, every version 1.0–2.7 plus 3.0 (3/3) and
  3.1 (5/5) green, live bridge included.
- `npm run templates:audit` — 13/13 templates pass every gate.
- `npm run build:tool` — passes.
- `npm test` ends with `scripts/e2e-studio.mjs`: real Chromium (Playwright) against
  a Vite-served studio — mount → add dynamic instrument → undo → redo, all six
  checks green.
- Dev server on `:3001` serves `/` (preview host returns 200).

---

# Version 3.2 — Roadmap phase 3 (exit criteria met)

Phase 3 of [`docs/ROADMAP_V3.md`](docs/ROADMAP_V3.md) (L74–L92) is implemented and
verified. Both of its exit criteria are quoted below with their backing.

## Shipped

- **One mix strip for live and offline** — `src/audio/channelStrip.ts` builds
  the HPF → 3-band EQ → LPF → drive/saturator → delay-send graph in any
  `BaseAudioContext`; `ChannelRack` routes every dynamic voice through it and
  `renderSongExport` builds the identical graph. Bypass cutoffs are clamped under
  Nyquist, fixing silent low-sample-rate exports.
- **Drawable automation** — `src/audio/automation.ts` resolves bar envelopes for
  the master filter, the master drive and per-channel volume swells. The lanes
  live on `UniversalProject.automation` (sanitised on load, preserved by deck
  syncs, restored by undo/redo), are drawn in `ArrangementTimeline`, applied by
  `AudioEngine` on the audio clock and scheduled per bar by the exporter. Master
  drive stays at unity unless drawn, so existing bounces are byte-identical.
- **Piano-roll ergonomics** — editable grids (`1/4`…`1/32`, `1/8T`, `1/16T`),
  marquee multi-select, copy/paste, transpose ±semitone/±octave, velocity-ramp
  drag and one-click chord-progression stamping, all as pure operations in
  `src/music/noteEditing.ts` and wired into `PianoRoll`.
- **Live input** — `src/audio/liveInput.ts` provides QWERTY and Web MIDI input,
  honest MIDI status, MIDI message decoding and step recording into the active
  `TrackChannel`; the piano roll's Record button drives both.
- **Stem bundle** — `src/audio/zipExport.ts` (stored ZIP, CRC-32, central
  directory) and `renderStemBundle`: per-channel dry stems through their own
  strips, one per shipped lane, plus `master.wav`, `beats.json`, a Format-1 `.mid`
  and a manifest of bpm, meter, bars, bit depth, lead-in and frame counts.
- **Hi-res and loudness** — 24-bit PCM in `encodeWav` and a K-weighted integrated
  loudness meter/normaliser (`src/audio/loudness.ts`) for −14 LUFS masters.
- **SoundFont cache** — `src/audio/soundfontCache.ts` keeps raw soundfont bytes in
  IndexedDB ahead of smplr's CacheStorage; the mixer exposes each dynamic
  channel's `SMPLR`/`LOCAL`/`DSP` backend, its strip summary and a Retry control.

## Verification (executed)

- `npm run typecheck` — pass.
- `npm test` — pass, including `tests/roadmapV32.test.ts` `[V3.2]` 8/8,
  `tests/roadmapV33.test.ts` `[V3.3]` 6/6 and the real-browser Chromium checks
  (add → undo → redo, the v3.2 controls, and for v3.3: the directed 3D stage, a
  fixture `.vrm` uploaded through `+ VRM` that survives a reload from IndexedDB
  and is removed for good, two recordings — one with the master audio — and a
  played run whose saved best survives a reload).
- `npm run verify` — **exit 0, 28/28** in this sandbox, with the browser steps
  actually executing. A bare image has no glib/nss/X11 stack and no `sudo`, so
  `npm run browser:libs` builds a user-local sysroot (`scripts/browser-libs.mjs`,
  private apt state, `--download-only`, extracted outside the workspace) and
  both suites point `LD_LIBRARY_PATH` at it.
- `tests/e2e/stage-and-studio.mjs` — every visual-regulation assertion passed in
  real headless Chromium: paint order and canvas ink, edge-clamped menus,
  8-step lane parity, live meter dB plus stop clear, 2D ↔ 3D, VRM
  IDLE ↔ DANCE, performance-mode sizing, 360/375/1440 px overflow, the Bridge
  security panel without overflow, and a UI save that reloads from IndexedDB
  after the localStorage mirror was cleared. No console errors.
- `scripts/e2e-studio.mjs` — 33/33 again (3D stage, `.vrm` upload, WebM
  recordings, saved play-along best).
- Reproduced from a clean clone of the pushed branch with a from-scratch sysroot
  (`PULSEDECK_BROWSER_LIBS=./.tmp/browser-libs npm run browser:libs`): verify
  exit 0, both suites loading pages. Negative controls in that clone (paint
  order swapped; `data-live` removed) failed exactly the paint-order and
  lane-parity checks, so the assertions are live; both were reverted.
- v3.4 — `tests/roadmapV34.test.ts` `[V3.4]` **7/7**: no 24-entry cap (40 saved
  and read back), legacy mirror migration, newest-wins merge, hydration mode,
  `.pulsedeck.json` round-trip plus refusal of foreign JSON, stable disk ids
  with no clone on re-sync, and a payload with no secret.
- v3.4 routes checked over real HTTP: `POST /api/library` wrote
  `MIDNIGHT PHONK` into `.pulsedeck/songs/` (id kept in the envelope) and
  `GET /api/library?full=1` returned it with four channels; the standalone
  server reported `tokenRequired: true`, refused `/api/songs` with `401` and
  accepted it with `200` when the header was sent.
- `npm run templates:audit` — 13/13. `npm run build`, `npm run typecheck`,
  `npm run build:tool` — pass.

## Still open

- Undone **Scope** (quoted): `docs/ROADMAP_V3.md` L43–L44 name
  `src/hooks/useProjectStore.ts`, `useAudioTransport.ts`, `useAgentBridge.ts` and
  `useSonicDna.ts`. The phase's **Exit Criteria** are L49–L51 and do not mention
  hooks: L49 — “`src/App.tsx` drops below `600` lines as a clean workspace
  shell.” — is met at 563 lines with the logic in `useStudioDeck`. The four-file
  split is a later refactor, recorded as undone scope rather than an unmet
  criterion.
- “Zero unused music modules” has no automated linter; it is asserted
  structurally — all five v2.6 libraries are imported by the default composition
  path and keep their own suites.
- Bare images need one setup step before the browser suites: `npm run
  browser:libs`. It downloads the Debian packages into a user-local sysroot and
  installs nothing system-wide; on a desktop with the graphics stack it is not
  needed. Sound and design judgement remain outside the automated suite.
- Phase 4 limits, stated plainly: the recorded WebM is checked as a valid
  container header, not by watching it back; the hit SFX is checked as a spec,
  not by ear; a custom `.vrm` is checked through the library, and this process
  has no GPU, so an uploaded model is not drawn here.
- Phase 3 limits, stated plainly: no DAW import or listening test was possible
  here, so the stem criterion is verified as valid RIFF/ZIP/MIDI structure and a
  shared bar grid; Web MIDI has no hardware attached; the new EQ/filter/send
  strip is on dynamic channels, while the four shipped 1.0 lanes keep their
  original DSP chain (master filter/drive automation and the per-lane swell do
  apply to them); and the new mixer/piano-roll controls were not visually
  reviewed.
- Not verifiable here: listening by ear, pixel layout, real pointer gestures.

---

# Version 3.6 — A library that survives tabs, reloads and conflicts

The ten follow-ups left after phase 5 are implemented and verified, together
with the v3.5 groundwork (bridge token, disk delete, delete undo). The library is
now one record with its trash, a change in one tab reaches the others, and a
sync writes only what changed.

## Shipped

- **`src/state/projectLibrary.ts`** — the record is `{ projects, trash }`, one
  IndexedDB row. An older plain-array record still reads. `mergeLibrary` keeps
  the newest copy per id and hides ids in the trash, unless the row was saved
  after the deletion. `pruneTrash` keeps the newest deletions for a week, at
  most `TRASH_LIMIT = 12`. `writeLibraryRecord` writes in one readwrite
  transaction, so a stale tab cannot drop a row it never saw.
- **`subscribeLibrary`** — one listener set per page plus one shared
  `BroadcastChannel` (a channel does not deliver to its own page), so the other
  tabs re-read the record and repaint without a reload.
- **`src/state/librarySync.ts`** — `mergeDiskLibrary(...).conflicts` names a song
  that differs on both sides and the side the merge kept; `selectChangedProjects`
  skips an unchanged file; `chunkProjects` splits a long push at 200 rows;
  `deleteDiskProject(path, token?, id?)` sends the id and returns `removedPath`.
- **`src/hooks/useStudioDeck.ts`** — `trash`, `restoreTrashed`, `purgeTrash`,
  `restoreDeletedProject`, `renameProject`, `togglePinnedProject`,
  `saveRestorePoint`, `diskConflicts`, `replacedReason`, the token held in this
  tab's memory only, a disk read when Projects opens, and a `POST /agent/locks`
  when the studio is online.
- **`ProjectsWorkspace`** — `Recently deleted` with restore buttons, a rename
  input per row, a pin button, the search text and sort restored from the saved
  view, the `Disk conflicts` list and the `Bridge token` field.
- **`BridgeWorkspace`** — `Restore points` with an open button, the `Test a
  token` field and `Check token` button (tried, never stored), the live
  `listener(s)` line and the studio's locks.
- **`server/agentBridge.ts`** — `POST /agent/locks`, `locks` and `listeners` in
  the `GET /agent` handbook, CORS for `DELETE`, and a DELETE that tries the path
  and then `songFileWithId`, so a renamed file is found.
- **`scripts/verify-versions.mjs`** — `3.6` is a required version line; the
  bridge check posts the locks and reads them back from `/agent`.

## Verification (executed)

- `npm run typecheck` — pass.
- `npm test` — pass, 257 `✓`, 0 `✗`, including `tests/libraryV36.test.ts`
  `[V3.6]` 7/7 (merge across tabs, the tombstone and a later save, the trash
  limit and expiry, conflicts and their winner, changed-only push and batching,
  pins plus the saved view, delete-by-id with `removedPath`).
- `tests/e2e/stage-and-studio.mjs` — 7d and 7e in real headless Chromium: a pin
  leads the list, a rename updates the row and its file, the second delete
  removes the renamed file, a reload leaves the row in the trash and the trash
  restores it with its song file; then two pages on one library show a new row
  without a reload, keep both rows when the stale tab saves, and keep a row
  deleted in one tab gone when the other tab saves. No uncaught page errors.
- `npm run verify` — **exit 0, 29/29**, with `3.6 ✓ PASS 7/7 suite · bridge
  1/1`, `3.4 ✓ PASS 7/7 suite · bridge 3/3` and every earlier version green.
- The gate was also run on the pushed `main` commit itself, with the worktree
  clean before and after.

## Still open & Next Implementation Plan

- **Post-v3.6 Codebase Audit & 4-Phase Fix Plan**: See [`docs/AUDIT_AND_FIX_PLAN.md`](docs/AUDIT_AND_FIX_PLAN.md) for 27 verified issues and the phased stabilization plan covering:
  1. **Phase 1 (Audio & Export)**: `renderStemBundle` stem-bleed fix (`onlyLegacyLane: null` / `onlyChannelIds: null`), `ChannelRack.duck()`/`applyAutomation()` solo & mute respect, pre-drop gap parity in `wavExporter`, `SmplrLoader` timeout cleanup, and `AudioEngine.stop` suspend timer guard.
  2. **Phase 2 (Security, Auth & Sync)**: `POST /agent/render` path containment, CORS `x-pulsedeck-token` header, Windows case-insensitive path checks, `bridgeToken` in `useStudioDeck` SSE/DNA/locks, `documentKey` universal diffing, `diskPath`/`pinned` preservation, `v: 2` share link migration, and CLI/MCP `lead` + `editTool` `id` fixes.
  3. **Phase 3 (Music Engine & Macros)**: `parseKey` sharp/flat capture, `noteEditing` `pitch`/`velocity` pairing, agent `set_macros` manual-lock fix, `patternSearch` 13-style mapping & `swing ??`, and `analyzeProject` `section.energy` support.
  4. **Phase 4 (UI Polish & E2E)**: `PianoRoll` grid/listener/Web MIDI fixes, `PlayAlongGame` timing/lookahead/score dedupe, `ClubStage3D` Blob URL cleanup, and full Playwright E2E verification.
- Undone **Scope** from v3.0: `docs/ROADMAP_V3.md` L43–L44 name
  `useProjectStore`, `useAudioTransport`, `useAgentBridge` and `useSonicDna`.
  The phase's **Exit Criteria** (L49–L51) are met, so the four-file split stays
  recorded as undone scope.
- The two-page browser check makes the stale tab deterministic on purpose: its
  `BroadcastChannel` is removed before load. A real race between two live tabs
  is not exercised here.
- Listening by ear and subjective design judgement remain outside automated checks.
