# Open items for a future dev pass

This file used to list four defects. All four were resolved between v3.0 and
v3.10. The list below is current: one compatibility gap, plus items that are
verification or product decisions rather than defects.

Date: 2026-12-11

---

## 1. `renderSongExport` still accepts a missing `sectionActivity` (open)

**What:** `renderSongExport(project, options)` keeps its 1.0 contract. A caller
that omits `sectionActivity` renders every unmuted dynamic channel in every
section, even if the live arrangement mutes some of them.

**Why it stays:** the field is opt-in for third-party and older callers, and a
bare `SongProject` cannot derive dynamic-channel casts (`projectToLegacy` drops
them). The two in-repo callers (`src/App.tsx`, `server/render.ts`) already pass
the casts, and the v3.0 `renderUniversalExport(UniversalProject)` path always
derives them.

**Suggested direction:** make `sectionActivity` required, or move callers to
`renderUniversalExport`, and keep a thin legacy wrapper that states the
limitation in its doc comment.

---

## 2. Audio judgement remains a listening task (not a defect)

Automated checks cover level, peak, RMS, LUFS, clipping, timing, note counts and
the visual stage. They cannot judge whether a mix sounds good. The v3.10 live
loudness meter and the reference-track estimate are aids, not proof.

**Verified in a real browser (`tests/e2e/followups.mjs`):** a real MIDI file
imports two named tracks; a generated 120 BPM C-major WAV reports a sane tempo,
key and energy; a fake-device microphone take is listed, decodes to a real
duration and downloads; the Opus/WebM encode decodes back to non-zero audio.

**Verification still worth a human ear:**
- Ensemble hover pre-warm: the first audition after a reload should not stutter.
- Real microphone hardware and permission prompts on the target browser (the
  automated check uses Chromium's fake device).
- Subjective sound of the compressed file against the WAV master.

---

## 3. Reference analysis is an estimate (product note)

`src/audio/referenceAnalysis.ts` estimates tempo by onset autocorrelation and key
by Krumhansl chroma matching. It is deterministic and local, but songs with a
weak pulse, tempo changes or heavy percussion can report low confidence. The card
shows confidence and never applies a result without the user pressing the button.
If accuracy matters more later, add a beat tracker with a tempo map and a
confidence gate before the "Match" action.
