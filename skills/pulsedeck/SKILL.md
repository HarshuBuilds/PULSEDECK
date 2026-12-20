---
name: pulsedeck
description: Compose and render original instrumental music locally with PulseDeck — jazz, orchestral, opera, lo-fi, phonk, rock or world — and hand back a real WAV plus beats.json. Use when the user asks for a melody, a beat, a song, a soundtrack, background music, or to render audio to a file.
---

# PulseDeck — compose and render music

PulseDeck is a local music studio with 56 instruments (49 sampled + 7 procedural
DSP) and 13 curated ensembles. It runs on the user's machine, needs no account or
API key, and writes real audio files. Do not invent note names, instrument ids
or file paths.

For a precise arrangement — named sections, chord movement, exact instruments —
use the `pulsedeck-scripter` skill: call `pulsedeck_script_guide`, write a
SongScript, then validate and compile it. The brief path below remains the fast
route for open-ended requests.

## The loop

1. **Discover** — call `pulsedeck_styles` (styles, scales, moods, brief schema).
   Call `pulsedeck_instruments` only when you need a specific instrument id.
2. **Compose** — call `pulsedeck_compose` with a brief. One call produces a
   complete arrangement: sections, parts, notes, mix and acoustics.
3. **Live loop** — when a studio is open: `pulsedeck_measure` (live, record `projectRevision`),
   `pulsedeck_preview` (`measure: true`) to see the diff and loudness delta, `pulsedeck_action` to apply,
   `pulsedeck_measure` again, and `pulsedeck_revert { toSeq }` if it got worse. Revert respects the
   studio's current locks and never restores locks, tokens or DNA.
4. **Check** — read the returned `summary` and `warnings`, or run
   `pulsedeck_audit` (`audio: true` measures peak/RMS/clipping in a temp dir
   without leaving stray WAVs in `.pulsedeck/renders/`). Fix real problems
   (wrong bars, missing lead) with `pulsedeck_edit` or `pulsedeck_improve`;
   never ignore a warning. `pulsedeck_improve` returns `pass` and
   `keptOriginal`: when the repair pass would add gate failures or break a
   passing song, it keeps the original song instead of saving the regression.
   Run `pulsedeck_audit` (`audio: true`) on the final song after every edit,
   including after `pulsedeck_improve` and `mix-doctor --fix`.
5. **Render** — call `pulsedeck_render` (`midi: true` / CLI `--midi` also writes
   a `.mid` file). It returns an absolute `.wav` path, a `_beats.json` path,
   duration, peak, RMS and a checksum.
6. **Report** — give the user the title, style, key, tempo, bars, duration and
   the absolute paths. Say what was not verified (you cannot listen).

## Live mix, spatial and show tools

- `GET /agent/mix` and `pulsedeck_mix` expose strip/compressor/FX/spatial ranges, presets and the current rack.
- `set_channel_strip`, `set_fx`, `set_spatial` and `direct_show` are validated actions; `pulsedeck_mix` with
  `op: 'intent'` maps short phrases like "add a stereo chorus" or "orbit 8d" to validated actions.
- `POST /agent/preview` never mutates, broadcasts or writes; `POST /agent/revert` uses the bounded 20-state
  snapshot ring; `POST /agent/measure` rejects stale `projectRevision` / `snapshotHash` with 409.
- `pulsedeck_audit` accepts `reference` (MIDI path) and SongScript `reference` guides add alignment/coverage gates.
- Compose also accepts `referenceAudio` (local WAV path, approximate transcription); `GET /agent/meters` and `WS /agent/meters` expose live meter snapshots; `npm run quality:ci` runs the headless music-quality gates.

## Brief fields

```json
{
  "style": "jazz",
  "mood": "warm",
  "key": "F",
  "bpm": 120,
  "timeSignature": "4/4",
  "bars": 24,
  "structure": ["intro", "theme", "solo", "theme", "outro"],
  "instruments": ["cello"],
  "lead": { "instrumentId": "tenor_sax", "density": 0.6 },
  "seed": 42,
  "title": "BLUE HOUR"
}
```

- **style**: jazz, orchestral, classical, opera, ballad, lofi, phonk, trap, rock,
  world, indian — or an ensemble id (`jazz_quartet`, `romantic_orchestra`,
  `opera_house`, `acoustic_ballad`, `phonk_rig`, `rock_band`, `world_ensemble`).
- **key**: any of **96 keys** (`12 roots × 8 modes`: `C…B` × `major`, `minor`,
  `dorian`, `phrygian`, `mixolydian`, `harmonic_minor`, `minor_pentatonic`,
  `bhairav`), e.g. `A_dorian`, `D_harmonic_minor`, `C_bhairav`, or spoken
  aliases (`Bb major`, `F# dorian`, `harmonic minor`, bare root → minor).
  Unsupported keys fall back with a warning rather than silently changing.
- **bars**: 1–256, spread across the sections. **bpm**: 60–200. In `6/8`, each
  bar is 3 quarter-beats (2880 ticks), so ~44 bars at 128 BPM crosses 60 s.
- **lead**: omit it for the ensemble's own parts; add it when the user asks for a
  melody or solo line.
- **seed**: same brief + seed = the same song. Change the seed for a variation.

## Rules

- Prefer one rich `pulsedeck_compose` call (optionally with `autoRepair: true` /
  `--auto-repair`, which respects section casts) over many small edits.
- A lead or counter part needs `role: "melody"` when you use a SongScript;
  other roles do not count toward melody coverage.
- Check headroom against the note gate (200–600 pitched notes): dense `arp`
  and `eighths` parts, plus 6/8 `power`/`comp` hitting twice per bar, can push a
  full-cast chorus over 600 notes. Lower `density` or thin the cast; `arp` and
  `eighths` both thin with `density` now.
- Do not assume `improve` replaces your song. Read its `before` and `after`
  audits and `pass`; if it regressed, keep the compiled auto-repaired version
  and adjust density or cast by hand.
- Use `pulsedeck_edit` only for deliberate changes: tempo, meter, key (this
  transposes and re-snaps notes), acoustics, instrument swaps, mute, sections.
- Never claim the audio was listened to. You can verify file paths, duration,
  peak/RMS and the beat grid; you cannot judge how it sounds.
- Files live under `.pulsedeck/` (override with `PULSEDECK_HOME`). Do not delete
  the user's library.
- If the MCP server is not running, the same operations exist as CLI commands:

```bash
npm run deck -- compose --style jazz --mood warm --bpm 120 --bars 16 --lead tenor_sax --auto-repair
npm run deck -- audit .pulsedeck/songs/jazz-quartet.json --audio
npm run deck -- render .pulsedeck/songs/jazz-quartet.json --midi
```

## What is verified

`pulsedeck_render` really renders: 44.1 kHz stereo 16-bit PCM, seeded and
byte-stable, with a 60 fps `beats.json` for video sync. A silent song is refused
instead of producing an empty file.
