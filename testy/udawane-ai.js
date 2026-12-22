#!/usr/bin/env node
// Udaje programy `claude`, `agy` i `codex` w testach. Nie łączy się z internetem.
const fs = require('fs'); const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('test'); process.exit(0); }
if (a[0] === 'auth' || a[0] === 'login') process.exit(0);
const out = o => console.log(JSON.stringify(o));
if (a[0] === 'usage') { console.log('Gemini Flash   5h limit   62% left   resets 21:30'); process.exit(0); }
if (a[0] === 'app-server') { out({ id: 1, result: {} }); out({ id: 2, result: { rateLimits: { primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 3600 }, secondary: { usedPercent: 90, windowDurationMins: 10080, resetsAt: null } } } }); setInterval(() => {}, 1000); return; }
const G = a.includes('--input-format'), X = a[0] === 'exec';
if (process.env.TOKEN_AGENTA) throw Error('WYCIEK TOKENA');
let p = fs.readFileSync(0, 'utf8');
if (p.trim() === '/usage') { out({ type: 'assistant', message: { content: [] }, usage_report: { rate_limits: { limits: [{ kind: 'session', group: 'session', percent: 40, resets_at: new Date(Date.now() + 7200e3).toISOString() }, { kind: 'weekly_all', group: 'weekly', percent: 88, resets_at: new Date(Date.now() + 3 * 864e5).toISOString() }] } } }); process.exit(0); }
if (G) p = JSON.parse(p).message.content;
if (G || X) p = p.split('\n\n').slice(1).join('\n\n');
if (fs.existsSync('.git')) throw Error('AI widzi repo git');
const l1 = p.split('\n')[0];
const fin = (t, is_error = false) => {
  if (X) { if (is_error) return out({ type: 'turn.failed', error: { message: t } }); out({ type: 'item.completed', item: { type: 'agent_message', text: t } }); return out({ type: 'turn.completed' }); }
  out(G ? { event: 'result', result: { conversation_id: 'x', status: is_error ? 'ERROR' : 'SUCCESS', [is_error ? 'error' : 'response']: t } } : { type: 'result', subtype: 'success', is_error, result: t });
};
const url = n => X ? new RegExp(`mcp_servers.${n}\\]\\nurl = "([^"]+)`).exec(fs.readFileSync(process.env.HOME + '/.codex/config.toml', 'utf8'))?.[1] : JSON.parse(a[a.indexOf('--mcp-config') + 1] || '{}').mcpServers?.[n]?.url;
const mcp = async (n, method, params) => (await (await fetch(url(n), { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result;
if (X) out({ type: 'turn.started' });
else out(G ? { event: 'step_update', step_update: { conversation_id: 'x', step_index: 1, step_type: 'agent_response', state: 'ACTIVE', text_delta: 'Myślę nad tym...' } } : { type: 'stream_event', event: { delta: { type: 'text_delta', text: 'Myślę nad tym...' } } });
setTimeout(async () => {
  if (/WISI/.test(l1)) return setInterval(() => {}, 1000);
  if (/SAMLIMIT/.test(l1) && !/niedokończona/.test(p)) { fs.writeFileSync('src/server/Polowa.luau', '-- połowa\n'); return fin("You've hit your session limit", true); }
  if (/SKLADNIA/.test(l1)) { fs.writeFileSync('src/server/Skladnia.server.luau', /parse_error/.test(p) ? 'print(1)\n' : 'local x = = 1\n'); return fin('Zrobione.'); }
  if (/LIMIT/.test(l1) && !G && !X && !/SAMLIMIT/.test(l1)) return fin("You've hit your session limit", true);
  if (/STUDIO/.test(p) && !G && !X && a.includes('--mcp-config')) {
    const tools = (await mcp('studio', 'tools/list')).tools.map(t => t.name).join(',');
    const r = await mcp('studio', 'tools/call', { name: 'execute_luau', arguments: { code: 'print(1)' } });
    if (p.startsWith('Wykonaj')) fs.writeFileSync('src/server/Studio.luau', '-- x\n');
    return fin(`narzędzia=${tools} wynik=${r.content[0].text} błąd=${!!r.isError}`);
  }
  if (p.startsWith('Sprawdź kod') && /AUTO/.test(l1) && /v2/.test(p)) return fin('OCENA: OK');
  if (p.startsWith('Sprawdź kod')) return fin('OCENA: DO POPRAWY\n- src/server/Sklep.server.luau:1 brak sprawdzenia ceny');
  if (p.startsWith('Wykonaj')) {
    if (X) { const r = await mcp('pliki', 'tools/call', { name: 'zapisz_plik', arguments: { sciezka: 'src/shared/ChatGPT.luau', tresc: 'return 1\n' } }); return fin(r.content[0].text); }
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
