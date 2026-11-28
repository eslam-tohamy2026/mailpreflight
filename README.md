# mailpreflight

**Check your email before you send it.**

[![mailpreflight](docs/screenshot.png)](https://eslam-tohamy2026.github.io/mailpreflight/)

- **Live demo:** https://eslam-tohamy2026.github.io/mailpreflight/ (add `#demo` for a broken promo email)
- **Offline by design:** one HTML page, no network calls (`connect-src 'none'`), remote images are never fetched
- **Also a CLI:** zero-dependency Node, same rules, `--fail-under` for CI

An email that looks perfect in your browser breaks in Outlook, gets clipped by Gmail, and turns invisible in dark mode. mailpreflight reads the HTML and tells you what will actually happen, with a score, a list of concrete fixes, and a preview at 600 px and 375 px.

## What it checks

**Size and delivery**
- Gmail's 100 KB clipping limit (the "View entire message" link where clicks die), and Outlook's 200 KB cut

**Layout that breaks**
- `display:flex` and `display:grid` (Outlook drops both)
- `position: absolute/fixed/sticky`, `transform`, CSS variables
- `background-image` without a VML fallback, `@font-face` web fonts
- external `<link>` stylesheets (Gmail strips them)
- no table layout at all

**Images**
- missing `alt` text, missing width/height, `http://` sources, `data:` URIs (Gmail blocks them)
- image-heavy messages with almost no text

**Links**
- `http://` links, anchors with no `href`, empty anchors, tracking parameters

**Structure and accessibility**
- missing `<html>`, `lang`, `<title>`, preheader text
- hard-coded pure white or black with no `color-scheme` (dark mode)
- font sizes under 12 px

## Scoring

Start at 100, subtract 12 per error, 5 per warning, 1 per note. A is 90+, B 80+, C 70+, D 55+, F below. Every finding carries the fix, not just the complaint.

## The CLI

```bash
node cli.js email.html
node cli.js email.html --json --report report.md
node cli.js email.html --fail-under 85        # CI gate, exits 1
node cli.js email.html --only error           # errors only
cat email.html | node cli.js - --json
```

## Use it as a library

```js
const M = require('./app.js');
const r = M.analyze(html);
r.score; r.grade; r.checks; r.counts; r.stats;
```

## Tests

```bash
node test.js
```

14 tests: a clean email passing, flexbox, grid and CSS variables, external stylesheets, image alt/width/http/data-URI rules, http links and empty anchors, text-to-image ratio, the Gmail clipping threshold, structure and dark-mode warnings, scoring, and the CLI end to end including `--fail-under` and stdin.

## Limits, said plainly

- It reads HTML as text. It does not render in Outlook's engine, so it reports known-risk patterns rather than simulating each client.
- No image fetching, by design: it checks markup and attributes, not whether a URL is alive or how heavy the image is.
- The score is a house rule, not an industry standard. The findings are the useful part.

## License

MIT.
