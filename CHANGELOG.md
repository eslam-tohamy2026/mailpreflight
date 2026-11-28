# Changelog

## 2.0.0 — 2026-11-28

A major release: 57 checks (was 14 findings), per-client results, a dark-mode
preview, and a real `package.json`. The score is stricter than 1.0.0 — the same
email scores lower now, because more real problems are caught. That is the
point; the findings are the useful part, not the number.

### Fixed

- CSS checks scanned the whole document, so words in the email copy itself
  (e.g. an article explaining `display:flex`) scored as Outlook errors. CSS
  is now read from `<style>` blocks and `style="…"` attributes only.
- Any `display:none` anywhere counted as a preheader, so most emails
  "passed" without one. A preheader now has to be a hidden block near the
  top of `<body>` with real text in it.
- A background image with a VML fallback still warned. The VML fallback is
  now recognised and the warning silenced.
- Images sized with CSS `width`/`height` still warned about missing
  dimensions. CSS dimensions now count.
- Unquoted attribute values (`src=http://…`, `href=http://…`) were missed
  entirely. Attributes are now parsed quoted, single-quoted or bare.
- The dark-mode check only saw hex colours and was silenced by any mention
  of the words "color-scheme" anywhere. It now sees hex, `white`/`black`,
  `rgb(…)` and `bgcolor`, and is only silenced by a real colour-scheme
  declaration or a `prefers-color-scheme` block.
- The "Outlook 200 KB cut" was stated as a fact. There is no published
  Outlook cut-off; it is now worded as what it is — a warning about very
  heavy messages.
- `node cli.js - --json --report …` wrote the "wrote report" line into the
  JSON output. It now goes to stderr when `--json` is on.
- The CLI silently ignored unknown options and a non-numeric `--fail-under`.
  Both now exit 2 with a message.
- Clicking a link inside the web preview navigated away from the page.
  Preview links and forms are now inert.

### Added

- 30+ new checks: `<script>`, `<form>`, `<iframe>`/`<video>`/`<audio>`,
  `<button>`, `javascript:` links, `@import`, `<style>` in `<body>`,
  embedded CSS over ~16 KB (Gmail may drop it), `float`, `border-radius`
  and `box-shadow` notes, `max-width` without an Outlook ghost table,
  elements wider than 600 px, relative image/link URLs, generic and
  over-long alt text, WebP, image-only emails, missing unsubscribe link,
  spam-trigger phrases, unresolved merge tags, missing doctype/`<body>`/
  charset/viewport, tables without `role="presentation"`, link text showing
  a different address, "click here" links, and a preheader that is too long.
- Per-client results: every finding is tagged Gmail, Outlook and/or Apple
  Mail, with a per-client error/warning summary in the CLI, the JSON, the
  report and the web UI (including filters).
- Occurrence-aware scoring: repeated problems cost a little more each time
  (capped), so ten broken images score worse than one.
- Gmail size guidance now uses the 80 KB budget to aim for, not just the
  ~102 KB hard limit, and says plainly that Gmail on mobile can clip lower.
- Web UI: simulated dark-mode preview (the forced inversion Gmail and
  Outlook apps apply), severity and per-client filters, per-client chips,
  and a "Copy fixes" button.
- CLI: `--list-checks` (all 57 checks with severities and clients),
  `--only error|warn|info`, several files in one run (JSON becomes an
  array), and `--version` now reads the real version.
- `package.json` (name, version, `bin`, `npm test`, Node ≥ 16), so
  `npm test` works and the tool can be installed.
- `samples/clean.html` — a genuinely good email (table layout, ghost table
  for Outlook, real preheader, colour-scheme + dark styles, unsubscribe)
  that scores 99/100 — and `samples/build-sample.js`, which regenerates
  the browser demo from `samples/promo.html` so the two can never drift.
- GitHub Actions workflow running the tests on Node 18, 20 and 22.

### Changed

- Scoring: base penalty per finding plus a small capped amount per extra
  occurrence. Scores from 1.0.0 are not comparable.
- `analyze()` results now also carry `version`, per-check `count` and
  `clients`, and a `clients` summary. All 1.0.0 fields are unchanged.
- The promo sample is unchanged, but it now scores 7/100 (was 19) because
  the new checks catch its missing doctype, charset, viewport and more.

## 1.0.0 — 2026-11-28

Initial release: offline web checker and zero-dependency Node CLI, 14 tests,
Gmail clipping, Outlook layout, alt text and dark-mode checks, scoring and
a Markdown report.
