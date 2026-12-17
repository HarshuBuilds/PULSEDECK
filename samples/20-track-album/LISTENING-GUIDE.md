# PulseDeck — 20-Track Album: Listening Guide

Twenty original instrumental tracks, one niche each. Every track is built from a
SongScript, compiled, audited, repaired, rendered and gated with the PulseDeck
toolchain. This guide tells you what each track is and where its files are.

## Files

- Audio: `renders/NN-slug.wav` (44.1 kHz, 16-bit stereo)
- Sync data: `renders/NN-slug_beats.json` (60 fps beats and drops)
- MIDI: `renders/NN-slug.mid`
- Source: `scripts/NN-slug.json`
- Toolchain receipts: `reports/NN-slug.*`

## Track list

| # | Track | Niche | Key | Meter | BPM | Time | Listen for |
|---|---|---|---|---|---|---|---|
| 1 | VELVET POCKET | Neo-soul pocket groove | E dorian | 4/4 | 88 | 1:22 | `renders/01-velvet-pocket.wav` — a slow, warm pocket in E dorian; the energy rises strongly across the form (Δ 0.58) |
| 2 | SNOWFALL CARAVAN | Nordic folk lullaby | D major | 3/4 | 78 | 1:23 | `renders/02-snowfall-caravan.wav` — a gentle 3/4 lullaby in D major at 78 BPM |
| 3 | MIRAGE RUNNER | Desert surf rock | A bhairav | 4/4 | 136 | 1:11 | `renders/03-mirage-runner.wav` — surf drive in the A bhairav scale, 136 BPM |
| 4 | CATHEDRAL CLOCKWORK | Baroque organ toccata | C harmonic minor | 4/4 | 104 | 1:18 | `renders/04-cathedral-clockwork.wav` — organ toccata motion in C harmonic minor |
| 5 | GLASS RAIN | Liquid drum & bass | F minor | 4/4 | 172 | 1:01 | `renders/05-glass-rain.wav` — fast 172 BPM liquid DnB; a full melody across the track (coverage 1.00) |
| 6 | MORNING TRAIN | Gospel soul stampede | Bb major | 4/4 | 96 | 1:23 | `renders/06-morning-train.wav` — bright gospel soul in Bb major; the loudest RMS of the album (0.2709) |
| 7 | MIDNIGHT CAROUSEL | Jazz waltz noir | C minor | 3/4 | 92 | 1:24 | `renders/07-midnight-carousel.wav` — a 3/4 jazz waltz in C minor with a noir mood |
| 8 | MIRCHI DISCO | Bollywood strings disco | D mixolydian | 4/4 | 124 | 1:13 | `renders/08-mirchi-disco.wav` — string-led disco in D mixolydian at 124 BPM |
| 9 | DEEP BLUE HUSH | Ambient whale song | G major | 4/4 | 64 | 1:38 | `renders/09-deep-blue-hush.wav` — the slowest and longest track: 64 BPM, 97.5 s, wide open space |
| 10 | SOL DE MIAMI | Afro-Cuban son montuno | F major | 4/4 | 104 | 1:16 | `renders/10-sol-de-miami.wav` — son montuno rhythm in F major; the sparsest melody of the album (256 notes) |
| 11 | CHROME DISTRICT | Cyberpunk industrial techno | G phrygian | 4/4 | 138 | 1:04 | `renders/11-chrome-district.wav` — hard 138 BPM techno in G phrygian; full melody coverage |
| 12 | CREEK RUNNER | Bluegrass barn burner | A major | 4/4 | 144 | 1:07 | `renders/12-creek-runner.wav` — fast bluegrass in a dry room; the cleanest clash score (0.115) |
| 13 | BLUE CROWBAR | Spy thriller brass chase | G harmonic minor | 4/4 | 118 | 1:17 | `renders/13-blue-crowbar.wav` — brass chase in G harmonic minor at 118 BPM |
| 14 | STARBURST LULLABY | Dream-pop waltz | F# major | 3/4 | 96 | 1:23 | `renders/14-starburst-lullaby.wav` — a dream-pop waltz in F# major |
| 15 | CORDOBA EMBER | Flamenco rumba | E phrygian | 4/4 | 112 | 1:11 | `renders/15-cordoba-ember.wav` — flamenco rumba pulse in E phrygian |
| 16 | ORBITAL BOSSA | Lo-fi cosmic bossa | B minor | 4/4 | 80 | 1:30 | `renders/16-orbital-bossa.wav` — a slow, spacey bossa nova in B minor |
| 17 | CATHEDRAL LIGHT | Trance cathedral euphoria | A minor | 4/4 | 136 | 1:16 | `renders/17-cathedral-light.wav` — trance in a cathedral space; full melody coverage at 136 BPM |
| 18 | KYOTO RAIN GARDEN | Japanese koto & shamisen chamber | A minor pentatonic | 4/4 | 84 | 1:23 | `renders/18-kyoto-rain-garden.wav` — koto and shamisen chamber piece in A minor pentatonic |
| 19 | FLASHPOINT | Melodic hardcore anthem | D minor | 4/4 | 174 | 1:03 | `renders/19-flashpoint.wav` — the fastest track: melodic hardcore at 174 BPM in D minor |
| 20 | RIVER OF DRUMS | West African highlife 6/8 | G major | 6/8 | 112 | 1:11 | `renders/20-river-of-drums.wav` — highlife in 6/8 in G major; drum-led drive |

## How the album covers the studio

- 20 scripts, 20 compiled songs, 20 reports, 20 briefs
- 56 of 56 instruments, 15 patterns, 8 modes, 3 meters (3/4, 4/4, 6/8), 6 spaces
- 10 ensembles
- Every track passes the final gate in `final-gates.json`: duration 60–120 s,
  pitched notes 200–600, melody coverage ≥ 0.70, energy Δ ≥ 0.20, no silent
  bars, no out-of-range notes, clash ≤ 0.45

## Rebuild and check

```bash
# one track
npm run deck -- script samples/20-track-album/scripts/01-velvet-pocket.json \
  --out samples/20-track-album/songs/01-velvet-pocket.json --auto-repair
npm run deck -- render samples/20-track-album/songs/01-velvet-pocket.json \
  --out samples/20-track-album/renders --name 01-velvet-pocket --midi

# all 20 tracks
node samples/20-track-album/build-album.mjs build --from 1 --to 20 --force
node samples/20-track-album/build-album.mjs gates
```

All renders were checked by measurement (level, peak, loudness, length, note
count, clash, melody coverage, energy contrast). No track was judged by ear in
this repository; use this guide and your own ears for the final call.
