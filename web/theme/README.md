# Shared theme

One set of tokens, frame and parts for control pages. The look needs no script,
no build step and no network request beyond the files in this folder.

| File | Use |
|---|---|
| `theme.css` | The parts. It imports `tokens.css`, so a page links this file only. |
| `tokens.css` | Colours, fonts and sizes as CSS variables. |
| `tokens.json` | The same values for tools that are not web pages. |
| `tokens-alt.css` | A second palette, "daylight". Link it after `theme.css`. |

```html
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="theme/theme.css">
<!-- second palette only: <link rel="stylesheet" href="theme/tokens-alt.css"> -->
```

Every selector starts at an `rk-` class. There is no reset: an element without a
part around it keeps the browser's own style.

## Try it on another page

Open [starter.html](../starter.html) to see the smallest example or inspect
the [gallery](gallery/index.html) for each state. For another project,
[generate a pinned starter](../../docs/theme-release.md#start-a-new-page)
from a reviewed release. It includes local files, ordered links and a lock.

## States

Set `data-state` on a panel, metric, status, ask, choice, rail, sheet, table row,
table cell or chart mark. A state colours that part only, not the parts inside it.

| `data-state` | Meaning | Look |
|---|---|---|
| `ready` | read and verified | teal |
| `waiting` | needs attention or an answer | amber |
| `failed` | failed or refused | coral |
| `stale` | last reading is old | sage |
| `unknown` | no reading | hatched |
| not set | no claim about state | cream |

Colour never says it alone. Put an `rk-status` with words in every panel, ask or
row that has a state. An unknown value is the word "Unknown", never `0` and never
an empty cell.

## Frame

```html
<body class="rk-frame">
  <header class="rk-cord">
    <span class="rk-elbow" aria-hidden="true"></span>
    <h1>Example service</h1>
    <p>Read at 10:42</p>
  </header>
  <nav class="rk-rail rk-tabs" aria-label="Views">
    <a href="#now" aria-current="page">Now <b>3</b></a>
    <a href="#history">History</a>
  </nav>
  <main>
    <div class="rk-grid">
      <!-- panels -->
    </div>
  </main>
  <footer class="rk-rail">Example data</footer>
</body>
```

- `rk-frame`: page surface, type and margins. Use it once, on `body`.
- `rk-cord`: the header: one elbow, one `h1` and at most one `p`.
- `rk-elbow`: decoration, always `aria-hidden="true"`.
- `rk-rail`: carries the cord beside anything that is not a panel. On a `footer`
  it ends the cord.
- `rk-tabs`: links with `aria-current="page"`. With a script that swaps panels,
  use `role="tablist"` and `role="tab"` buttons with `aria-selected` instead. The
  current tab is cream with a bar under it, never teal: teal means verified. In
  forced colours only the current tab has a bar.
- `rk-grid`: helper that puts metrics or panels side by side when they fit.

## Panel, metric and status

```html
<section class="rk-panel" data-state="ready" aria-labelledby="queue">
  <header>
    <h2 id="queue">Queue</h2>
    <p class="rk-status" data-state="ready">Verified 2 minutes ago</p>
  </header>
  <div class="rk-grid">
    <dl class="rk-metric"><dt>Open</dt><dd>12 <small>jobs</small></dd></dl>
    <dl class="rk-metric" data-state="failed"><dt>Errors</dt><dd>3</dd><dd>Failed since 10:30</dd></dl>
    <dl class="rk-metric" data-state="unknown"><dt>Latency</dt><dd>Unknown</dd><dd>No reading yet</dd></dl>
  </div>
</section>
```

Panels number themselves. The number is decoration and is not read out.

## Ask, choice and sheet

```html
<article class="rk-ask" data-state="waiting">
  <h3>Keep the nightly export?</h3>
  <p class="rk-status" data-state="waiting">Waiting for an answer</p>
  <p>It has not been opened for 30 days.</p>
  <dl><dt>Owner</dt><dd>Example team</dd></dl>
  <div class="rk-choices" role="group" aria-label="Keep the nightly export?">
    <button class="rk-choice" type="button" aria-pressed="false" data-recommended="true">Keep it <small>Recommended</small></button>
    <button class="rk-choice" type="button" aria-pressed="false">Stop it</button>
  </div>
</article>

<dialog class="rk-sheet" aria-labelledby="confirm">
  <h2 id="confirm">Confirm</h2>
  <p>Keep the nightly export?</p>
  <blockquote>Keep it</blockquote>
  <form class="rk-choices" method="dialog">
    <button class="rk-choice" value="cancel" autofocus>Go back</button>
    <button class="rk-choice" value="confirm" data-confirm="true">Confirm</button>
  </form>
</dialog>
```

- `data-recommended="true"` is an amber edge. Also write the word.
- `aria-pressed="true"` fills the choice with cream and adds a tick. Only the
  reader's own answer is filled. Add `data-state="ready"` once it is recorded.
- Without a script, use `<label class="rk-choice"><input type="radio" name="answer"> Keep it</label>`
  inside a `fieldset`. The checked one looks pressed.
- `data-confirm="true"` is the one filled action in a sheet.
- Put "Go back" first in the form and give it `autofocus`. A second Enter, or Enter
  in a field, then goes back. Confirming takes a deliberate move to that button.
- Escape closes a sheet without an answer. Set `returnValue` to `""` before each
  `showModal()`, and act only when it is `confirm` on close.
- The actions stay at the bottom edge of a tall sheet. When the screen is short for
  its text size they scroll with the content, so that they never cover the answer.
- `rk-choices` is a helper that spaces choices.
- Controls are at least 48px high.

## Table and chart

```html
<div class="rk-table" role="region" aria-label="Recent runs" tabindex="0">
  <table>
    <caption>Recent runs</caption>
    <thead><tr><th scope="col">Run</th><th scope="col">State</th><th scope="col" data-align="end">Seconds</th></tr></thead>
    <tbody>
      <tr data-state="ready"><th scope="row">Export</th><td><span class="rk-status" data-state="ready">Ready</span></td><td data-align="end">41</td></tr>
      <tr><th scope="row">Import</th><td><span class="rk-status" data-state="unknown">Unknown</span></td><td data-align="end" data-state="unknown">Unknown</td></tr>
    </tbody>
  </table>
</div>

<figure class="rk-chart">
  <figcaption>Jobs per day</figcaption>
  <svg viewBox="0 0 340 120" role="img" aria-label="Alpha 8, Beta 5">
    <line data-axis x1="0" y1="100" x2="340" y2="100"/>
    <rect data-series="1" fill="currentColor" x="20" y="20" width="24" height="80" rx="2"/>
    <rect data-series="2" fill="currentColor" x="60" y="50" width="24" height="50" rx="2"/>
    <text x="20" y="116">Mon</text>
  </svg>
  <ul><li data-series="1">Alpha</li><li data-series="2">Beta</li></ul>
</figure>
```

- `rk-table` goes on the wrapper, which scrolls sideways when it must.
- Chart marks paint with `currentColor`. `data-series="1"` to `"5"` says which
  series it is, and a series keeps its number when others are hidden. For a sixth,
  group the rest as "Other". Use `data-state` instead when the mark means a state.
- Two or more series need the `ul` legend. Label values directly or add a table in
  a `details`, so that no value depends on colour.
- Draw for a width of about 340 units so that text stays readable on a phone.

## Do not

- Do not write raw colours or a second font in a page. Use the tokens.
- Do not use a state colour for a series or for decoration.
- Do not put coral text straight on a hatched surface. `rk-status` brings its own
  surface and is safe there.
- Do not style bare elements to make a part look right. Fix the part here.

## Changing it

Change `tokens.css` and `tokens.json` together. A new palette changes token values
only. `node --test tests/theme-core.test.mjs` checks that the two files match, that
both palettes keep WCAG AA in every state, that chart colours stay apart for
colour-blind readers, and that nothing here loads from a network or names a page.

The font stacks use Saira when it is installed and a system font when it is not. No
font file is included or fetched.
