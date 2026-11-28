/* mailpreflight 2.0.0 - checks an HTML email before you send it. Zero dependencies.
 *
 * Static analysis only: it reads the HTML as text and flags patterns that are
 * known to break in real clients (Gmail, classic Outlook on Windows, Apple
 * Mail). It does not render the email, so it reports risk, not a screenshot.
 * Client-support notes follow public caniemail.com data and the clients' own
 * documented behaviour; see README.md for the honest comparison with the
 * paid screenshot services.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Mailpreflight = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '2.0.0';
  var GMAIL_CLIP = 102400;          // ~102 KB: Gmail clips messages above this
  var GMAIL_SAFE = 81920;           // 80 KB: the budget to aim for (tracking code gets added at send time)
  var GMAIL_STYLE_LIMIT = 16384;    // ~16 KB: Gmail may drop embedded CSS above this
  var OUTLOOK_HEAVY = 200000;       // 200 KB: very heavy for Outlook, no hard cut
  var MAX_WIDTH = 600;              // the usual email canvas width

  /* Which clients each check matters for. Used for the per-client summary
     and the filters in the web UI. 'apple' is Apple Mail (the most capable
     client, so its list is short); 'gmail' is Gmail web + apps; 'outlook'
     is classic Outlook for Windows (Word engine) + Outlook.com. */
  var CLIENTS = {
    'size': ['gmail', 'outlook', 'apple'],
    'size-outlook': ['outlook'],
    'css-flex': ['outlook'], 'css-grid': ['outlook'],
    'css-vars': ['gmail', 'outlook'], 'css-position': ['gmail', 'outlook'],
    'css-bg-image': ['outlook'], 'webfont': ['gmail', 'outlook'],
    'css-transform': ['outlook'], 'external-css': ['gmail', 'outlook', 'apple'],
    'css-import': ['gmail', 'outlook', 'apple'], 'css-style-body': ['gmail'],
    'css-style-size': ['gmail'], 'css-float': ['outlook'],
    'css-radius': ['outlook'], 'css-shadow': ['outlook'],
    'css-max-width': ['outlook'], 'css-width': ['outlook', 'gmail'],
    'img-alt': ['gmail', 'outlook', 'apple'],
    'img-alt-generic': ['gmail', 'apple'], 'img-alt-long': ['apple'],
    'img-size': ['outlook', 'gmail'], 'img-data-uri': ['gmail'],
    'img-http': ['gmail', 'outlook', 'apple'],
    'img-relative': ['gmail', 'outlook', 'apple'], 'img-webp': ['outlook'],
    'text-ratio': ['gmail', 'outlook', 'apple'], 'img-only': ['gmail', 'outlook', 'apple'],
    'link-http': ['gmail', 'outlook', 'apple'], 'link-no-href': ['gmail', 'outlook', 'apple'],
    'link-empty': ['gmail', 'outlook', 'apple'], 'link-utm': ['gmail'],
    'link-js': ['gmail', 'outlook', 'apple'], 'link-relative': ['gmail', 'outlook', 'apple'],
    'link-mismatch': ['gmail', 'outlook', 'apple'], 'link-click-here': ['apple'],
    'doctype': ['gmail', 'outlook', 'apple'], 'doctype-missing': ['gmail', 'outlook', 'apple'],
    'lang': ['apple'], 'title': ['gmail'],
    'layout-table': ['outlook'], 'table-role': ['outlook', 'apple'],
    'preheader': ['gmail', 'apple'], 'preheader-long': ['gmail'],
    'dark-mode': ['gmail', 'outlook', 'apple'], 'dark-mode-no-styles': ['apple'],
    'font-size': ['gmail', 'apple'],
    'html-script': ['gmail', 'outlook', 'apple'], 'html-form': ['gmail', 'outlook', 'apple'],
    'html-embed': ['gmail', 'outlook', 'apple'], 'html-button': ['outlook'],
    'unsubscribe': ['gmail'], 'spam-words': ['gmail'], 'merge-tags': ['gmail'],
    'meta-viewport': ['gmail', 'apple'], 'meta-charset': ['gmail', 'outlook', 'apple'],
    'structure-body': ['gmail', 'outlook', 'apple']
  };

  /* Registry of every check, for --list-checks and for the docs. The severity
     here is the check's usual severity; 'size' can also be warn or pass. */
  var CHECKS = [
    ['size', 'error', 'Gmail clipping: over about 102 KB'],
    ['size-outlook', 'warn', 'Very heavy message for Outlook'],
    ['css-flex', 'error', 'flexbox (classic Outlook ignores it)'],
    ['css-grid', 'error', 'CSS grid (classic Outlook ignores it)'],
    ['css-vars', 'warn', 'CSS custom properties'],
    ['css-position', 'warn', 'position: absolute/fixed/sticky'],
    ['css-bg-image', 'warn', 'background-image without a VML fallback'],
    ['webfont', 'warn', '@font-face web fonts'],
    ['css-transform', 'warn', 'transform rules'],
    ['external-css', 'error', 'external <link> stylesheet'],
    ['css-import', 'error', '@import rules'],
    ['css-style-body', 'warn', '<style> block inside <body>'],
    ['css-style-size', 'warn', 'embedded CSS over about 16 KB'],
    ['css-float', 'warn', 'float rules'],
    ['css-radius', 'info', 'border-radius (square in Outlook)'],
    ['css-shadow', 'info', 'box-shadow (ignored by Outlook)'],
    ['css-max-width', 'info', 'max-width without an Outlook ghost table'],
    ['css-width', 'warn', 'elements wider than 600 px'],
    ['img-alt', 'error', 'images without alt text'],
    ['img-alt-generic', 'warn', 'useless alt text ("image", file name)'],
    ['img-alt-long', 'info', 'alt text over 125 characters'],
    ['img-size', 'warn', 'images without width and height'],
    ['img-data-uri', 'error', 'embedded data: images'],
    ['img-http', 'error', 'images over http'],
    ['img-relative', 'warn', 'images with relative URLs'],
    ['img-webp', 'info', 'WebP images (no classic Outlook support)'],
    ['text-ratio', 'warn', 'mostly images, very little text'],
    ['img-only', 'error', 'almost no text at all'],
    ['link-http', 'error', 'links over http'],
    ['link-no-href', 'warn', 'anchors without href'],
    ['link-empty', 'warn', 'empty links'],
    ['link-utm', 'info', 'tracking parameters'],
    ['link-js', 'error', 'javascript: links'],
    ['link-relative', 'warn', 'links with relative URLs'],
    ['link-mismatch', 'warn', 'link text shows a different address'],
    ['link-click-here', 'info', '"click here" link text'],
    ['doctype', 'warn', 'no <html> element'],
    ['doctype-missing', 'warn', 'no <!doctype html>'],
    ['structure-body', 'warn', 'no <body> element'],
    ['lang', 'warn', 'no lang attribute'],
    ['title', 'info', 'no <title>'],
    ['meta-charset', 'warn', 'no charset declared'],
    ['meta-viewport', 'info', 'no viewport meta tag'],
    ['layout-table', 'warn', 'no table layout'],
    ['table-role', 'warn', 'tables without role="presentation"'],
    ['preheader', 'info', 'no (or very short) preheader text'],
    ['preheader-long', 'info', 'preheader over 140 characters'],
    ['dark-mode', 'warn', 'hard-coded black/white, no dark-mode handling'],
    ['dark-mode-no-styles', 'info', 'dark-mode declared, no dark styles'],
    ['font-size', 'warn', 'font sizes under 12px'],
    ['html-script', 'error', '<script> tags'],
    ['html-form', 'error', '<form> elements'],
    ['html-embed', 'warn', '<iframe>/<video>/<audio> elements'],
    ['html-button', 'warn', '<button> elements'],
    ['unsubscribe', 'warn', 'no unsubscribe link'],
    ['spam-words', 'warn', 'spam-trigger phrases'],
    ['merge-tags', 'warn', 'unresolved merge tags']
  ];

  var SPAM_PHRASES = [
    '100% free', 'act now', 'claim your prize', 'congratulations, you have won',
    'double your income', 'earn money fast', 'free money', 'guaranteed',
    'limited time', 'make money', 'no risk', 'risk-free', 'urgent', 'winner',
    'you have been selected', 'you have won', 'cash prize', 'no cost'
  ];

  function byteLen(s) {
    try { return new TextEncoder().encode(s).length; }
    catch (e) { return String(s).length; }
  }

  function stripTags(html) {
    return String(html)
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&zwnj;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  function count(html, re) {
    var m = String(html).match(re);
    return m ? m.length : 0;
  }

  /* Attribute values, quoted, single-quoted or bare: src=http://x, href = "…" */
  function getAttr(tag, name) {
    var re = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i');
    var m = String(tag).match(re);
    if (!m) return null;
    if (m[1] != null) return m[1];
    if (m[2] != null) return m[2];
    return m[3];
  }

  function hasAttr(tag, name) { return getAttr(tag, name) !== null; }

  function allTags(source, name) {
    var m = String(source).match(new RegExp('<' + name + '\\b[^>]*>', 'gi'));
    return m || [];
  }

  function hostOf(url) {
    var u = String(url || '').replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split('/')[0];
    return u.toLowerCase().replace(/^www\./, '');
  }

  function isRelativeUrl(url) {
    var u = String(url || '').trim();
    if (!u) return false;
    if (u.charAt(0) === '#' || u.slice(0, 2) === '//') return false;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return false; /* any scheme: https:, mailto:, tel:, javascript:, data:, cid: */
    return true; /* /img/a.png, ../a.png, ./a.png, img/a.png — none of these load in an inbox */
  }

  function analyze(html) {
    var source = String(html || '');
    var lower = source.toLowerCase();
    var text = stripTags(source);
    var textLower = text.toLowerCase();

    /* CSS lives in <style> blocks and style="…" attributes only. Scanning the
       whole document for CSS (v1 did) flagged words in the email copy itself,
       e.g. an article explaining "display:flex" scored as an Outlook error. */
    var styleBlocks = [];
    source.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, function (_, c) { styleBlocks.push(c); return ''; });
    var inlineStyles = [];
    source.replace(/\bstyle\s*=\s*"([^"]*)"/gi, function (_, c) { inlineStyles.push(c); return ''; });
    source.replace(/\bstyle\s*=\s*'([^']*)'/gi, function (_, c) { inlineStyles.push(c); return ''; });
    var cssText = styleBlocks.join('\n') + '\n' + inlineStyles.join('\n');
    var styleBytes = styleBlocks.reduce(function (n, b) { return n + byteLen(b); }, 0);

    var tables = allTags(source, 'table');
    var imgs = allTags(source, 'img');
    var anchors = source.match(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi) || [];
    var anchorTags = allTags(source, 'a');

    var stats = {
      bytes: byteLen(source),
      images: imgs.length,
      links: anchorTags.length,
      words: text ? text.split(/\s+/).length : 0,
      tables: tables.length,
      styles: styleBlocks.length,
      styleBytes: styleBytes,
      tablesWithoutRole: tables.filter(function (t) { return !/\brole\s*=/i.test(t); }).length
    };

    var checks = [];

    function add(id, severity, title, detail, fix, n) {
      checks.push({
        id: id, severity: severity, title: title, detail: detail, fix: fix || '',
        count: n || 1, clients: CLIENTS[id] || []
      });
    }

    /* ---- Size and delivery ---- */

    var pct = Math.round((stats.bytes / GMAIL_CLIP) * 100);
    if (stats.bytes > GMAIL_CLIP) {
      add('size', 'error', 'Gmail will clip this email',
        'It is ' + Math.round(stats.bytes / 1024) + ' KB; Gmail clips messages over about 102 KB and hides the rest behind a "[Message clipped] View entire message" link. Anything below the cut — usually the unsubscribe link and footer — is effectively gone, and open tracking can break too.',
        'Aim for under 80 KB before your sending platform adds its tracking code. Move CSS inline only where needed, drop unused rules, shorten tracked links, host images instead of embedding them.');
    } else if (stats.bytes > GMAIL_SAFE) {
      add('size', 'warn', 'Close to the Gmail clipping limit',
        Math.round(stats.bytes / 1024) + ' KB of the 102 KB Gmail limit (' + pct + '%). Gmail on mobile can clip well below 102 KB, and your sending platform adds tracking code on top.',
        'Get under 80 KB: trim whitespace between tags, drop unused CSS, shorten link URLs.');
    } else {
      add('size', 'pass', 'Size is safe',
        Math.round(stats.bytes / 1024) + ' KB of the 102 KB Gmail limit (' + pct + '%).');
    }
    if (stats.bytes > OUTLOOK_HEAVY) {
      add('size-outlook', 'warn', 'Very heavy for Outlook',
        'Over 200 KB. There is no published Outlook cut-off, but very large messages render slowly and can be truncated by corporate filters.',
        'Same fix as the Gmail limit: get the HTML lean.');
    }

    /* ---- CSS that breaks in Outlook / Gmail ---- */

    var flex = count(cssText, /display\s*:\s*(inline-)?flex/gi);
    if (flex) add('css-flex', 'error', flex + ' flexbox rule' + (flex > 1 ? 's' : ''),
      'Classic Outlook for Windows (Word engine) ignores flexbox, so columns collapse into a single stack. Gmail drops it for non-Google accounts.',
      'Use a table with role="presentation" for the layout; keep flexbox only as a progressive enhancement on top of a table.', flex);
    var grid = count(cssText, /display\s*:\s*(inline-)?grid/gi);
    if (grid) add('css-grid', 'error', grid + ' CSS grid rule' + (grid > 1 ? 's' : ''),
      'Classic Outlook for Windows and several mobile clients ignore grid entirely.',
      'Use tables for the layout.', grid);
    var vars = count(cssText, /var\(\s*--/g);
    if (vars) add('css-vars', 'warn', vars + ' CSS variable use' + (vars > 1 ? 's' : ''),
      'CSS custom properties do not work in classic Outlook, and Gmail reads var() but not the variable declaration.',
      'Inline the real values.', vars);
    var pos = count(cssText, /position\s*:\s*(absolute|fixed|sticky)/gi);
    if (pos) add('css-position', 'warn', pos + ' positioned element' + (pos > 1 ? 's' : ''),
      'Outlook drops positioned elements or stacks them badly; Gmail strips position.',
      'Lay out with tables and padding.', pos);
    var bgImg = count(cssText, /background-image\s*:/gi);
    var hasVml = /<v:(rect|fill|roundrect)\b/i.test(source) || /<!--\[if mso\][\s\S]*?<v:/i.test(source);
    if (bgImg && !hasVml) add('css-bg-image', 'warn', bgImg + ' background image' + (bgImg > 1 ? 's' : ''),
      'Classic Outlook for Windows needs VML for background images; without it the image simply does not show.',
      'Add a VML fallback inside <!--[if mso]>…<![endif]--> and a solid fallback colour behind every background image.', bgImg);
    var fontFace = count(cssText, /@font-face/gi);
    if (fontFace) add('webfont', 'warn', fontFace + ' web font' + (fontFace > 1 ? 's' : ''),
      'Gmail and Outlook ignore web fonts; text falls back to Arial or Times. Only about a quarter of clients support @font-face at all.',
      'Set a solid fallback font stack, e.g. font-family: Georgia, "Times New Roman", serif.', fontFace);
    var transforms = count(cssText, /transform\s*:/gi);
    if (transforms) add('css-transform', 'warn', transforms + ' transform rule' + (transforms > 1 ? 's' : ''),
      'Transforms are ignored by classic Outlook and some Android clients.',
      'Do the rotation or scaling in the image itself before sending.', transforms);
    var linkTag = count(lower, /<link\b[^>]*rel\s*=\s*["']?stylesheet/gi);
    if (linkTag) add('external-css', 'error', linkTag + ' external stylesheet' + (linkTag > 1 ? 's' : ''),
      'Gmail strips <link> stylesheets, so those styles vanish for most readers.',
      'Inline the CSS into the document.', linkTag);
    var imports = count(styleBlocks.join('\n'), /@import\b/gi);
    if (imports) add('css-import', 'error', imports + ' @import rule' + (imports > 1 ? 's' : ''),
      '@import is stripped by Gmail and most other clients.',
      'Inline the CSS or paste the imported rules into the <style> block.', imports);
    if (/<body[\s\S]*?<style\b/i.test(source)) {
      add('css-style-body', 'warn', '<style> block inside <body>',
        'Gmail only reliably reads <style> in the <head>; a block in the body can be dropped.',
        'Move all <style> blocks into the <head>.');
    }
    if (styleBytes > GMAIL_STYLE_LIMIT) {
      add('css-style-size', 'warn', 'Embedded CSS is ' + Math.round(styleBytes / 1024) + ' KB',
        'Gmail may drop embedded CSS over about 16 KB, which silently unstyles the email.',
        'Inline the essential styles and keep the <style> block for media queries and dark-mode overrides only.');
    }
    var floats = count(cssText, /float\s*:\s*(left|right)/gi);
    if (floats) add('css-float', 'warn', floats + ' float rule' + (floats > 1 ? 's' : ''),
      'Classic Outlook ignores float, so floated columns stack or overlap.',
      'Use tables for columns.', floats);
    var radius = count(cssText, /border-radius\s*:/gi);
    if (radius) add('css-radius', 'info', radius + ' border-radius rule' + (radius > 1 ? 's' : ''),
      'Classic Outlook for Windows shows square corners — the design still works, it just looks plainer there.',
      'Make sure buttons and cards still read well with square corners, or add a VML roundrect fallback for Outlook.', radius);
    var shadow = count(cssText, /box-shadow\s*:/gi);
    if (shadow) add('css-shadow', 'info', shadow + ' box-shadow rule' + (shadow > 1 ? 's' : ''),
      'Shadows are ignored by classic Outlook and inconsistent in Gmail apps.',
      'Do not rely on a shadow for separation; use a border or background colour as well.', shadow);
    var maxW = count(cssText, /max-width\s*:/gi);
    if (maxW && !/<!--\[if mso\]/i.test(source)) {
      add('css-max-width', 'info', maxW + ' max-width rule' + (maxW > 1 ? 's' : '') + ' without an Outlook fallback',
        'Classic Outlook ignores max-width, so a fluid email can stretch full-width there.',
        'Wrap the content in a <!--[if mso]> ghost table with a fixed width.', maxW);
    }
    var wide = 0;
    tables.concat(imgs).forEach(function (tag) {
      var w = getAttr(tag, 'width');
      if (w && parseInt(w, 10) > MAX_WIDTH) wide++;
    });
    var mW = cssText.match(/(?<![\w-])width\s*:\s*(\d+)px/gi) || [];
    mW.forEach(function (m) { if (parseInt(m.replace(/\D/g, ''), 10) > MAX_WIDTH) wide++; });
    if (wide) add('css-width', 'warn', wide + ' element' + (wide > 1 ? 's' : '') + ' wider than 600 px',
      'The usual email canvas is 600 px; wider elements force horizontal scrolling on desktop and overflow on phones.',
      'Keep the outer table at 600 px (or 100% with max-width: 600px plus a ghost table for Outlook).', wide);

    /* ---- Images ---- */

    var noAlt = imgs.filter(function (tag) { return !hasAttr(tag, 'alt'); });
    if (noAlt.length) add('img-alt', 'error', noAlt.length + ' image' + (noAlt.length > 1 ? 's' : '') + ' without alt text',
      'Images are blocked by default in many clients; without alt text the reader sees nothing, and screen readers skip the image entirely.',
      'Add alt text that describes the image or the offer. Leave alt="" only on purely decorative images.', noAlt.length);
    var genericAlt = imgs.filter(function (tag) {
      var a = (getAttr(tag, 'alt') || '').trim().toLowerCase();
      return a === 'image' || a === 'photo' || a === 'picture' || a === 'img' ||
        a === 'banner' || a === 'pic' || a === 'graphic' || a === 'logo' ||
        /\.(png|jpe?g|gif|webp|svg)$/.test(a) || /^(img|image|dsc|photo)[-_]?\d+$/.test(a);
    });
    if (genericAlt.length) add('img-alt-generic', 'warn', genericAlt.length + ' image' + (genericAlt.length > 1 ? 's' : '') + ' with useless alt text',
      'Alt text like "image", "banner" or a file name tells a screen-reader user — and a reader with images blocked — nothing.',
      'Write what the image shows or what it links to, e.g. alt="Shop the autumn collection".', genericAlt.length);
    var longAlt = imgs.filter(function (tag) { return (getAttr(tag, 'alt') || '').length > 125; });
    if (longAlt.length) add('img-alt-long', 'info', longAlt.length + ' alt text' + (longAlt.length > 1 ? 's' : '') + ' over 125 characters',
      'Most screen readers stop reading alt text after about 125 characters.',
      'Keep alt text short and move the detail into the email body.', longAlt.length);
    var noSize = imgs.filter(function (tag) {
      var style = getAttr(tag, 'style') || '';
      var cssW = /width\s*:/i.test(style) && /height\s*:/i.test(style);
      return !(hasAttr(tag, 'width') && hasAttr(tag, 'height')) && !cssW;
    });
    if (noSize.length) add('img-size', 'warn', noSize.length + ' image' + (noSize.length > 1 ? 's' : '') + ' without width and height',
      'Without dimensions the layout jumps while images load, and Outlook ignores CSS width on images.',
      'Set width and height attributes (Outlook reads the attributes, not the CSS).', noSize.length);
    var dataUri = imgs.filter(function (tag) { return /^data:/i.test((getAttr(tag, 'src') || '').trim()); }).length;
    if (dataUri) add('img-data-uri', 'error', dataUri + ' embedded data: image' + (dataUri > 1 ? 's' : ''),
      'Gmail blocks data: URIs in images, and they bloat the message towards the clipping limit.',
      'Host the image and link it with https.', dataUri);
    var httpSrc = imgs.filter(function (tag) { return /^http:/i.test((getAttr(tag, 'src') || '').trim()); }).length;
    if (httpSrc) add('img-http', 'error', httpSrc + ' image' + (httpSrc > 1 ? 's' : '') + ' over http',
      'Insecure images are blocked or trigger a warning in most clients.',
      'Use https.', httpSrc);
    var relImg = imgs.filter(function (tag) { return isRelativeUrl(getAttr(tag, 'src')); }).length;
    if (relImg) add('img-relative', 'warn', relImg + ' image' + (relImg > 1 ? 's' : '') + ' with a relative URL',
      'A relative URL has nothing to resolve against in an inbox, so the image never loads.',
      'Use an absolute https:// URL on a public server.', relImg);
    var webp = imgs.filter(function (tag) { return /\.webp(\?|#|$)/i.test(getAttr(tag, 'src') || ''); }).length;
    if (webp) add('img-webp', 'info', webp + ' WebP image' + (webp > 1 ? 's' : ''),
      'WebP is not supported in classic Outlook for Windows or older clients.',
      'Use PNG or JPEG for images that must show everywhere.', webp);
    if (stats.images > 0 && stats.words < 10) {
      add('img-only', 'error', 'Almost no text at all',
        stats.images + ' image' + (stats.images > 1 ? 's' : '') + ' and only ' + stats.words + ' words. With images blocked, the email is blank — and spam filters treat image-only mail with suspicion.',
        'Put the message in real HTML text and use images to support it, not carry it.');
    } else if (stats.images > 0 && stats.words < 50) {
      add('text-ratio', 'warn', 'Mostly images, very little text',
        stats.images + ' image' + (stats.images > 1 ? 's' : '') + ' and only ' + stats.words + ' words.',
        'Add real text: it survives image blocking, screen readers and spam filters.', stats.images);
    }

    /* ---- Links ---- */

    var httpLinks = anchorTags.filter(function (tag) { return /^http:/i.test((getAttr(tag, 'href') || '').trim()); }).length;
    if (httpLinks) add('link-http', 'error', httpLinks + ' link' + (httpLinks > 1 ? 's' : '') + ' over http',
      'Insecure links get flagged or blocked.',
      'Use https.', httpLinks);
    var noHref = anchorTags.filter(function (tag) { return !hasAttr(tag, 'href'); }).length;
    if (noHref) add('link-no-href', 'warn', noHref + ' anchor' + (noHref > 1 ? 's' : '') + ' without href',
      'They look like links and do nothing.',
      'Remove the anchor or give it a real destination.', noHref);
    var emptyAnchor = anchors.filter(function (a) {
      var inner = a.replace(/^<a\b[^>]*>/i, '').replace(/<\/a\s*>$/i, '');
      var innerText = stripTags(inner);
      if (innerText) return false;
      var innerImgs = allTags(inner, 'img');
      return !innerImgs.some(function (t) { return (getAttr(t, 'alt') || '').trim(); });
    }).length;
    if (emptyAnchor) add('link-empty', 'warn', emptyAnchor + ' empty link' + (emptyAnchor > 1 ? 's' : ''),
      'An anchor with no text — and no image with alt text — has nothing to click and nothing for a screen reader to announce.',
      'Give the link text, or alt text on the image inside it.', emptyAnchor);
    var utm = 0;
    anchorTags.forEach(function (tag) { var h = getAttr(tag, 'href') || ''; utm += count(h, /utm_/g); });
    if (utm) add('link-utm', 'info', utm + ' tracking parameter' + (utm > 1 ? 's' : ''),
      'Fine for campaigns, but strip them from internal links.',
      '', utm);
    var jsLinks = anchorTags.filter(function (tag) { return /^\s*javascript:/i.test(getAttr(tag, 'href') || ''); }).length;
    if (jsLinks) add('link-js', 'error', jsLinks + ' javascript: link' + (jsLinks > 1 ? 's' : ''),
      'Script links are stripped by every client and look like phishing.',
      'Link to a real page instead.', jsLinks);
    var relLinks = anchorTags.filter(function (tag) { return isRelativeUrl(getAttr(tag, 'href')); }).length;
    if (relLinks) add('link-relative', 'warn', relLinks + ' link' + (relLinks > 1 ? 's' : '') + ' with a relative URL',
      'A relative link has nothing to resolve against in an inbox, so it goes nowhere.',
      'Use an absolute https:// URL.', relLinks);
    var mismatch = 0;
    anchors.forEach(function (a) {
      var tag = a.match(/^<a\b[^>]*>/i)[0];
      var href = getAttr(tag, 'href') || '';
      var inner = a.replace(/^<a\b[^>]*>/i, '').replace(/<\/a\s*>$/i, '');
      var label = stripTags(inner).trim();
      if (/^https?:\/\/\S+$/i.test(label) && /^https?:\/\//i.test(href) && hostOf(label) && hostOf(label) !== hostOf(href)) mismatch++;
    });
    if (mismatch) add('link-mismatch', 'warn', mismatch + ' link' + (mismatch > 1 ? 's' : '') + ' whose text shows a different address',
      'The visible text shows one URL and the link goes to another. That is exactly what phishing looks like, and filters notice.',
      'Make the link text describe the destination instead of showing a URL.', mismatch);
    var clickHere = anchors.filter(function (a) {
      var inner = a.replace(/^<a\b[^>]*>/i, '').replace(/<\/a\s*>$/i, '');
      var label = stripTags(inner).trim().toLowerCase();
      return label === 'click here' || label === 'click' || label === 'here';
    }).length;
    if (clickHere) add('link-click-here', 'info', clickHere + ' "click here" link' + (clickHere > 1 ? 's' : ''),
      'A screen-reader user tabbing through links hears "click here" with no idea where it goes.',
      'Say where the link goes: "See the opening hours" instead of "Click here".', clickHere);

    /* ---- Structure, accessibility and deliverability ---- */

    if (!/<html[\s>]/i.test(lower)) add('doctype', 'warn', 'No <html> element',
      'A fragment is harder for clients to scale and centre.',
      'Wrap the email in a full document.');
    if (!/<!doctype html>/i.test(source)) add('doctype-missing', 'warn', 'No <!doctype html>',
      'Without a doctype some clients fall back to quirks mode and render spacing unpredictably.',
      'Start the file with <!doctype html>.');
    if (!/<body[\s>]/i.test(lower)) add('structure-body', 'warn', 'No <body> element',
      'Clients expect a body; a fragment can lose its background and centring.',
      'Wrap the content in <body>.');
    var langMatch = source.match(/<html[^>]*\blang\s*=\s*["']([^"']+)["']/i);
    if (!langMatch) add('lang', 'warn', 'No lang attribute',
      'Screen readers guess the language, and Arabic emails get read with English pronunciation.',
      'Add lang="en" or lang="ar" to <html>.');
    if (!/<title[\s>]/i.test(lower)) add('title', 'info', 'No <title>',
      'Some clients show it as a preview line.',
      'Add a short <title> matching the subject.');
    if (!/<meta\b[^>]*charset\s*=/i.test(source)) add('meta-charset', 'warn', 'No charset declared',
      'Without UTF-8, accented letters and emoji can arrive as mojibake.',
      'Add <meta charset="utf-8"> as the first thing in <head>.');
    if (!/<meta\b[^>]*name\s*=\s*["']?viewport["']?/i.test(source)) add('meta-viewport', 'info', 'No viewport meta tag',
      'Mobile clients scale the email better with one.',
      'Add <meta name="viewport" content="width=device-width, initial-scale=1">.');
    if (stats.tables === 0) {
      add('layout-table', 'warn', 'No table layout',
        'Email clients are not browsers; tables are still the only layout that survives everywhere.',
        'Wrap the content in a table with role="presentation".');
    } else if (stats.tablesWithoutRole > 0) {
      add('table-role', 'warn', stats.tablesWithoutRole + ' table' + (stats.tablesWithoutRole > 1 ? 's' : '') + ' without role="presentation"',
        'A screen reader announces a table without role="presentation" as a data table, reading out rows and columns.',
        'Add role="presentation" to every layout table.', stats.tablesWithoutRole);
    }

    /* Preheader: a hidden block near the top of <body> with real text in it.
       v1 counted ANY display:none anywhere as a preheader — even a hidden
       tracking pixel wrapper — so most emails "passed" without one. */
    var preheaderText = null;
    var bodyIdx = lower.indexOf('<body');
    if (bodyIdx !== -1) {
      var head = source.slice(bodyIdx, bodyIdx + 2000);
      var pm = head.match(/<(div|span|p)\b[^>]*(?:display\s*:\s*none|max-height\s*:\s*0|mso-hide\s*:\s*all)[^>]*>([\s\S]*?)<\/\1>/i);
      if (pm) preheaderText = stripTags(pm[2]);
    }
    if (preheaderText === null) {
      add('preheader', 'info', 'No preheader text',
        'The preview line after the subject is free advertising space; without one the inbox shows the first body text instead, often "View in browser".',
        'Add a hidden preheader div right after <body>, 40–100 characters, continuing the subject rather than repeating it.');
    } else if (preheaderText.length < 10) {
      add('preheader', 'info', 'Preheader text is very short',
        'Only "' + preheaderText + '" — too short to say anything in the inbox preview.',
        'Write 40–100 characters that continue the subject.');
    } else if (preheaderText.length > 140) {
      add('preheader-long', 'info', 'Preheader is ' + preheaderText.length + ' characters',
        'Inbox previews cut off around 90–140 characters, so the end of a long preheader never shows.',
        'Keep the preheader under 100 characters.');
    }

    /* Dark mode: hard-coded pure white/black is what inverts badly. A
       colour-scheme declaration or a prefers-color-scheme block means the
       author handled it; either one silences the warning. */
    var hard = 0;
    hard += count(cssText, /(?:background(?:-color)?|color)\s*:\s*(?:#(?:fff(?:fff)?|000(?:000)?)\b|white\b|black\b|rgba?\(\s*255\s*,\s*255\s*,\s*255|rgba?\(\s*0\s*,\s*0\s*,\s*0)/gi);
    hard += count(source, /\bbgcolor\s*=\s*["']?#(?:fff(?:fff)?|000(?:000)?)\b/gi);
    var hasSchemeMeta = /<meta\b[^>]*name\s*=\s*["']?(color-scheme|supported-color-schemes)["']?/i.test(source);
    var hasDarkQuery = /@media[^{]*prefers-color-scheme\s*:\s*dark/i.test(source);
    var hasSchemeCss = /color-scheme\s*:\s*light\s+dark/i.test(cssText);
    if (hard && !hasSchemeMeta && !hasDarkQuery && !hasSchemeCss) {
      add('dark-mode', 'warn', 'Hard-coded black or white with no dark-mode handling',
        hard + ' rule' + (hard > 1 ? 's' : '') + ' set pure white or black. Gmail and Outlook apps invert colours on their own; text can turn invisible against an inverted background, and logos with transparent backgrounds can vanish.',
        'Add <meta name="color-scheme" content="light dark"> and a @media (prefers-color-scheme: dark) block with !important overrides. Note Gmail ignores your dark CSS and recolours anyway — design so the inverted version still reads.', hard);
    } else if ((hasSchemeMeta || hasSchemeCss) && !hasDarkQuery) {
      add('dark-mode-no-styles', 'info', 'Declares dark-mode support but has no dark styles',
        'The colour-scheme declaration is there, but with no @media (prefers-color-scheme: dark) block Apple Mail just shows the light design in dark mode.',
        'Add a dark block for the clients that read it, and check the forced-inversion view for Gmail and Outlook.');
    }

    var smallText = count(cssText, /font-size\s*:\s*(?:[0-9]|1[0-1])(?:\.\d+)?px/gi);
    if (smallText) add('font-size', 'warn', smallText + ' font size' + (smallText > 1 ? 's' : '') + ' under 12px',
      'Mobile clients zoom or ignore tiny type.',
      'Keep body text at 14px or more.', smallText);

    /* Things that are stripped outright by clients. */
    if (count(lower, /<script\b/g)) add('html-script', 'error', count(lower, /<script\b/g) + ' <script> tag' + (count(lower, /<script\b/g) > 1 ? 's' : ''),
      'JavaScript is stripped by every email client. Any behaviour it was meant to add simply does not happen.',
      'Remove the script; email is a static medium.', count(lower, /<script\b/g));
    if (count(lower, /<form\b/g)) add('html-form', 'error', count(lower, /<form\b/g) + ' <form> element' + (count(lower, /<form\b/g) > 1 ? 's' : ''),
      'Forms are stripped or broken in most clients, including Gmail and Outlook.',
      'Link to a page with the form instead.', count(lower, /<form\b/g));
    var embeds = count(lower, /<(iframe|video|audio)\b/g);
    if (embeds) add('html-embed', 'warn', embeds + ' embedded media element' + (embeds > 1 ? 's' : ''),
      '<iframe>, <video> and <audio> are not supported in most clients; Gmail and Outlook strip them.',
      'Use a linked image with a play button instead.', embeds);
    if (count(lower, /<button\b/g)) add('html-button', 'warn', count(lower, /<button\b/g) + ' <button> element' + (count(lower, /<button\b/g) > 1 ? 's' : ''),
      'Classic Outlook for Windows does not support <button>; it renders as plain text or nothing.',
      'Build the call to action as a styled table cell or a padded <a> — a bulletproof button.', count(lower, /<button\b/g));

    /* Deliverability: only the things visible in the HTML itself. SPF, DKIM,
       DMARC and List-Unsubscribe headers live outside the HTML and cannot be
       checked here — the report says so instead of pretending. */
    if (!/unsubscrib/i.test(source) && stats.words >= 50) {
      add('unsubscribe', 'warn', 'No unsubscribe link',
        'Every marketing email needs a visible, working way to unsubscribe. Readers who cannot find it use the spam button instead. (The List-Unsubscribe header is set by your sender, not in the HTML, so check that separately.)',
        'Put an unsubscribe link in the footer, in readable text, leading straight to the unsubscribe step.');
    }
    var spamHits = 0;
    var spamFound = [];
    SPAM_PHRASES.forEach(function (p) {
      var n = count(textLower, new RegExp('\\b' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'));
      if (n) { spamHits += n; spamFound.push(p); }
    });
    if (spamHits >= 3) {
      add('spam-words', 'warn', spamHits + ' spam-trigger phrases',
        'Found: ' + spamFound.slice(0, 5).join(', ') + '. One or two such words rarely matter; a pattern of them weighs on spam filters.',
        'Tone down the urgency and money language, and keep the subject line honest.');
    }
    var merge = count(source, /\{\{[^}\n]{1,60}\}\}|%%[^%\n]{1,60}%%|\*\|[^|\n]{1,60}\|\*/g);
    if (merge) add('merge-tags', 'warn', merge + ' unresolved merge tag' + (merge > 1 ? 's' : ''),
      'A merge tag like {{first_name}} that reaches the reader means a missing field or a broken send.',
      'Give every dynamic field a fallback, and send a test to a contact with empty fields.', merge);

    /* ---- Scoring: base penalty per finding, plus a little per extra
       occurrence (capped), so ten broken images cost more than one. ---- */
    var penalty = { error: 12, warn: 5, info: 1, pass: 0 };
    var score = 100;
    checks.forEach(function (c) {
      var p = penalty[c.severity] || 0;
      if (c.severity === 'error') p += Math.min((c.count || 1) - 1, 3) * 2;
      if (c.severity === 'warn') p += Math.min((c.count || 1) - 1, 4) * 1;
      score -= p;
    });
    score = Math.max(0, Math.min(100, score));
    var grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 55 ? 'D' : 'F';
    var counts = { error: 0, warn: 0, info: 0, pass: 0 };
    checks.forEach(function (c) { counts[c.severity]++; });

    var clients = {};
    ['gmail', 'outlook', 'apple'].forEach(function (name) {
      var list = checks.filter(function (c) {
        return c.severity !== 'pass' && c.clients.indexOf(name) !== -1;
      });
      clients[name] = {
        error: list.filter(function (c) { return c.severity === 'error'; }).length,
        warn: list.filter(function (c) { return c.severity === 'warn'; }).length,
        issues: list.map(function (c) { return c.id; })
      };
    });

    return { version: VERSION, score: score, grade: grade, checks: checks, counts: counts, stats: stats, clients: clients };
  }

  function toMarkdownReport(result, name) {
    var lines = ['# mailpreflight report', ''];
    lines.push('- File: ' + (name || 'pasted HTML'));
    lines.push('- Score: ' + result.score + '/100 (grade ' + result.grade + ')');
    lines.push('- ' + result.counts.error + ' errors, ' + result.counts.warn + ' warnings, ' + result.counts.info + ' notes');
    lines.push('- ' + Math.round(result.stats.bytes / 1024) + ' KB, ' + result.stats.images + ' images, ' + result.stats.links + ' links, ' + result.stats.words + ' words');
    if (result.clients) {
      lines.push('- Per client: Gmail ' + result.clients.gmail.error + ' errors / ' + result.clients.gmail.warn + ' warnings · ' +
        'Outlook ' + result.clients.outlook.error + ' / ' + result.clients.outlook.warn + ' · ' +
        'Apple Mail ' + result.clients.apple.error + ' / ' + result.clients.apple.warn);
    }
    lines.push('');
    lines.push('## Findings');
    lines.push('');
    result.checks.forEach(function (c) {
      var n = c.count > 1 ? ' (x' + c.count + ')' : '';
      lines.push('### ' + c.severity.toUpperCase() + ' - ' + c.title + n);
      lines.push('');
      lines.push(c.detail);
      if (c.fix) { lines.push(''); lines.push('**Fix:** ' + c.fix); }
      lines.push('');
    });
    lines.push('---');
    lines.push('');
    lines.push('Checked with mailpreflight ' + (result.version || VERSION) + '. Static checks only: this tool does not render the email in Outlook or Gmail, and it cannot check SPF, DKIM, DMARC or the List-Unsubscribe header — those live outside the HTML. Send a real test to Gmail, Outlook and Apple Mail before a campaign.');
    return lines.join('\n') + '\n';
  }

  return {
    analyze: analyze, toMarkdownReport: toMarkdownReport,
    GMAIL_CLIP: GMAIL_CLIP, GMAIL_SAFE: GMAIL_SAFE,
    GMAIL_STYLE_LIMIT: GMAIL_STYLE_LIMIT, VERSION: VERSION, stripTags: stripTags,
    CHECKS: CHECKS.map(function (c) { return { id: c[0], severity: c[1], title: c[2] }; }),
    CLIENTS: CLIENTS
  };
});
