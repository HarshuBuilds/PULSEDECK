# PulseDeck — 50-Track Album

Fifty original instrumental tracks, one niche each, built with the PulseDeck toolchain.

- `scripts/` — 50 SongScripts (source of truth)
- `songs/` — 50 compiled songs after `--auto-repair` and `improve`
- `reports/` — per-track toolchain receipts (validate, compile, inspect, audit, improve, mix-doctor, render)
- `briefs/` — 13 ensemble briefs composed through the `compose` path and edited with `edit`
- `coverage.json` — instrument, pattern, mode, meter and space coverage
- Renders (WAV, beats.json, MIDI) live in `.pulsedeck/renders/50/`

| # | Title | Niche | Key | Meter | BPM | Bars | Sec | Notes | Clash | Peak | RMS |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | BIRD AT NOON | Bebop swing | Bb_major | 4/4 | 168 | 49 | 70 | 531 | 0.236 | 0.8912 | 0.1541 |
| 2 | BLUE GLASS | Cool jazz | E_dorian | 4/4 | 108 | 39 | 86.7 | 383 | 0.182 | 0.8912 | 0.1432 |
| 3 | GREEN TIDE | Bossa nova | D_major | 4/4 | 112 | 40 | 85.7 | 395 | 0.14 | 0.8912 | 0.1203 |
| 4 | GREASE CIRCUIT | Jazz-funk fusion | G_dorian | 4/4 | 124 | 42 | 81.3 | 551 | 0.156 | 0.8912 | 0.1897 |
| 5 | COPPER KEYS | Ragtime / stride | C_major | 4/4 | 140 | 42 | 72 | 419 | 0.085 | 0.8912 | 0.1436 |
| 6 | SILK FUGUE | Baroque counterpoint | A_minor | 4/4 | 96 | 33 | 82.5 | 563 | 0.266 | 0.8912 | 0.1872 |
| 7 | SNOW WALTZ | Romantic piano waltz | F_minor | 3/4 | 88 | 41 | 83.9 | 531 | 0.305 | 0.8912 | 0.2458 |
| 8 | GLASS MINUET | Neoclassical chamber | G_major | 3/4 | 84 | 40 | 85.7 | 532 | 0.367 | 0.8912 | 0.1832 |
| 9 | LA LUNA CADUTA | Opera aria finale | D_harmonic_minor | 4/4 | 76 | 27 | 85.3 | 225 | 0.416 | 0.8912 | 0.223 |
| 10 | RED HEEL | Chamber tango | E_minor | 4/4 | 96 | 33 | 82.5 | 477 | 0.167 | 0.8912 | 0.1609 |
| 11 | FIRST LIGHT | Epic cinematic rise | D_major | 3/4 | 72 | 34 | 85 | 415 | 0.18 | 0.8912 | 0.1756 |
| 12 | ONE-WAY STREET | Film noir mystery | C_minor | 4/4 | 92 | 32 | 83.5 | 315 | 0.272 | 0.8912 | 0.1624 |
| 13 | ORBIT SLEEP | Sci-fi ambient score | A_minor | 4/4 | 68 | 26 | 91.8 | 274 | 0.336 | 0.8912 | 0.1174 |
| 14 | IRON BOOTS | War drums march | C_minor | 4/4 | 116 | 37 | 76.6 | 310 | 0.329 | 0.8912 | 0.2106 |
| 15 | TINY LANTERN | Fairy-tale music box | F_major | 3/4 | 92 | 43 | 84.1 | 489 | 0.394 | 0.8912 | 0.142 |
| 16 | IRON HORIZON | Arena rock anthem | E_minor | 6/8 | 128 | 46 | 64.7 | 670 | 0.396 | 0.8912 | 0.2918 |
| 17 | GLASS ODYSSEY | Progressive rock 6/8 | D_minor | 6/8 | 124 | 55 | 79.8 | 740 | 0.343 | 0.8912 | 0.2222 |
| 18 | SKATE PARK RADIO | Pop-punk | A_major | 4/4 | 164 | 42 | 61.5 | 640 | 0.106 | 0.8912 | 0.189 |
| 19 | SOFT STATIC | Shoegaze wall | C_major | 4/4 | 108 | 38 | 84.4 | 293 | 0.302 | 0.8912 | 0.1846 |
| 20 | DUST AND WHISKEY | Blues rock | E_minor | 4/4 | 116 | 39 | 80.7 | 472 | 0.2 | 0.8912 | 0.1539 |
| 21 | ANVIL HEART | Heavy metal | F_phrygian | 4/4 | 148 | 43 | 69.7 | 607 | 0.248 | 0.8912 | 0.2243 |
| 22 | ASH CATHEDRAL | Doom metal | A_phrygian | 4/4 | 76 | 37 | 116.8 | 273 | 0.266 | 0.8912 | 0.1727 |
| 23 | HORN AND HAMMER | Folk metal | D_dorian | 6/8 | 136 | 50 | 66.2 | 631 | 0.167 | 0.8912 | 0.1745 |
| 24 | STEEL LUNG | Industrial metal | E_phrygian | 4/4 | 132 | 42 | 76.4 | 588 | 0.147 | 0.8912 | 0.1507 |
| 25 | LAST EMBER | Metal ballad | B_minor | 4/4 | 84 | 36 | 102.9 | 560 | 0.223 | 0.8912 | 0.1449 |
| 26 | GOLDEN HOUR | Pop | C_major | 4/4 | 118 | 40 | 81.4 | 633 | 0.268 | 0.8912 | 0.2047 |
| 27 | PORCH LIGHT | Acoustic ballad | G_major | 4/4 | 94 | 33 | 84.3 | 483 | 0.153 | 0.8912 | 0.1015 |
| 28 | TOKYO TAPE | City pop | A_major | 4/4 | 110 | 34 | 74.2 | 606 | 0.289 | 0.8912 | 0.1921 |
| 29 | NEON BUBBLEGUM | Synth-pop | F_major | 4/4 | 120 | 40 | 80 | 766 | 0.2 | 0.8912 | 0.2226 |
| 30 | HONEY STATIC | R&B slow jam | E_minor | 4/4 | 88 | 31 | 84.5 | 348 | 0.286 | 0.8912 | 0.1793 |
| 31 | AFTERHOURS | House | A_minor | 4/4 | 124 | 42 | 81.3 | 813 | 0.194 | 0.8912 | 0.1934 |
| 32 | CONCRETE BLOOM | Melodic techno | C_minor | 4/4 | 126 | 44 | 83.8 | 542 | 0.207 | 0.8912 | 0.1773 |
| 33 | LIFT OFF | Trance anthem | B_minor | 4/4 | 138 | 44 | 76.5 | 851 | 0.189 | 0.8912 | 0.1982 |
| 34 | PAPER PLANES | Drum & bass | E_minor | 4/4 | 174 | 45 | 62.1 | 567 | 0.247 | 0.8912 | 0.2265 |
| 35 | NIGHT RIDER 84 | Synthwave | F#_minor | 4/4 | 112 | 39 | 83.6 | 776 | 0.221 | 0.8912 | 0.2062 |
| 36 | NEON DRIFT | Phonk | D_phrygian | 4/4 | 142 | 40 | 67.6 | 557 | 0.26 | 0.8912 | 0.2002 |
| 37 | LATE NIGHT MOTION | Trap | G_minor | 4/4 | 140 | 44 | 75.4 | 347 | 0.209 | 0.8912 | 0.1934 |
| 38 | DUSTY CRATE | Boom-bap hip-hop | F_minor | 4/4 | 90 | 32 | 85.3 | 308 | 0.162 | 0.8912 | 0.1354 |
| 39 | COLD PLATE | Drill | C_minor | 4/4 | 142 | 41 | 69.3 | 586 | 0.152 | 0.8912 | 0.214 |
| 40 | RAIN ON THE TAPE | Lo-fi | F_minor | 4/4 | 82 | 29 | 84.9 | 284 | 0.2 | 0.8912 | 0.1353 |
| 41 | SAFFRON MIRAGE | World / monsoon fusion | C_bhairav | 4/4 | 106 | 29 | 65.7 | 591 | 0.331 | 0.8912 | 0.1717 |
| 42 | MONSOON LETTER | Indo raga fusion | D_bhairav | 4/4 | 100 | 36 | 86.4 | 520 | 0.26 | 0.8912 | 0.1244 |
| 43 | ACCRA SUNRISE | Afrobeat / highlife | G_major | 4/4 | 114 | 39 | 82.1 | 633 | 0.146 | 0.8912 | 0.1789 |
| 44 | GREEN HILLS | Celtic folk jig | D_major | 6/8 | 126 | 55 | 78.6 | 521 | 0.145 | 0.8912 | 0.178 |
| 45 | MOON OVER KYOTO | Japanese koto | A_minor_pentatonic | 4/4 | 88 | 38 | 103.6 | 560 | 0.252 | 0.8912 | 0.1217 |
| 46 | MIRROR BALL | Funk / disco | D_mixolydian | 4/4 | 118 | 40 | 81.4 | 504 | 0.248 | 0.8912 | 0.2292 |
| 47 | SUNDAY GOLD | Gospel / soul | G_major | 4/4 | 86 | 30 | 83.7 | 360 | 0.253 | 0.8912 | 0.2282 |
| 48 | BASS CHOIR | Reggae / dub | A_minor | 4/4 | 78 | 29 | 89.2 | 298 | 0.169 | 0.8912 | 0.2001 |
| 49 | RED ROAD | Country / bluegrass | G_major | 4/4 | 128 | 36 | 67.5 | 637 | 0.132 | 0.8912 | 0.1617 |
| 50 | SLOW COMET | Ambient drone / space | C_major | 4/4 | 64 | 25 | 93.8 | 303 | 0.459 | 0.8912 | 0.183 |

All renders were checked by measurement (duration, peak, RMS, clash, gates). None were checked by ear.
