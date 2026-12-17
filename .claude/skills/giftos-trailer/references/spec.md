# Trailer spec (spec.json)

One JSON file describes the whole trailer. `example-spec.json` next to this file is a complete 30-second example (a fictional bakery).

## Top level

| Field | Meaning |
|---|---|
| `name` | File name stem for the outputs, e.g. `macys` → `macys-trailer-16x9.mp4` |
| `brand` | See below |
| `style` | `calm` · `luxury` · `festive` · `bold` |
| `particles` | `auto` (the style's own) · `bokeh` · `dust` · `balloons` · `confetti` · `leaves` · `none` |
| `particleDensity` | Optional multiplier, default 1 |
| `shotsDir` | Folder with the captured screens, relative to the spec file (usually `shots`) |
| `scenes` | List of scenes, played in order with crossfades |
| `subtitles` | Optional voice-over script: `[{ "at": 0.6, "dur": 4, "text": "…" }]`, times in seconds |

## brand

| Field | Meaning |
|---|---|
| `name` | Brand name as plain text (never a logo) |
| `primary`, `secondary` | Hex colours; the style derives the backgrounds, ink and accent from them |
| `dark`, `light` | Optional overrides for the dark and light backgrounds |
| `gold` | Optional accent for the luxury style (default a warm gold) |
| `displayFont`, `bodyFont` | Font family names; default `Inter Display` / `Inter` |
| `accentFont` | Serif for the accent words; default Bitstream Charter |
| `fontCss` | Optional stylesheet URL (e.g. the Google Fonts URL that `setup-brand.mjs` prints) that loads the fonts above |

## Scenes

Every scene has `type` and `dur` (seconds). Optional `tone`: `light`, `dark` or `brand` to override the style's background for that scene.

Text markup in `title`: `*word*` = accent word (brand colour, serif italic in calm/luxury/festive), ` / ` = line break.

| type | Fields |
|---|---|
| `title` | `eyebrow` (small caps line above), `title`, `titleSize` (px at 1080p, default 150; use ~120–140 for long names), `line` (tagline under the title) |
| `window` | `shot` (desktop screenshot file), `side` (`right` = screen on the right, text left; `left` = the opposite), `eyebrow`, `title`, `body`, `url` (text in the browser bar), `focus` ([x, y] 0–1, where the slow zoom goes), `zoom` (default 0.14) |
| `phones` | `shots` (1–3 phone screenshots), `eyebrow`, `title` |
| `card` | `image` (transparent card PNG, `card.png` from capture), `eyebrow`, `title`, `body` |
| `end` | `partner` (brand name next to GiftOS), `title` (the end line), `pill` (contact, e.g. hendrik@missioncontrol.io), `disclaimer` (small line at the bottom), `logos: false` hides the GiftOS × brand line |

Shots made by `capture.cjs`: `ph-store.png`, `ph-pdp.png`, `ph-card.png` (phones); `dk-store.png`, `dk-dash.png`, `dk-designs.png`, `dk-branding.png`, `dk-term.png` (desktop); `card.png` (hero card).

Good `focus` values: store `[0.5, 0.25]`, dashboard `[0.6, 0.3]`, terminal `[0.5, 0.4]`, designs `[0.5, 0.35]`.

## Timing

Scenes overlap by the style's crossfade (0.45 s bold … 1.2 s luxury), so the total is a bit less than the sum of `dur`. `preview.cjs` prints the real duration and the cue times; aim for the asked length ±1 s. The music is composed to those cues by `music.py`.
