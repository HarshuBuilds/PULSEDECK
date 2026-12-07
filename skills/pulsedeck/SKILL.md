---
name: pulsedeck
description: Compose and render original instrumental music locally with PulseDeck — jazz, orchestral, opera, lo-fi, phonk, rock or world — and hand back a real WAV plus beats.json. Use when the user asks for a melody, a beat, a song, a soundtrack, background music, or to render audio to a file.
---

# PulseDeck — compose and render music

PulseDeck is a local music studio with 56 instruments and 13 curated ensembles. It
runs on the user's machine, needs no account or API key, and writes real audio
files. Do not invent note names, instrument ids or file paths.

For a precise arrangement — named sections, chord movement, exact instruments —
use the `pulsedeck-scripter` skill: call `pulsedeck_script_guide`, write a
SongScript, then validate and compile it. The brief path below remains the fast
route for open-ended requests.

## The loop

1. **Discover** — call `pulsedeck_styles` (styles, scales, moods, brief schema).
   Call `pulsedeck_instruments` only when you need a specific instrument id.
2. **Compose** — call `pulsedeck_compose` with a brief. One call produces a
   complete arrangement: sections, parts, notes, mix and acoustics.
3. **Check** — read the returned `summary` and `warnings`. Fix real problems
   (wrong bars, missing lead) with `pulsedeck_edit`; never ignore a warning.
4. **Render** — call `pulsedeck_render`. It returns an absolute `.wav` path,
   a `_beats.json` path, duration, peak, RMS and a checksum.
5. **Report** — give the user the title, style, key, tempo, bars, duration and
   the absolute paths. Say what was not verified (you cannot listen).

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
- **key**: D, F, A, C or a mode (minor, dorian, phrygian, pentatonic). PulseDeck
  has four scale roots, so an unsupported key is reported, not silently changed.
- **bars**: 1–256, spread across the sections. **bpm**: 60–200.
- **lead**: omit it for the ensemble's own parts; add it when the user asks for a
  melody or solo line.
- **seed**: same brief + seed = the same song. Change the seed for a variation.

## Rules

- Prefer one rich `pulsedeck_compose` call over many small edits.
- Use `pulsedeck_edit` only for deliberate changes: tempo, meter, key (this
  transposes and re-snaps notes), acoustics, instrument swaps, mute, sections.
- Never claim the audio was listened to. You can verify file paths, duration,
  peak/RMS and the beat grid; you cannot judge how it sounds.
- Files live under `.pulsedeck/` (override with `PULSEDECK_HOME`). Do not delete
  the user's library.
- If the MCP server is not running, the same operations exist as CLI commands:

```bash
npm run deck -- compose --style jazz --mood warm --bpm 120 --bars 16 --lead tenor_sax
npm run deck -- render .pulsedeck/songs/jazz-quartet.json
```

## What is verified

`pulsedeck_render` really renders: 44.1 kHz stereo 16-bit PCM, seeded and
byte-stable, with a 60 fps `beats.json` for video sync. A silent song is refused
instead of producing an empty file.
