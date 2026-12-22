'use strict';
// Test całości na udawanym Claude: node testy/test.js
const { spawn, execFileSync } = require('node:child_process'); const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')); const R = path.join(__dirname, '..'); const P = 18440, U = `http://127.0.0.1:${P}`;
const T = ['a', 'b', 'c', 'd', 'e', 'f'].map(x => x.repeat(40)); const kids = [];
const run = (f, env) => { const k = spawn('node', [path.join(R, f)], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }); k.stderr.on('data', d => process.stderr.write(`  [${f}] ${d}`)); kids.push(k); return k; };
const srv = () => run('strona/server.js', { DATA: D + '/d', PORT: P, LOGIN_1: 'ola', HASLO_1: 'haslo-oli-1', LOGIN_2: 'jan', HASLO_2: 'haslo-jana-2', TOKEN_AGENTA_1: T[0], TOKEN_AGENTA_2: T[1], TOKEN_AGENTA_3: T[2], TOKEN_AGENTA_4: T[3], TOKEN_AGENTA_5: T[4], TOKEN_AGENTA_6: T[5], GEMINI: '1', CHATGPT: '1' });
const agent = n => { fs.mkdirSync(`${D}/w${n}`, { recursive: true }); return run('agent/agent.js', { STRONA_URL: U, TOKEN_AGENTA: T[n - 1], NUMER: n, RODZAJ: ['claude', 'gemini', 'chatgpt'][(n - 1) >> 1], HOME: `${D}/w${n}`, PRACA: `${D}/w${n}`, PROGRAM: path.join(__dirname, 'udawane-ai.js') }); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(c, p, b) { const r = await fetch(`${U}/api/${p}`, { method: b ? 'POST' : 'GET', headers: { cookie: c || '', 'content-type': 'application/json' }, body: b && JSON.stringify(b) }); return { code: r.status, c: (r.headers.get('set-cookie') || '').split(';')[0], ...(await r.json()) }; }
async function state(c) { const r = await fetch(`${U}/api/events`, { headers: { cookie: c } }); const rd = r.body.getReader(); let s = ''; while (!s.includes('\n\n')) s += Buffer.from((await rd.read()).value); await rd.cancel(); return JSON.parse(s.slice(6)); }
async function until(c, f, what) { for (let i = 0; i < 80; i++) { const s = await state(c); if (f(s)) return s; await sleep(250); } throw Error('Nie doczekano: ' + what + '\n' + JSON.stringify(await state(c), null, 1).slice(-3000)); }
const ok = m => console.log('OK  ' + m);
(async () => {
  let s = srv(); for (let i = 0; i < 40; i++) { try { await fetch(U + '/zdrowie'); break; } catch { await sleep(100); } }
  assert.equal((await call('', 'me')).code, 401); assert.equal((await call('', 'login', { login: 'ola', haslo: 'zle' })).code, 401);
  const o = (await call('', 'login', { login: 'ola', haslo: 'haslo-oli-1' })).c, j = (await call('', 'login', { login: 'jan', haslo: 'haslo-jana-2' })).c; ok('logowanie');
  for (const n of [1, 2, 3, 4, 5, 6]) agent(n); await until(o, x => x.agents.every(a => a.online && a.login), 'agenci'); ok('agenci połączeni');
  let x0 = await until(o, x => x.agents.every(a => a.quota?.rows.length), 'limity'); assert.deepEqual(x0.agents.map(a => a.quota.rows.map(r => r.left)), [[60, 12], [60, 12], [62], [62], [75, 10], [75, 10]]); ok('widać, ile komu zostało limitu');
  await call(o, 'chat', { text: 'zróbcie sklep', agent: 1 });
  let x = await until(o, x => x.tasks.length === 2, 'plan'); assert.deepEqual(x.tasks.map(t => t.agent), [1, 2]); ok('czat, plan i podział zadań'); assert.equal((await call(j, 'chat', { text: 'x', agent: 1 })).code, 403);
  assert.equal((await call(j, 'tasks/1/start', {})).code, 403); ok('cudzego agenta nie da się uruchomić');
  await call(o, 'tasks/1/start', {}); x = await until(o, x => x.tasks[0].status === 'review', 'zadanie'); ok('Claude napisał kod w swojej gałęzi');
  await call(j, 'tasks/1/review', {}); x = await until(o, x => x.tasks[0].notes.some(n => /OCENA/.test(n.text)) && !x.tasks[0].reviewing, 'recenzja'); assert.equal(x.tasks[0].notes.at(-1).who, 'Gemini (jan)'); ok('Gemini drugiego gracza sprawdził kod Claude');
  const old = x.tasks[0].sha; await call(o, 'tasks/1/start', { note: 'popraw cenę' }); x = await until(o, x => x.tasks[0].status === 'review', 'poprawka'); assert.notEqual(old, x.tasks[0].sha); ok('runda poprawek');
  assert.equal((await call(o, 'tasks/1/approve', { sha: old })).code, 409); ok('nie da się zatwierdzić starej wersji');
  const d = await call(o, 'tasks/1/diff'); assert.match(d.diff, /sklep/); assert.equal((await call(j, 'tasks/1/approve', { sha: d.sha })).code, 200);
  const cl = (n, pw, to) => execFileSync('git', ['clone', '-q', `http://${n}:${pw}@127.0.0.1:${P}/git/gra.git`, to], { stdio: 'pipe', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  cl('ola', 'haslo-oli-1', D + '/klon'); assert.match(fs.readFileSync(D + '/klon/src/server/Sklep.server.luau', 'utf8'), /sklep/); ok('zatwierdzone trafiło do main i da się sklonować'); assert.match((await call(o, 'tasks/1/diff')).diff, /sklep/);
  assert.throws(() => cl('ola', 'zle-haslo-xx', D + '/k2')); ok('git bez hasła odmawia');
  cl('agent1', T[0], D + '/k3'); fs.writeFileSync(D + '/k3/x', 'x'); const g = (...a) => execFileSync('git', ['-C', D + '/k3', '-c', 'user.name=x', '-c', 'user.email=x', ...a], { stdio: 'pipe' }); g('add', '-A'); g('commit', '-qm', 'x');
  assert.throws(() => g('push', 'origin', 'HEAD:main')); assert.throws(() => g('push', 'origin', 'HEAD:refs/heads/zadanie-2')); ok('agent nie może ruszyć main ani cudzej gałęzi');
  for (const n of [1, 2]) await call(o, 'tasks', { title: `KONFLIKT${n}`, desc: '', agent: n }); await call(o, 'tasks/3/start', {}); await call(j, 'tasks/4/start', {});
  x = await until(o, x => x.tasks[2].status === 'review' && x.tasks[3].status === 'review', 'równolegle'); ok('dwóch agentów naraz');
  assert.equal((await call(o, 'tasks/3/approve', { sha: x.tasks[2].sha })).code, 200); assert.equal((await call(o, 'tasks/4/approve', { sha: x.tasks[3].sha })).code, 409);
  await call(j, 'tasks/4/start', {}); x = await until(o, x => x.tasks[3].status === 'review', 'konflikt'); assert.equal((await call(o, 'tasks/4/approve', { sha: x.tasks[3].sha })).code, 200); ok('konflikt wykryty i rozwiązany');
  await call(o, 'tasks', { title: 'WISI', agent: 1 }); await call(o, 'tasks/5/start', {}); await until(o, x => x.agents[0].job, 'start'); await sleep(1500); await call(j, 'stop', {}); await until(o, x => !x.agents[0].job && x.tasks[4].status === 'todo', 'stop'); ok('STOP działa');
  await call(o, 'tasks', { title: 'LIMIT', agent: 1 }); await call(o, 'tasks/6/start', {}); x = await until(o, x => x.agents[0].limit && x.tasks[5].status === 'review', 'limit'); assert.equal(x.tasks[5].agent, 3); ok('po limicie zadanie przejął Gemini tego samego gracza');
  await call(j, 'auto', { on: true }); await call(j, 'tasks', { title: 'AUTO', agent: 2 }); await call(j, 'start-mine', {}); x = await until(o, x => x.tasks[6].verdict === 'ok' && !x.tasks[6].reviewing, 'autopilot'); assert.equal(x.tasks[6].runs, 2); assert.ok(x.tasks[6].notes.some(n => n.who === 'Gemini (jan)')); assert.equal(x.tasks[6].status, 'review'); ok('autopilot: napisał, sprawdził, poprawił i czeka na człowieka'); await call(j, 'auto', { on: false });
  await call(o, 'tasks', { title: 'USUWANIE', agent: 3 }); await call(o, 'tasks/8/start', {}); await until(o, x => x.tasks[7].status === 'review', 'usuwanie'); assert.match((await call(o, 'tasks/8/diff')).diff, /deleted file[^]*Start\.client/); ok('usuwanie pliku przez zadanie');
  await call(o, 'tasks', { title: 'GPT', agent: 5 }); await call(j, 'tasks/9/start', {}).then(r => assert.equal(r.code, 403)); await call(o, 'tasks/9/start', {}); await until(o, x => x.tasks[8].status === 'review', 'chatgpt'); assert.match((await call(o, 'tasks/9/diff')).diff, /ChatGPT\.luau/); ok('ChatGPT napisał kod');
  // Roblox Studio
  const most = (odp, dom) => { fs.mkdirSync(dom, { recursive: true }); const k = spawn('node', [path.join(R, 'strona/public/most.js'), U], { env: { ...process.env, HOME: dom, MOST_TEST: path.join(__dirname, 'udawane-studio.js') }, stdio: ['pipe', 'pipe', 'inherit'] }); k.stdin.write(odp); kids.push(k); return k; };
  const kod = (await call(o, 'studio', {})).kod; let mk = most(`ZLY\n${kod}\nn\n`, D + '/most'); await until(o, x => x.studio[1].on, 'most'); assert.equal((await state(o)).studio[2].on, false); assert.equal((await state(o)).studio[1].full, false); ok('Studio połączone kodem, tylko do oglądania');
  const st = async (kto, n, id) => { await call(kto, 'tasks', { title: 'STUDIO', agent: n }); await call(kto, `tasks/${id}/start`, {}); return (await until(o, x => x.tasks[id - 1].status === 'review', 'studio')).tasks[id - 1].notes.at(-1).text; };
  assert.match(await st(o, 1, 10).catch(async e => { throw e; }), /narzędzia=script_read wynik=.*błąd=true/); ok('bez zgody właściciela AI nie zmieni gry w Studio');
  mk.kill('SIGKILL'); mk = most('t\n', D + '/most'); await until(o, x => x.studio[1].full, 'pełny'); assert.match(await st(o, 1, 11), /narzędzia=script_read,execute_luau wynik=STUDIO OK print\(1\) błąd=false/); ok('ze zgodą zadanie działa w Studio, groźne narzędzia zablokowane');
  await call(o, 'chat', { text: 'STUDIO na czacie', agent: 1 }); x = await until(o, x => /narzędzia=/.test(x.msgs.at(-1).text), 'czat'); assert.match(x.msgs.at(-1).text, /narzędzia=script_read wynik=.*błąd=true/); ok('na czacie Studio tylko do oglądania');
  await call(o, 'studio', { off: true }); assert.equal((await state(o)).studio[1].on, false); await until(o, () => mk.exitCode !== null, 'odłączenie'); ok('odłączenie Studio');
  const rid = (await call(o, 'rooms', { name: '#walka' })).id; assert.equal((await call(j, 'rooms', { name: 'Walka' })).code, 400);
  const R1 = x => x.msgs.filter(m => m.room === rid), ai = x => R1(x).filter(m => m.kind === 'agent');
  await call(o, 'chat', { text: 'pomysły na walkę?', room: rid }); assert.equal((await call(o, `rooms/${rid}/join`, { agent: 2, on: true })).code, 403);
  await call(o, `rooms/${rid}/join`, { agent: 3, on: true }); assert.equal((await call(o, `rooms/${rid}/talk`, { turns: 4 })).code, 400); await call(j, `rooms/${rid}/join`, { agent: 2, on: true }); ok('pokój: każdy dodaje tylko swojego agenta');
  assert.equal((await call(o, `rooms/${rid}/talk`, { turns: 4 })).code, 200); x = await until(o, x => !x.rooms[1].talk, 'rozmowa'); assert.deepEqual(ai(x).map(m => m.who), ['Claude (jan)', 'Gemini (ola)', 'Claude (jan)', 'Gemini (ola)']); assert.match(ai(x)[3].text, /: 3$/); ok('AI odpowiadają sobie na zmianę i widzą całą historię');
  await call(o, 'chat', { text: 'KRÓTKO', room: rid }); await call(o, `rooms/${rid}/talk`, { turns: 3 }); x = await until(o, x => !x.rooms[1].talk, 'koniec'); assert.equal(ai(x).length, 6); assert.doesNotMatch(ai(x)[5].text, /KONIEC/); ok('AI same kończą rozmowę');
  await call(o, `rooms/${rid}/talk`, { turns: 20 }); await sleep(900); await call(j, `rooms/${rid}/silence`, {}); x = await until(o, x => x.agents.every(a => !a.job), 'cisza'); const cnt = ai(x).length; await sleep(1500); assert.equal(ai(await state(o)).length, cnt); ok('rozmowę AI da się zatrzymać');
  s.kill('SIGKILL'); await sleep(500); s = srv(); await sleep(1500); const o2 = (await call('', 'login', { login: 'ola', haslo: 'haslo-oli-1' })).c; x = await until(o2, x => x.agents.every(a => a.online && a.login), 'powrót'); assert.equal(x.tasks.length, 11); ok('po restarcie dane zostają, agenci wracają');
  for (let i = 0; i < 9; i++) await call('', 'login', { login: 'ola', haslo: 'x' }); assert.equal((await call('', 'login', { login: 'ola', haslo: 'x' })).code, 429); ok('blokada zgadywania haseł');
  console.log('\nWszystko działa.');
})().catch(e => { console.error('\nBŁĄD', e); process.exitCode = 1; }).finally(() => { kids.forEach(k => k.kill('SIGKILL')); fs.rmSync(D, { recursive: true, force: true }); setTimeout(() => process.exit(), 200); });
