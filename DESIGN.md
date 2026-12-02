---
name: SignalCraft Daily
description: A daily pulse-routing puzzle drawn as a mid-century railway signal-box panel.
colors:
  wall: "oklch(0.8 0.03 165)"
  enamel: "oklch(0.925 0.02 160)"
  enamel-hi: "oklch(0.965 0.012 160)"
  enamel-deep: "oklch(0.875 0.026 160)"
  enamel-joint: "oklch(0.74 0.035 160)"
  ink: "oklch(0.2 0.015 200)"
  ink-soft: "oklch(0.34 0.02 200)"
  ink-mute: "oklch(0.43 0.025 195)"
  bakelite: "oklch(0.24 0.012 45)"
  bakelite-hi: "oklch(0.36 0.014 45)"
  engrave: "oklch(0.965 0.012 95)"
  paper: "oklch(0.955 0.02 95)"
  paper-line: "oklch(0.84 0.025 90)"
  lamp-amber: "oklch(0.82 0.165 78)"
  lamp-cyan: "oklch(0.8 0.12 212)"
  fault: "oklch(0.56 0.2 27)"
  fault-text: "oklch(0.46 0.19 27)"
typography:
  display:
    fontFamily: "Barlow Condensed, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.441rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.05em"
  numeral:
    fontFamily: "Barlow Condensed, ui-sans-serif, system-ui, sans-serif"
    fontSize: "4.75rem"
    fontWeight: 700
    lineHeight: 0.9
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Barlow Condensed, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5625rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "0.04em"
  body:
    fontFamily: "Barlow Condensed, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 500
    lineHeight: 1.4
  label:
    fontFamily: "Barlow Condensed, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    letterSpacing: "0.1em"
rounded:
  hardware: "3px"
  plate: "6px"
  lever: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  plate:
    backgroundColor: "{colors.bakelite}"
    textColor: "{colors.engrave}"
    rounded: "{rounded.plate}"
    height: "44px"
  button-lever:
    backgroundColor: "{colors.bakelite}"
    textColor: "{colors.engrave}"
    rounded: "{rounded.lever}"
    height: "60px"
  button-bakelite:
    backgroundColor: "{colors.bakelite}"
    textColor: "{colors.engrave}"
    rounded: "{rounded.hardware}"
    height: "44px"
  button-bakelite-hover:
    backgroundColor: "{colors.bakelite-hi}"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.hardware}"
    height: "44px"
  log-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.plate}"
    padding: "16px"
  tray-slot:
    backgroundColor: "{colors.enamel-hi}"
    rounded: "{rounded.hardware}"
    height: "56px"
---

# Design System: SignalCraft Daily

## Overview

**Creative North Star: "The Signal Box Panel"**

Each puzzle is a route-setting panel in a mid-century signal box: pale grey-green enamel, track painted as thick black ink, black bakelite switch inserts with engraved white glyphs, and three small lamp lenses that carry all the colour. The player sets switches, pulls the RUN lever, and watches the lamps prove each route cell by cell. It is daylight, hardware and quiet: a calm daily ritual, not a neon circuit board and not a flat rounded-tile puzzle grid.

The surface is an Experience (the artifact leads, the chrome recedes) built mobile-first for a Reddit feed card and its expanded modal (320 px and up), and it holds together on a 560 px desktop column. It refuses gradients, glass, purple, glowing-circuit neon and any Reddit or Snoo theming. Toy-like is allowed only as precise, chunky hardware, never cartoon.

**Key characteristics:**
- Saturation is reserved for lamps: Amber (always a circle), Cyan (always a square) and fault red. Everything else is tinted neutral.
- Hierarchy comes from material: black bakelite for things you act on (plate, parts, RUN), pale enamel for the field, ivory paper for the daily log.
- Labels are engraved condensed capitals with generous tracking; numbers are tabular.
- Tomorrow is the hero of the end card: the streak numeral and the countdown are the largest things on it.

## Colors

One green-grey enamel ramp, one ink and one bakelite family, ivory for paper, and three signal colours. All neutrals lean toward the enamel hue; nothing is pure black or white.

### Primary
- **Bakelite** (`oklch(0.24 0.012 45)`): the plate, parts, the RUN lever, primary buttons. The only strong dark surface, so it marks what you can act on.
- **Ink** (`oklch(0.2 0.015 200)`): text, painted track, bezels, blocked squares.

### Secondary (lamps)
- **Lamp Amber** (`oklch(0.82 0.165 78)`): the Amber emitter and lit lamp, and Amber pulse track. Always drawn as a circle.
- **Lamp Cyan** (`oklch(0.8 0.12 212)`): the Cyan emitter and lit lamp, and Cyan pulse track. Always drawn as a rounded square.
- **Fault** (`oklch(0.56 0.2 27)`): a wrong-colour hit's cross and the spark of a crossed wire. `fault-text` (`oklch(0.46 0.19 27)`) is the text-safe shade for notes and errors.

