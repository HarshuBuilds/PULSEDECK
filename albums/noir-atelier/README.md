# NOIR ATELIER

Late-night jazz-club and bedroom lo-fi: smoky ballads, brushed swing, tape warmth and one torch-singer waltz. Warm, dark, intimate. Ten original PulseDeck SongScripts.

Each track is a standalone SongScript in this folder, validated with `node scripts/deck.mjs validate-script`, compiled with `--auto-repair`, refined with `improve`, audited with `--audio` and rendered to WAV + beats + MIDI. Renders live outside the repo at `C:\Users\hp\.capy\artifacts\captain-hehehe-son-pulsedesk\albums\noir-atelier\`.

## Track list

| # | Title | Style | Key | BPM | Meter | Bars | Duration | Rendered file | Script |
|---|---|---|---|---|---|---|---|---|---|
| 01 | Midnight Ledger | lofi | D minor | 78 | 4/4 | 38 | 116.9 s | `01-midnight-ledger.wav` | `01-midnight-ledger.json` |
| 02 | Brass Rooms | jazz | F dorian | 96 | 4/4 | 40 | 100.0 s | `02-brass-rooms.wav` | `02-brass-rooms.json` |
| 03 | Rain on the Piano | ballad | Bb major | 68 | 3/4 | 38 | 100.6 s | `03-rain-on-the-piano.wav` | `03-rain-on-the-piano.json` |
| 04 | Two A.M. Tapes | lofi | A minor | 84 | 4/4 | 38 | 108.6 s | `04-two-am-tapes.wav` | `04-two-am-tapes.json` |
| 05 | Blue Smoke | jazz | C mixolydian | 112 | 4/4 | 36 | 77.1 s | `05-blue-smoke.wav` | `05-blue-smoke.json` |
| 06 | Waltz for a Closed Sign | ballad | E minor | 72 | 3/4 | 38 | 95.0 s | `06-waltz-for-a-closed-sign.wav` | `06-waltz-for-a-closed-sign.json` |
| 07 | Copper Neon | lofi | G minor | 88 | 4/4 | 38 | 103.6 s | `07-copper-neon.wav` | `07-copper-neon.json` |
| 08 | Last Call, First Light | jazz | Eb major | 104 | 4/4 | 40 | 92.3 s | `08-last-call-first-light.wav` | `08-last-call-first-light.json` |
| 09 | Paper Lamps | ballad | D dorian | 76 | 6/8 | 38 | 90.0 s | `09-paper-lamps.wav` | `09-paper-lamps.json` |
| 10 | Noir Atelier | lofi | F minor | 92 | 4/4 | 40 | 104.3 s | `10-noir-atelier.wav` | `10-noir-atelier.json` |

Every rendered track also has a `_beats.json` and a `.mid` beside its `.wav` in the artifacts folder.

## Sound and arrangement notes

- **01 Midnight Ledger** — Rhodes comp, jazz-guitar arpeggios, walking upright, brushed shuffle, vibraphone lead with a tenor sax answer in Chorus II; intro / verse / chorus / bridge / chorus II / outro.
- **02 Brass Rooms** — Rhodes, jazz guitar, walking upright, brush kit, tenor sax lead and trumpet counter; theme, blowing solo chorus and bridge.
- **03 Rain on the Piano** — solo grand-piano lead over comped piano, string ensemble, cello, harp and double bass; 3/4 ballad with strings swelling in the middle.
- **04 Two A.M. Tapes** — Wurlitzer + Rhodes chords, finger bass, soft acoustic backbeat, celesta lead and jazz-guitar arpeggios; warm tape-filtered room.
- **05 Blue Smoke** — uptempo mixolydian jazz quartet: Rhodes and guitar comping, walking upright, jazz kit, tenor sax lead and trumpet counter, with a 12-bar solo chorus.
- **06 Waltz for a Closed Sign** — torch-singer 3/4 waltz: grand piano, trumpet lead, cello, harp and string ensemble over double bass.
- **07 Copper Neon** — boom-bap acoustic kit, finger bass root pulse, Rhodes + Wurlitzer keys, vibraphone lead and marimba counter.
- **08 Last Call, First Light** — bright major-key ensemble jazz: trumpet lead, tenor sax counter, jazz guitar, vibraphone arpeggios in a 10-bar finale.
- **09 Paper Lamps** — lilting 6/8 ballad: celesta arpeggios and lead, strings, harp, flute counter, double bass and warm pad.
- **10 Noir Atelier** — title track: full-texture F minor lo-fi with twin keys, walking finger bass, brushed kit, jazz guitar, vibraphone lead, tenor sax counter and a 10-bar finale.

No two tracks share a key or a tempo. Meters span 4/4, 3/4 and 6/8; forms have 5–6 contrasting sections, 36–40 bars and 77–117 seconds.

## Verification (final `audit --audio` on the rendered song)

All ten tracks pass every template gate: zero silent bars, zero out-of-range notes, melody coverage ≥ 0.70, clash ≤ 0.45. No audio clipping (peak ≤ 0.8912, RMS 0.1145–0.1698).

| # | Clash | Melody | Notes | Peak | RMS | Headroom |
|---|---|---|---|---|---|---|
| 01 | 0.305 | 0.79 | 501 | 0.8912 | 0.1389 | −19.27 dB |
| 02 | 0.233 | 0.80 | 453 | 0.8912 | 0.1389 | −19.27 dB |
| 03 | 0.172 | 0.89 | 281 | 0.7883 | 0.1170 | −13.49 dB |
| 04 | 0.237 | 0.89 | 480 | 0.8912 | 0.1560 | −19.27 dB |
| 05 | 0.232 | 0.78 | 396 | 0.8912 | 0.1496 | −19.27 dB |
| 06 | 0.175 | 0.79 | 247 | 0.8912 | 0.1145 | −19.27 dB |
| 07 | 0.298 | 0.79 | 379 | 0.8912 | 0.1567 | −19.27 dB |
| 08 | 0.194 | 0.80 | 479 | 0.8912 | 0.1547 | −19.27 dB |
| 09 | 0.204 | 0.74 | 356 | 0.8487 | 0.1153 | −16.40 dB |
| 10 | 0.235 | 0.80 | 596 | 0.8912 | 0.1698 | −19.27 dB |

**Not verified:** nobody on this machine can listen to the audio. Evidence is limited to the audit gates, the measured peak/RMS/headroom values and the rendered WAV, beats and MIDI files.
