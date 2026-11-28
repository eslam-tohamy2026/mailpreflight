'use strict';
var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var cp = require('child_process');
var M = require('./app.js');

var tests = [];
function test(name, fn) { tests.push([name, fn]); }
function ids(r) { return r.checks.map(function (c) { return c.id; }); }
function find(r, id) { return r.checks.filter(function (c) { return c.id === id; })[0]; }
function words(n) { return new Array(n + 1).join('word '); }

var GOOD = '<!doctype html><html lang="en"><head><title>Hi</title><meta name="color-scheme" content="light dark"><style>@media (max-width:600px){.c{width:100%}}</style></head><body><div style="display:none">preheader text</div><table role="presentation" width="600"><tr><td style="font-size:16px;color:#222">Hello there, this is a normal email with enough words in it to look like a real message that a person would read on a phone or a laptop.</td></tr></table></body></html>';

/* ---- v1 behaviour, kept ---- */

test('a clean email scores high and passes the size check', function () {
  var r = M.analyze(GOOD);
  assert.ok(r.score >= 85, 'score ' + r.score);
  assert.ok(find(r, 'size').severity === 'pass');
  assert.equal(find(r, 'css-flex'), undefined);
  assert.equal(find(r, 'img-alt'), undefined);
});

test('the clean sample scores 99 with grade A and no errors', function () {
  var r = M.analyze(fs.readFileSync(path.join(__dirname, 'samples/clean.html'), 'utf8'));
  assert.equal(r.score, 99, JSON.stringify(r.checks));
  assert.equal(r.grade, 'A');
  assert.equal(r.counts.error, 0);
});

test('flags flexbox as an error', function () {
  var r = M.analyze('<html><body><div style="display:flex">x</div></body></html>');
  assert.equal(find(r, 'css-flex').severity, 'error');
});

test('flags grid, css variables, position and external stylesheets', function () {
  var r = M.analyze('<html><head><link rel="stylesheet" href="a.css"><style>.a{display:grid;position:absolute;color:var(--x)}</style></head><body></body></html>');
  var list = ids(r);
  ['css-grid', 'css-vars', 'css-position', 'external-css'].forEach(function (id) {
    assert.ok(list.indexOf(id) !== -1, id);
  });
});

test('flags images without alt text, dimensions, http and data URIs', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td><img src="http://x/a.png"><img src="data:image/png;base64,AAA" alt="x" width="1" height="1"></td></tr></table></body></html>');
  assert.ok(find(r, 'img-alt').title.indexOf('1 image') === 0);
  assert.ok(find(r, 'img-http'));
  assert.ok(find(r, 'img-data-uri'));
});

test('flags http links and anchors with no text', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td><a href="http://x">a</a><a href="https://x"></a></td></tr></table></body></html>');
  assert.ok(find(r, 'link-http'));
  assert.ok(find(r, 'link-empty'));
});

test('warns when the message is images with almost no text', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td><img src="https://x/a.png" alt="a" width="1" height="1"><img src="https://x/b.png" alt="b" width="1" height="1">' + words(20) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'text-ratio'));
});

test('errors on an image-only email with almost no text', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td><img src="https://x/a.png" alt="a" width="1" height="1"></td></tr></table></body></html>');
  assert.equal(find(r, 'img-only').severity, 'error');
  assert.equal(find(r, 'text-ratio'), undefined);
});

test('errors when the email is over the Gmail clipping limit', function () {
  var big = '<html><body><table role="presentation"><tr><td>' + new Array(11000).join('padding text ') + '</td></tr></table></body></html>';
  var r = M.analyze(big);
  assert.equal(find(r, 'size').severity, 'error');
  assert.ok(r.stats.bytes > M.GMAIL_CLIP);
});

test('warns above the 80 KB safe budget, before the hard limit', function () {
  var big = '<html><body><table role="presentation"><tr><td>' + new Array(7000).join('padding text ') + '</td></tr></table></body></html>';
  var r = M.analyze(big);
  assert.ok(r.stats.bytes > M.GMAIL_SAFE && r.stats.bytes < M.GMAIL_CLIP, r.stats.bytes);
  assert.equal(find(r, 'size').severity, 'warn');
});

test('warns without lang, table layout or preheader', function () {
  var r = M.analyze('<html><body><p>hi</p></body></html>');
  assert.ok(find(r, 'lang'));
  assert.ok(find(r, 'layout-table'));
  assert.ok(find(r, 'preheader'));
});

