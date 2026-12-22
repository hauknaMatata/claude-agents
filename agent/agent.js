'use strict';
// Agent jednego gracza: bierze zlecenie ze strony, uruchamia oficjalny program
// (Claude Code, Antigravity CLI albo Codex) i zapisuje zmiany w gałęzi zadania.
// AI dostaje tylko narzędzia do plików, bez terminala, i nie widzi repo git.
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const mcp = require('./mcp.js');
const PROG = require('./programy.js')[process.env.RODZAJ || 'claude'];

const URL_ = process.env.STRONA_URL || 'http://strona:8080';
const TOKEN = process.env.TOKEN_AGENTA || '';
const N = process.env.NUMER || '1';
const WORK = process.env.PRACA || '/praca';
const NAME = PROG.name;
const BIN = process.env.PROGRAM || PROG.bin;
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
    loginOk = PROG.logged(BIN, cleanEnv); loginAt = Date.now();
  }
  return loginOk;
}

// Ile limitu konta zostało. Pytamy oficjalny program, to nie zużywa limitu.
let quota = null, quotaAt = 0;
async function checkQuota(force) {
  if (!loginOk) { quota = null; quotaAt = 0; return; }
  if (!force && Date.now() - quotaAt < 600e3) return;
  quotaAt = Date.now();
  try { const rows = await PROG.quota(BIN, cleanEnv); quota = { at: Date.now(), rows: rows.slice(0, 6) }; } catch (e) { console.error('Nie odczytano limitu:', e.message); }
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

let relay;
const STUDIO = ' Masz też narzędzia „studio”: otwarte Roblox Studio właściciela. Zmiany w Studio działają od razu, bez zatwierdzania, więc zmieniaj tylko to, czego wymaga zadanie. Kod gry pisz w plikach, nie w Studio, bo Rojo go nadpisze. Studio służy do oglądania i budowania mapy, testów i czytania błędów.';

function run(job, extra) {
  return new Promise(resolve => {
    const c = PROG.command({ edit: job.kind === 'task', prompt: job.prompt + extra, rules: RULES + (job.studio ? STUDIO : ''), studio: !!job.studio, url: relay.open(job), env: cleanEnv });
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
        const x = PROG.parse(e, REPO); if (x.live) live += x.live; if (x.result) result = x.result;
        live = live.slice(-20000);
      }
    });
    p.stderr.on('data', d => { err = (err + d).slice(-2000); });
    const end = async () => {
      if (ended) return; ended = true; relay.close(); clearTimeout(limit); await beat;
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
  if (!r.ok) {
    if (!r.stopped) r.login = loggedIn(true);
    // Limit, STOP albo błąd: zapisz to, co już jest, żeby następna próba mogła dokończyć.
    if (job.kind === 'task' && !conflicts.length) try { git('add', '-A'); if (git('status', '--porcelain')) { git('commit', '-qm', `Niedokończone: ${job.title}`); git('push', '-q', 'origin', `HEAD:refs/heads/${job.branch}`); r.partial = true; } } catch (e) { console.error('Nie zapisano części pracy:', String(e.stderr || e.message).slice(0, 300)); }
    return done({ id: job.id, ...r });
  }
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
  relay = await mcp.start({ root: REPO, askStudio: (id, method, params) => post('/agent/studio', { id, method, params }, 170e3) });
  let said = null;
  for (;;) {
    try {
      const ok = loggedIn();
      if (ok !== said) { said = ok; console.log(ok ? `${NAME} zalogowany, czekam na zadania.` : `${NAME} niezalogowany. Uruchom: zaloguj`); }
      await checkQuota();
      const job = await post('/agent/next', { login: ok, quota });
      if (!job.id) { continue; }
      console.log(`Zlecenie: ${job.kind} ${job.branch || ''}`);
      try { await handle(job); } catch (e) { console.error(e); await done({ id: job.id, ok: false, text: 'Błąd agenta: ' + String(e.stderr || e.message).slice(0, 500) }); }
      await checkQuota(true);
    } catch (e) { console.error(e.message === 'fetch failed' ? 'Strona chwilowo nie odpowiada, próbuję dalej.' : e.message); await sleep(5000); }
  }
})();
