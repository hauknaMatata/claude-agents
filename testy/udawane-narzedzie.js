#!/usr/bin/env node
// Udaje `selene` i `rojo`. Prawdziwe: SELENE=... ROJO=... node testy/test.js
const fs = require('fs'), path = require('path');
if (process.argv[2] === 'build') process.exit(0);
let n = 0; const go = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) go(f); else if (/luau?$/.test(f) && fs.readFileSync(f, 'utf8').includes('= =')) { n++; console.log(`${f}:1:9: error[parse_error]: unexpected token`); } } };
go('.'); console.log(`Results:\n0 errors\n0 warnings\n${n} parse errors`); process.exit(n ? 1 : 0);