### Neutral
- **Enamel** (`0.925`), **Enamel Hi** (`0.965`), **Enamel Deep** (`0.875`), **Enamel Joint** (`0.74`): panel face, raised frame, cell bed and hairlines, all hue 160.
- **Ink Soft / Ink Mute**: secondary strokes and secondary text (Ink Mute meets 4.5:1 on enamel and paper).
- **Wall** (`oklch(0.8 0.03 165)`): the page behind the 560 px column on desktop. Never carries text.
- **Paper / Paper Line**: the daily log sheet and its ruled dividers. **Engrave**: engraved white on bakelite.

### Named Rules
**The Lamp Rule.** Colour belongs to lamps and the pulse track. No other element may use Amber, Cyan or a saturated tint.
**The Shape Rule.** Colour is never alone: Amber is a circle, Cyan a square, a wrong hit adds a cross, a short adds a spark. Track carries a shape bead in every cell it crosses.

## Typography

**Display, body and label font:** Barlow Condensed (self-hosted, latin, weights 500, 600 and 700), a road-and-rail signage grotesk. One family only.

**Character:** engraved and signage-like. Capitals with 0.08 to 0.16 em tracking for plates, buttons and labels; sentence case at weight 500 to 600 for status text; tabular numerals for counts, clocks and the streak.

### Hierarchy
- **Numeral** (700, 4.75 rem, 0.9): the streak number on the end card.
- **Display** (700, 2.441 rem, 1, +0.05 em): "SignalCraft" on the feed card; scales down with the card.
- **Clock** (600, 1.953 rem): the countdown to the next puzzle.
- **Title** (700, 1.5625 rem): RUN, the rank stamp, dialog titles.
- **Body** (500 to 600, 1.0625 rem, 1.4): status line, stats, copy.
- **Label** (700, 0.875 rem, +0.1 em, caps): buttons, captions, tray counts.

### Named Rules
**The Engraving Rule.** Caps are always tracked out; sentence-case text is never tracked. Never mix a second family in.

## Layout

Portrait first. The expanded view is one column, at most 560 px wide and centred, as tall as the viewport. From the top: engraved plate, the square panel (width `min(100%, viewport height - 15 rem)`), a one-line status, the four-slot tray, then Clear (left) and the RUN lever (bottom-right, the largest thumb target). The 6 x 6 panel fits 320 x 568 with 47 px cells and no scrolling; spare height is split above and below the panel so it sits centred. On tall narrow screens (under 600 px wide) the panel cannot grow past the screen width, so the spare height scales the controls instead: from 700 px of viewport height up, the status line, tray slots, RUN lever and gaps grow with the extra height (about 144 px of it on 390 x 844), leaving only a modest band around the panel. At 320 x 568 nothing scales and nothing scrolls.

The end card is a scrolling ivory log: streak and countdown (hero), the recorded route beside rank, parts and stats, actions, then flair. The feed card is a column at 320 to 419 px wide and a row from 420 px or when short: miniature panel, title, number and Par with difficulty rivets, solver count, one PLAY lever.

Spacing uses a 4 px base (4, 8, 12, 16, 24). Vary rhythm on purpose: tight inside plates and slots, generous around the end card hero.

### Named Rules
**The One Lever Rule.** One primary action per view and it is the heaviest black thing: RUN while building, Share on the end card, Log in for a logged-out solver, PLAY on the feed card.

## Elevation & Depth