test('warns about hard-coded white in dark mode', function () {
  var r = M.analyze('<html><body style="background:#ffffff;color:#000"><table role="presentation"><tr><td>x</td></tr></table></body></html>');
  assert.ok(find(r, 'dark-mode'));
});

test('score falls as severity rises and grade follows the score', function () {
  var clean = M.analyze(GOOD);
  var messy = M.analyze(fs.readFileSync(path.join(__dirname, 'samples/promo.html'), 'utf8'));
  assert.ok(messy.score < clean.score);
  assert.ok(['A', 'B', 'C', 'D', 'F'].indexOf(messy.grade) !== -1);
});

test('counts bytes, images, links and words', function () {
  var r = M.analyze(fs.readFileSync(path.join(__dirname, 'samples/promo.html'), 'utf8'));
  assert.equal(r.stats.images, 1);
  assert.equal(r.stats.links, 2);
  assert.ok(r.stats.words > 5);
  assert.ok(r.stats.bytes > 100);
});

test('CLI prints a score and writes a report', function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpreflight-'));
  var report = path.join(dir, 'r.md');
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), path.join(__dirname, 'samples/promo.html'), '--json', '--report', report], { encoding: 'utf8' });
  var data = JSON.parse(out);
  assert.ok(data.score < 100);
  assert.ok(data.checks.length > 5);
  var md = fs.readFileSync(report, 'utf8');
  assert.ok(md.indexOf('# mailpreflight report') === 0);
});

test('CLI --fail-under returns 1 for the messy sample', function () {
  var status = 0;
  try {
    cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), path.join(__dirname, 'samples/promo.html'), '--fail-under', '90'], { stdio: 'pipe' });
  } catch (e) { status = e.status; }
  assert.equal(status, 1);
});

test('CLI reads stdin', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '-', '--json'], { input: GOOD, encoding: 'utf8' });
  assert.ok(JSON.parse(out).score >= 85);
});

/* ---- v2: false positives fixed ---- */

test('a stray display:none does not count as a preheader', function () {
  var r = M.analyze('<html><body><div style="display:none">x</div><table role="presentation"><tr><td>' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'preheader'), 'junk hidden div passed as preheader');
});

test('a real hidden preheader passes, a very long one is noted', function () {
  var ok = M.analyze('<html><body><div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">Your order shipped — track it here and see when it arrives.</div><table role="presentation"><tr><td>' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(ok, 'preheader'), undefined);
  var long = M.analyze('<html><body><div style="display:none">' + words(40) + '</div><table role="presentation"><tr><td>' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(long, 'preheader-long'));
});

test('a VML fallback silences the background-image warning', function () {
  var withVml = M.analyze('<html><body><!--[if mso]><v:rect><v:fill src="x.jpg"/></v:rect><![endif]--><table role="presentation"><tr><td style="background-image:url(x.jpg)">' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(withVml, 'css-bg-image'), undefined);
  var without = M.analyze('<html><body><table role="presentation"><tr><td style="background-image:url(x.jpg)">' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(without, 'css-bg-image'));
});

test('CSS width and height count as image dimensions', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td><img src="https://x/a.png" alt="hero" style="width:600px;height:200px">' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(r, 'img-size'), undefined);
});

test('words in the email copy do not trigger CSS checks', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td style="font-size:16px">In this tutorial we explain display:flex and transform: rotate for the web. ' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(r, 'css-flex'), undefined);
  assert.equal(find(r, 'css-transform'), undefined);
});

test('unquoted http image and link sources are caught', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td><img src=http://x/a.png alt="a" width="1" height="1"><a href=http://x>go</a>' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'img-http'));
  assert.ok(find(r, 'link-http'));
});

test('a 600 px wide element is fine, 650 px is not', function () {
  var ok = M.analyze('<html><body><table role="presentation" width="600"><tr><td style="width:600px">' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(ok, 'css-width'), undefined);
  var wide = M.analyze('<html><body><table role="presentation" width="700"><tr><td style="width:650px">' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(wide, 'css-width'));
});

/* ---- v2: dark mode ---- */

test('dark mode catches white keyword, rgb white and bgcolor, not just hex', function () {
  var r = M.analyze('<html><body><table role="presentation" bgcolor="#ffffff"><tr><td style="background:white;color:rgb(255,255,255)">' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'dark-mode'));
});

test('a prefers-color-scheme block silences the dark-mode warning', function () {
  var r = M.analyze('<html><body><style>@media (prefers-color-scheme: dark){body{background:#111;color:#eee}}</style><table role="presentation"><tr><td style="background:#ffffff;color:#000">' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(r, 'dark-mode'), undefined);
});

