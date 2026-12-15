# PulseDeck — 50-Track Album (Sample Tracks)

Fifty original instrumental sample tracks, one niche each, built with the PulseDeck toolchain.
These are sample music tracks kept under `samples/`; the WAV, beats and MIDI renders are tracked in `renders/`.

- `scripts/` — 50 SongScripts (source of truth)
- `songs/` — 50 compiled songs after `--auto-repair` and `improve`
- `reports/` — per-track toolchain receipts (validate, compile, inspect, audit, improve, mix-doctor, render)
- `briefs/` — 13 ensemble briefs composed through the `compose` path and edited with `edit`
- `coverage.json` — instrument, pattern, mode, meter and space coverage
- `final-gates.json` — measured gate values, peak and file checks for all 50 tracks
- `renders/` — 50 WAV renders, 50 `_beats.json` sync files and 50 `.mid` MIDI files (tracked, not git-ignored)

Rebuild one track: `npm run deck -- script samples/50-track-album/scripts/NN-slug.json --out samples/50-track-album/songs/NN-slug.json --auto-repair && npm run deck -- render samples/50-track-album/songs/NN-slug.json --out samples/50-track-album/renders --name NN-slug --midi`.

Rebuild everything: `node samples/50-track-album/build-album.mjs build --from 1 --to 50 --force`.

