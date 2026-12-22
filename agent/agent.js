'use strict';
// Agent jednego gracza: bierze zlecenie ze strony, uruchamia oficjalne `claude -p`,
// zapisuje zmiany w gałęzi zadania. Claude dostaje tylko narzędzia do plików, bez terminala.
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const URL_ = process.env.STRONA_URL || 'http://strona:8080';
const TOKEN = process.env.TOKEN_AGENTA || '';
const N = process.env.NUMER || '1';
const WORK = process.env.PRACA || '/praca';
const CLAUDE = process.env.CLAUDE_BIN || 'claude';
const REPO = path.join(WORK, 'repo');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Claude nie dostaje tokena agenta.
const cleanEnv = { ...process.env, DISABLE_AUTOUPDATER: '1' };
delete cleanEnv.TOKEN_AGENTA;
const gitEnv = {
  ...cleanEnv, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'http.extraHeader',
  GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from(`agent${N}:${TOKEN}`).toString('base64'),
  GIT_CONFIG_KEY_1: 'core.hooksPath', GIT_CONFIG_VALUE_1: '/dev/null',
  GIT_AUTHOR_NAME: `Claude gracza ${N}`, GIT_AUTHOR_EMAIL: `claude${N}@localhost`, GIT_COMMITTER_NAME: `Claude gracza ${N}`, GIT_COMMITTER_EMAIL: `claude${N}@localhost`,
};
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { env: gitEnv, encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const has = ref => { try { git(REPO, 'rev-parse', '--verify', '-q', ref); return true; } catch { return false; } };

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
    loginOk = spawnSync(CLAUDE, ['auth', 'status'], { env: cleanEnv, timeout: 30e3 }).status === 0; loginAt = Date.now();
  }
  return loginOk;
}

function prepare(job) {
  if (!fs.existsSync(path.join(REPO, '.git'))) { fs.rmSync(REPO, { recursive: true, force: true }); execFileSync('git', ['clone', '-q', `${URL_}/git/gra.git`, REPO], { env: gitEnv }); }
  try { git(REPO, 'merge', '--abort'); } catch {}
  git(REPO, 'fetch', '-q', 'origin');
  git(REPO, 'reset', '-q', '--hard'); git(REPO, 'clean', '-qffdx');
  const remote = job.branch && has(`refs/remotes/origin/${job.branch}`);
  const start = remote ? `origin/${job.branch}` : 'origin/main';
  git(REPO, 'checkout', '-q', '--detach', start);
  let conflicts = [];
  if (job.kind === 'task' && remote) {
    try { git(REPO, 'merge', '-q', '--no-edit', 'origin/main'); }
    catch (e) { conflicts = git(REPO, 'diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean); if (!conflicts.length) throw e; }
  }
  return conflicts;
}

const RULES = 'Jesteś członkiem zespołu robiącego grę na Roblox (Luau, projekt Rojo). Odpowiadaj po polsku, prostym językiem. Pracuj tylko w bieżącym folderze. Nie masz terminala ani internetu. Nie da się usuwać plików: jeśli któryś jest zbędny, napisz o tym. Trzymaj się zasad z pliku AGENTS.md.';

function run(job, extra) {
  return new Promise(resolve => {
    const edit = job.kind === 'task';
    const p = spawn(CLAUDE, ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--tools', edit ? 'Read,Glob,Grep,Edit,Write' : 'Read,Glob,Grep', '--disallowedTools', 'mcp__*',
      '--permission-mode', edit ? 'acceptEdits' : 'default', '--permission-prompts', 'none',
      '--setting-sources', 'user', '--strict-mcp-config', '--max-turns', process.env.LIMIT_KROKOW || '60', '--append-system-prompt', RULES],
      { cwd: REPO, env: cleanEnv });
    p.stdin.on('error', () => {}); p.stdin.end(job.prompt + extra);
    let live = '', buf = '', err = '', result = null, stopped = false, timeout = false, ended = false;
    const kill = () => { p.kill('SIGTERM'); setTimeout(() => p.kill('SIGKILL'), 5000).unref(); };
    const limit = setTimeout(() => { timeout = true; kill(); }, job.ms);
    const beat = (async () => { while (!ended) { try { if ((await post('/agent/live', { id: job.id, live: live.slice(-3000) })).stop && !stopped) { stopped = true; kill(); } } catch {} await sleep(1000); } })();
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); let e; try { e = JSON.parse(line); } catch { continue; }
        if (e.type === 'stream_event' && e.event?.delta?.type === 'text_delta') live += e.event.delta.text;
        if (e.type === 'assistant') for (const c of e.message?.content || []) if (c.type === 'tool_use') live += `\n[${({ Read: 'czyta', Glob: 'szuka', Grep: 'szuka', Edit: 'zmienia', Write: 'zapisuje' })[c.name] || c.name} ${path.relative(REPO, c.input?.file_path || '') || c.input?.pattern || ''}]\n`;
        if (e.type === 'result') result = e;
        live = live.slice(-20000);
      }
    });
    p.stderr.on('data', d => { err = (err + d).slice(-2000); });
    const end = async () => {
      if (ended) return; ended = true; clearTimeout(limit); await beat;
      const text = result?.result || '';
      if (stopped) return resolve({ ok: false, stopped: true });
      if (timeout) return resolve({ ok: false, text: 'Przekroczono limit czasu.' });
      if (result && !result.is_error && result.subtype === 'success') return resolve({ ok: true, text });
      const msg = result?.subtype === 'error_max_turns' ? 'Za dużo kroków. Podziel zadanie na mniejsze.' : text || err.trim() || 'Claude zakończył się bez odpowiedzi.';
      resolve({ ok: false, text: msg, limit: /\blimit\b/i.test(msg) && !/max.?turns|krok/i.test(msg) });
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
    git(REPO, 'add', '-A');
    if (git(REPO, 'status', '--porcelain') || fs.existsSync(path.join(REPO, '.git', 'MERGE_HEAD'))) git(REPO, 'commit', '-qm', job.title);
    if (git(REPO, 'rev-parse', 'HEAD') !== git(REPO, 'rev-parse', 'origin/main')) git(REPO, 'push', '-q', 'origin', `HEAD:refs/heads/${job.branch}`);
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
      if (ok !== said) { said = ok; console.log(ok ? 'Claude zalogowany, czekam na zadania.' : 'Claude niezalogowany. Uruchom: claude auth login'); }
      const job = await post('/agent/next', { login: ok });
      if (!job.id) { continue; }
      console.log(`Zlecenie: ${job.kind} ${job.branch || ''}`);
      try { await handle(job); } catch (e) { console.error(e); await done({ id: job.id, ok: false, text: 'Błąd agenta: ' + String(e.stderr || e.message).slice(0, 500) }); }
    } catch (e) { console.error(e.message); await sleep(5000); }
  }
})();
