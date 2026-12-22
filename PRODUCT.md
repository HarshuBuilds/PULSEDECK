# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences share one studio.

- **The human producer (primary).** Sitting at a laptop, usually headphones on, usually at night, often an hour at a time. They do not want to learn a DAW; they want to type "smoky jazz quartet, 24 bars, F minor" and get a band that plays. Their job to be done: *turn an idea into a finished-sounding track without leaving the browser*, then keep it.
- **The coding agent (secondary, first-class).** A local agent (Claude Code, Codex, an MCP client) drives the same studio over the Agent Bridge at `/agent`, composing songs, editing lanes, and rendering WAVs. The human watches it happen live in the Ghost Producer panel and stays in charge through locks, undo and the pause switch.

Neither audience is a mixing engineer. Both need to see *what is playing right now* and *what to do next*, in that order.

## Product Purpose

PulseDeck is a local-first Web Audio music studio that AI agents can use as a tool. It composes a complete multi-lane arrangement from a plain-English brief, plays it through real synths and samplers, lets a human conduct and mix it, and renders a real WAV plus `beats.json` — without uploading a single byte.

Success is a person hearing something they would play for someone else, and knowing exactly which two controls made it better.

## Positioning

The studio, the composition engine, the renderer and the agent bridge are the same codebase running on `localhost`. A neighbouring product cannot truthfully copy that: it either owns the audio engine and has no agent surface, or it is an agent API with no instrument to play. The Agent Bridge is not a connector bolted on; it is the same session the human is looking at, addressable over HTTP.

## Operating Context

- Runs from `npm run dev` on `127.0.0.1:4400`; the browser is the whole product surface. Nothing leaves the machine.
- Six surfaces behind one shell: Studio (default), Mixer, Sound library, Sonic DNA, Agent bridge, Projects.
- A 3D club stage (Three.js + VRM dancer) and a 2D canvas visualiser share one frame; the stage can go full-viewport ("performance mode").
- Dialogs and overlays: export, piano roll, instrument palette, instrument vault, shortcuts, the Ghost Producer rail.
- Outputs land on disk in `.pulsedeck/songs`, `.pulsedeck/renders`; the CLI reads and writes the same JSON.
- Six genre personas (phonk, lo-fi, synthwave, jazz, orchestral, world) each re-skin the studio and change the engine recipe. Sonic DNA learns a persona from what the human keeps and can re-skin the deck towards it.
- Sessions are long, dim-room, headphone-first, keyboard-heavy. The UI is looked at, not read.

## Capabilities and Constraints

Confirmed and shipped today:

- Six workspaces, one shell; workspace state is in-memory (no router — no deep links into a surface).
- Arrangement sections with bar automation; four core lanes (drums, 808, hook, pad) plus unlimited dynamic channels with their own instruments and piano-roll melodies.
- Mixer: four core strips, dynamic channel strips, pan, master FX rack, spatial modes, Mix Doctor spectrum, live loudness, mic take.
- Sound library: starter decks, kept motifs, engine voices with alternate timbres.
- Sonic DNA: persona affinity, learned signals (tempo gravity, favourite range, preferred key, kept motifs, drive, pump, swing, cut, pad width), measured preferences, skin + finish variants.
- Projects: IndexedDB library, named versions, reference-track import, `.pulsedeck/songs` disk sync, import/export of `.pulsedeck.json` and MIDI.
- Agent bridge: REST + SSE, locked lanes/arrangement/macros respect the human, restore points, event log, replay.
- Export: master WAV, stems, MIDI, compressed, plus share link.
- Stack constraints (from `AGENTS.md`): Vite + React 19 + TypeScript + Tailwind v4 via `@tailwindcss/vite`. **Never** add `tailwind.config.js` or a PostCSS config. Tokens live in `src/index.css`.
- No new runtime dependencies for design work; type comes from the existing Google Fonts pair (Plus Jakarta Sans, JetBrains Mono).
- Undecided / not established: no stated target WCAG level beyond keyboard operability and reduced-motion support, no i18n, no mobile-native build.

## Brand Commitments

- **Name and voice:** PulseDeck. Hardware-studio vocabulary, second person, dry and confident. The deck, the stage, the lane, the fader — real words for real objects. No hype adjectives in product UI.
- **Persona skins are identity, not theme.** `data-persona` / `data-skin-variant` on the root must keep re-skinning the studio without components knowing. Any token system must be persona-aware.
- **Local-first honesty is a visual commitment.** "Nothing leaves this browser" is shown, not claimed in a banner. Status is always on screen; the app never says it saved when it did not.
- The existing plus-Jakarta / JetBrains-Mono pairing and the deck neutral ramp are incumbent assets worth keeping; the orange-everywhere treatment is not.

## Evidence on Hand

- Live app on `127.0.0.1:4400`; six-persona seed project "MIDNIGHT PHONK" ships on first boot.
- Reference screenshots of the current build in `docs/screenshots/` (01-studio … 06-projects).
- Baseline captures for this overhaul (6 surfaces × 3 viewports + computed-style metrics) in the Captain artifacts drive at `renders/PULS-2/baseline/`.
- `README.md` for the CLI/agent story, `CHANGELOG.md` for shipped scope, `docs/` for SongScript and the bridge protocol.
- No user research, no analytics, no testimonials exist — none may be invented.

## Product Principles

1. **The music is the interface.** The lit thing on screen is what is playing. Chrome recedes; the stage and the lanes lead.
2. **One next action.** Every surface answers "what do I do now?" with a single obvious control, and hands everything else a quieter tier.
3. **The agent is a bandmate, not a wizard.** Its work is always visible, always attributable, always interruptible, always undoable.
4. **Local is a feature you can feel.** Speed, silence, and never leaving the machine should read in the UI as restraint, not as missing features.
5. **Density earns its pixels.** This is a studio, not a landing page: dense is allowed, illegible is not.

## Accessibility & Inclusion

- Keyboard operability is required and already partly shipped (command palette, shortcuts, Esc-to-close, focus trap in modals).
- Reduced-motion is a real setting (`data-motion="reduced"`) and must keep disabling decorative motion.
- Known gap: text below 12px and controls under 32px currently make the product hostile to anyone at 100% zoom on a laptop panel or with low vision. The overhaul target is ≥4.5:1 for body text, no informational text under 11.5px, and ≥32px hit targets for anything pointer-driven.
