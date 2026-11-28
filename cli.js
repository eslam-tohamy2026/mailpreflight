#!/usr/bin/env node
/* mailpreflight CLI - check an HTML email before sending. No dependencies. */
'use strict';
var fs = require('fs');
var M = require('./app.js');

var HELP = [
  'mailpreflight - check an HTML email before you send it',
  '',
  'Usage: node cli.js <email.html> [options]',
  '       cat email.html | node cli.js - [options]',
  '',
  'Options:',
  '  --json               machine readable output',
  '  --report <file.md>   write a markdown report',
  '  --fail-under <n>     exit 1 when the score is below n',
  '  --only <error|warn>  only print findings at this level',
  '  --strict             exit 1 when any error is found',
  '  --help, --version',
  '',
  'Exit codes: 0 ok, 1 below the threshold or errors with --strict, 2 usage error.'
].join('\n');

function val(argv, name) { var i = argv.indexOf(name); return i === -1 ? null : argv[i + 1]; }

function main(argv) {
  if (!argv.length || argv.indexOf('--help') !== -1 || argv.indexOf('-h') !== -1) {
    process.stdout.write(HELP + '\n'); return 0;
  }
  if (argv.indexOf('--version') !== -1) { process.stdout.write('mailpreflight 1.0.0\n'); return 0; }

  var takesValue = ['--report', '--fail-under', '--only'];
  var positional = [];
  for (var k = 0; k < argv.length; k++) {
    if (takesValue.indexOf(argv[k]) !== -1) { k++; continue; }
    if (argv[k].charAt(0) !== '-') positional.push(argv[k]);
  }
  var file = positional[0];
  var html;
  if (!file || file === '-') html = fs.readFileSync(0, 'utf8');
  else {
    if (!fs.existsSync(file)) { process.stderr.write('mailpreflight: no such file: ' + file + '\n'); return 2; }
    html = fs.readFileSync(file, 'utf8');
  }
  if (!html.trim()) { process.stderr.write('mailpreflight: nothing to read\n'); return 2; }

  var result = M.analyze(html);
  var reportPath = val(argv, '--report');
  if (reportPath) fs.writeFileSync(reportPath, M.toMarkdownReport(result, file), 'utf8');

  if (argv.indexOf('--json') !== -1) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    var only = val(argv, '--only');
    var lines = [];
    lines.push((file || 'stdin') + '  score ' + result.score + '/100 (grade ' + result.grade + ')');
    lines.push('  ' + Math.round(result.stats.bytes / 1024) + ' KB · ' + result.stats.images + ' images · ' + result.stats.links + ' links · ' + result.stats.words + ' words');
    result.checks.forEach(function (c) {
      if (only && c.severity !== only) return;
      if (c.severity === 'pass') return;
      lines.push('  ' + c.severity.toUpperCase().padEnd(5) + '  ' + c.title + ' - ' + c.detail);
      if (c.fix) lines.push('         fix: ' + c.fix);
    });
    if (reportPath) lines.push('  wrote ' + reportPath);
    process.stdout.write(lines.join('\n') + '\n');
  }

  var min = val(argv, '--fail-under');
  if (min != null && result.score < Number(min)) return 1;
  if (argv.indexOf('--strict') !== -1 && result.counts.error > 0) return 1;
  return 0;
}

process.exitCode = main(process.argv.slice(2));
