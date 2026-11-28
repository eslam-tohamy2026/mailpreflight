#!/usr/bin/env node
/* mailpreflight CLI - check an HTML email before sending. No dependencies. */
'use strict';
var fs = require('fs');
var path = require('path');
var M = require('./app.js');

var VERSION = M.VERSION || '2.0.0';

var HELP = [
  'mailpreflight ' + VERSION + ' - check an HTML email before you send it',
  '',
  'Usage: node cli.js <email.html> [options]',
  '       node cli.js a.html b.html [options]     check several files',
  '       cat email.html | node cli.js - [options]',
  '',
  'Options:',
  '  --json               machine readable output',
  '  --report <file.md>   write a markdown report',
  '  --fail-under <n>     exit 1 when the score is below n',
  '  --only <error|warn|info>  only print findings at this level',
  '  --strict             exit 1 when any error is found',
  '  --list-checks        list every check and exit',
  '  --help, --version',
  '',
  'Exit codes: 0 ok, 1 below the threshold or errors with --strict, 2 usage error.'
].join('\n');

function fail(msg) { process.stderr.write('mailpreflight: ' + msg + '\n'); return 2; }

function val(argv, name) { var i = argv.indexOf(name); return i === -1 ? null : argv[i + 1]; }

function listChecks() {
  var rows = M.CHECKS.map(function (c) {
    var clients = (M.CLIENTS && M.CLIENTS[c.id]) || [];
    return '  ' + c.severity.padEnd(5) + '  ' + c.id + '  [' + clients.join(', ') + ']  ' + c.title;
  });
  process.stdout.write('mailpreflight ' + VERSION + ' checks (' + M.CHECKS.length + ')\n' + rows.join('\n') + '\n');
  return 0;
}

function checkOne(file, html, argv) {
  var result = M.analyze(html);
  var only = val(argv, '--only');
  var out;
  if (argv.indexOf('--json') !== -1) {
    out = JSON.stringify(result, null, 2);
  } else {
    var lines = [];
    lines.push((file || 'stdin') + '  score ' + result.score + '/100 (grade ' + result.grade + ')');
    lines.push('  ' + Math.round(result.stats.bytes / 1024) + ' KB · ' + result.stats.images + ' images · ' + result.stats.links + ' links · ' + result.stats.words + ' words');
    lines.push('  Gmail ' + result.clients.gmail.error + ' errors / ' + result.clients.gmail.warn + ' warnings · ' +
      'Outlook ' + result.clients.outlook.error + ' / ' + result.clients.outlook.warn + ' · ' +
      'Apple Mail ' + result.clients.apple.error + ' / ' + result.clients.apple.warn);
    result.checks.forEach(function (c) {
      if (only && c.severity !== only) return;
      if (c.severity === 'pass') return;
      var n = c.count > 1 ? ' (x' + c.count + ')' : '';
      lines.push('  ' + c.severity.toUpperCase().padEnd(5) + '  ' + c.title + n + ' - ' + c.detail);
      if (c.fix) lines.push('         fix: ' + c.fix);
    });
    out = lines.join('\n');
  }
  return { file: file, result: result, out: out };
}

function main(argv) {
  if (argv.indexOf('--help') !== -1 || argv.indexOf('-h') !== -1) {
    process.stdout.write(HELP + '\n'); return 0;
  }
  if (argv.indexOf('--version') !== -1) { process.stdout.write('mailpreflight ' + VERSION + '\n'); return 0; }
  if (argv.indexOf('--list-checks') !== -1) return listChecks();

  var known = ['--json', '--report', '--fail-under', '--only', '--strict',
    '--list-checks', '--help', '-h', '--version'];
  var takesValue = ['--report', '--fail-under', '--only'];
  for (var k = 0; k < argv.length; k++) {
    var a = argv[k];
    if (takesValue.indexOf(a) !== -1) { k++; continue; }
    if (a === '-') continue; /* stdin, a positional, not an option */
    if (a.charAt(0) === '-' && known.indexOf(a) === -1) return fail('unknown option: ' + a + ' (see --help)');
  }

  var only = val(argv, '--only');
  if (only !== null && ['error', 'warn', 'info'].indexOf(only) === -1) {
    return fail('--only takes error, warn or info, not "' + only + '"');
  }
  var min = val(argv, '--fail-under');
  if (min !== null && (min === undefined || min.trim() === '' || isNaN(Number(min)))) {
    return fail('--fail-under needs a number, not "' + min + '"');
  }
  var reportPath = val(argv, '--report');
  if (argv.indexOf('--report') !== -1 && (reportPath === undefined || reportPath === null)) {
    return fail('--report needs a file name');
  }

  var positional = [];
  for (var j = 0; j < argv.length; j++) {
    if (takesValue.indexOf(argv[j]) !== -1) { j++; continue; }
    if (argv[j] === '-' || argv[j].charAt(0) !== '-') positional.push(argv[j]);
  }
  if (!positional.length) {
    process.stdout.write(HELP + '\n'); return 0;
  }

  var results = [];
  var failed = false;
  for (var i = 0; i < positional.length; i++) {
    var file = positional[i];
    var html;
    if (file === '-') {
      html = fs.readFileSync(0, 'utf8');
    } else {
      if (!fs.existsSync(file)) { process.stderr.write('mailpreflight: no such file: ' + file + '\n'); failed = true; continue; }
      html = fs.readFileSync(file, 'utf8');
    }
    if (!html.trim()) { process.stderr.write('mailpreflight: nothing to read in ' + file + '\n'); failed = true; continue; }
    var one = checkOne(file === '-' ? null : file, html, argv);
    results.push(one);
    if (argv.indexOf('--json') === -1) process.stdout.write(one.out + '\n');
    if (min !== null && one.result.score < Number(min)) failed = true;
    if (argv.indexOf('--strict') !== -1 && one.result.counts.error > 0) failed = true;
  }

  if (argv.indexOf('--json') !== -1 && results.length) {
    if (results.length === 1) {
      process.stdout.write(JSON.stringify(results[0].result, null, 2) + '\n');
    } else {
      var arr = results.map(function (r) {
        var o = { file: r.file };
        Object.keys(r.result).forEach(function (k) { o[k] = r.result[k]; });
        return o;
      });
      process.stdout.write(JSON.stringify(arr, null, 2) + '\n');
    }
  }

  if (reportPath && results.length) {
    var md = results.map(function (r) { return M.toMarkdownReport(r.result, r.file); }).join('\n');
    fs.writeFileSync(reportPath, md, 'utf8');
    /* stdout is JSON when --json is on; keep it parseable and say this on stderr instead */
    if (argv.indexOf('--json') !== -1) process.stderr.write('wrote ' + reportPath + '\n');
    else process.stdout.write('wrote ' + reportPath + '\n');
  }
  if (failed) return 1;
  return 0;
}

process.exitCode = main(process.argv.slice(2));
