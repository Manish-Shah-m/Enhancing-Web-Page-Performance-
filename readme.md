# Bench Notes: Week 4 report (performance and accessibility)

## How I worked
I audited my Week 3 page by reading the code, then fixed what I found. The
numbers in the "Measurements" section come from running the tools on both
versions. Anything I haven't measured is marked as such.

## 1. What the audit found

**Performance**

| Finding | Why it matters |
|---|---|
| Fonts came from Google Fonts: a render-blocking stylesheet on another origin, plus two extra connections (`fonts.googleapis.com`, `fonts.gstatic.com`) before any text could be styled | Third-party requests sit on the critical path and can't be cached or controlled by me |
| The schedule list was built by JS from a template | Content below the intro appeared late and pushed the notes section down (layout shift). With JS off, the schedule didn't exist |
| Ledger cells and slider values were empty in the HTML and filled in by JS | Same: values appear and column widths change after first paint |
| `setText()` forced a reflow (`offsetWidth`) for every changed cell on every `input` event | Reads and writes interleaved, about a dozen forced layouts per slider tick |
| `localStorage.setItem` ran synchronously on every slider tick | Synchronous storage writes on the main thread, dozens per second while dragging |
| CSS and JS shipped unminified | Larger transfer than necessary |

**Accessibility**

| Finding | Why it matters |
|---|---|
| Skip link pointed at a `<section>` that isn't focusable | Some browsers move the view but not keyboard focus |
| `#ledger-empty` was `role="status"` and toggled with `hidden` | Live regions that appear later are often not announced |
| Error messages were written on blur into plain `<p>`s, and `.error:empty` used `display:none` | Screen-reader users heard no feedback, and a `display:none` region can't announce |
| Dragging a slider changed the results, but nothing told a screen-reader user | The calculator's output was silent |
| `<output>` has an implicit live-region role, so it duplicated the slider's `aria-valuetext` | Double announcements on every change |
| `list-style: none` on the nav and the schedule | Safari with VoiceOver drops list semantics when this is set |
| The `+` / `−` on the notes were CSS generated content | Some screen readers read them aloud ("plus") |
| Radio "g / oz" used a fill to show the selected state | Invisible in Windows High Contrast mode |
| The hidden radio inputs were `position:absolute` with no positioned parent | Focusing one can scroll the page to the wrong place |
| `.field-pair` used `1fr 1fr` | `1fr` is `minmax(auto, 1fr)`, so number inputs can stop columns shrinking and overflow at 320px |
| Small 12px accent text for "next day" | Passes contrast but hard to read |

## 2. What I changed

### Performance
1. **Self-hosted the fonts.** Removed the Google Fonts `<link>`s and the two
   `preconnect`s. The `@font-face` rules use `font-display: swap` so text is
   never invisible. I preload the three files used on the first screen
   (Newsreader roman and italic, Plex Mono 400); the Plex Mono 500 file loads on demand.
2. **Moved static content into the HTML.** The schedule steps and the default
   ledger values are now in the markup. The page is complete at first paint, so
   there is less to shift, and the schedule works without JS (it shows elapsed
   time, e.g. "+5:55", until JS swaps in clock times). Side effect: about 30
   fewer lines of JS.
3. **Removed forced reflows.** The change-flash uses `element.animate()`, which
   needs no reflow trick, and checks `prefers-reduced-motion` itself.
4. **Debounced storage writes** (300 ms, plus a flush on `pagehide`).
5. **CSS tidy-up.**
   - Swatches and bar segments share one `--c` custom property per ingredient,
     replacing 10 near-identical rules.
   - Removed the `@keyframes` flash and `:empty` hacks that are no longer used.
   - Hard-coded border colour moved into a token.
   - No ID selectors, no deep descendant chains.
6. **Minified** with esbuild (commands below).

### Accessibility
1. Skip link now targets `<main id="main" tabindex="-1">`.
2. One always-present spoken live region (`#live`) announces the recalculated
   amounts after a 700 ms pause, or the first validation problem. The visible
   `#status` still handles Copy and Reset.
3. Error `<p>`s are `aria-live="polite"` and stay in the layout when empty.
4. `<output>` is `aria-hidden`; sliders already expose `aria-valuetext`.
5. `role="list"` on the nav and schedule lists.
6. Decorative section numbers are `aria-hidden`; "+/−" has empty alt text.
7. `forced-colors` rule for the unit switch and swatches.
8. Radio inputs anchored to their labels; `minmax(0, 1fr)` on the field pair.

