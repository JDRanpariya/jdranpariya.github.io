# Slides

Slide decks are ordinary Eleventy pages that use `layouts/deck.njk`.
On laptops and desktops a deck is a fixed 1600×900 canvas, scaled to the window. It works for recording (Zoom, OBS), for presenting with a clicker, and for sharing as a link.
On phones, portrait tablets and narrow windows (width < 900 px or aspect < 1.15) it switches to a fluid one-column layout. Each stage scrolls vertically, and sideways swipes move between stages.
Slides move horizontally and the stages inside a slide move vertically (canvas only; the fluid layout keeps stages horizontal so vertical swipes can scroll). Timelines become dated lists, and hover cards open on tap.

## Files

| File                                       | Role                                                                                                     |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `src/_includes/layouts/deck.njk`           | HTML shell: CSP, fonts, chrome (counter, help, nav buttons, progress, webcam guide), availability window |
| `src/_includes/components/deck/macros.njk` | Components (Nunjucks macros)                                                                             |
| `assets/css/deck.css`                      | Styles. Tokens follow `DESIGN.md`                                                                        |
| `assets/js/deck.js`                        | Navigation, stages, video playback, timeline layout, expiry                                              |
| `src/slides/slides.11tydata.json`          | Directory defaults: deck layout, `noindex`, excluded from collections and the sitemap                    |
| `src/slides/<slug>.njk`                    | One file per deck: front matter (data) and slides                                                        |
| `assets/decks/<slug>/`                     | Media for that deck: `name.mp4` with poster `name.jpg`                                                   |

## New deck

1. Create `src/slides/my-talk.njk`:

   ```njk
   ---
   title: "My Talk · Jay Ranpariya"
   description: "One sentence."
   permalink: /my-talk.html        # GitHub Pages serves it as /my-talk (no trailing slash)
   expires: "2027-03-01T00:00:00+01:00"   # optional; omit to keep it online
   expiresLabel: "28 February 2027"
   media: /assets/decks/my-talk
   references:
     - { id: paper, text: "Author, Title, Venue, Year", short: "Title, Year", url: "https://…" }
   ---
   {% from "components/deck/macros.njk" import slide, stage, cite, video, points, statement with context %}

   {% call slide(kicker="Section", title="Slide title", dots=true) %}
     {% call stage(cites=["paper"]) %}
       {{ statement("A claim with <em>accent</em> words." + cite("paper")) }}
     {% endcall %}
     {% call stage() %}
       {{ video(media + "/clip.mp4", caption="<b>Clip</b> · what it shows", tag="success", tagKind="ok") }}
     {% endcall %}
   {% endcall %}
   ```

2. Put the media in `assets/decks/my-talk/`. Keep clips short, muted and small:

   ```bash
   ffmpeg -i in.mov -an -vf "scale=960:-2" -c:v libx264 -preset slow -crf 28 -pix_fmt yuv420p -movflags +faststart clip.mp4
   ffmpeg -ss 1 -i clip.mp4 -frames:v 1 -q:v 4 clip.jpg
   ```

3. Run `bun run start` and open `/my-talk.html`. The deck never writes to the URL: no hash, no query.

## Components

Import them `with context`, so that `cite` and `refs` can read the page's `references`.
Text arguments are rendered as trusted HTML.

