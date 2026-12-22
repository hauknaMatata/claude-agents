'use strict';
// Agent jednego gracza: bierze zlecenie ze strony, uruchamia oficjalny program
// (Claude Code albo Antigravity CLI) i zapisuje zmiany w gałęzi zadania.
// AI dostaje tylko narzędzia do plików, bez terminala, i nie widzi repo git.
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const URL_ = process.env.STRONA_URL || 'http://strona:8080';
const TOKEN = process.env.TOKEN_AGENTA || '';
const N = process.env.NUMER || '1';
const WORK = process.env.PRACA || '/praca';
const HOME = process.env.HOME || '/home/node';
const GEMINI = process.env.RODZAJ === 'gemini';
const NAME = GEMINI ? 'Gemini' : 'Claude';
const BIN = process.env.PROGRAM || (GEMINI ? 'agy' : 'claude');
const GDIR = path.join(WORK, 'git'); // poza folderem, który widzi AI
const REPO = path.join(WORK, 'repo');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// AI nie dostaje tokena agenta.
const cleanEnv = { ...process.env, DISABLE_AUTOUPDATER: '1' };
delete cleanEnv.TOKEN_AGENTA;
const gitEnv = {
  ...cleanEnv, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'http.extraHeader',
  GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from(`agent${N}:${TOKEN}`).toString('base64'),
  GIT_CONFIG_KEY_1: 'core.hooksPath', GIT_CONFIG_VALUE_1: '/dev/null',
  GIT_AUTHOR_NAME: `${NAME} ${N}`, GIT_AUTHOR_EMAIL: `agent${N}@localhost`, GIT_COMMITTER_NAME: `${NAME} ${N}`, GIT_COMMITTER_EMAIL: `agent${N}@localhost`,
};
const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=off', `--git-dir=${GDIR}`, `--work-tree=${REPO}`, ...a], { cwd: REPO, env: gitEnv, encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const has = ref => { try { git('rev-parse', '--verify', '-q', ref); return true; } catch { return false; } };

