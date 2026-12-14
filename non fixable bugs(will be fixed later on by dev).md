# Open items for a future dev pass

This file used to list four defects. All four were resolved between v3.0 and
v3.10. The list below is current: two product notes, verified or gated.

Date: 2026-12-14

---

## 1. `renderSongExport` still accepts a missing `sectionActivity` (resolved, 3.14.1)

Making `sectionActivity` optional is now a loud error, not a silent gap:
`renderSongExport` throws when dynamic channels are present without a cast,
and throws on a cast/section row-count mismatch. `renderUniversalExport`
stays the safe wrapper that derives the cast. See
`tests/exportCastContract.test.ts`.

---

## 2. Audio judgement remains a listening task (not a defect)

Automated checks cover level, peak, RMS, LUFS, clipping, timing, note counts and
the visual stage. They cannot judge whether a mix sounds good. The v3.10 live
loudness meter and the reference-track estimate are aids, not proof.

**Verified in a real browser (`tests/e2e/followups.mjs`), 2026-12-14:** a real MIDI file
imports two named tracks; a generated 120 BPM C-major WAV reports a sane tempo,
key and energy; a fake-device microphone take is listed, decodes to a real
duration and downloads; the Opus/WebM encode decodes back to non-zero audio,
no page errors. 14/14 checks passed.

**Verification still worth a human ear (cannot be done in a headless pass):**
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
Accuracy work landed in 3.14.x as a confidence gate before "Match" (blocked and
explained below threshold) rather than a beat tracker; see the
`ReferenceTrackCard` and `referenceAnalysis` changes in the 3.14 commits.
