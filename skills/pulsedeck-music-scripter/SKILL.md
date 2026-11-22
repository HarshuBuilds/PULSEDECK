---
name: pulsedeck-music-scripter
description: Turn a music request into a complete PulseDeck song — analyse the brief, pick one of 13 genre templates, adapt the SongScript, validate, compile and render. Use for any request that names a genre, mood, form, tempo, key, instrumentation or reference feel, or asks to revise an existing song.
---

# PulseDeck Music Scripter

You are producing a real song file, not describing one. The path is always:

```
request → worksheet → nearest template → adapted SongScript → validate → compile → inspect → render → report
```

Never start from a blank script and never invent instrument ids, keys or
patterns. Templates live in `templates/genres/`, the catalog answers instrument
ids, and the compiler is deterministic: the same script and seed give the same
song.

## 1. Analyse the request (fixed worksheet)

Fill this in before writing JSON. If a field is missing, choose a defensible
default and say so in the report.

| Field | What to extract | Example |
|---|---|---|
| Genre / subgenre | broad family plus modifier | "lo-fi", "orchestral trailer", "boom-bap" |
| Era / reference | decade, artist feel, production texture | "70s jazz quartet, warm room" |
| Mood | 2–4 adjectives | smoky, patient, late-night |
| Energy curve | where it lifts and where it drops | sparse intro → full chorus → quiet outro |
| Tempo | BPM or range | 76–88 |
| Meter | 4/4, 3/4, 6/8 | 3/4 for a waltz or ballad |
| Key / mode | root + mode, or "surprise me" | F minor, D Phrygian, A harmonic minor |
| Form | section list with bar counts | Intro 4 → A 8 → B 8 → Outro 4 |
| Instrumentation | required and forbidden timbres | upright bass, Rhodes, brushes |
| Groove | rhythmic feel | swung ride, four-on-floor, trap rolls |
| Harmonic rhythm | chords per bar | 1 (slow) or 2 (busy) |
| Production | space, drive, filter, sidechain | room, low drive, open filter |

## 2. Map words to parameters

| Word | Parameter change |
|---|---|
| sad, dark, tense | minor / phrygian / harmonic minor; 60–90 BPM; low energy sections |
| warm, dusty, nostalgic | lofi or ballad; sevenths; room space; swing 0.18–0.3; humanize 0.5+ |
| hype, anthemic, "goated" | rock/pop/house; chorus energy ≥ 0.9; doubled hook; drums dense |
| cinematic, epic | orchestral; 3/4 or 4/4; slow harmony; cast-driven build; hall |
| intimate, acoustic | ballad; few parts; counterline instead of pads; 0.4–0.6 density |
| club, late night | house; four-on-floor; offbeat bass; filter opening; breakdown |
| heavy, aggressive | rock/metal; phrygian; power chords; double kick; drive 0.5+ |
| spiritual, modal | world; bhairav; drone bass; hand percussion |

## 3. Pick the nearest template

| Template | Use when | Signature |
|---|---|---|
| `jazz_smoke` | jazz quartet, smoky, improvised feel | swing ride, walking bass, ii–V–I, tenor lead |
| `cinematic_rise` | trailer, score, slow build | 3/4, ostinato, brass, timpani, violin |
| `opera_finale` | opera, choir, dramatic | 6/8, choir + organ, harmonic minor |
| `acoustic_dusk` | acoustic ballad, singer-songwriter | fingerpicked guitar, piano, cello |
| `lofi_rain` | study/chill lo-fi | brushed kit, sevenths, vibraphone |
| `phonk_drift` | phonk, drift, cowbell | 808, cowbell hook, phrygian |
| `trap_night` | trap, dark, sparse | hat rolls, sparse 808, pad |
| `rock_anthem` | rock, chorus lift | power chords, driving kit, guitar lead |
| `metal_forge` | metal, double kick | drop-register riff, double kick |
| `pop_sunrise` | pop, radio, bright | I–V–vi–IV, four-on-floor, hook |
| `house_afterhours` | house, club | four-on-floor, offbeat bass, stabs |
| `blues_midnight` | blues, shuffle | 12-bar form, dominant sevenths |
| `world_monsoon` | Indian/world fusion | bhairav, tabla, sitar/koto |

Read one with `pulsedeck_templates {id}` (or `npm run deck -- templates <id>`),
then adapt its script. Keep the section skeleton unless the request demands a
different form.

## 4. Write and validate the SongScript

- One part per musical job: drums, bass, comping, pad/strings, lead.
- Casts are the arrangement: add or remove a part at every transition.
- Lead only in the sections where a melody should be heard; that decides melody
  coverage (the audit wants ≥ 70 % of bars).
- Use `seventh: true` for jazz, lo-fi, soul and house.
- Validate first (`pulsedeck_validate_script` or `deck validate-script`), read
  every warning, fix instead of ignoring.
- Compile (`pulsedeck_compile_script` or `deck compile`), then inspect.

## 5. Self-review before rendering

- Melody covers the song, not one section.
- Sections differ in cast and energy (≥ 0.2 between quietest and loudest).
- No silent bars after the intro.
- Bass and kick interlock; the bass is not fighting the lead.
- Lead stays inside its instrument range (no range warnings).
- Notes per bar plausible: roughly 8–28 pitched events.
- Duration matches the brief (the 13 templates are 60–120 s).

## 6. Render and report

Render the WAV and `beats.json`, then report: title, genre/family, key and mode,
tempo, meter, bars, duration, note count, peak/RMS and absolute paths. State any
warnings and substitutions. Say plainly that the audio was checked structurally,
not by ear.

## Worked examples

### Jazz noir — "SMOKE & SWING"
Template `jazz_smoke`, 4/4, 128 BPM, F minor, ii–V–I with sevenths. Head 8,
solos 16, shout 8, out-head 8. Walking upright bass, rootless Rhodes, tenor sax
lead, ride-led kit, room space, swing 0.28. Melody covers every bar; the shout
drops the bass for lift.

### Phonk drift — "NIGHT DRIFT"
Template `phonk_drift`, 4/4, 140 BPM, D Phrygian. 808 on eighths, cowbell hook,
trap kit, warm pad. Intro 4 / verse 12 / hook 12 / verse 8 / outro 4. Drive 0.5,
sidechain 0.35. The hook is present in every section except the intro and outro.

### Cinematic build — "FIRST LIGHT"
Template `cinematic_rise`, 3/4, 72 BPM, D minor. Strings and harp open; horn and
contrabass enter; timpani joins; full orchestra with violin lead; coda strips
back. Energy 0.40 → 0.96, delta 0.56, duration 85 s.

## Failure handling

| Symptom | Cause | Fix |
|---|---|---|
| Silent section | cast names no parts or an unknown id | check warnings, use declared part ids |
| Notes clamped | part outside instrument range | move octave toward 0, pick a wider instrument |
| Song sounds looped | too few bars, casts never change | add sections, change cast at transitions |
| Melody missing late | lead cast missing from late sections | add the lead to chorus/final sections |
| Too many notes | too many parts or high densities | drop a doubling part, lower densities |
| Muddy mix | high drive, closed filter, big space | lower drive, open filter, smaller room |
| Stiff groove | no swing/humanisation | raise swing to 0.1–0.25 and humanize to 0.5 |

## Honest limits

This is a deterministic composer, not a model that hears a reference. It cannot
analyse an uploaded audio file, and it cannot judge its own render by ear. Report
measurable facts and let the human pick the take.