async function post(p, b, ms = 30e3) {
  const r = await fetch(URL_ + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TOKEN }, body: JSON.stringify(b), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`strona odpowiedziała ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
async function done(b) { // wynik nie może zginąć przez chwilową przerwę
  for (let i = 0; i < 10; i++) { try { return await post('/agent/done', b); } catch (e) { console.error('Nie wysłano wyniku:', e.message); await sleep(3000); } }
}
let loginOk = null, loginAt = 0;
function loggedIn(force) {
  if (force || loginOk === null || Date.now() - loginAt > (loginOk ? 300e3 : 15e3)) {
    if (GEMINI) geminiSetup();
    loginOk = GEMINI && !!cleanEnv.GEMINI_API_KEY || spawnSync(BIN, GEMINI ? ['login', '--status'] : ['auth', 'status'], { env: cleanEnv, timeout: 30e3 }).status === 0; loginAt = Date.now();
  }
  return loginOk;
}

// Klucz API właściciela leży tylko w jego kontenerze (polecenie `zaloguj`).
// Zakazy obowiązują w każdym trybie: bez terminala, internetu i plików konta.
function geminiSetup() {
  let key = ''; try { key = fs.readFileSync(path.join(HOME, '.klucz-gemini'), 'utf8').trim(); } catch {}
  if (key) cleanEnv.GEMINI_API_KEY = key; else delete cleanEnv.GEMINI_API_KEY;
  const dir = path.join(HOME, '.gemini', 'antigravity-cli'), f = path.join(dir, 'settings.json');
  let s = {}; try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  if (key) s.modelProvider = 'gemini'; else if (s.modelProvider === 'gemini') delete s.modelProvider;
  s.toolPermission = 'request-review';
  s.permissions = { allow: [], ask: [], deny: ['command(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)', `read_file(${HOME})`, 'read_file(/proc)', `read_file(${GDIR})`] };
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(s, null, 2));
}

function prepare(job) {
  fs.mkdirSync(REPO, { recursive: true });
  if (!fs.existsSync(path.join(GDIR, 'HEAD'))) git('init', '-q');
  git('config', 'remote.origin.url', `${URL_}/git/gra.git`); git('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*');
  fs.rmSync(path.join(GDIR, 'index.lock'), { force: true });
  try { git('merge', '--abort'); } catch {}
  git('fetch', '-q', 'origin');
  git('reset', '-q', '--hard'); git('clean', '-qffdx');
  const remote = job.branch && has(`refs/remotes/origin/${job.branch}`);
  const start = remote ? `origin/${job.branch}` : 'origin/main';
  git('checkout', '-q', '--detach', start);
  let conflicts = [];
  if (job.kind === 'task' && remote) {
    try { git('merge', '-q', '--no-edit', 'origin/main'); }
    catch (e) { conflicts = git('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean); if (!conflicts.length) throw e; }
  }
  return conflicts;
}

const RULES = 'Jesteś członkiem zespołu robiącego grę na Roblox (Luau, projekt Rojo). Odpowiadaj po polsku, prostym językiem. Pracuj tylko w bieżącym folderze. Nie masz terminala ani internetu. Jeśli jakiś plik trzeba usunąć, dopisz na końcu odpowiedzi osobną linię: USUŃ: ścieżka/pliku. Trzymaj się zasad z pliku AGENTS.md.';

function command(job, prompt) {
  if (GEMINI) return {
    args: ['--input-format', 'stream-json', '--output-format', 'stream-json', '--mode', 'accept-edits', '--disable-slash-commands', ...(process.env.MODEL_GEMINI ? ['--model', process.env.MODEL_GEMINI] : [])],
    input: JSON.stringify({ event: 'user', message: { content: `${RULES}\n\n${prompt}` } }) + '\n',
  };
  const edit = job.kind === 'task';
  return { input: prompt, args: ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--tools', edit ? 'Read,Glob,Grep,Edit,Write' : 'Read,Glob,Grep', '--disallowedTools', 'mcp__*',
    '--permission-mode', edit ? 'acceptEdits' : 'default', '--permission-prompts', 'none',
    '--setting-sources', 'user', '--strict-mcp-config', '--max-turns', process.env.LIMIT_KROKOW || '60', '--append-system-prompt', RULES] };
}
const VERB = { Read: 'czyta', Glob: 'szuka', Grep: 'szuka', Edit: 'zmienia', Write: 'zapisuje' };
// Zamienia zdarzenie programu na { live, result }.
function parse(e) {
  if (GEMINI) {
    if (e.type === 'result' || e.event === 'result') { const ok = e.status === 'SUCCESS'; return { result: { ok, text: ok ? e.response || '' : (typeof e.error === 'string' ? e.error : e.error?.message) || e.response || e.status || '' } }; }
    if (e.text_delta && e.step_type !== 'user_input') return { live: e.text_delta };
    if (e.step_type === 'tool' && e.state === 'ACTIVE') return { live: `\n[${e.tool_name || e.tool_info?.name || 'narzędzie'}]\n` };
    return {};
  }
  if (e.type === 'stream_event' && e.event?.delta?.type === 'text_delta') return { live: e.event.delta.text };
  if (e.type === 'assistant') return { live: (e.message?.content || []).filter(c => c.type === 'tool_use').map(c => `\n[${VERB[c.name] || c.name} ${path.relative(REPO, c.input?.file_path || '') || c.input?.pattern || ''}]\n`).join('') };
  if (e.type === 'result') { const ok = !e.is_error && e.subtype === 'success'; return { result: { ok, text: e.subtype === 'error_max_turns' ? 'Za dużo kroków. Podziel zadanie na mniejsze.' : e.result || '' } }; }
  return {};
}

function run(job, extra) {
  return new Promise(resolve => {
    const c = command(job, job.prompt + extra);
    const p = spawn(BIN, c.args, { cwd: REPO, env: cleanEnv });
    p.stdin.on('error', () => {}); p.stdin.end(c.input);
    let live = '', buf = '', err = '', result = null, stopped = false, timeout = false, ended = false;
    const kill = () => { p.kill('SIGTERM'); setTimeout(() => p.kill('SIGKILL'), 5000).unref(); };
    const limit = setTimeout(() => { timeout = true; kill(); }, job.ms);
    const beat = (async () => { while (!ended) { try { if ((await post('/agent/live', { id: job.id, live: live.slice(-3000) })).stop && !stopped) { stopped = true; kill(); } } catch {} await sleep(1000); } })();
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); let e; try { e = JSON.parse(line); } catch { continue; }
        const x = parse(e); if (x.live) live += x.live; if (x.result) result = x.result;
        live = live.slice(-20000);
      }
    });
    p.stderr.on('data', d => { err = (err + d).slice(-2000); });
    const end = async () => {
      if (ended) return; ended = true; clearTimeout(limit); await beat;
      if (stopped) return resolve({ ok: false, stopped: true });
      if (timeout) return resolve({ ok: false, text: 'Przekroczono limit czasu.' });
      if (result?.ok && result.text.trim()) return resolve(result);
      const msg = result?.text || err.trim() || `${NAME} zakończył się bez odpowiedzi.`;
      resolve({ ok: false, text: msg, limit: /\b(usage|session|weekly|rate|hit your|5-hour)\b.*\blimit|\blimit reached|quota|RESOURCE_EXHAUSTED|\b429\b/i.test(msg) });
    };
    p.on('close', end); p.on('error', e => { err = e.message; end(); });
  });
}

async function handle(job) {
  const conflicts = prepare(job);
  const extra = conflicts.length ? `\n\nNAJPIERW rozwiąż konflikty (znaczniki <<<<<<< ======= >>>>>>>) w plikach: ${conflicts.join(', ')}. Zachowaj sens obu wersji.` : '';
  const r = await run(job, extra);
  if (!r.ok) { if (!r.stopped) r.login = loggedIn(true); return done({ id: job.id, ...r }); }
  if (job.kind === 'task') {
    const left = conflicts.filter(f => { try { return /^(<{7}|>{7})/m.test(fs.readFileSync(path.join(REPO, f), 'utf8')); } catch { return false; } });
    if (left.length) return done({ id: job.id, ok: false, text: `Zostały nierozwiązane konflikty: ${left.join(', ')}. Spróbuj jeszcze raz.` });
    const known = new Set(git('ls-files', '-z').split('\0'));
    for (const [, f] of r.text.matchAll(/^[ \t*-]*USUŃ:[ \t]*`?([^`\n]+?)`?[ \t]*$/gm)) { // tylko pliki, które są w repo gry
      if (known.has(f)) fs.rmSync(path.join(REPO, f), { force: true });
    }
    git('add', '-A');
    if (git('status', '--porcelain') || fs.existsSync(path.join(GDIR, 'MERGE_HEAD'))) git('commit', '-qm', job.title);
    if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) git('push', '-q', 'origin', `HEAD:refs/heads/${job.branch}`);
  }
  return done({ id: job.id, ...r });
}

(async () => {
  if (!TOKEN) { console.error('Brak TOKEN_AGENTA.'); process.exit(1); }
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0));
  let said = null;
  for (;;) {
    try {
      const ok = loggedIn();
      if (ok !== said) { said = ok; console.log(ok ? `${NAME} zalogowany, czekam na zadania.` : `${NAME} niezalogowany. Uruchom: zaloguj`); }
      const job = await post('/agent/next', { login: ok });
      if (!job.id) { continue; }
      console.log(`Zlecenie: ${job.kind} ${job.branch || ''}`);
      try { await handle(job); } catch (e) { console.error(e); await done({ id: job.id, ok: false, text: 'Błąd agenta: ' + String(e.stderr || e.message).slice(0, 500) }); }
    } catch (e) { console.error(e.message); await sleep(5000); }
  }
})();
