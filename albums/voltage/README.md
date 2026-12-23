# VOLTAGE — 10-track album

Kinetic electronic and rock: phonk, trap, acid, supersaw, guitars — loud, sharp, high energy, with two breathers (`06-undertow` and `09-blue-hour-circuit`).

Every track is a hand-authored PulseDeck SongScript compiled with `--auto-repair`, improved, audited with `--audio`, and rendered to WAV + `_beats.json` + MIDI. Ten distinct keys, ten distinct tempos, and three meters (4/4 six times, 3/4 twice, 6/8 twice).

All renders live in the album artifacts folder next to the Captain artifacts root (`albums/voltage/`). Nobody on this machine can listen to the audio: the evidence is the audit gates, the measurements and the rendered files.

| # | Title | Style | Key | BPM | Meter | Bars | Duration | Render | Peak | RMS | Gates |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 01 | Ignition Sequence | phonk | E minor | 140 | 4/4 | 38 | 65.1 s | `01-ignition-sequence.wav` | 0.8912 | 0.1047 | PASS |
| 02 | Night Drift | trap | C minor | 132 | 3/4 | 46 | 62.7 s | `02-night-drift.wav` | 0.8912 | 0.1823 | PASS |
| 03 | Acid Bloom | electronica | A phrygian | 128 | 4/4 | 40 | 75.0 s | `03-acid-bloom.wav` | 0.8912 | 0.2027 | PASS |
| 04 | Chrome Filament | rock | D minor | 150 | 4/4 | 40 | 64.0 s | `04-chrome-filament.wav` | 0.8912 | 0.2266 | PASS |
| 05 | Static Sunrise | electronica | F major | 124 | 3/4 | 44 | 63.9 s | `05-static-sunrise.wav` | 0.8912 | 0.1583 | PASS |
| 06 | Undertow | rock | G minor | 96 | 6/8 | 38 | 71.3 s | `06-undertow.wav` | 0.8912 | 0.2212 | PASS |
| 07 | Zero Gravity | trap | Bb minor | 144 | 4/4 | 40 | 66.7 s | `07-zero-gravity.wav` | 0.8912 | 0.1699 | PASS |
| 08 | Redline | rock | E major | 168 | 4/4 | 44 | 62.9 s | `08-redline.wav` | 0.8912 | 0.2152 | PASS |
| 09 | Blue Hour Circuit | electronica | D dorian | 118 | 6/8 | 44 | 67.1 s | `09-blue-hour-circuit.wav` | 0.8912 | 0.1986 | PASS |
| 10 | Voltage | phonk | F# minor | 152 | 4/4 | 42 | 66.3 s | `10-voltage.wav` | 0.8912 | 0.3421 | PASS |

## Track notes

- **Ignition Sequence** (`01-ignition-sequence.wav`, `01-ignition-sequence_beats.json`, `01-ignition-sequence.mid`) — Cowbell + 808 over an acid undercurrent; tense build into a hard drop, break, second drop. Notes 410, melody coverage 1, energy Δ 0.57, clash 0.2, peak 0.8912, RMS 0.1047, clipping no.
- **Night Drift** (`02-night-drift.wav`, `02-night-drift_beats.json`, `02-night-drift.mid`) — Triple-meter trap with hat rolls and a dark atmos pad; plucked answers open the hook. Notes 286, melody coverage 0.89, energy Δ 0.55, clash 0.159, peak 0.8912, RMS 0.1823, clipping no.
- **Acid Bloom** (`03-acid-bloom.wav`, `03-acid-bloom_beats.json`, `03-acid-bloom.mid`) — 303 acid bassline in phrygian blooms into a supersaw hook; filtered break before the second drop. Notes 571, melody coverage 0.9, energy Δ 0.54, clash 0.236, peak 0.8912, RMS 0.2027, clipping no.
- **Chrome Filament** (`04-chrome-filament.wav`, `04-chrome-filament_beats.json`, `04-chrome-filament.mid`) — Riff-led band with twin guitars, organ pad and a dedicated lead-guitar solo section. Notes 583, melody coverage 0.8, energy Δ 0.52, clash 0.168, peak 0.8912, RMS 0.2266, clipping no.
- **Static Sunrise** (`05-static-sunrise.wav`, `05-static-sunrise_beats.json`, `05-static-sunrise.mid`) — Waltz-time supersaw chords and a plucked arp; wide shimmering sunbreak between two choruses. Notes 316, melody coverage 0.89, energy Δ 0.56, clash 0.151, peak 0.8912, RMS 0.1583, clipping no.
- **Undertow** (`06-undertow.wav`, `06-undertow_beats.json`, `06-undertow.mid`) — Slow heavy 6/8 groover and album breather: fuzzed power chords over slow strings. Notes 454, melody coverage 0.76, energy Δ 0.54, clash 0.252, peak 0.8912, RMS 0.2212, clipping no.
- **Zero Gravity** (`07-zero-gravity.wav`, `07-zero-gravity_beats.json`, `07-zero-gravity.mid`) — Sparse and weightless: huge 808 sub, floating pad, cowbell ticks and a drifting pluck lead. Notes 277, melody coverage 1, energy Δ 0.57, clash 0.175, peak 0.8912, RMS 0.1699, clipping no.
- **Redline** (`08-redline.wav`, `08-redline_beats.json`, `08-redline.mid`) — Fast punk-adjacent drive: hammering power chords, eighth-note pick bass, organ stabs, soaring finale lead. Notes 592, melody coverage 0.82, energy Δ 0.5, clash 0.127, peak 0.8912, RMS 0.2152, clipping no.
- **Blue Hour Circuit** (`09-blue-hour-circuit.wav`, `09-blue-hour-circuit_beats.json`, `09-blue-hour-circuit.mid`) — Melodic 6/8 breather in D dorian: Rhodes chords, finger bass, soft supersaw lead, drifting arp. Notes 359, melody coverage 0.89, energy Δ 0.56, clash 0.178, peak 0.8912, RMS 0.1986, clipping no.
- **Voltage** (`10-voltage.wav`, `10-voltage_beats.json`, `10-voltage.mid`) — Title track, everything at once: trap drums, 808, acid, supersaw, cowbell, pluck, power chords, pad. Notes 550, melody coverage 1, energy Δ 0.55, clash 0.25, peak 0.8912, RMS 0.3421, clipping no.

## Rebuild one track

```bash
node scripts/deck.mjs validate-script albums/voltage/01-ignition-sequence.json
node scripts/deck.mjs script albums/voltage/01-ignition-sequence.json --out /tmp/01.json --auto-repair
node scripts/deck.mjs audit /tmp/01.json --audio
node scripts/deck.mjs render /tmp/01.json --out <dir> --name 01-ignition-sequence --midi
```

Album status: all ten tracks pass every audit gate.
