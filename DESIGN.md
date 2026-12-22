---
name: PulseDeck
description: A local-first music studio that AI agents can play — measured in the browser, never uploaded.
colors:
  page: "#0a0b0f"
  panel: "#101218"
  raised: "#16191f"
  well: "#0b0d11"
  hairline: "#21242c"
  ink: "#f2f3f7"
  ink-2: "#a8adba"
  ink-3: "#7b818f"
  accent: "#ff4500"
  accent-soft: "#ff8550"
  live: "#3ddc97"
  warn: "#e5b04f"
  danger: "#ff5d52"
  ch-drums: "#e0b13a"
  ch-bass: "#8b7cf6"
  ch-hook: "#3fc4b0"
  ch-pad: "#5aa9f0"
  ch-aux: "#c9ceda"
typography:
  display:
    fontFamily: "Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  head:
    fontFamily: "Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0"
  body-sm:
    fontFamily: "Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0"
  label:
    fontFamily: "Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11.5px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.12em"
  num:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  num-lg:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.02em"
rounded:
  tag: "4px"
  control: "6px"
  card: "8px"
  panel: "10px"
  sheet: "14px"
spacing:
  hair: "2px"
  xxs: "4px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "32px"
  4xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.page}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "32px"
  button-secondary:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  button-ghost:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    padding: "0 10px"
    height: "32px"
  field:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 10px"
    height: "32px"
  panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "16px"
  chip:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.tag}"
    padding: "2px 8px"
  tab-active:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  lamp-live:
    backgroundColor: "{colors.live}"
    textColor: "{colors.page}"
    rounded: "{rounded.tag}"
    size: "6px"
---

# Design System: PulseDeck

## Overview

**Creative North Star: "The Booth."**
A night-shift control room: matte black hardware, silkscreened legends, and exactly one lit object — the stage where the music is.

You are in a booth, not a dashboard. The room is dark and the equipment is matte; you find a control by where it sits and how it is engraved, not by how loudly it is coloured. The only thing that emits light is the music: the stage, the meters, the LEDs that say something is happening right now. Everything else is a surface with an edge, a label, and a job.

The world is **not** a redesign of what the product does — it is a redesign of how loudly it does it. PulseDeck already speaks the right language (deck, lane, stage, fader); the incumbent problem is that it says every word at the same volume. The Booth fixes volume, not vocabulary.

Three consequences drive every decision below:

- **Hierarchy comes from size and surface, not from saturation.** A title is bigger and sits on a lifted panel; it is not brighter.
- **Colour is a signal, not a style.** If a hue is on screen, something is happening or something has an identity.
- **Legibility is the craft floor.** A studio is dense; dense is allowed. Unreadable is not.

**Confirmed anti-references (what this world rejects):** the flat SaaS card grid; orange sprayed on every control until nothing is important; one 12px radius on every box; caps-and-mono micro-labels on every field; decorative glows and gradient type; glass as decoration.

**Key Characteristics:**

- Matte, low-chroma neutrals for 95% of the pixels; one accent hue with a single job per surface.
- One luminous surface per screen (the stage / hero display). Everything else refuses glow.
- Silkscreened caps for eyebrows and units only; sentences always read as sentences.
- Depth from three declared levels (flat, panel, floating) — never border *and* heavy shadow.
- Four radius roles, ten spacing steps, five motion durations. No ad-hoc values.

## Colors

A carbon booth, a warm signal, and a five-hue channel band that behaves like LEDs on a console.

### Neutral (surfaces)

