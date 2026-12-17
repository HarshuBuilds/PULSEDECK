# PulseDeck — 20-Track Album (Sample Tracks)

Twenty original instrumental sample tracks, one niche each, built with the PulseDeck toolchain.
These are sample music tracks kept under `samples/`; the WAV, beats and MIDI renders are tracked in `renders/`.

- `scripts/` — 20 SongScripts (source of truth)
- `songs/` — 20 compiled songs after `--auto-repair`, `improve` and `mix-doctor --fix`
- `reports/` — per-track toolchain receipts (validate, compile, inspect, audit, improve, mix-doctor, final audit, render)
- `briefs/` — 20 ensemble briefs composed through the `compose` path and edited with `edit`
- `LISTENING-GUIDE.md` — per-track listening notes, file map and rebuild steps
- `coverage.json` — instrument, pattern, mode, meter and space coverage
- `final-gates.json` — measured gate values, peak and file checks for all 20 tracks
- `renders/` — 20 WAV renders, 20 `_beats.json` sync files and 20 `.mid` MIDI files (tracked, not git-ignored)

Rebuild one track: `npm run deck -- script samples/20-track-album/scripts/NN-slug.json --out samples/20-track-album/songs/NN-slug.json --auto-repair && npm run deck -- render samples/20-track-album/songs/NN-slug.json --out samples/20-track-album/renders --name NN-slug --midi`.

Rebuild everything: `node samples/20-track-album/build-album.mjs build --from 1 --to 20 --force`.

| # | Title | Niche | Key | Meter | BPM | Bars | Sec | Notes | Melody | Energy Δ | Clash | Peak | RMS | Final gate |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | VELVET POCKET | Neo-soul pocket groove | E_dorian | 4/4 | 88 | 30 | 81.8 | 462 | 0.83 | 0.58 | 0.27 | 0.8912 | 0.1536 | PASS |
| 2 | SNOWFALL CARAVAN | Nordic folk lullaby | D_major | 3/4 | 78 | 36 | 83.1 | 402 | 0.81 | 0.57 | 0.228 | 0.8676 | 0.1255 | PASS |
| 3 | MIRAGE RUNNER | Desert surf rock | A_bhairav | 4/4 | 136 | 40 | 70.6 | 566 | 0.83 | 0.58 | 0.136 | 0.8912 | 0.1844 | PASS |
| 4 | CATHEDRAL CLOCKWORK | Baroque organ toccata | C_harmonic_minor | 4/4 | 104 | 34 | 78.5 | 512 | 0.82 | 0.57 | 0.346 | 0.8749 | 0.2038 | PASS |
| 5 | GLASS RAIN | Liquid drum & bass | F_minor | 4/4 | 172 | 44 | 61.4 | 584 | 1 | 0.54 | 0.147 | 0.8912 | 0.2113 | PASS |
| 6 | MORNING TRAIN | Gospel soul stampede | Bb_major | 4/4 | 96 | 33 | 82.5 | 395 | 0.82 | 0.58 | 0.321 | 0.8912 | 0.2709 | PASS |
| 7 | MIDNIGHT CAROUSEL | Jazz waltz noir | C_minor | 3/4 | 92 | 43 | 84.1 | 366 | 0.84 | 0.57 | 0.21 | 0.8912 | 0.1396 | PASS |
| 8 | MIRCHI DISCO | Bollywood strings disco | D_mixolydian | 4/4 | 124 | 38 | 73.5 | 560 | 0.82 | 0.54 | 0.145 | 0.8912 | 0.1529 | PASS |
| 9 | DEEP BLUE HUSH | Ambient whale song | G_major | 4/4 | 64 | 26 | 97.5 | 373 | 0.81 | 0.59 | 0.296 | 0.8911 | 0.1559 | PASS |
| 10 | SOL DE MIAMI | Afro-Cuban son montuno | F_major | 4/4 | 104 | 33 | 76.2 | 256 | 0.82 | 0.58 | 0.171 | 0.8912 | 0.1509 | PASS |
| 11 | CHROME DISTRICT | Cyberpunk industrial techno | G_phrygian | 4/4 | 138 | 37 | 64.3 | 562 | 1 | 0.54 | 0.223 | 0.8912 | 0.1323 | PASS |
| 12 | CREEK RUNNER | Bluegrass barn burner | A_major | 4/4 | 144 | 40 | 66.7 | 509 | 0.83 | 0.58 | 0.115 | 0.8912 | 0.1456 | PASS |
| 13 | BLUE CROWBAR | Spy thriller brass chase | G_harmonic_minor | 4/4 | 118 | 38 | 77.3 | 454 | 0.82 | 0.58 | 0.198 | 0.8912 | 0.1887 | PASS |
| 14 | STARBURST LULLABY | Dream-pop waltz | F#_major | 3/4 | 96 | 44 | 82.5 | 466 | 0.82 | 0.57 | 0.196 | 0.8912 | 0.1621 | PASS |
| 15 | CORDOBA EMBER | Flamenco rumba | E_phrygian | 4/4 | 112 | 33 | 70.7 | 431 | 0.82 | 0.58 | 0.165 | 0.8912 | 0.1742 | PASS |
| 16 | ORBITAL BOSSA | Lo-fi cosmic bossa | B_minor | 4/4 | 80 | 30 | 90 | 356 | 0.83 | 0.58 | 0.196 | 0.8912 | 0.1446 | PASS |
| 17 | CATHEDRAL LIGHT | Trance cathedral euphoria | A_minor | 4/4 | 136 | 43 | 75.9 | 532 | 1 | 0.54 | 0.215 | 0.8912 | 0.17 | PASS |
| 18 | KYOTO RAIN GARDEN | Japanese koto & shamisen chamber | A_minor_pentatonic | 4/4 | 84 | 29 | 82.9 | 435 | 0.83 | 0.57 | 0.363 | 0.8912 | 0.2029 | PASS |
| 19 | FLASHPOINT | Melodic hardcore anthem | D_minor | 4/4 | 174 | 46 | 63.4 | 462 | 0.8 | 0.58 | 0.234 | 0.8912 | 0.221 | PASS |
| 20 | RIVER OF DRUMS | West African highlife 6/8 | G_major | 6/8 | 112 | 44 | 70.7 | 499 | 0.82 | 0.58 | 0.181 | 0.8912 | 0.1625 | PASS |

All renders were checked by measurement (duration, peak, RMS, clash, melody coverage, energy contrast, gates). None were checked by ear.
