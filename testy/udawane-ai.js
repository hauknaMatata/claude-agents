#!/usr/bin/env node
// Udaje programy `claude` i `agy` w testach. Nie łączy się z internetem.
const fs = require('fs'); const a = process.argv.slice(2);
if (a[0] === 'auth' || a[0] === 'login') process.exit(0);
const G = a.includes('--input-format');
if (process.env.TOKEN_AGENTA) { console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'WYCIEK TOKENA' })); process.exit(1); }
let p = fs.readFileSync(0, 'utf8'); if (G) p = JSON.parse(p).message.content.split('\n\n').slice(1).join('\n\n');
if (fs.existsSync('.git')) throw Error('AI widzi repo git');
const l1 = p.split('\n')[0]; const out = o => console.log(JSON.stringify(o));
const fin = (result, is_error = false) => out(G ? { type: 'result', status: is_error ? 'ERROR' : 'SUCCESS', [is_error ? 'error' : 'response']: result } : { type: 'result', subtype: 'success', is_error, result });
out(G ? { type: 'step_update', step_type: 'agent_response', state: 'ACTIVE', text_delta: 'Myślę nad tym...' } : { type: 'stream_event', event: { delta: { type: 'text_delta', text: 'Myślę nad tym...' } } });
setTimeout(() => {
  if (/WISI/.test(l1)) return setInterval(() => {}, 1000);
  if (/LIMIT/.test(l1) && !G) return fin("You've hit your session limit", true);
  if (p.startsWith('Sprawdź kod') && /AUTO/.test(l1) && /v2/.test(p)) return fin('OCENA: OK'); if (p.startsWith('Sprawdź kod')) return fin('OCENA: DO POPRAWY\n- src/server/Sklep.server.luau:1 brak sprawdzenia ceny');
  if (p.startsWith('Wykonaj')) {
    if (/USUWANIE/.test(l1)) return fin('Zbędny plik.\nUSUŃ: src/client/Start.client.luau\nUSUŃ: ../../x');
    if (/AUTO/.test(l1)) { fs.writeFileSync('src/server/Auto.luau', /OCENA/.test(p) ? '-- v2\n' : '-- v1\n'); return fin('Zrobione.'); }
    if (/NAJPIERW rozwiąż/.test(p)) fs.writeFileSync('src/shared/Ustawienia.luau', 'return { polaczone = true }\n');
    else if (/KONFLIKT(\d)/.test(l1)) fs.writeFileSync('src/shared/Ustawienia.luau', `return { wersja = ${/KONFLIKT(\d)/.exec(l1)[1]} }\n`);
    else fs.appendFileSync('src/server/Sklep.server.luau', 'print("sklep <b>x</b>")\n');
    return fin('Zrobiłem sklep.');
  }
  if (/Rozmawiasz tu z innymi AI/.test(p)) return fin(/Zostało wypowiedzi: 2\D/.test(p) && /KRÓTKO/.test(p) ? 'Ustalone.\nKONIEC' : 'Moje zdanie, widzę wiadomości: ' + (p.match(/Moje zdanie/g) || []).length);
  fin('Zróbmy sklep.\n\nZADANIE[1]: Sklep z mieczami | Zrób src/server/Sklep.server.luau\nZADANIE[2]: Okno sklepu | Zrób src/client/Sklep.client.luau');
}, 600);
