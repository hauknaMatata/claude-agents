#!/usr/bin/env node
// Udaje program `claude` w testach. Nie łączy się z internetem.
const fs = require('fs'); const a = process.argv.slice(2);
if (a[0] === 'auth') process.exit(0);
if (process.env.TOKEN_AGENTA) { console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'WYCIEK TOKENA' })); process.exit(1); }
const p = fs.readFileSync(0, 'utf8'), l1 = p.split('\n')[0]; const out = o => console.log(JSON.stringify(o));
const fin = (result, is_error = false) => out({ type: 'result', subtype: 'success', is_error, result });
out({ type: 'stream_event', event: { delta: { type: 'text_delta', text: 'Myślę nad tym...' } } });
setTimeout(() => {
  if (/WISI/.test(l1)) return setInterval(() => {}, 1000);
  if (/LIMIT/.test(l1)) return fin("You've hit your session limit", true);
  if (p.startsWith('Sprawdź kod')) return fin('OCENA: DO POPRAWY\n- src/server/Sklep.server.luau:1 brak sprawdzenia ceny');
  if (p.startsWith('Wykonaj')) {
    if (/NAJPIERW rozwiąż/.test(p)) fs.writeFileSync('src/shared/Ustawienia.luau', 'return { polaczone = true }\n');
    else if (/KONFLIKT(\d)/.test(l1)) fs.writeFileSync('src/shared/Ustawienia.luau', `return { wersja = ${/KONFLIKT(\d)/.exec(l1)[1]} }\n`);
    else fs.appendFileSync('src/server/Sklep.server.luau', 'print("sklep <b>x</b>")\n');
    return fin('Zrobiłem sklep.');
  }
  fin('Zróbmy sklep.\n\nZADANIE[1]: Sklep z mieczami | Zrób src/server/Sklep.server.luau\nZADANIE[2]: Okno sklepu | Zrób src/client/Sklep.client.luau');
}, 600);
