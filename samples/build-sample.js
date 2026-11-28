/* Regenerate samples/promo.js from samples/promo.html so the in-browser demo
   can never drift from the file the CLI and the tests use.
   Run: node samples/build-sample.js */
'use strict';
var fs = require('fs');
var path = require('path');

var html = fs.readFileSync(path.join(__dirname, 'promo.html'), 'utf8');
var out = 'window.MAIL_SAMPLE = ' + JSON.stringify(html) + ';\n';
fs.writeFileSync(path.join(__dirname, 'promo.js'), out, 'utf8');
console.log('wrote samples/promo.js (' + out.length + ' bytes)');