| # | Title | Niche | Key | Meter | BPM | Bars | Sec | Notes | Clash | Peak | RMS | Final gate |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | BIRD AT NOON | Bebop swing | Bb_major | 4/4 | 168 | 49 | 70 | 531 | 0.257 | 0.8912 | 0.1578 | PASS |
| 2 | BLUE GLASS | Cool jazz | E_dorian | 4/4 | 108 | 39 | 86.7 | 382 | 0.173 | 0.8912 | 0.1477 | PASS |
| 3 | GREEN TIDE | Bossa nova | D_major | 4/4 | 112 | 40 | 85.7 | 318 | 0.119 | 0.8912 | 0.1251 | PASS |
| 4 | GREASE CIRCUIT | Jazz-funk fusion | G_dorian | 4/4 | 124 | 42 | 81.3 | 550 | 0.186 | 0.8912 | 0.212 | PASS |
| 5 | COPPER KEYS | Ragtime / stride | C_major | 4/4 | 140 | 42 | 72 | 372 | 0.158 | 0.8912 | 0.1781 | PASS |
| 6 | SILK FUGUE | Baroque counterpoint | A_minor | 4/4 | 96 | 33 | 82.5 | 505 | 0.284 | 0.8912 | 0.2067 | PASS |
| 7 | SNOW WALTZ | Romantic piano waltz | F_minor | 3/4 | 88 | 41 | 83.9 | 432 | 0.248 | 0.8912 | 0.2379 | PASS |
| 8 | GLASS MINUET | Neoclassical chamber | G_major | 3/4 | 84 | 40 | 85.7 | 469 | 0.386 | 0.8912 | 0.2018 | PASS |
| 9 | LA LUNA CADUTA | Opera aria finale | D_harmonic_minor | 4/4 | 76 | 27 | 85.3 | 224 | 0.428 | 0.8912 | 0.2295 | PASS |
| 10 | RED HEEL | Chamber tango | E_minor | 4/4 | 96 | 33 | 82.5 | 421 | 0.307 | 0.8912 | 0.2055 | PASS |
| 11 | FIRST LIGHT | Epic cinematic rise | D_major | 3/4 | 72 | 34 | 85 | 340 | 0.218 | 0.8912 | 0.165 | PASS |
| 12 | ONE-WAY STREET | Film noir mystery | C_minor | 4/4 | 92 | 32 | 83.5 | 312 | 0.16 | 0.8912 | 0.1419 | PASS |
| 13 | ORBIT SLEEP | Sci-fi ambient score | A_minor | 4/4 | 68 | 26 | 91.8 | 218 | 0.223 | 0.8912 | 0.1256 | PASS |
| 14 | IRON BOOTS | War drums march | C_minor | 4/4 | 116 | 37 | 76.6 | 310 | 0.329 | 0.8912 | 0.2106 | PASS |
| 15 | TINY LANTERN | Fairy-tale music box | F_major | 3/4 | 92 | 43 | 84.1 | 397 | 0.304 | 0.8912 | 0.1304 | PASS |
| 16 | IRON HORIZON | Arena rock anthem | E_minor | 6/8 | 128 | 46 | 64.7 | 476 | 0.299 | 0.8912 | 0.2598 | PASS |
| 17 | GLASS ODYSSEY | Progressive rock 6/8 | D_minor | 6/8 | 124 | 55 | 79.8 | 512 | 0.274 | 0.8912 | 0.1993 | PASS |
| 18 | SKATE PARK RADIO | Pop-punk | A_major | 4/4 | 164 | 42 | 61.5 | 368 | 0.159 | 0.8912 | 0.1582 | PASS |
| 19 | SOFT STATIC | Shoegaze wall | C_major | 4/4 | 108 | 38 | 84.4 | 293 | 0.208 | 0.8912 | 0.1384 | PASS |
| 20 | DUST AND WHISKEY | Blues rock | E_minor | 4/4 | 116 | 39 | 80.7 | 476 | 0.22 | 0.8912 | 0.1599 | PASS |
| 21 | ANVIL HEART | Heavy metal | F_phrygian | 4/4 | 148 | 43 | 69.7 | 341 | 0.213 | 0.8912 | 0.1812 | PASS |
| 22 | ASH CATHEDRAL | Doom metal | A_phrygian | 4/4 | 76 | 37 | 116.8 | 273 | 0.138 | 0.8912 | 0.1655 | PASS |
| 23 | HORN AND HAMMER | Folk metal | D_dorian | 6/8 | 136 | 50 | 66.2 | 417 | 0.163 | 0.8912 | 0.1496 | PASS |
| 24 | STEEL LUNG | Industrial metal | E_phrygian | 4/4 | 132 | 42 | 76.4 | 588 | 0.214 | 0.8912 | 0.1482 | PASS |
| 25 | LAST EMBER | Metal ballad | B_minor | 4/4 | 84 | 36 | 102.9 | 475 | 0.255 | 0.8912 | 0.1402 | PASS |
| 26 | GOLDEN HOUR | Pop | C_major | 4/4 | 118 | 40 | 81.4 | 357 | 0.223 | 0.8912 | 0.1716 | PASS |
| 27 | PORCH LIGHT | Acoustic ballad | G_major | 4/4 | 94 | 33 | 84.3 | 387 | 0.135 | 0.8896 | 0.0995 | PASS |
| 28 | TOKYO TAPE | City pop | A_major | 4/4 | 110 | 34 | 74.2 | 381 | 0.216 | 0.8912 | 0.1776 | PASS |
| 29 | NEON BUBBLEGUM | Synth-pop | F_major | 4/4 | 120 | 40 | 80 | 295 | 0.233 | 0.8912 | 0.196 | PASS |
| 30 | HONEY STATIC | R&B slow jam | E_minor | 4/4 | 88 | 31 | 84.5 | 348 | 0.274 | 0.8912 | 0.1542 | PASS |
| 31 | AFTERHOURS | House | A_minor | 4/4 | 124 | 42 | 81.3 | 328 | 0.256 | 0.8912 | 0.2053 | PASS |
| 32 | CONCRETE BLOOM | Melodic techno | C_minor | 4/4 | 126 | 44 | 83.8 | 439 | 0.201 | 0.8912 | 0.1829 | PASS |
| 33 | LIFT OFF | Trance anthem | B_minor | 4/4 | 138 | 44 | 76.5 | 325 | 0.266 | 0.8912 | 0.1884 | PASS |
| 34 | PAPER PLANES | Drum & bass | E_minor | 4/4 | 174 | 45 | 62.1 | 566 | 0.201 | 0.8912 | 0.2265 | PASS |
| 35 | NIGHT RIDER 84 | Synthwave | F#_minor | 4/4 | 112 | 39 | 83.6 | 304 | 0.248 | 0.8912 | 0.1993 | PASS |
| 36 | NEON DRIFT | Phonk | D_phrygian | 4/4 | 142 | 40 | 67.6 | 557 | 0.266 | 0.8912 | 0.2003 | PASS |
| 37 | LATE NIGHT MOTION | Trap | G_minor | 4/4 | 140 | 44 | 75.4 | 345 | 0.188 | 0.8912 | 0.1947 | PASS |
| 38 | DUSTY CRATE | Boom-bap hip-hop | F_minor | 4/4 | 90 | 32 | 85.3 | 312 | 0.191 | 0.8912 | 0.1385 | PASS |
| 39 | COLD PLATE | Drill | C_minor | 4/4 | 142 | 41 | 69.3 | 448 | 0.085 | 0.8912 | 0.2176 | PASS |
| 40 | RAIN ON THE TAPE | Lo-fi | F_minor | 4/4 | 82 | 29 | 84.9 | 284 | 0.197 | 0.8912 | 0.1341 | PASS |
| 41 | SAFFRON MIRAGE | World / monsoon fusion | C_bhairav | 4/4 | 106 | 29 | 65.7 | 394 | 0.278 | 0.8912 | 0.1321 | PASS |
| 42 | MONSOON LETTER | Indo raga fusion | D_bhairav | 4/4 | 100 | 36 | 86.4 | 433 | 0.207 | 0.8912 | 0.108 | PASS |
| 43 | ACCRA SUNRISE | Afrobeat / highlife | G_major | 4/4 | 114 | 39 | 82.1 | 395 | 0.254 | 0.8912 | 0.1752 | PASS |
| 44 | GREEN HILLS | Celtic folk jig | D_major | 6/8 | 126 | 55 | 78.6 | 521 | 0.183 | 0.8912 | 0.181 | PASS |
| 45 | MOON OVER KYOTO | Japanese koto | A_minor_pentatonic | 4/4 | 88 | 38 | 103.6 | 480 | 0.208 | 0.8912 | 0.1294 | PASS |
| 46 | MIRROR BALL | Funk / disco | D_mixolydian | 4/4 | 118 | 40 | 81.4 | 504 | 0.158 | 0.8912 | 0.2191 | PASS |
| 47 | SUNDAY GOLD | Gospel / soul | G_major | 4/4 | 86 | 30 | 83.7 | 360 | 0.341 | 0.8912 | 0.2545 | PASS |
| 48 | BASS CHOIR | Reggae / dub | A_minor | 4/4 | 78 | 29 | 89.2 | 298 | 0.165 | 0.8912 | 0.2089 | PASS |
| 49 | RED ROAD | Country / bluegrass | G_major | 4/4 | 128 | 36 | 67.5 | 415 | 0.143 | 0.8912 | 0.1649 | PASS |
| 50 | SLOW COMET | Ambient drone / space | C_major | 4/4 | 64 | 25 | 93.8 | 248 | 0.341 | 0.8912 | 0.1181 | PASS |

All renders were checked by measurement (duration, peak, RMS, clash, gates). None were checked by ear.