- **Page** (#0a0b0f): the room. The body background behind every surface; never a panel.
- **Panel** (#101218): the faceplate. Default surface for every band, card container and rail.
- **Raised** (#16191f): a control mounted *on* a panel — buttons, active tabs, chips, knobs' housings.
- **Well** (#0b0d11): an inset display — inputs, readouts, meter tracks, code, the stage frame.
- **Hairline** (#21242c): the machined edge between panel and page. One 1px line, never a 2px border.
- **Ink** (#f2f3f7): primary text and the value a person is reading. 16.9:1 on a panel.
- **Ink-2** (#a8adba): secondary text, labels, resting control icons. 8.3:1.
- **Ink-3** (#7b818f): tertiary — units, disabled text, timestamps. 4.8:1, and it is the floor.
- **Page ink** (`--ink-page-1/2/3`, `.pd-on-page`): the same three roles for text that sits on the room rather than on hardware — the footer, a page-level heading, anything outside a panel. On the dark skins it equals the ink ramp; on the cream skins it flips to dark brown, because light ink on a cream page is 1.2:1. If you are unsure which ramp applies, the question is "is there a panel behind this text?"

### Accent (identity + one action)

- **Accent** (#ff4500 for phonk; resolved per persona): exactly two jobs — the *one* primary action on a surface, and *current location* (active workspace tab, selected lane marker). It is a fill under dark text, never a text colour on a large body of copy.
- **Accent-soft** (#ff8550): the accent when it must be read *as text* (link, active label, focus ring). 7.8:1 on a panel.
- **On-accent** (`--on-accent`, `.pd-btn-primary`): the ink that sits *on* an accent fill, resolved per skin so it is always dark enough — 5.8:1 on Redline, 7.5:1 on Warm Sampler, 12.2:1 on Cyber-Analog. White on the accent is 1.4–3.4:1 depending on the skin, which is why it is banned.
- **Accent is never**: a panel background, a border on an idle control, an icon on every header, or the colour of unfilled data.

### Signal & status (fixed across personas)

- **Live** (#3ddc97): something is playing, connected, or counting. The play state, the bridge's online lamp, a green peak-safe meter.
- **Warn** (#e5b04f): needs attention but is not broken — unsaved edits, clipping risk, a locked lane.
- **Danger** (#ff5d52): destructive or failed. Record-armed, export failure, a hard error. Never used for decoration or "new".

### Channel band (identity, one hue per lane)

- **Drums** (#e0b13a), **Bass** (#8b7cf6), **Hook** (#3fc4b0), **Pad** (#5aa9f0), **Aux** (#c9ceda).
- A channel hue appears only as: a 6px lamp, a meter fill, a 2px lane spine, and the step-pad's active fill. Nothing else may take a channel hue.

### Persona skins

The six personas re-point the **surfaces and the accent**, and nothing else. Signal, status and the channel band are fixed so "green means playing" survives every skin.

| Token group | phonk | lofi | synthwave | jazz | orchestral | world |
|---|---|---|---|---|---|---|
| page | #0a0b0f | #ece6dc | #070912 | #080f1c | #0c0a08 | #07110e |
| panel / raised / well | derived from page | anodised dark modules on cream | navy | ink navy | warm charcoal | deep green |
| accent | #ff4500 | #c8862a | #00e5ff | #5b8def | #d4af37 | #27c093 |

The lo-fi skin is the only light page. Its rule: **the page is light, the hardware is dark.** Modules stay anodised so light-on-light never happens. Any new component must be checked in the lo-fi skin before it ships.

**The Colour Means Data Rule.** Before adding a hue anywhere, name what it signals. If the answer is "it looks nice" or "it matches the brand", it is a violation.

**The One Fill Rule.** One accent-filled control per surface. Everything else is secondary (raised surface) or ghost (text-only).

## Typography

**Display / Body / Label Fonts:** Plus Jakarta Sans (400/500/600/700) for every word, JetBrains Mono (400/500/600) for numbers and machine text only.

The pairing is an instrument, not a costume. Jakarta carries the voice — geometric, confident, slightly warm — and holds up at 34px on a stage caption as well as 12.5px in a strip. JetBrains Mono is reserved for things that are *measured*: tempo, bars, dB, Hz, percentages, timers, endpoints, JSON. Mono on a label that contains no number is a costume and is banned.

### Hierarchy

- **Display** (700, 34px, 1.08, -0.03em): the project title and the stage's section name. Once per screen, maximum.
- **Title** (700, 24px, 1.2, -0.02em): a workspace's own heading — "Mixer", "Projects". Once per surface.
- **Head** (600, 17px, 1.35, -0.01em): panel headers. One per band.
- **Body** (400, 14px, 1.5): the default. Every sentence a person reads. Measure 60–72ch.
- **Body-sm** (400, 12.5px, 1.45): dense rows, table cells, secondary descriptions inside a panel.
- **Label** (600, 11.5px, 1.2, 0.12em caps): panel eyebrows and units only — at most one per panel, and only for a noun taxonomy ("ARRANGEMENT", "CHANNEL STRIPS"). Never for a sentence, never for a field caption that can be plain.
- **Num** (500, 12px, tabular) and **Num-lg** (600, 15px, tabular): all measured values. `font-variant-numeric: tabular-nums` is mandatory so digits do not jitter while playing.

**The Floor Rule.** No informational text below 11.5px. Meter tick numerals are the only 10px text left in the product, and they are decorative. Every field caption that today reads 10px caps goes to Body-sm sentence case, or gets deleted.

**The Silkscreen Rule.** Caps are a physical material property of a faceplate, so they are rationed: one eyebrow per panel, unit suffixes, and channel names. If a second caps line appears in the same panel, one of them is a sentence in disguise.

**The Inversion Rule.** Today 69% of rendered characters are secondary grey and 15% are primary ink. Flip it: primary ink carries the nouns and values, secondary carries the verbs and units, tertiary carries only what you would not mind missing.

## Layout

A single column of bands inside one shell, with the stage as the anchor.

- **Shell:** sticky header (48px) → transport strip (44px) → content → master bus bar (44px, sticky above the footer) → footer (28px). The shell reserves both sticky heights through `--app-header-h` and `--master-bar-h` so nothing is ever covered.
- **Content width:** fluid, capped at 1680px, page padding 20px at ≥1280, 16px at ≥640, 12px below. Bands stack with a 24px gap at ≥1280 and 16px below.
- **Band rhythm:** each band is a Panel with a 16px pad (20px at ≥1280) and one Head + optional right-hand meta cluster. Bands are ordered by frequency of use, not by feature completeness: what you touch most is highest.
- **Two-column bands** are allowed only when both columns carry comparable weight; a 272px rail that is empty 70% of the time is forbidden. The Ghost Producer rail is collapsible and remembers its state.
- **Grid:** 12 columns at ≥1280 for band internals; 4 columns below 640. Channel strips go 4-up at ≥1280, 2-up at ≥768, 1-up below.
- **Density:** a 32px control height is the default; 28px is the dense variant for step grids and meter strips only. Nothing pointer-driven is smaller than 28×28, and nothing labelled is smaller than 32px tall.
- **Spacing scale:** 2 / 4 / 6 / 8 / 12 / 16 / 20 / 24 / 32 / 40. Group tightly (4–8), separate generously (20–24). Space above a heading is always greater than the space below it.

**The One Band One Job Rule.** If a band's content cannot be named in three words, it is two bands. The Studio's eight equal-weight bands are the reference failure; the target is three tiers — stage (loudest), lanes/arrangement (working tier), tools (quiet tier).

## Elevation & Depth

Three declared levels. Elevation is declared **once** per element: a border *or* a shadow, never both at full strength.

- **e0 — Flat.** Page, wells, dividers. No shadow.
- **e1 — Panel.** `border: 1px solid var(--hairline)` plus a single 1px top inner highlight (`inset 0 1px 0 rgba(255,255,255,0.04)`) that reads as a machined edge under light. No outer shadow at this level; panels sit in the same plane as the room.
- **e2 — Floating.** Popovers, menus, dialogs, the palette, the vault. `0 18px 44px -14px rgba(0,0,0,0.72), 0 2px 8px rgba(0,0,0,0.4)` with a `1px solid rgba(255,255,255,0.09)` edge.
- **e3 — Lit.** Reserved for the stage only: a single radial wash of the persona accent at ≤12% alpha behind the canvas. Nothing else in the product is allowed a coloured glow.

**The Single Light Source Rule.** One `e3` per screen. If a second element glows, the stage stops being the stage.

## Shapes

Four radius roles and one pill, mapped to physical meaning.

- **4px (tag):** chips, status lamps' containers, badges, small toggles.
- **6px (control):** every button, input, select, tab and step pad.
- **8px (card):** a discrete object inside a panel — a channel strip, a section block, a deck card.
- **10px (panel):** the band itself, and the master bus.
- **14px (sheet):** dialogs, the piano roll, the palette.
- **999px (pill):** only for LED dots and progress bars. Never for buttons.

Borders are 1px and always `--hairline`; a selected control gets `--accent` at 1px, never a 2px ring. Inner wells use the well surface with an inset top shadow (`inset 0 1px 2px rgba(0,0,0,0.5)`) to read as recessed.

Right angles are not the answer — this is hardware, not a terminal — but 12px-everywhere is the incumbent failure. Radius follows role: bigger surface, bigger radius, one step apart.

## Components

**Buttons** — a control you press, with 32px of travel.
Primary: accent fill, page-coloured text (dark on orange — **never white on orange**, which is 3.7:1 and fails), 600 weight, 6px radius, no border. Secondary: raised surface, `--hairline` border, ink text. Ghost: text-only in ink-2, accent-soft on hover. Danger: danger text on raised, danger fill only in a confirm. Hover lifts the surface one step and never changes the hue; active presses down 1px; disabled drops to ink-3 at 40% with `cursor: not-allowed`; loading keeps the label and swaps the leading icon for a 12px indeterminate arc, never a full-width bar.

**Fields & wells** — an inset display. Well surface, hairline border, 6px radius, 32px tall, ink text at 14px, placeholder at ink-3. Focus: 1px accent border plus the shared focus ring. Invalid: danger border plus one body-sm line naming the fix, directly beneath.

**Panels (bands)** — one per job. Panel surface, hairline, 10px radius, 16–20px pad, e1. Header row: one Head, optional one Label eyebrow above it (not both), and a right meta cluster of at most two quiet controls. A panel never nests inside another panel; a card inside a panel is the only nesting allowed.

**Cards (objects in a panel)** — raised surface, hairline, 8px radius, 12px pad. Selected: accent border plus a 6px channel lamp filled. Cards carry one title, one measured line (Num), and one action.

**Tabs & navigation** — active state is location, so it takes accent: 2px accent underline on the shell nav, accent-soft label, no filled pill. In-panel tabs (Ghost Producer, mixer sub-views) use a raised surface with an accent underline; never two active tabs in one group.

**Step pads & transport** — the tactile core. Off: well surface with a hairline. On: the channel hue at 80% with dark ink. Current step: 1px ink outline that arrives without animation. Beat-downbeats are separated by a 1px vertical hairline every 4 steps, not by colour.

**Lamps** — a 6px dot, filled solid, with a 1px page-coloured inner ring so it reads as an LED in a bezel. Live pulses at 2s only while playing; everything else is static. Text never substitutes for a lamp and a lamp never substitutes for text.

**Icons** — Lucide only, one weight (1.75 stroke), sized 14/16/18. An icon never stands alone for a destructive or irreversible action, never replaces a label on primary navigation below 768px, and never takes a channel hue.

**States** — the same six everywhere, no exceptions: *resting* (ink-2), *hover* (surface +1 step, ink), *focus-visible* (2px accent-soft ring at 2px offset), *active* (translate-y 1px, no scale), *disabled* (40% + not-allowed), *busy* (leading arc + `aria-busy`, never a spinner in the middle of dense data). Empty states are one sentence + one action, centred in a well, and never a wall of protocol instructions. Error states are inline, next to the source, with the recovery named.

## Do's and Don'ts

### Do:

- **Do** reach for `--surface-*`, `--ink-*`, `--label-*` role tokens (`.pd-panel`, `.pd-well`, `.pd-label`, `.pd-num`) before any raw Tailwind colour or arbitrary value.
- **Do** put exactly one accent fill and one glowing surface on each screen.
- **Do** keep body copy at 14px and never render informational text below 11.5px.
- **Do** give every measured number `font-variant-numeric: tabular-nums` and the `num` role.
- **Do** use 32px as the default control height and 28px only for step grids.
- **Do** declare elevation once: hairline for panels, e2 shadow for floating layers, never both.
- **Do** check every surface in the lo-fi (light page) skin before shipping.
- **Do** state the recovery in an error and the next action in an empty state.

### Don't:

- **Don't** use the accent for a panel background, an idle border, a decorative icon, or a whole row of the bar-automation grid.
- **Don't** put white text on the accent fill (3.7:1). Use page-coloured ink.
- **Don't** use JetBrains Mono for a label that contains no number.
- **Don't** write a second caps micro-label in the same panel, or caps a sentence.
- **Don't** use `rounded-xl`/`rounded-2xl` for new work; radius follows role (4 / 6 / 8 / 10 / 14).
- **Don't** add a coloured glow, a gradient text fill, a one-sided border accent, or a hard offset shadow.
- **Don't** ship a control smaller than 28px or a pointer target under 32×32 on touch.
- **Don't** let a fixed bar cover content: reserve `--app-header-h` and `--master-bar-h`.
- **Don't** invent a seventh persona hue for a channel; the band is five hues and `--ch-aux` is the overflow.
