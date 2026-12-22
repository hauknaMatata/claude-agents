'use strict';
// Mały serwer MCP (HTTP) tylko dla AI w tym kontenerze: 127.0.0.1 i losowy adres na jedno zlecenie.
//  pliki  - pliki gry (dla ChatGPT, któremu wyłączamy terminal)
//  studio - Roblox Studio właściciela, przez stronę i „most” na jego komputerze
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const S = { type: 'string' };
const tool = (name, description, props, req, ro) => ({ name, description, inputSchema: { type: 'object', properties: props, required: req, additionalProperties: false }, annotations: { readOnlyHint: ro, destructiveHint: false, openWorldHint: false } });
const READ = [
  tool('lista_plikow', 'Lista wszystkich plików gry.', {}, [], true),
  tool('czytaj_plik', 'Zwraca treść pliku z numerami linii.', { sciezka: S }, ['sciezka'], true),
  tool('szukaj', 'Szuka tekstu we wszystkich plikach gry.', { tekst: S }, ['tekst'], true),
];
const WRITE = [
  tool('zapisz_plik', 'Tworzy plik albo zastępuje całą jego treść.', { sciezka: S, tresc: S }, ['sciezka', 'tresc'], false),
  tool('zamien_w_pliku', 'Zamienia fragment pliku. Stary tekst musi wystąpić dokładnie raz.', { sciezka: S, stary: S, nowy: S }, ['sciezka', 'stary', 'nowy'], false),
];

function files(root) {
  const real = fs.realpathSync(root);
  const at = p => { // tylko wewnątrz folderu gry, także po dowiązaniach
    const f = path.resolve(real, String(p)); let up = f;
    while (!fs.existsSync(up)) up = path.dirname(up);
    const r = fs.realpathSync(up);
    if (f === real || !f.startsWith(real + path.sep) || (r !== real && !r.startsWith(real + path.sep))) throw Error('Plik poza folderem gry.');
    return f;
  };
  const all = (d = real) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? all(path.join(d, e.name)) : e.isFile() ? [path.relative(real, path.join(d, e.name))] : []);
  return {
    lista_plikow: () => all().slice(0, 3000).join('\n') || '(pusto)',
    czytaj_plik: a => fs.readFileSync(at(a.sciezka), 'utf8').slice(0, 200000).split('\n').map((l, i) => `${i + 1}\t${l}`).join('\n'),
    szukaj: a => { if (!a.tekst) throw Error('Pusty tekst.'); return all().flatMap(f => { const s = fs.statSync(path.join(real, f)); if (s.size > 1e6) return []; return fs.readFileSync(path.join(real, f), 'utf8').split('\n').flatMap((l, i) => l.toLowerCase().includes(String(a.tekst).toLowerCase()) ? [`${f}:${i + 1}: ${l.trim().slice(0, 200)}`] : []); }).slice(0, 200).join('\n') || 'Nic nie znaleziono.'; },
    zapisz_plik: a => { const f = at(a.sciezka); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, String(a.tresc)); return 'Zapisane.'; },
    zamien_w_pliku: a => { const f = at(a.sciezka), t = fs.readFileSync(f, 'utf8'), n = a.stary ? t.split(a.stary).length - 1 : 0; if (n !== 1) throw Error(`Stary tekst występuje ${n} razy, musi dokładnie raz.`); fs.writeFileSync(f, t.replace(a.stary, () => a.nowy)); return 'Zmienione.'; },
  };
}

// askStudio(method, params) -> wynik MCP z komputera właściciela
function start({ root, askStudio }) {
  let job = null;
  const server = http.createServer((req, res) => {
    const m = /^\/([\w-]+)\/(pliki|studio)$/.exec(req.url || '');
    const out = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(o === undefined ? '' : JSON.stringify(o)); };
    if (!m || !job || m[1] !== job.key) return out(404, {});
    if (req.method !== 'POST') return out(405);
    const parts = []; let size = 0;
    req.on('data', d => { size += d.length; if (size < 5e6) parts.push(d); else req.destroy(); });
    req.on('end', async () => {
      let q; try { q = JSON.parse(Buffer.concat(parts)); } catch { return out(400, {}); }
      if (q.id === undefined) return out(202);
      const ok = result => out(200, { jsonrpc: '2.0', id: q.id, result });
      const j = job, edit = j.edit;
      try {
        if (q.method === 'initialize') return ok({ protocolVersion: q.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: m[2], version: '1' } });
        if (q.method === 'ping') return ok({});
        if (m[2] === 'studio' && (q.method === 'tools/list' || q.method === 'tools/call')) return ok(await askStudio(j.id, q.method, q.params || {}));
        if (q.method === 'tools/list') return ok({ tools: edit ? [...READ, ...WRITE] : READ });
        if (q.method === 'tools/call') {
          if (![...READ, ...(edit ? WRITE : [])].some(t => t.name === q.params?.name)) throw Error('Nie ma takiego narzędzia.');
          return ok({ content: [{ type: 'text', text: files(root)[q.params.name](q.params.arguments || {}) }] });
        }
        out(200, { jsonrpc: '2.0', id: q.id, error: { code: -32601, message: 'Nieznana metoda' } });
      } catch (e) { q.method === 'tools/call' ? ok({ content: [{ type: 'text', text: e.message }], isError: true }) : out(200, { jsonrpc: '2.0', id: q.id, error: { code: -32000, message: e.message } }); }
    });
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({
    open(j) { job = { id: j.id, edit: j.kind === 'task', key: crypto.randomBytes(18).toString('base64url') }; return `http://127.0.0.1:${server.address().port}/${job.key}`; },
    close() { job = null; },
  })));
}
module.exports = { start };