test('declaring dark support with no dark styles is noted', function () {
  var r = M.analyze('<html><head><meta name="color-scheme" content="light dark"></head><body><table role="presentation"><tr><td style="background:#ffffff">' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(r, 'dark-mode'), undefined);
  assert.ok(find(r, 'dark-mode-no-styles'));
});

/* ---- v2: new checks ---- */

test('flags script, form and javascript: links, without double-counting the js link as relative', function () {
  var r = M.analyze('<html><body><script>alert(1)</script><form><input></form><a href="javascript:alert(1)">x</a><table role="presentation"><tr><td>' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(r, 'html-script').severity, 'error');
  assert.equal(find(r, 'html-form').severity, 'error');
  assert.equal(find(r, 'link-js').severity, 'error');
  assert.equal(find(r, 'link-relative'), undefined);
});

test('flags @import, a style block in the body, and embedded CSS over 16 KB', function () {
  var r = M.analyze('<html><body><style>@import url(x.css); .a{float:left}</style><table role="presentation"><tr><td>' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'css-import'));
  assert.ok(find(r, 'css-style-body'));
  assert.ok(find(r, 'css-float'));
  var bigStyle = '<html><head><style>' + new Array(17000).join('a') + '</style></head><body><table role="presentation"><tr><td>' + words(60) + '</td></tr></table></body></html>';
  assert.ok(find(M.analyze(bigStyle), 'css-style-size'));
});

test('border-radius and box-shadow are notes, max-width without a ghost table is noted', function () {
  var r = M.analyze('<html><head><style>.a{border-radius:8px;box-shadow:0 0 3px #000;max-width:600px}</style></head><body><table role="presentation"><tr><td>' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(r, 'css-radius').severity, 'info');
  assert.equal(find(r, 'css-shadow').severity, 'info');
  assert.ok(find(r, 'css-max-width'));
  var withGhost = M.analyze('<!--[if mso]><table><tr><td width="600"><![endif]--><html><head><style>.a{max-width:600px}</style></head><body><table role="presentation"><tr><td>' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(withGhost, 'css-max-width'), undefined);
});

test('flags relative image and link URLs', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td><img src="/img/a.png" alt="a" width="1" height="1"><a href="/sale">go</a>' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'img-relative'));
  assert.ok(find(r, 'link-relative'));
});

test('flags generic alt text, very long alt text and WebP', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td><img src="https://x/a.webp" alt="image" width="1" height="1"><img src="https://x/b.png" alt="' + new Array(130).join('a') + '" width="1" height="1">' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'img-alt-generic'));
  assert.ok(find(r, 'img-alt-long'));
  assert.ok(find(r, 'img-webp'));
});

test('flags a missing unsubscribe link, spam phrases and merge tags', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td>FREE!!! Act now, guaranteed winner, 100% free, limited time offer {{first_name}} ' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'unsubscribe'));
  assert.ok(find(r, 'spam-words'));
  assert.ok(find(r, 'merge-tags'));
  var mild = M.analyze('<html><body><table role="presentation"><tr><td>Free shipping this week. ' + words(60) + '</td></tr></table></body></html>');
  assert.equal(find(mild, 'spam-words'), undefined);
});

test('flags missing doctype, body, charset, viewport and table roles', function () {
  var r = M.analyze('<html><body><table><tr><td>' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'doctype-missing'));
  assert.ok(find(r, 'meta-charset'));
  assert.ok(find(r, 'meta-viewport'));
  assert.ok(find(r, 'table-role'));
  assert.equal(r.stats.tablesWithoutRole, 1);
  assert.ok(find(M.analyze('<p>fragment, no body at all</p>'), 'structure-body'));
});

test('flags link text showing a different address, "click here", and image-only links with no alt', function () {
  var r = M.analyze('<html><body><table role="presentation"><tr><td><a href="https://real.example.com">https://other.example.com</a> <a href="https://x">click here</a> <a href="https://x"><img src="https://x/i.png" width="1" height="1"></a>' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'link-mismatch'));
  assert.ok(find(r, 'link-click-here'));
  assert.ok(find(r, 'link-empty'));
});

