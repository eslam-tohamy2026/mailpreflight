/* mailpreflight - checks an HTML email before you send it. Zero dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Mailpreflight = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var GMAIL_CLIP = 102400;
  var OUTLOOK_CLIP = 200000;

  function stripTags(html) {
    return String(html)
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function count(html, re) {
    var m = String(html).match(re);
    return m ? m.length : 0;
  }

  function analyze(html) {
    var source = String(html || '');
    var lower = source.toLowerCase();
    var text = stripTags(source);
    var checks = [];
    var stats = {
      bytes: new TextEncoder().encode(source).length,
      images: count(lower, /<img\b/g),
      links: count(lower, /<a\b/g),
      words: text ? text.split(/\s+/).length : 0,
      tables: count(lower, /<table\b/g),
      styles: count(lower, /<style\b/g)
    };

    function add(id, severity, title, detail, fix) {
      checks.push({ id: id, severity: severity, title: title, detail: detail, fix: fix || '' });
    }

    var pct = Math.round((stats.bytes / GMAIL_CLIP) * 100);
    if (stats.bytes > GMAIL_CLIP) {
      add('size', 'error', 'Gmail will clip this email', 'It is ' + Math.round(stats.bytes / 1024) + ' KB; Gmail clips messages over 100 KB and shows a "View entire message" link.', 'Move CSS inline, drop unused rules, host images instead of embedding them.');
    } else if (pct > 80) {
      add('size', 'warn', 'Close to the Gmail clipping limit', Math.round(stats.bytes / 1024) + ' KB of 100 KB (' + pct + '%).', 'Trim whitespace between tags and unused CSS.');
    } else {
      add('size', 'pass', 'Size is safe', Math.round(stats.bytes / 1024) + ' KB of the 100 KB Gmail limit (' + pct + '%).');
    }
    if (stats.bytes > OUTLOOK_CLIP) add('size-outlook', 'warn', 'Heavy for Outlook', 'Over 200 KB, Outlook.com starts cutting the message.', '');

    var flex = count(lower, /display\s*:\s*(inline-)?flex/g);
    if (flex) add('css-flex', 'error', flex + ' flexbox rule(s)', 'Outlook on Windows ignores flexbox, so columns collapse into a single stack.', 'Use a table with role="presentation" for the layout.');
    var grid = count(lower, /display\s*:\s*(inline-)?grid/g);
    if (grid) add('css-grid', 'error', grid + ' CSS grid rule(s)', 'Outlook and many mobile clients ignore grid entirely.', 'Use tables.');
    var vars = count(lower, /var\(\s*--/g);
    if (vars) add('css-vars', 'warn', vars + ' CSS variable use(s)', 'CSS custom properties do not work in Outlook or older Gmail.', 'Inline the real values.');
    var pos = count(lower, /position\s*:\s*(absolute|fixed|sticky)/g);
    if (pos) add('css-position', 'warn', pos + ' positioned element(s)', 'Outlook drops positioned elements or stacks them badly.', 'Lay out with tables and padding.');
    var bgImg = count(lower, /background-image\s*:/g);
    if (bgImg) add('css-bg-image', 'warn', bgImg + ' background image(s)', 'Outlook needs VML for background images.', 'Add a solid fallback colour behind every background image.');
    var fontFace = count(lower, /@font-face/g);
    if (fontFace) add('webfont', 'warn', fontFace + ' web font(s)', 'Gmail and Outlook ignore web fonts; your text falls back to Arial or Times.', 'Set a solid fallback font stack.');
    var transforms = count(lower, /transform\s*:/g);
    if (transforms) add('css-transform', 'warn', transforms + ' transform rule(s)', 'Transforms are ignored by Outlook and some Android clients.', '');
    var linkTag = count(lower, /<link\b[^>]*rel=["']?stylesheet/g);
    if (linkTag) add('external-css', 'error', linkTag + ' external stylesheet(s)', 'Gmail strips <link> stylesheets, so those styles vanish.', 'Inline the CSS into the document.');

    var imgs = source.match(/<img\b[^>]*>/gi) || [];
    var noAlt = imgs.filter(function (tag) { return !/\balt\s*=/i.test(tag); });
    if (noAlt.length) add('img-alt', 'error', noAlt.length + ' image(s) without alt text', 'Images are blocked by default in many clients; without alt text the reader sees nothing.', 'Add alt text that describes the image or the offer.');
    var noSize = imgs.filter(function (tag) { return !/\bwidth\s*=/i.test(tag) || !/\bheight\s*=/i.test(tag); });
    if (noSize.length) add('img-size', 'warn', noSize.length + ' image(s) without width and height', 'Without dimensions the layout jumps while images load.', 'Set width and height attributes.');
    var dataUri = count(lower, /src=["']data:/g);
    if (dataUri) add('img-data-uri', 'error', dataUri + ' embedded data: image(s)', 'Gmail blocks data: URIs in images.', 'Host the image and link it with https.');
    var httpSrc = count(lower, /src=["']http:/g);
    if (httpSrc) add('img-http', 'error', httpSrc + ' image(s) over http', 'Insecure images are blocked or trigger a warning in most clients.', 'Use https.');
    if (stats.images > 0 && stats.words < 50) {
      add('text-ratio', 'warn', 'Mostly images, very little text', stats.images + ' images and only ' + stats.words + ' words.', 'Add real text.');
    }

    var httpLinks = count(lower, /<a\b[^>]*href=["']http:/g);
    if (httpLinks) add('link-http', 'error', httpLinks + ' link(s) over http', 'Insecure links get flagged or blocked.', 'Use https.');
    var noHref = count(lower, /<a\b(?![^>]*href)[^>]*>/g);
    if (noHref) add('link-no-href', 'warn', noHref + ' anchor(s) without href', 'They look like links and do nothing.', '');
    var emptyAnchor = count(lower, /<a\b[^>]*>\s*<\/a>/g);
    if (emptyAnchor) add('link-empty', 'warn', emptyAnchor + ' empty link(s)', 'An anchor with no text has nothing to click.', '');
    var utm = count(lower, /utm_/g);
    if (utm) add('link-utm', 'info', utm + ' tracking parameter(s)', 'Fine for campaigns, but strip them from internal links.', '');

    if (!/<html[\s>]/i.test(lower)) add('doctype', 'warn', 'No <html> element', 'A fragment is harder for clients to scale and centre.', 'Wrap the email in a full document.');
    var langMatch = source.match(/<html[^>]*\blang=["']([^"']+)["']/i);
    if (!langMatch) add('lang', 'warn', 'No lang attribute', 'Screen readers guess the language, and Arabic emails get read with English pronunciation.', 'Add lang="en" or lang="ar" to <html>.');
    if (!/<title[\s>]/i.test(lower)) add('title', 'info', 'No <title>', 'Some clients show it as a preview line.', '');
    if (stats.tables === 0) add('layout-table', 'warn', 'No table layout', 'Email clients are not browsers; tables are still the only layout that survives everywhere.', 'Wrap the content in a table with role="presentation".');
    var preheader = /preheader/i.test(source) || /display\s*:\s*none/i.test(source);
    if (!preheader) add('preheader', 'info', 'No preheader text', 'The preview line after the subject is free advertising space.', 'Add a hidden preheader div.');
    var colorScheme = /color-scheme/i.test(source);
    var hardBlackWhite = count(lower, /(background(-color)?\s*:\s*#?(fff(fff)?|000(000)?)\b)/g);
    if (hardBlackWhite && !colorScheme) {
      add('dark-mode', 'warn', 'Hard-coded black or white without a colour scheme', hardBlackWhite + ' rule(s) set pure white or black; in dark mode text can turn invisible.', 'Add <meta name="color-scheme" content="light dark">.');
    }
    var smallText = count(lower, /font-size\s*:\s*(?:[0-9]|1[0-1])px/g);
    if (smallText) add('font-size', 'warn', smallText + ' font size(s) under 12px', 'Mobile clients zoom or ignore tiny type.', 'Keep body text at 14px or more.');

    var penalty = { error: 12, warn: 5, info: 1, pass: 0 };
    var score = 100;
    checks.forEach(function (c) { score -= penalty[c.severity] || 0; });
    score = Math.max(0, Math.min(100, score));
    var grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 55 ? 'D' : 'F';
    var counts = { error: 0, warn: 0, info: 0, pass: 0 };
    checks.forEach(function (c) { counts[c.severity]++; });
    return { score: score, grade: grade, checks: checks, counts: counts, stats: stats };
  }

  function toMarkdownReport(result, name) {
    var lines = ['# mailpreflight report', ''];
    lines.push('- File: ' + (name || 'pasted HTML'));
    lines.push('- Score: ' + result.score + '/100 (grade ' + result.grade + ')');
    lines.push('- ' + result.counts.error + ' errors, ' + result.counts.warn + ' warnings, ' + result.counts.info + ' notes');
    lines.push('- ' + Math.round(result.stats.bytes / 1024) + ' KB, ' + result.stats.images + ' images, ' + result.stats.links + ' links, ' + result.stats.words + ' words');
    lines.push('');
    lines.push('## Findings');
    lines.push('');
    result.checks.forEach(function (c) {
      lines.push('### ' + c.severity.toUpperCase() + ' - ' + c.title);
      lines.push('');
      lines.push(c.detail);
      if (c.fix) { lines.push(''); lines.push('**Fix:** ' + c.fix); }
      lines.push('');
    });
    return lines.join('\n') + '\n';
  }

  return { analyze: analyze, toMarkdownReport: toMarkdownReport, GMAIL_CLIP: GMAIL_CLIP, stripTags: stripTags };
});
