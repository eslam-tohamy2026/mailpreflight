# mailpreflight

**Check your email before you send it.**

[![tests](https://github.com/eslam-tohamy2026/mailpreflight/actions/workflows/test.yml/badge.svg)](https://github.com/eslam-tohamy2026/mailpreflight/actions/workflows/test.yml)

- **Live demo:** https://eslam-tohamy2026.github.io/mailpreflight/ (add `#demo` for a broken promo email, `#demo-dark` for the simulated dark-mode view)
- **Offline by design:** one HTML page, no network calls (`connect-src 'none'`), remote images are never fetched — your email never leaves the page
- **Also a CLI:** zero-dependency Node, same rules, `--fail-under` for CI

An email that looks perfect in your browser breaks in Outlook, gets clipped by Gmail, and turns invisible in dark mode. mailpreflight reads the HTML and tells you what will actually happen, with a score, a list of concrete fixes, a preview at 600 px and 375 px, and a simulated dark-mode view.

![mailpreflight checking a broken promo email: score 7/100, 4 errors, 8 warnings, 4 notes](docs/screenshot.png)

![The same email in the simulated dark-mode preview, colours inverted the way Gmail and Outlook apps force them](docs/screenshot-dark.png)

## What it checks

57 checks in all (`node cli.js --list-checks` prints them with severities and
clients). The groups:

**Size and delivery**
- Gmail's ~102 KB clipping limit — and the 80 KB budget you should actually aim for, because your sending platform adds tracking code and Gmail on mobile can clip lower
- Very heavy messages for Outlook; embedded CSS over ~16 KB, which Gmail may drop

**Layout that breaks in Outlook**
- `display:flex` and `display:grid` (classic Outlook for Windows uses Word's engine and drops both), `position`, `transform`, CSS variables, `float`
- `background-image` without a VML fallback (recognised when the fallback is there — no false alarm), `@font-face` web fonts, external `<link>` stylesheets and `@import`
- `<style>` in `<body>`, `max-width` without an Outlook ghost table, elements wider than 600 px, no table layout, tables without `role="presentation"`

**Images**
- Missing `alt` text, useless alt text (`"image"`, a file name), alt text over 125 characters, missing width/height (CSS dimensions count), `http://` sources, `data:` URIs (Gmail blocks them), relative URLs that never load in an inbox, WebP (no classic Outlook support), image-only emails

**Links**
- `http://` links, `javascript:` links, anchors with no `href`, empty links (including an image link with no alt text), relative URLs, link text showing a different address than the destination, "click here" link text, tracking parameters

**Structure, accessibility and deliverability**
- Missing `<!doctype html>`, `<html>`, `<body>`, `lang`, `<title>`, charset, viewport meta, preheader text (a real hidden preheader, not just any `display:none`)
- Hard-coded pure white/black with no dark-mode handling — hex, `white`/`black`, `rgb(…)` and `bgcolor` — silenced by a real colour-scheme declaration or a `prefers-color-scheme` block
- Font sizes under 12 px (including decimals like 11.5 px), `<script>`, `<form>`, `<iframe>`/`<video>`/`<audio>`, `<button>`
- No unsubscribe link, spam-trigger phrases, unresolved merge tags (`{{…}}`, `%%…%%`, `*|…|*`)

**Per client.** Every finding is tagged Gmail, Outlook and/or Apple Mail, and the result carries a per-client summary — so you can see at a glance that an email has, say, 3 Gmail errors and 4 Outlook errors. The web UI filters by client and severity.

## Scoring

Start at 100, subtract 12 per error, 5 per warning, 1 per note — plus a small capped amount per extra occurrence, so ten broken images cost more than one. A is 90+, B 80+, C 70+, D 55+, F below. Every finding carries the fix, not just the complaint.

## Install

No dependencies, Node 16 or newer for the CLI. The web page needs nothing at all.

```bash
git clone https://github.com/eslam-tohamy2026/mailpreflight.git
cd mailpreflight
npm test            # 45 tests, no dependencies to install
```

Or just open `index.html` — or the live demo — and paste your email.

## The CLI

```bash
node cli.js email.html
node cli.js email.html --json --report report.md
node cli.js a.html b.html --fail-under 85   # several files; JSON becomes an array
node cli.js email.html --only error         # errors only (error|warn|info)
node cli.js email.html --strict             # exit 1 when any error is found
node cli.js --list-checks                   # all 57 checks, severities, clients
cat email.html | node cli.js - --json
```

Exit codes: 0 ok, 1 below the threshold or errors with `--strict`, 2 usage error (unknown option, non-numeric `--fail-under`, missing file).

### Use it in CI

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with:
    node-version: 20
- run: node mailpreflight/cli.js templates/*.html --fail-under 85
```

## Use it as a library

```js
const M = require('./app.js');
const r = M.analyze(html);
r.score; r.grade; r.checks; r.counts; r.stats; r.clients;
M.CHECKS;              // all 57 checks: { id, severity, title }
M.toMarkdownReport(r, 'email.html');
```

Each check has `id`, `severity`, `title`, `detail`, `fix`, `count` (occurrences) and `clients` (`gmail`, `outlook`, `apple`). `r.clients` is `{ gmail: { error, warn, issues: [ids…] }, outlook: {…}, apple: {…} }`.

## How this compares

| Tool | What it does | Cost |
| --- | --- | --- |
| Litmus / Email on Acid | Renders real screenshots of your email in dozens of clients, plus spam and link checks | Paid subscription |
| Parcel | Code, preview and test HTML email in the browser, with client previews | Paid for previews |
| caniemail.com | Reference tables of which CSS/HTML features each client supports | Free |
| **mailpreflight** | **Static checks on your HTML, offline, in the browser or CI — 57 checks with fixes and a per-client split** | **Free, MIT** |

The paid tools show you what the email *looks like* in each client. mailpreflight does not render in Outlook's engine and cannot replace that — it flags the patterns that are known to break, with the fix, before you pay for a screenshot run. Use both: mailpreflight on every save and every commit, a render test before a big campaign. The client-support notes here follow public caniemail.com data; clients change, so send a real test to Gmail, Outlook and Apple Mail before a campaign.

## Tests

```bash
node test.js     # or: npm test
```

45 tests: a clean email and the `samples/clean.html` fixture (99/100, grade A), the broken promo sample, every check family, and the false positives v2 fixed — CSS words in the email copy, a VML fallback, CSS image dimensions, a stray `display:none` passing as a preheader, `javascript:` links double-counted as relative — plus the CLI end to end, including `--fail-under`, stdin, multi-file JSON, `--list-checks` and usage errors.

## Samples

- `samples/promo.html` — a realistic promo email with 16 findings (scores 7/100). The browser demo loads this file; `samples/build-sample.js` regenerates `samples/promo.js` from it so the two can never drift.
- `samples/clean.html` — a genuinely good email: table layout with an Outlook ghost table, real preheader, colour-scheme + dark styles, unsubscribe link. Scores 99/100.

## Limits, said plainly

- It reads HTML as text. It does not render in Outlook's engine, so it reports known-risk patterns rather than simulating each client. The dark-mode preview is a colour-inversion simulation of what Gmail and Outlook apps force — not a render.
- No image fetching, by design: it checks markup and attributes, not whether a URL is alive or how heavy the image is.
- It cannot check SPF, DKIM, DMARC or the List-Unsubscribe header — those live outside the HTML. The report says so where it matters.
- The score is a house rule, not an industry standard. The findings are the useful part.

## Changelog

See [CHANGELOG.md](CHANGELOG.md). 2.0.0 is a major release: 57 checks (was 14 findings), per-client results, dark-mode preview, `package.json` and a stricter, occurrence-aware score. Scores from 1.0.0 are not comparable.

## License

MIT.