test('flags <button> and embedded media, and decimal font sizes under 12px', function () {
  var r = M.analyze('<html><body><button>Buy</button><iframe src="https://x"></iframe><table role="presentation"><tr><td style="font-size:11.5px">' + words(60) + '</td></tr></table></body></html>');
  assert.ok(find(r, 'html-button'));
  assert.ok(find(r, 'html-embed'));
  assert.ok(find(r, 'font-size'));
});

test('three flexbox rules cost more than one', function () {
  var one = M.analyze('<html><body><div style="display:flex">x</div></body></html>');
  var three = M.analyze('<html><body><div style="display:flex">x</div><div style="display:flex">y</div><div style="display:flex">z</div></body></html>');
  assert.ok(three.score < one.score, three.score + ' vs ' + one.score);
  assert.equal(find(three, 'css-flex').count, 3);
});

/* ---- v2: structure of the result ---- */

test('every check id is in the registry and every check carries clients', function () {
  var registry = {};
  M.CHECKS.forEach(function (c) { registry[c.id] = c; });
  assert.equal(M.CHECKS.length, 57);
  var r = M.analyze(fs.readFileSync(path.join(__dirname, 'samples/promo.html'), 'utf8'));
  r.checks.forEach(function (c) {
    assert.ok(registry[c.id], 'unregistered check id: ' + c.id);
    assert.ok(Array.isArray(c.clients), c.id + ' has no clients list');
    assert.ok(typeof c.count === 'number' && c.count >= 1, c.id + ' has no count');
  });
});

test('per-client summary splits Gmail, Outlook and Apple Mail', function () {
  var r = M.analyze(fs.readFileSync(path.join(__dirname, 'samples/promo.html'), 'utf8'));
  assert.ok(r.clients.gmail.error > 0);
  assert.ok(r.clients.outlook.error > 0);
  assert.ok(r.clients.outlook.issues.indexOf('css-flex') !== -1);
  assert.ok(r.clients.apple.issues.indexOf('css-flex') === -1, 'flexbox is not an Apple Mail problem');
  var clean = M.analyze(fs.readFileSync(path.join(__dirname, 'samples/clean.html'), 'utf8'));
  assert.equal(clean.clients.gmail.error, 0);
  assert.equal(clean.clients.outlook.error, 0);
});

test('the demo sample in the browser matches the file the CLI uses', function () {
  var js = fs.readFileSync(path.join(__dirname, 'samples/promo.js'), 'utf8');
  var html = fs.readFileSync(path.join(__dirname, 'samples/promo.html'), 'utf8');
  assert.ok(js.indexOf('window.MAIL_SAMPLE = ' + JSON.stringify(html)) === 0);
});

/* ---- v2: CLI ---- */

test('CLI --version reports 2.0.0', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--version'], { encoding: 'utf8' });
  assert.ok(out.indexOf('2.0.0') !== -1, out);
});

test('CLI --list-checks lists all 57 checks', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--list-checks'], { encoding: 'utf8' });
  assert.ok(out.indexOf('checks (57)') !== -1, out);
  assert.ok(out.indexOf('css-flex') !== -1);
  assert.ok(out.indexOf('dark-mode') !== -1);
});

test('CLI rejects unknown options and a non-numeric --fail-under with exit 2', function () {
  var codes = [];
  [['--bogus'], ['--fail-under', 'x'], ['--only', 'everything']].forEach(function (args) {
    try {
      cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), 'samples/promo.html'].concat(args), { stdio: 'pipe' });
      codes.push(0);
    } catch (e) { codes.push(e.status); }
  });
  assert.deepEqual(codes, [2, 2, 2]);
});

test('CLI checks several files and emits one JSON array', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), path.join(__dirname, 'samples/clean.html'), path.join(__dirname, 'samples/promo.html'), '--json'], { encoding: 'utf8' });
  var data = JSON.parse(out);
  assert.ok(Array.isArray(data) && data.length === 2);
  assert.equal(data[0].score, 99);
  assert.ok(data[1].score < data[0].score);
});

test('CLI --only info prints notes and hides errors', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), path.join(__dirname, 'samples/promo.html'), '--only', 'info'], { encoding: 'utf8' });
  assert.ok(out.indexOf('INFO') !== -1);
  assert.ok(out.indexOf('ERROR') === -1, out);
});

var failed = 0;
tests.forEach(function (t) {
  try { t[1](); console.log('  ok  ' + t[0]); }
  catch (e) { failed++; console.log('  FAIL ' + t[0] + '\n       ' + e.message); }
});
console.log('\n' + (tests.length - failed) + '/' + tests.length + ' passed');
process.exitCode = failed ? 1 : 0;