| Macro                                  | Arguments                                                                                                                                                                                 | Use                                                                                                                                                                                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slide`                                | `kicker, title, lede, dots, mode, display, wide, axis`                                                                                                                                    | A slide. `mode="reveal"` keeps one stage and lights up elements with `data-step` in order. Stages move up and down on the canvas; `axis="x"` moves them sideways                                                                                            |
| `stage`                                | `cites, short`                                                                                                                                                                            | One view inside a slide. Stages move vertically (sideways with `slide(axis="x")`). `cites` adds footnotes                                                                                                                                                   |
| `cite(id)`                             | reference id                                                                                                                                                                              | Superscript number linked to the source                                                                                                                                                                                                                     |
| `refs(ids, short)`                     | list of ids                                                                                                                                                                               | Footnote line (`stage(cites=…)` calls this)                                                                                                                                                                                                                 |
| `video`                                | `src, caption, tag, tagKind ("ok"/"bad"), height, poster`                                                                                                                                 | Muted looping clip. It plays only while its stage is visible                                                                                                                                                                                                |
| `points(items)`                        | `[{label, text}]`                                                                                                                                                                         | Labelled bullets                                                                                                                                                                                                                                            |
| `statement`                            | `text, rule, size, cls`                                                                                                                                                                   | Large serif sentence                                                                                                                                                                                                                                        |
| `pair(items)`                          | `[{title, text}]`                                                                                                                                                                         | Two numbered headlines                                                                                                                                                                                                                                      |
| `stats(items)`                         | `[{value, unit, title, text}]`                                                                                                                                                            | Big numbers or short findings in columns                                                                                                                                                                                                                    |
| `cards(items, cols, compact)`          | `[{label, title, text}]`; `cols` columns (default: one per card); `compact` smaller text                                                                                                  | Cards with a top rule                                                                                                                                                                                                                                       |
| `image(src, caption, height, fit)`     | `fit="cover"` for photos, `"contain"` for charts                                                                                                                                          | Still image or figure                                                                                                                                                                                                                                       |
| `intervals(rows, n, labels, note)`     | `rows [{name, note, a: {k, p, lo, hi}, b: {…}}]`, percent values                                                                                                                          | Success rates with 95 % intervals, two arms per row                                                                                                                                                                                                         |
| `ladder(items)`                        | `[{tag, question, rows: [[term, text]]}]`                                                                                                                                                 | Question → test → finding. In a reveal slide, each rung is one step                                                                                                                                                                                         |
| `bars`                                 | `rows [{name, note, a, b}], max, labels, legend`                                                                                                                                          | Paired horizontal bars (baseline vs. variant)                                                                                                                                                                                                               |
| `questions`                            | `items [{q, chips: [{name, alt}]}], legend`                                                                                                                                               | Question list with name chips                                                                                                                                                                                                                               |
| `timeline(tl)`                         | `{start, end, ticks, legend: [{label, level}], rows: [{lane, bars: [{a, b, text, cite, small, level, when, popTitle, pop: [..], popFigure}], marks: [{at, text, when, popTitle, pop}]}]}` | Gantt timeline on a linear axis. Dates are decimal years. `pop` items show as a hover card (tap on phones); a bar `cite` adds a footnote mark; `popFigure: "decks/x.svg"` (a file under `_includes`) shows that SVG or HTML instead, to the left of the bar |
| `hint(label, items, popHead, popWhen)` | inline text + list                                                                                                                                                                        | Dotted-underline text with the same hover card                                                                                                                                                                                                              |
| `matrix(head, rows, note)`             | `head [labels]`, `rows [{name, sub, cells: [html]}]`, `note`                                                                                                                              | Comparison table (approaches × questions). Wrap a cell in `<i>` to mark an expectation rather than a result                                                                                                                                                 |
| `takeaways(items)`                     | `[{title, text}]`                                                                                                                                                                         | Numbered closing points                                                                                                                                                                                                                                     |

Layout helpers in `deck.css`:

- `cols cols-2`, `cols-3`, `cols-media` (media and text), `cols-media-r` (two media and text)
- spacing: `mt-s`, `mt-m`, `mt-l`
- text: `muted`, `small`, `sans`, `note`

## Controls

| Key                      | Action                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| → ↓ Space PageDown Enter | next stage, then next slide (clickers send PageDown). ↓ ↑ scroll instead in the fluid layout |
| ← ↑ PageUp Backspace     | back                                                                                         |
| Wheel or trackpad, swipe | one step (both axes on the canvas; sideways only in the fluid layout)                        |
| F                        | full screen                                                                                  |
| C                        | show the webcam area (top right, kept empty on every slide)                                  |
| R                        | recording mode: hides the counter, help line and arrows                                      |
| Esc                      | close an open hover card                                                                     |

## Availability window

If `expires` is set, the deck shows a short notice instead of the slides after that time. The media files stay on the server until you delete them. To look at an expired deck locally, remove `expires` from the front matter.

## Recording in Zoom

1. Open the deck in a browser and press F (full screen) and R (recording mode).
2. Start a Zoom meeting alone. Share the browser window and turn on the camera. Put the camera thumbnail in the top-right corner; press C to see that area.
3. Use the arrow keys or a clicker. Each stage starts its clips from the beginning.