Flat and physical. Depth is a thin light edge plus a soft low shadow on plates and the panel frame (`inset 0 1px 0` highlight and `0 2px 5px -1px`), a thick darker bottom border on levers (the lever's thickness), and a 6 px offset drop shadow only on a part being dragged. No hard offset shadows, no glow halos, no blur or glass. Lit lamps are shown with a bright lens and engraved ray ticks, not a glow.

## Shapes

Hardware, not bubbles: 3 px on bakelite inserts and buttons, 6 px on plates and cards, 8 px on the RUN lever. Round only where a thing is round (lamps, rivets, screws, the help button and difficulty pips). Cells are inset squares on a hairline joint. Screw heads sit in the panel frame corners. Spent tray parts take a diagonal hatch. Blocked cells are solid ink with four rivets and a cross.

## Components

### Plate
Black bakelite bar, engraved "SIGNALCRAFT · No. N · PAR P" in white caps, difficulty rivets (hidden under 400 px) and a "?" ring button that replays the tutorial. In the tutorial it reads "SIGNALCRAFT · PRACTICE". A dashed strip under it marks an archive post.

### Panel (board)
Raised enamel frame with four screws around a 6 x 6 grid of beds. One SVG draws everything; one transparent 44 px+ button per cell sits on top with a roving tab index. Hover is an ink inset ring, focus an ink ring over a light band so it shows on black parts. Parts pop in (180 ms) and turn clockwise by tween; a refused action flashes a red border shake; a part that cannot turn nudges.

### Parts and tray
Black bakelite square with an engraved white glyph (Bend arc, Splitter T with input arrow, Bridge with a hop, Inverter with swap arrows). The tray has four slots; each shows the part and an engraved count tag. Selected: ink ring on paper. Spent (0): hatch over the part, still selectable, shakes if used. Unused slots are dashed blanks.

### Lamps
Emitter: lit lens with ink stub in its firing direction. Target: dark glass with a coloured inner ring; lit when its colour arrives (bright lens, rays); a wrong colour adds a red cross. Run track is ink with a coloured core and a shape bead per cell; leaks end in a buffer stop; shorts show a spark on a red wash.

### RUN lever
Bakelite pad, 132 x 60 px minimum, engraved RUN and a lever that throws (rotates) when a run starts and stays thrown until the board is edited. The tutorial beckons it with a pulsing ring. PLAY on the feed card is the same lever, full width.

### Buttons
Quiet (ink outline, transparent) and bakelite (black, thicker bottom edge). Caps, tracked, 44 px tall. Press moves 2 px; disabled drops to 50 % opacity. Text links (Reveal solution, Retry, Back to result) are underlined caps with a 44 px target.

### Status line
One engraved line under the panel, announced politely: the goal ("Light every lamp in its own colour."), a run result ("2 of 3 lamps lit · 1 crossed wire"), a hint, or a problem in fault-text. Reveal solution sits at its right after the first run.

### Daily log (end card)
Ivory sheet with a heavy ink rule under the hero. Hero: streak numeral and "day streak", the countdown ("until the next puzzle", or "New puzzle is live"). Below: a miniature of the recorded route with lit lamps, a tilted double-border rank stamp (Under Par is inverted black), "3 parts · Par 3", stats ("42% of 38 solvers hit Par" or "Early solver · N solved"). Actions: Share result (copy box fallback), Improve; once the comment is posted, Share reads "Shared" and a quoted block under the buttons ("Comment posted on this puzzle") shows the text that went up; the flair prompt (with a neutral note that it replaces the current flair, never fault red) becomes a switch; a "Not saved yet" note with Retry. Revealed shows a stamp and "Played, not solved." only.

### Tutorial annotation
Drawn on the panel, never a dialog: a hand-inked ring and a tilted paper note ("Tap to place", "Tap again to rotate", "Run it"), each at most six words. Skip tutorial replaces Clear. When the practice run lights the lamp, the tray and Clear/RUN give way to a short hand-off: an ivory strip reading "You did it" with "Place, turn, run. Now the real one." and one bakelite button, "Play today's puzzle". Nothing advances until the player taps it.

### Confirm dialog
An ivory plate over a dark scrim (no blur), focus on the safe choice, Escape cancels. Used for Clear and Reveal.

## Motion

150 to 250 ms ease-out (`cubic-bezier(0.22, 1, 0.36, 1)`) on transform and opacity. The signature moment is the run: pulses step cell by cell at 120 ms, lamps come on as pulses arrive, a solve holds every lamp steady, sweeps a light bar across the panel and stamps the log. Under `prefers-reduced-motion` the run skips to its end state, the sweep is replaced by a static outline, and no animation loops.

## Do's and Don'ts

### Do:
- **Do** spend saturation only on lamps and their track; keep every other surface tinted enamel, ink, bakelite or paper.
- **Do** pair colour with shape everywhere (circle for Amber, square for Cyan, cross for a wrong hit).
- **Do** keep every board cell at least 44 px, every control 44 px or more, with a visible focus ring.
- **Do** write status in plain words that say what happened and never scold; failure shows where the pulse went.
- **Do** read every colour and size from the tokens in `src/client/index.css`.

### Don't:
- **Don't** use gradients, frosted glass, glow halos, purple, or a dark neon circuit-board look.
- **Don't** put rules text before play; the tutorial is annotation on the panel.
- **Don't** use any Reddit, Snoo or karma imagery.
- **Don't** round everything: no pill buttons or large radii except where a physical thing is round.
- **Don't** put a timer, clock or run limit on the puzzle screen. The only clock is the countdown to the next puzzle on the end card.
- **Don't** add a second typeface or a fourth weight.
