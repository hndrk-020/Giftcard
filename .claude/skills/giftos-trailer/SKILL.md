---
name: giftos-trailer
description: Makes a cinematic GiftOS product trailer (15, 30 or 60 s MP4, 16:9 / 4K, 9:16, 1:1) from the real GiftOS screens, in generic GiftOS look or in a partner's branding. It first asks the brief with clickable questions (brand, audience, goal, length, style, music, voice-over, story, must-show scenes, end line, formats, don'ts), shows a summary and only builds after "Go". Use when the user asks for a GiftOS trailer, promo video, product film, sizzle reel or "a trailer like the Macy's/Subway one", for any brand.
---

# GiftOS trailer

You make a high-end product trailer for GiftOS: real GiftOS screens, captured from a running GiftOS, set in an animated HTML scene engine, rendered frame by frame, scored with music composed to the cuts, and encoded with ffmpeg.

Everything the skill needs is in `scripts/`:

| Script | What it does |
|---|---|
| `setup-brand.mjs` | On a local GiftOS: creates or updates a brand (tenant), imports colours, fonts and logo from a website, adds 6 card designs, prints the brand JSON |
| `capture.cjs` | Makes a paid test order and records the screens: 3 phone shots, 5 desktop shots, the hero card |
| `engine.html` | The scene engine (title, window, phones, card, end), with the four style presets |
| `preview.cjs` + `sheet.py` | Two stills per scene, the automatic text check (QA), a contact sheet |
| `build.sh` | Full render per format, music, encode at −14 LUFS, thumbnail, SRT |
| `music.py` | Music composed to the scene cues: cinematic, piano or pulse |

The spec format is in `references/spec.md`; `references/example-spec.json` is a complete 30-second example.

## Step 1 — ask the brief (never make the user type a prompt)

Ask with the AskUserQuestion tool, in three rounds, at most four questions per round. Every question gets 2–4 clickable options; the user can always pick "Other" and type. Write the questions in the user's language. Do not ask what the user already told you in their request; fill that in yourself.

