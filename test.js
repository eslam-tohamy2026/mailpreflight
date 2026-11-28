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

var GOOD = '<!doctype html><html lang="en"><head><title>Hi</title><meta name="color-scheme" content="light dark"><style>@media (max-width:600px){.c{width:100%}}</style></head><body><div style="display:none">preheader text</div><table role="presentation" width="600"><tr><td style="font-size:16px;color:#222">Hello there, this is a normal email with enough words in it to look like a real message that a person would read on a phone or a laptop.</td></tr></table></body></html>';

test('a clean email scores high and passes the size check', function () {
  var r = M.analyze(GOOD);
  assert.ok(r.score >= 85, 'score ' + r.score);
  assert.ok(find(r, 'size').severity === 'pass');
  assert.equal(find(r, 'css-flex'), undefined);
  assert.equal(find(r, 'img-alt'), undefined);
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
  var r = M.analyze('<html><body><table role="presentation"><tr><td><img src="https://x/a.png" alt="a" width="1" height="1"><img src="https://x/b.png" alt="b" width="1" height="1"></td></tr></table></body></html>');
  assert.ok(find(r, 'text-ratio'));
});

test('errors when the email is over the Gmail clipping limit', function () {
  var big = '<html><body><table role="presentation"><tr><td>' + new Array(11000).join('padding text ') + '</td></tr></table></body></html>';
  var r = M.analyze(big);
  assert.equal(find(r, 'size').severity, 'error');
  assert.ok(r.stats.bytes > M.GMAIL_CLIP);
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

var failed = 0;
tests.forEach(function (t) {
  try { t[1](); console.log('  ok  ' + t[0]); }
  catch (e) { failed++; console.log('  FAIL ' + t[0] + '\n       ' + e.message); }
});
console.log('\n' + (tests.length - failed) + '/' + tests.length + ' passed');
process.exitCode = failed ? 1 : 0;
