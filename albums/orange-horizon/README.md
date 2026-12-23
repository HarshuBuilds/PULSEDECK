# ORANGE HORIZON

A ten-track cinematic travelogue album for PulseDeck: orchestral swells, Indian classical colour, desert and mountain air. Every track is a hand-authored SongScript in this folder; the WAV renders and beat grids live in the Captain artifacts drive under `albums/orange-horizon/`.

| # | Title | Style | Key | BPM | Meter | Bars | Duration | Rendered file |
|---|---|---|---|---|---|---|---|---|
| 01 | Departure Gate | orchestral | C major | 92 | 4/4 | 32 | 1:23.478 | `01-departure-gate.wav` |
| 02 | Bhairav Dawn | indian | C bhairav | 80 | 4/4 | 30 | 1:30.000 | `02-bhairav-dawn.wav` |
| 03 | Caravan of Lanterns | world | D dorian | 110 | 6/8 | 40 | 1:05.455 | `03-caravan-of-lanterns.wav` |
| 04 | The Long Climb | orchestral | A minor | 84 | 4/4 | 30 | 1:25.714 | `04-the-long-climb.wav` |
| 05 | Monsoon Letter | indian | D harmonic minor | 88 | 3/4 | 36 | 1:13.636 | `05-monsoon-letter.wav` |
| 06 | Salt Road | world | G mixolydian | 120 | 4/4 | 36 | 1:12.000 | `06-salt-road.wav` |
| 07 | Horizon in Orange | orchestral | F major | 76 | 4/4 | 32 | 1:41.053 | `07-horizon-in-orange.wav` |
| 08 | Seven Bells | world | E phrygian | 100 | 6/8 | 44 | 1:19.200 | `08-seven-bells.wav` |
| 09 | Night Train Through Jaipur | indian | A bhairav | 96 | 4/4 | 36 | 1:30.000 | `09-night-train-through-jaipur.wav` |
| 10 | Homeward | orchestral | Bb major | 70 | 4/4 | 30 | 1:42.857 | `10-homeward.wav` |

Each rendered WAV has a matching `_beats.json` (60 fps beat grid) and `.mid` export alongside it.

## Method

1. `node scripts/deck.mjs validate-script <script>` — schema, casts and warnings.
2. `node scripts/deck.mjs script <script> --out <song.json> --auto-repair` — compile to the saved song.
3. `node scripts/deck.mjs audit <song.json> --audio` — template gates (duration 60–120 s, pitched notes 200–600, melody coverage ≥ 0.70, energy delta ≥ 0.20, zero silent bars, zero out-of-range notes, repeat similarity ≤ 0.95, clash ≤ 0.45) plus headroom measurement.
4. `node scripts/deck.mjs render <song.json> --out <dir> --name <NN-slug> --midi` — 44.1 kHz stereo 16-bit WAV, beat grid and MIDI.

No two tracks share a key or tempo; meters span 4/4, 3/4 and 6/8; forms run six contrasting sections each.

## Notes on verification

The audio is verified structurally and numerically (audit gates, peak/RMS/clipping). Nobody on this machine can listen to the renders; quality beyond the measured gates was not judged by ear.