**Round 1 — brand and goal**
1. *Brand* (header "Brand"): "Generic GiftOS" · up to three brands from this conversation or recent work (e.g. Macy's, Subway, Rituals) · the user picks Other to type a name and website. When a website is given, colours, typeface and logo come from it; do not ask for them separately.
2. *Audience* ("Audience"): brand leadership · investors or partners · consumers (social) · retailers and franchisees.
3. *Goal* ("Goal"): they ask for a demo · open a partnership talk · awareness · launch.
4. *Length* ("Length"): 30 seconds (Recommended) · 15 seconds · 60 seconds.

**Round 2 — look and feeling**
5. *Style* ("Style"), with a one-line description each:
   - Calm — Apple-like product film: minimal, slow, lots of space, soft bokeh.
   - Luxury — dark, gold light, perfume-ad pace, dust motes.
   - Festive — warm, brand-coloured balloons or confetti.
   - Bold — fast cuts, high contrast, upper-case titles.
6. *Music* ("Music"): cinematic (orchestral swell) · piano (warm) · pulse (modern beat) · no music.
7. *Voice-over* ("Voice-over"): none, text on screen only · English script + subtitles · Dutch script + subtitles.
8. *Story in one line* ("Story"): write three suggestions for this brand and goal, e.g. "A gift that arrives in seconds, works in every store, and is safe." The user may pick Other.

**Round 3 — content and finish**
9. *Must show* ("Scenes", multiSelect): store on phone · card in wallet · till terminal · dashboard. (If they type Other, card designer and branding page are also available.)
10. *End line* ("End line"): three suggestions, e.g. "Ready when {Brand} is." · "Gift cards, made for {Brand}." · "Let's build it together."
11. *Formats* ("Formats", multiSelect): 16:9 4K master · 9:16 for Reels/TikTok · 1:1 square. (16:9 1080p is always made too.)
12. *Don'ts* ("Don'ts", multiSelect): no prices · no competitor names · no contact on the end card · no "GiftOS presents" opener.

Always on, not asked: no recreated logos of real brands (brand name as text only), and for a real brand a "Concept demo · not affiliated with or endorsed by {Brand}" line on the end card.

Then show a one-screen summary, for example:

> **Macy's · 30 s · Luxury · piano · no voice-over** — audience Macy's leadership, goal a demo. Story: "A gift that arrives in seconds…". Scenes: store, phones, card, terminal, dashboard. Ends with "Ready when Macy's is." + hendrik@missioncontrol.io. Formats: 16:9 4K, 9:16.

and ask one last AskUserQuestion: "Build this trailer?" with options "Go" and "Change something". Build only after "Go".

## Step 2 — get the screens

Work in a folder in the scratchpad, e.g. `<scratchpad>/trailer-<slug>/`, with `shots/` inside it.

**Generic GiftOS:** use the public demo. `BASE=https://giftcard.10myth.com SLUG=<a demo brand slug from /api/demo-info> node scripts/capture.cjs <work>/shots`. If the public demo is unreachable, use a local copy as below with a fictional brand.

**A real or any other brand:** never on the public demo. Run a local GiftOS copy:
1. Copy the repo without `.git` and `data` to `<scratchpad>/trailer-app`, then start it: `AUTO_SEED=1 PORT=3300 node server/index.js` in the background (log to a file). Stop that process when you are done.
2. `BASE=http://localhost:3300 node scripts/setup-brand.mjs --name "<Brand>" --slug <slug> --url <website> --currency <EUR|USD|GBP>` (add `--primary #hex` if the website import finds no colour). Keep the printed JSON: colours, fonts, fontCss, login.
3. `BASE=http://localhost:3300 SLUG=<slug> EMAIL=<from JSON> PASSWORD=<from JSON> node scripts/capture.cjs <work>/shots`.

`capture.cjs` buys the "Happy Birthday" design by default; pass `PRODUCT=<part of a design name>` and `MESSAGE="<gift message>"` to show a design and message that suit the brand better.

Look at two or three of the shots before going on. If a screen shows the wrong brand, an empty state or a cookie banner, fix that first.

## Step 3 — write the spec

Write `<work>/spec.json` following `references/spec.md`:
- `brand`: name, primary, secondary from the brand JSON; displayFont/bodyFont and fontCss when the website gave web fonts (otherwise Inter Display / Inter).
- `style`: the chosen style; `particles: "auto"` unless the brand suggests something better (leaves for fresh food, confetti for celebration).
- Scenes by length: 15 s → 3–4 scenes; 30 s → 6; 60 s → 9–11. Each scene 4.5–6.5 s, the end card 6–7 s.
- Three acts: hook (title: brand + promise), proof (the must-show screens, one idea per scene), payoff (end card with the end line).
- Copy: at most 6 words per title, one accent word per title in `*stars*`, `/` for a line break; body lines one short sentence. Use the chosen story line to pick the titles. Respect the don'ts (e.g. no amounts in text when "no prices").
- End card: `partner` (brand name), `title` (end line), `pill` (hendrik@missioncontrol.io unless "no contact"), `disclaimer` (always for a real brand).
- Voice-over: write the script as `subtitles` (one per scene, `at` = scene start + 0.6 s, ≤ 12 words). There is no speech engine in this environment: the deliverable is the script as an SRT plus burned-in subtitles; say so to the user.

## Step 4 — preview and check (always before the full render)

```
node scripts/preview.cjs <work>/spec.json landscape <work>/pv-land
python3 scripts/sheet.py <work>/pv-land
```
Do the same for portrait and/or square when those formats were asked. Then **look at every `sheet.jpg`** with the Read tool and check: text cut off, text on top of particles or screens, low contrast, a busy frame, wrong brand colour, empty screens. `preview.cjs` also prints the automatic QA (text outside the safe area, overlaps) and exits with code 2 if there is a problem. Fix the spec (shorter title, smaller `titleSize`, other `side`, other `focus`) and preview again until both are clean.

## Step 5 — build

```
bash scripts/build.sh <work>/spec.json <work>/out <cinematic|piano|pulse|none> landscape landscape4k portrait square
```
List only the formats that were asked, plus `landscape`. A 30 s format takes about 4–5 minutes at 1080p and about 3× longer at 4K, so run long builds in the background. Outputs in `<work>/out/`: `<name>-trailer-16x9.mp4` (and `-16x9-4k`, `-9x16`, `-1x1`), a thumbnail per format, and `<name>-voiceover.srt` when there is a script.

Check the result: `ffprobe` for duration and size, `ebur128` for about −14 LUFS, and look at the thumbnail. Then send the MP4s and the thumbnail to the user with SendUserFile.

## The cinematic rules (the engine does most; the spec must not break them)

- Three acts; one idea per scene; never more than 6 words of title.
- The camera always moves (slow push, parallax, floating devices); crossfades, no hard cuts except in Bold.
- Depth: soft shadows, light sweeps over glass, particles in front and behind; particles fade out around text.
- Type appears word by word; the accent word in the brand colour (serif italic in Calm, Luxury and Festive).
- Brand-tinted grade, vignette, 2–4% film grain.
- Music hits on each scene start, a riser and a short silence before the end card, a low boom under it; mastered to −14 LUFS.

## Safety and honesty

- A real company's branding is concept material: keep it local (scratchpad), never deploy it, put it in an artifact or commit it. Brand name as text only, never a recreated logo. Keep the not-affiliated line.
- Contact on end cards: hendrik@missioncontrol.io, no phone number.
- Tell the user plainly: the 3D look is built in the browser (HTML/CSS), not real 3D or AI video; there is no voice synthesis here (voice-over = script + subtitles); you checked stills and measured loudness but cannot listen to the music.
