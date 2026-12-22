// Most: łączy Roblox Studio na TYM komputerze z waszą stroną. Potrzebny Node.js 18+.
// Uruchom: node most.js http://ADRES:8440        Koniec: Ctrl+C
// O tym, co AI może robić w Studio, decydujesz tutaj, a nie na stronie.
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const rl = require('node:readline').createInterface({ input: process.stdin, output: process.stdout });
const FILE = path.join(os.homedir(), '.claude-agents-most.json');
const base = (process.argv[2] || '').replace(/\/+$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lines = []; let waiter = null;
rl.on('line', l => { if (waiter) { const w = waiter; waiter = null; w(l); } else lines.push(l); });
const ask = q => { process.stdout.write(q); return lines.length ? Promise.resolve(lines.shift()) : new Promise(r => { waiter = r; }); };

// Tylko narzędzia z tej listy. Zapis, zamykanie i otwieranie gier, wysyłanie plików i nowe, nieznane narzędzia są zablokowane.
const PATRZ = ['script_read', 'script_search', 'script_grep', 'search_game_tree', 'inspect_instance', 'get_studio_state', 'get_console_output', 'screen_capture', 'list_roblox_studios', 'search_asset', 'skill'];
const ZMIENIAJ = ['multi_edit', 'execute_luau', 'insert_asset', 'start_stop_play', 'character_navigation', 'user_keyboard_input', 'user_mouse_input', 'generate_animation', 'generate_mesh', 'generate_material', 'generate_procedural_model', 'generate_avatar', 'wait_job_finished'];

let proc = null, seq = 0; const pending = new Map();
function studio() {
  if (proc) return proc;
  const T = process.env.MOST_TEST;
  if (T) proc = spawn(process.execPath, [T]);
  else if (process.platform === 'win32') proc = spawn('cmd.exe', ['/d', '/s', '/c', `""${path.join(process.env.LOCALAPPDATA || '', 'Roblox', 'mcp.bat')}""`], { windowsVerbatimArguments: true, windowsHide: true });
  else if (process.platform === 'darwin') proc = spawn('/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP', []);
  else throw Error('Roblox Studio działa tylko na Windowsie i macOS.');
  let buf = ''; const p = proc; proc.stdout.setEncoding('utf8');
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); const w = pending.get(m.id); if (w && !m.method) { pending.delete(m.id); m.error ? w.no(Error(m.error.message)) : w.ok(m.result); } } catch {} } });
  p.stderr.resume(); p.stdin.on('error', () => {});
  const dead = () => { if (proc === p) proc = null; for (const w of pending.values()) w.no(Error('Połączenie ze Studio zostało przerwane.')); pending.clear(); };
  p.on('error', dead); p.on('close', dead);
  return p;
}
function rpc(method, params, ms = 150e3) {
  return new Promise((ok, no) => {
    const id = ++seq; const t = setTimeout(() => { pending.delete(id); no(Error('Studio nie odpowiedziało na czas.')); }, ms);
    pending.set(id, { ok: v => { clearTimeout(t); ok(v); }, no: e => { clearTimeout(t); no(e); } });
    try { studio().stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); } catch (e) { pending.delete(id); clearTimeout(t); no(e); }
  });
}
async function connect() {
  if (proc) return;
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-agents-most', version: '1' } }, 30e3);
  proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
}
async function post(p, b, ms = 40e3) {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(ms) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(Error(j.error || `Strona odpowiedziała ${r.status}`), { code: r.status }); return j;
}

(async () => {
  if (!/^https?:\/\/[^/]+$/.test(base)) { console.log('Podaj adres strony, np.: node most.js http://100.64.0.5:8440'); process.exit(1); }
  let all = {}; try { all = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  let token = all[base];
  while (!token) {
    const kod = (await ask('Wpisz kod ze strony (przycisk „Połącz Studio”): ')).trim();
    try { token = (await post('/most/parowanie', { kod })).token; all[base] = token; fs.writeFileSync(FILE, JSON.stringify(all), { mode: 0o600 }); } catch (e) { console.log(e.message); }
  }
  console.log('\nAI zawsze może oglądać grę w Studio: skrypty, obiekty, błędy, zrzuty ekranu.');
  const pelny = /^t/i.test((await ask('Czy Twoi agenci mogą też ZMIENIAĆ grę w Studio, od razu i bez pytania? (t/n): ')).trim());
  const allow = new Set(pelny ? [...PATRZ, ...ZMIENIAJ] : PATRZ);
  console.log(pelny ? 'Tryb: oglądanie i zmiany. Zmiany cofniesz w Studio (Ctrl+Z).' : 'Tryb: tylko oglądanie.');
  let said = '';
  const tell = m => { if (m !== said) console.log(said = m); };
  for (;;) {
    let tools = [];
    try { await connect(); tools = (await rpc('tools/list', {}, 30e3)).tools.filter(t => allow.has(t.name)); }
    catch (e) { tell(`Nie widzę Studio (${e.message}). Otwórz Studio i włącz: Assistant > ... > Manage MCP Servers > Enable Studio as MCP server.`); }
    try {
      const q = await post('/most/next', { token, tools: tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations })), patrz: PATRZ });
      if (tools.length) tell('Połączono. Zostaw to okno otwarte, gdy agenci pracują.');
      if (!q.id) { if (!tools.length) await sleep(5000); continue; }
      let result;
      try {
        if (!allow.has(q.name) || (q.tylkoPatrz && !PATRZ.includes(q.name))) throw Error('Właściciel Studio nie pozwolił na to narzędzie.');
        console.log(`${new Date().toLocaleTimeString()}  ${q.kto}: ${q.name}`);
        result = await rpc('tools/call', { name: q.name, arguments: q.arguments || {} });
      } catch (e) { result = { content: [{ type: 'text', text: e.message }], isError: true }; }
      await post('/most/wynik', { token, id: q.id, result }, 60e3);
    } catch (e) {
      if (e.code === 401) { delete all[base]; fs.writeFileSync(FILE, JSON.stringify(all), { mode: 0o600 }); console.log('To połączenie zostało usunięte na stronie. Uruchom most jeszcze raz.'); process.exit(1); }
      tell(`Brak połączenia ze stroną (${e.message}). Próbuję dalej.`); await sleep(4000);
    }
  }
})();