### What was already in place from Week 3
Language attribute, one `h1` with a logical heading order, labelled landmarks,
real `<label>`s on every control, `<fieldset>`/`<legend>` groups, a
`<caption>` on the table, `aria-invalid` and `aria-describedby` on inputs,
visible focus styles, 44px targets, native `<details>`, and a
`prefers-reduced-motion` rule.

## 3. Things I considered and left alone
- **Splitting critical CSS.** The stylesheet is small and same-origin. Moving
  the fonts removed the real blocking cost. Inlining a subset would mean
  maintaining two copies of the same rules. I would revisit this only if
  Lighthouse shows CSS as a major part of FCP.
- **Image optimisation.** The page has no images. If I add photos: `srcset`,
  AVIF/WebP, explicit `width`/`height`, `loading="lazy"` below the fold, and
  meaningful `alt` text.
- **`content-visibility: auto`** on the lower sections. Little to gain on a
  page this short, and it risks scroll jumps.
- **A matched fallback font** (`size-adjust` / `ascent-override`) to remove
  the shift when web fonts swap in. Worth doing; I'd generate the values with
  Capsize or Fontaine rather than guess them.

## 4. Build and deploy
```
mkdir -p dist/css dist/js
npx esbuild css/styles.css --minify --outfile=dist/css/styles.css
npx esbuild js/main.js --minify --outfile=dist/js/main.js
cp -r fonts dist/fonts && cp index.html dist/
```
Server side: enable Brotli or gzip, and long `Cache-Control` on `fonts/`.
Fonts are SIL OFL licensed; keep their licence files in `fonts/`.

## 5. Measurements (fill in)
Chrome DevTools, Lighthouse, Mobile, Simulated throttling, incognito window
with extensions off. Median of three runs.

| | Week 3 | Week 4 |
|---|---|---|
| Performance score | | |
| First Contentful Paint | | |
| Largest Contentful Paint | | |
| Total Blocking Time | | |
| Cumulative Layout Shift | | |
| Accessibility score | | |
| Requests / transfer size | | |
| CSS + JS size (raw / gzip) | | |

Also: WebPageTest (filmstrip and waterfall, to see the font request chain
disappear), and axe DevTools and WAVE on both versions. Record every issue
they report, including ones I didn't predict.

## 6. Manual accessibility checks (fill in)
- [ ] Keyboard only: skip link, tab order, sliders (arrows, Home/End), radios, `<details>`, Copy, Reset
- [ ] Screen reader (NVDA + Firefox or VoiceOver + Safari): slider announces name and value once; results are announced after a pause; errors are heard; table reads with headers
- [ ] 200% and 400% zoom (and 320px wide): no horizontal scroll, nothing clipped, sticky panel not sticking
- [ ] Windows High Contrast / forced colors: selected unit is visible
- [ ] `prefers-reduced-motion`: no flash, no bar animation
- [ ] JavaScript disabled: page readable, default formula and schedule visible

## 7. Colour contrast
Calculated by hand with the WCAG formula. Confirm with a contrast checker.

| Text on background | Ratio (approx.) | AA (4.5:1) |
|---|---|---|
| Ink on paper | 15:1 | Pass |
| Soft ink on paper | 6.5:1 | Pass |
| Accent on paper | 5.5:1 | Pass |
| Accent on deeper paper (section numbers, notes toggle) | 4.9:1 | Pass, narrow margin |
| Error red on sheet | 7.4:1 | Pass |
| Paper on accent (button hover) | 5.5:1 | Pass |

## 8. Known issues
- The Water row shows fresh water as a share of total flour (65.0% at the
  default), while the hydration slider says 75%. The fine print explains it,
  but it is likely to confuse a first-time user. A better label or a hydration
  line in the table would fix it.
- My Week 3 worked example said salt = 17.0 g. The page shows 16.9 g (16.949
  rounded to one decimal). The Week 3 document was wrong, not the code.
- Nothing here has been run through the tools yet; see sections 5 and 6.

## 9. What I learned
(Write this from your own runs: what the tools flagged that you didn't expect,
what moved the numbers most, and what didn't matter.)