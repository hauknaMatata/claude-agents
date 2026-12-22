'use strict';
// Strona: logowanie, czat, zadania, repo gry (git przez HTTP) i kolejka dla agentów.
// Bez zewnętrznych bibliotek.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync, execFile } = require('node:child_process');
const run = require('node:util').promisify(execFile);

process.umask(0o077);
const DATA = process.env.DATA || '/data';
const PORT = +(process.env.PORT || 8080);
const MAX_RUNS = 4;                                   // 1 uruchomienie + 3 rundy poprawek
const DAY_LIMIT = +(process.env.LIMIT_DZIENNY || 40); // uruchomień na dobę na agenta
const JOB_MS = +(process.env.LIMIT_MINUT || 15) * 60e3;
const REPO = path.join(DATA, 'gra.git');
const STATE = path.join(DATA, 'stan.json');

function need(name, min) {
  const v = process.env[name] || '';
  if (v.length < min) { console.error(`Brak lub za krótkie ${name} (min. ${min} znaków). Uzupełnij plik .env.`); process.exit(1); }
  return v;
}
const users = [1, 2].map(n => ({ n, login: need(`LOGIN_${n}`, 2), pass: need(`HASLO_${n}`, 10) }));
if (users[0].login === users[1].login) { console.error('LOGIN_1 i LOGIN_2 muszą być różne.'); process.exit(1); }
// Agenci: 1, 2 = Claude graczy 1 i 2; 3, 4 = Gemini (GEMINI=1); 5, 6 = ChatGPT (CHATGPT=1).
const KINDS = ['Claude', 'Gemini', 'ChatGPT'];
const agents = [1, 2, 3, 4, 5, 6].filter(n => n < 3 || process.env[n < 5 ? 'GEMINI' : 'CHATGPT'] === '1').map(n => {
  const owner = (n - 1) % 2 + 1, kind = KINDS[Math.floor((n - 1) / 2)];
  return { n, owner, kind, name: `${kind} (${users[owner - 1].login})`, token: need(`TOKEN_AGENTA_${n}`, 32), seen: 0, login: null, limit: '', limitAt: 0, quota: null, queue: [], job: null, live: '' };
});
const A = n => agents.find(a => a.n === +n);
if (new Set(agents.map(a => a.token)).size !== agents.length) { console.error('Każdy agent musi mieć inny token.'); process.exit(1); }
const agentOf = t => A(t.agent);
const pickAgent = (v, d) => (A(v) ? +v : d);

const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const passMark = n => sha('sesja:' + users[n - 1].pass).toString('hex').slice(0, 16); // zmiana hasła wylogowuje

// ---------- repo gry ----------
const GENV = { ...process.env, GIT_AUTHOR_NAME: 'Strona', GIT_AUTHOR_EMAIL: 'strona@localhost', GIT_COMMITTER_NAME: 'Strona', GIT_COMMITTER_EMAIL: 'strona@localhost' };
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { env: GENV, encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function initRepo() {
  fs.mkdirSync(DATA, { recursive: true });
  const ready = fs.existsSync(REPO) && (() => { try { git('rev-parse', '--verify', 'main'); return true; } catch { return false; } })();
  if (!ready) {
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', REPO]);
    const w = fs.mkdtempSync(path.join(DATA, 'start-'));
    fs.cpSync(path.join(__dirname, 'szablon'), w, { recursive: true });
    const g = (...a) => execFileSync('git', ['-C', w, ...a], { env: GENV, stdio: 'pipe' });
    g('init', '-q', '-b', 'main'); g('add', '-A'); g('commit', '-qm', 'Start projektu'); g('push', '-q', REPO, 'main');
    fs.rmSync(w, { recursive: true, force: true });
  }
  for (const [k, v] of [['http.receivepack', 'true'], ['receive.denyDeletes', 'true'], ['receive.denyNonFastForwards', 'true']]) git('config', k, v);
  // Agent może wypchnąć tylko gałąź zadania, nad którym teraz pracuje. Nigdy main.
  fs.writeFileSync(path.join(REPO, 'hooks', 'pre-receive'), `#!/bin/sh
case "$REMOTE_USER" in
  agent*) while read -r _ _ ref; do
    [ -n "$DOZWOLONA_GALAZ" ] && [ "$ref" = "refs/heads/$DOZWOLONA_GALAZ" ] || { echo "Agent nie moze zmieniac: $ref" >&2; exit 1; }
  done ;;
esac
exit 0
`, { mode: 0o755 });
}
initRepo();

// ---------- stan ----------
let S = { msgs: [], tasks: [], nextTask: 1, nextMsg: 1, usage: {}, auto: {}, most: {}, rooms: [{ id: 1, name: 'ogólny', members: [] }] };
if (fs.existsSync(STATE)) S = { ...S, ...JSON.parse(fs.readFileSync(STATE, 'utf8')) };
for (const t of S.tasks) if (!A(t.agent)) t.agent = (t.agent - 1) % 2 + 1; // agent wyłączony w .env
const nowId = () => crypto.randomBytes(9).toString('base64url');
function save() {
  const tmp = STATE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(S), { mode: 0o600 });
  fs.renameSync(tmp, STATE);
}
for (const t of S.tasks) if (t.status === 'working') { t.status = t.sha && !t.partial ? 'review' : 'todo'; note(t, 'Praca przerwana przez restart strony.'); }
for (const t of S.tasks) t.reviewing = t.checking = false;
for (const r of S.rooms) { r.talk = null; r.members = r.members.filter(n => A(n)); }

// Wiadomości bez pola room są z pokoju 1 (starsza wersja).
const inRoom = id => S.msgs.filter(m => (m.room || 1) === id);
function say(who, text, kind = 'user', room = 1) {
  S.msgs.push({ id: S.nextMsg++, who, kind, room, text: String(text).slice(0, 20000), at: Date.now() });
  const l = inRoom(room); if (l.length > 500) { const cut = l[l.length - 500].id; S.msgs = S.msgs.filter(m => (m.room || 1) !== room || m.id >= cut); }
}
function note(t, text, who = 'Strona') { t.notes.push({ who, text: String(text).slice(0, 20000), at: Date.now() }); }
const today = () => new Date().toISOString().slice(0, 10);
const used = n => (S.usage.day === today() ? S.usage[n] || 0 : 0);
function useRun(n) { if (S.usage.day !== today()) S.usage = { day: today() }; S.usage[n] = (S.usage[n] || 0) + 1; }

const online = a => Date.now() - a.seen < 45e3;
const limited = a => !!a.limit && Date.now() - a.limitAt < 5 * 3600e3;
const ready = a => online(a) && a.login && !limited(a) && used(a.n) + a.queue.length < DAY_LIMIT;
const streams = new Set();
let timer = null, full = false;
function view(all = true) {
  return {
    ...(all ? { snap: true, msgs: S.rooms.flatMap(r => inRoom(r.id).slice(-150)), rooms: S.rooms, tasks: S.tasks.map(light), maxRuns: MAX_RUNS, auto: S.auto } : {}),
    studio: Object.fromEntries(users.map(u => [u.n, { on: studioOn(u.n), full: studioOn(u.n) && mosty[u.n].tools.some(t => !mosty[u.n].patrz.includes(t.name)), paired: !!S.most[u.n] }])),
    agents: agents.map(a => ({
      n: a.n, name: a.name, kind: a.kind, owner: a.owner, ownerName: users[a.owner - 1].login, online: online(a), login: a.login, limit: limited(a) ? a.limit : '',
      job: a.job && { kind: a.job.kind, task: a.job.task, room: a.job.room, since: a.job.started }, queued: a.queue.length, live: a.live.slice(-3000), used: used(a.n), dayLimit: DAY_LIMIT, quota: a.quota,
    })),
  };
}
// Na listę idzie skrót zadania. Opis, uwagi i kod strona pobiera po otwarciu zadania.
const light = t => ({ id: t.id, title: t.title, agent: t.agent, status: t.status, runs: t.runs, sha: t.sha, verdict: t.verdict, reviewing: !!t.reviewing, checking: !!t.checking, partial: !!t.partial, check: t.check ? t.check.ok : undefined, queued: t.status === 'working' && !agents.some(a => a.job?.task === t.id), rev: t.notes.length + ':' + t.desc.length });
const sent = { tasks: new Map(), msg: 0, rooms: '', auto: '' };
function patch() { // tylko to, co się zmieniło od ostatniego razu
  const o = view(false), now = new Map(S.tasks.map(t => [t.id, JSON.stringify(light(t))]));
  const up = [...now].filter(([id, j]) => sent.tasks.get(id) !== j).map(([, j]) => JSON.parse(j)), del = [...sent.tasks.keys()].filter(id => !now.has(id));
  if (up.length) o.taskUp = up; if (del.length) o.taskDel = del; sent.tasks = now;
  const m = S.msgs.filter(x => x.id > sent.msg); if (m.length) { o.msgNew = m; sent.msg = m[m.length - 1].id; }
  for (const k of ['rooms', 'auto']) { const j = JSON.stringify(S[k]); if (j !== sent[k]) { o[k] = S[k]; sent[k] = j; } }
  return o;
}
function changed(persist = true) {
  if (persist) { save(); full = true; } // bez zmian w danych wysyłamy tylko stan agentów
  if (!timer) timer = setTimeout(() => { timer = null; const d = `data: ${JSON.stringify(full ? patch() : view(false))}\n\n`; full = false; for (const r of streams) r.write(d); }, 150);
}
setInterval(() => changed(false), 15e3).unref();

// ---------- zlecenia dla agentów ----------
class Oops extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
function enqueue(n, job) {
  const a = A(n);
  if (!online(a) || !a.login) throw new Oops(`${a.name} nie działa albo nie jest zalogowany.`, 409);
  if (used(n) + a.queue.length >= DAY_LIMIT) throw new Oops(`${a.name}: dzienny limit ${DAY_LIMIT} uruchomień wykorzystany.`);
  if (a.queue.length >= 10) throw new Oops(`${a.name} ma już 10 rzeczy w kolejce.`);
  a.queue.push({ id: nowId(), at: Date.now(), ...job });
  wake(a);
}
function wake(a) { if (a.waiter) { const w = a.waiter; a.waiter = null; w(); } }
const task = id => S.tasks.find(t => t.id === +id) || (() => { throw new Oops('Nie ma takiego zadania.', 404); })();
const room = id => S.rooms.find(r => r.id === +id) || (() => { throw new Oops('Nie ma takiego pokoju.', 404); })();
const history = id => inRoom(id).slice(-40).map(m => `${m.who}: ${m.text.slice(0, 3000)}`).join('\n\n');
const taskList = () => S.tasks.slice(-30).map(t => `#${t.id} [${t.status}] ${t.title} (${agentOf(t).name})`).join('\n') || '(brak)';

function payload(a, j) {
  const base = { id: j.id, kind: j.kind, ms: JOB_MS, studio: studioOn(a.owner) };
  if (j.kind === 'chat') return { ...base, prompt:
`Oto pokój „${room(j.room).name}” na czacie zespołu robiącego grę na Roblox. Jesteś ${a.name}.
${j.talk ? talkRules(room(j.room)) : `Odpowiedz krótko na ostatnią wiadomość od "${j.by}".`}

Agenci: ${agents.map(x => `${x.n} = ${x.name}${ready(x) ? '' : ' (niedostępny)'}`).join(', ')}
Zadania:
${taskList()}

Czat:
${history(j.room)}

Możesz czytać pliki gry, ale nie możesz ich teraz zmieniać. ${j.talk ? 'Dopiero gdy wszyscy się zgodzą, co zbudować, jeden z was dzieli' : 'Jeśli trzeba coś zbudować, podziel'} to na 1-6 małych, niezależnych zadań, które nie ruszają tych samych plików, i dopisuje na końcu każde w osobnej linii dokładnie tak:
ZADANIE[numer agenta]: tytuł | dokładny opis, z nazwami plików
Ludzie sami je uruchomią. Nie powtarzaj zadań, które już są na liście.` };
  const t = task(j.task);
  const notes = t.notes.filter(n => n.who !== 'Strona').slice(-8).map(n => `${n.who}: ${n.text}`).join('\n\n');
  if (j.kind === 'task') return { ...base, branch: t.branch, title: `Zadanie #${t.id}: ${t.title}`, prompt:
`Wykonaj zadanie #${t.id}: ${t.title}

${t.desc}

${t.partial ? 'W plikach jest już niedokończona praca z poprzedniej próby. Sprawdź ją i dokończ, nie zaczynaj od nowa.\n\n' : ''}${notes ? `Uwagi i poprzednie rundy (najnowsze na dole):\n${notes}\n\n` : ''}Inne zadania zespołu (nie rób ich i nie ruszaj ich plików):
${taskList()}

Na koniec napisz krótko po polsku, co zrobiłeś i jak to sprawdzić w Roblox Studio.` };
  return { ...base, branch: t.branch, prompt:
`Sprawdź kod kolegi z zespołu. Zadanie #${t.id}: ${t.title}

${t.desc}

Zmiany (diff względem main):
${diff(t).slice(0, 120000)}

Pliki w bieżącym folderze są już po zmianach. Szukaj prawdziwych błędów: niedziałający kod, luki w RemoteEventach (serwer nie może ufać klientowi), brak zapisu danych, zgubione przypadki. Niczego nie zmieniaj. Odpowiedz krótko po polsku. Pierwsza linia to dokładnie "OCENA: OK" albo "OCENA: DO POPRAWY", potem lista problemów z plikiem i linią.` };
}

// ---------- rozmowa AI z AI ----------
// Właściciel sam dodaje swojego agenta do pokoju i to jest jego zgoda na odpowiadanie.
function talkRules(r) {
  return `Rozmawiasz tu z innymi AI (${agents.filter(x => r.members.includes(x.n)).map(x => x.name).join(', ')}) i z ludźmi. Napisz swoją następną wypowiedź, tylko od siebie, najwyżej 120 słów. Odnieś się do tego, co napisali inni: dodaj coś nowego, zapytaj albo pokaż błąd. Nie przytakuj z grzeczności i nie powtarzaj. Wiadomości ludzi są najważniejsze. Zostało wypowiedzi: ${r.talk ? r.talk.left : 1}. Gdy temat jest wyczerpany, podsumuj ustalenia i w ostatniej linii napisz samo słowo KONIEC.`;
}
function endTalk(r, why) { if (!r.talk) return; r.talk = null; for (const a of agents) a.queue = a.queue.filter(j => !(j.talk && j.room === r.id)); say('Strona', why, 'info', r.id); }
function nextTurn(r) {
  const t = r.talk; if (!t) return;
  if (t.left <= 0) return endTalk(r, 'Koniec rozmowy AI, wykorzystano wszystkie wypowiedzi.');
  const l = agents.filter(a => r.members.includes(a.n) && ready(a));
  if (l.length < 2) return endTalk(r, 'Rozmowa AI zatrzymana: potrzeba co najmniej dwóch dostępnych agentów.');
  const a = l.find(x => x.n > t.last) || l[0];
  t.last = a.n;
  try { enqueue(a.n, { kind: 'chat', talk: t.id, room: r.id }); } catch (e) { endTalk(r, `Rozmowa AI zatrzymana: ${e.message}`); }
}
function talkDone(a, j, r, text) {
  const x = S.rooms.find(y => y.id === j.room), t = x && x.talk;
  if (!t || t.id !== j.talk) return;
  if (r.stopped) return endTalk(x, 'Rozmowa AI zatrzymana.');
  if (!r.ok) { if (++t.fails >= 3) return endTalk(x, 'Rozmowa AI zatrzymana po kilku błędach.'); return nextTurn(x); }
  t.left--; if (!t.spoke.includes(a.n)) t.spoke.push(a.n);
  if (/^\W*KONIEC\W*$/m.test(text) && t.spoke.length >= 2) return endTalk(x, 'AI zakończyły rozmowę.');
  nextTurn(x);
}

// ---------- zlecenia i autopilot ----------
function startTask(t) { enqueue(t.agent, { kind: 'task', task: t.id }); t.runs++; t.status = 'working'; }
function startReview(t, n) { enqueue(n, { kind: 'review', task: t.id }); t.reviewing = true; }
// Kod najlepiej sprawdza AI innej firmy, potem AI drugiego gracza.
function reviewer(t, list) {
  const w = agentOf(t); const score = a => (a.kind !== w.kind ? 2 : 0) + (a.owner !== w.owner ? 1 : 0);
  return list.filter(a => a.n !== w.n && ready(a)).sort((x, y) => score(y) - score(x) || x.queue.length - y.queue.length)[0];
}
function autopilot(t, step) {
  try {
    if (step === 'broken') {
      if (S.auto[agentOf(t).owner] && t.runs < MAX_RUNS) return startTask(t);
      return say('Strona', `Zadanie #${t.id} „${t.title}” ma błędy w kodzie. Kliknijcie „Popraw”.`, 'error');
    }
    if (step === 'written') { const r = reviewer(t, agents.filter(a => S.auto[a.owner])); if (r) startReview(t, r.n); }
    if (step === 'bad' && S.auto[agentOf(t).owner]) {
      if (t.runs < MAX_RUNS) startTask(t);
      else say('Strona', `Zadanie #${t.id} „${t.title}” ma dalej uwagi po 3 rundach poprawek. Zdecydujcie sami.`, 'error');
    }
    if (step === 'good') say('Strona', `Zadanie #${t.id} „${t.title}” przeszło sprawdzanie. Można zatwierdzić.`, 'info');
  } catch (e) { note(t, e.message); }
}
// Limit konta: zadanie bierze drugi agent TEGO SAMEGO właściciela.
function takeOver(t, a) {
  const b = agents.find(x => x.owner === a.owner && x.n !== a.n && ready(x)); if (!b) return false;
  t.agent = b.n; note(t, `${a.name} ma limit konta. Przejmuje ${b.name}.`);
  try { startTask(t); } catch (e) { note(t, e.message); return false; }
  return true;
}

function finish(a, r) {
  const j = a.job; if (!j) return;
  const halted = j.stop || r.stopped; // po STOP nic samo nie rusza dalej
  a.job = null; a.live = '';
  const text = String(r.text || '').trim();
  if (r.limit) { a.limit = text.slice(0, 300) || 'wyczerpany'; a.limitAt = Date.now(); } else if (r.ok) a.limit = '';
  if (r.login === false) a.login = false;
  const why = r.stopped ? 'Zatrzymane.' : text || 'Nieznany błąd.';
  if (j.kind === 'chat') {
    if (!r.ok) { if (!r.stopped || !j.talk) say(a.name, `Nie udało się: ${why}`, 'error', j.room); }
    else {
      const made = [];
      const clean = text.replace(/^[ \t*-]*ZADANIE\[(\d)\]:[ \t]*([^\n|]+)(?:\|[ \t]*([^\n]*))?$/gm, (_, n, title, desc) => {
        if (made.length < 6) made.push(newTask(title, desc || title, pickAgent(n, a.n), a.name));
        return '';
      }).replace(j.talk ? /^\W*KONIEC\W*$/m : /$^/, '').trim();
      say(a.name, clean + (made.length ? `${clean ? '\n\n' : ''}Dodałem zadania: ${made.map(t => `#${t.id}`).join(', ')}. Uruchomcie je na tablicy.` : '') || '(bez treści)', 'agent', j.room);
    }
    if (j.talk) talkDone(a, j, halted ? { stopped: true } : r, text);
  } else {
    const t = S.tasks.find(x => x.id === j.task);
    if (j.kind === 'task') {
      let sha = null; try { sha = git('rev-parse', '--verify', `refs/heads/${t.branch}`); } catch {}
      const ready_ = r.ok || (sha && sha === t.sha && !t.partial); // stara, skończona wersja dalej jest do sprawdzenia
      if (sha !== t.sha) { t.verdict = ''; t.check = null; }
      t.partial = !!sha && !ready_; t.sha = sha;
      t.status = sha && ready_ ? 'review' : 'todo';
      if (r.limit || r.login === false) t.runs = Math.max(0, t.runs - 1); // to nie była prawdziwa próba
      note(t, r.ok ? text || 'Gotowe.' : why, a.name);
      if (r.partial) note(t, 'Zapisałem niedokończoną pracę. Następna próba zacznie od niej.');
      if (r.ok && !sha) note(t, 'Agent nie zmienił żadnego pliku.');
      say('Strona', r.ok && sha ? `${a.name}: gotowe zadanie #${t.id} „${t.title}”. Czeka na sprawdzenie.` : `Zadanie #${t.id} „${t.title}”: ${r.ok ? 'brak zmian w plikach.' : why}`, r.ok ? 'info' : 'error');
      if (r.ok && sha) checkThen(t, halted);
      else if (r.limit && !halted) takeOver(t, a);
    } else {
      t.reviewing = false; note(t, r.ok ? text : `Sprawdzanie nieudane: ${why}`, a.name);
      const v = r.ok && /OCENA:\s*\**\s*(OK|DO POPRAWY)/i.exec(text);
      if (v) { t.verdict = /OK/i.test(v[1]) ? 'ok' : 'bad'; if (!halted) autopilot(t, t.verdict === 'ok' ? 'good' : 'bad'); }
      else if (r.limit && !halted) autopilot(t, 'written');
    }
  }
  changed();
}
setInterval(() => { // agent zniknął, zanim zaczął: nie zostawiaj zadania „w trakcie”
  for (const a of agents) if (!online(a) || !a.login) {
    const old = a.queue.filter(j => !j.talk && Date.now() - j.at > 120e3); if (!old.length) continue;
    a.queue = a.queue.filter(j => !old.includes(j));
    for (const j of old) { unqueue(j); if (j.task) note(task(j.task), `${a.name} nie działa albo nie jest zalogowany, więc nie zaczął.`); else say('Strona', `${a.name} nie działa albo nie jest zalogowany.`, 'error', j.room); }
    changed();
  }
  for (const [k, v] of sessions) if (v.exp < Date.now()) sessions.delete(k);
}, 15e3).unref();
setInterval(() => { // agent zniknął albo wisi
  for (const r of S.rooms) if (r.talk) { // rozmówca zniknął, zanim zaczął
    const a = A(r.talk.last), k = a ? a.queue.length : 0;
    if (a && !online(a)) { a.queue = a.queue.filter(j => j.talk !== r.talk.id); if (a.queue.length < k) { nextTurn(r); changed(); } }
  }
  for (const a of agents) if (a.job && (Date.now() - a.seen > 90e3 || Date.now() - a.job.started > JOB_MS + 120e3)) finish(a, { ok: false, text: 'Agent przestał odpowiadać.' });
}, 10e3).unref();

function newTask(title, desc, agent, by) {
  const id = S.nextTask++;
  const t = { id, title: String(title).trim().slice(0, 150), desc: String(desc || '').trim().slice(0, 8000), agent, by, status: 'todo', runs: 0, branch: `zadanie-${id}`, sha: null, verdict: '', notes: [], at: Date.now() };
  S.tasks.push(t); return t;
}
function diff(t) {
  if (t.status === 'done') return git('show', '--first-parent', '-m', '--format=', t.merged);
  if (!t.sha) return '';
  return git('diff', '--no-color', '--no-ext-diff', `main...${t.sha}`);
}
// ---------- sprawdzanie kodu: Selene (składnia, literówki) i rojo build ----------
const mergedTree = (main, sha) => { try { return git('merge-tree', '--write-tree', main, sha).split('\n')[0]; } catch { return null; } };
const SELENE = process.env.SELENE || 'selene', ROJO = process.env.ROJO || 'rojo';
async function check(t) {
  const tree = mergedTree('refs/heads/main', t.sha) || git('rev-parse', `${t.sha}^{tree}`);
  const w = fs.mkdtempSync(path.join(DATA, 'spr-')), src = path.join(w, 'gra'), bad = [], miss = [];
  try {
    if (/^(120000|160000) /m.test(git('ls-tree', '-r', tree))) return { ok: false, tree, text: 'W kodzie gry jest dowiązanie do innego miejsca. Usuń je.' };
    fs.mkdirSync(src); git('archive', '--format=tar', '-o', path.join(w, 'x.tar'), tree); await run('tar', ['-xf', path.join(w, 'x.tar'), '-C', src]);
    const o = { cwd: src, env: { PATH: process.env.PATH, HOME: w }, timeout: 60e3, maxBuffer: 8e6 };
    const tool = async (bin, args) => { try { const r = await run(bin, args, o); return { code: 0, out: r.stdout + r.stderr }; } catch (e) { return { code: typeof e.code === 'number' ? e.code : -1, out: `${e.stdout || ''}${e.stderr || ''}` || e.message }; } };
    const s = await tool(SELENE, ['--config', path.join(__dirname, 'selene', 'selene.toml'), '--display-style', 'quiet', '--color', 'Never', '--no-exclude', '.']);
    if (s.code < 0 || !/^\d+ parse errors/m.test(s.out) || /^ERROR/m.test(s.out)) miss.push('Selene'); // przy złej konfiguracji też zwraca kod 0
    else bad.push(...s.out.split('\n').filter(l => /: error\[/.test(l)).map(l => l.replace(/^\.\//, '')));
    const r = await tool(ROJO, ['build', 'default.project.json', '-o', path.join(w, 'gra.rbxl')]);
    if (r.code < 0) miss.push('Rojo'); else if (r.code) bad.push('rojo build: ' + r.out.replaceAll(src + '/', '').trim().slice(0, 1500));
  } finally { fs.rmSync(w, { recursive: true, force: true }); }
  if (miss.length) console.error('Brak narzędzia do sprawdzania kodu:', miss.join(', '));
  if (bad.length) return { ok: false, tree, text: `Błędy w kodzie:\n${bad.slice(0, 25).map(l => '- ' + l).join('\n')}${bad.length > 25 ? `\n- i ${bad.length - 25} kolejnych` : ''}` };
  return miss.length ? { ok: null, tree, text: `Nie sprawdzono automatycznie, brakuje: ${miss.join(', ')}.` } : { ok: true, tree, text: 'Składnia i projekt Rojo są w porządku.' };
}
async function checked(t) {
  const sha0 = t.sha; t.checking = true; changed();
  let c; try { c = await check(t); } catch (e) { console.error(e); c = { ok: null, text: 'Nie udało się sprawdzić kodu automatycznie.' }; }
  t.checking = false; if (t.sha !== sha0) return null;
  if (c.ok !== true && t.check?.text !== c.text) note(t, c.text, 'Sprawdzanie kodu');
  t.check = c; changed(); return c;
}
let stops = 0; // rośnie przy każdym STOP
function checkThen(t, halted) {
  const n = stops;
  checked(t).then(c => { if (c && !halted && n === stops && !t.halt) { autopilot(t, c.ok === false ? 'broken' : 'written'); changed(); } t.halt = false; });
}
function merge(t, by) {
  const main = git('rev-parse', 'refs/heads/main');
  let tree;
  try { tree = mergedTree(main, t.sha); if (!tree) throw 0; if (t.check?.tree && t.check.tree !== tree) throw new Oops('Gra zmieniła się w trakcie sprawdzania. Kliknij jeszcze raz.', 409); }
  catch (e) {
    if (e instanceof Oops) throw e; throw new Oops('Te zmiany kłócą się z tym, co już jest w grze. Kliknij „Popraw”, a agent je połączy.', 409); }
  const c = git('commit-tree', tree, '-p', main, '-p', t.sha, '-m', `Zadanie #${t.id}: ${t.title}\n\nZatwierdził: ${by}`);
  git('update-ref', 'refs/heads/main', c, main);
  t.merged = c;
}

// ---------- Roblox Studio ----------
// Most działa na komputerze gracza i sam się tu zgłasza. Studio gracza widzą tylko jego agenci.
const mosty = Object.fromEntries(users.map(u => [u.n, { seen: 0, busy: 0, tools: [], patrz: [], queue: [], wait: new Map(), waiter: null }]));
const kody = new Map();
const studioOn = n => !!S.most[n] && (Date.now() - mosty[n].seen < 45e3 || Date.now() < mosty[n].busy) && mosty[n].tools.length > 0;
async function studioCall(a, b, res) {
  const m = mosty[a.owner], ro = a.job.kind !== 'task'; // na czacie i przy sprawdzaniu tylko oglądanie
  if (!studioOn(a.owner)) throw new Oops('Studio nie jest teraz połączone.', 409);
  const tools = m.tools.filter(t => !ro || m.patrz.includes(t.name));
  if (b.method === 'tools/list') return { tools };
  if (b.method !== 'tools/call' || !tools.some(t => t.name === b.params?.name)) throw new Oops('To narzędzie Studio nie jest dozwolone.', 403);
  if (m.queue.length > 20) throw new Oops('Studio jest zajęte.', 429);
  const id = nowId(), job = a.job;
  return new Promise((ok, no) => {
    const end = f => v => { clearTimeout(t); m.wait.delete(id); m.queue = m.queue.filter(x => x.id !== id); f(v); };
    const t = setTimeout(() => m.wait.get(id)?.no(new Oops('Studio nie odpowiedziało na czas.', 504)), 160e3);
    m.wait.set(id, { ok: end(ok), no: end(no) });
    res.once('close', () => m.wait.get(id)?.no(new Oops('Przerwane.')));
    m.queue.push({ id, name: b.params.name, arguments: b.params.arguments || {}, tylkoPatrz: ro, kto: a.name + (job.task ? `, zadanie #${job.task}` : '') });
    if (m.waiter) m.waiter();
  });
}
async function mostApi(req, res, url) {
  const ip = req.socket.remoteAddress; guard(ip);
  const b = await body(req, 25e6);
  if (url.pathname === '/most/parowanie') {
    const kod = String(b.kod || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), k = kody.get(kod);
    if (!k || k.exp < Date.now()) { failed(ip); throw new Oops('Zły albo stary kod. Kliknij „Połącz Studio” jeszcze raz.', 403); }
    kody.delete(kod); const token = crypto.randomBytes(32).toString('base64url');
    S.most[k.n] = sha(token).toString('hex'); mosty[k.n].seen = 0; changed(); return json(res, 200, { token });
  }
  const u = users.find(x => S.most[x.n] && same(S.most[x.n], sha(b.token || '').toString('hex')));
  if (!u) { failed(ip); throw new Oops('To połączenie wygasło.', 401); }
  const m = mosty[u.n]; const was = studioOn(u.n); m.seen = Date.now();
  m.busy = 0;
  if (url.pathname === '/most/wynik') { m.wait.get(b.id)?.ok(b.result); return json(res, 200, {}); }
  if (url.pathname !== '/most/next') throw new Oops('Nie ma.', 404);
  m.tools = Array.isArray(b.tools) ? b.tools.slice(0, 60) : []; m.patrz = Array.isArray(b.patrz) ? b.patrz : [];
  if (was !== studioOn(u.n)) changed(false);
  if (!m.queue.length) await new Promise(ok => { const t = setTimeout(ok, 20e3); const go = () => { clearTimeout(t); if (m.waiter === go) m.waiter = null; ok(); }; m.waiter = go; res.once('close', go); });
  if (req.socket.destroyed) return;
  m.seen = Date.now(); const q = m.queue.shift(); if (q) m.busy = Date.now() + 170e3; // długie polecenie w Studio
  return json(res, 200, q || {});
}

// Cofa zatwierdzone zadanie nowym commitem, historia zostaje.
function revert(t, by) {
  const main = git('rev-parse', 'refs/heads/main'), w = fs.mkdtempSync(path.join(DATA, 'cofnij-'));
  const g = (...a) => execFileSync('git', ['-C', w, ...a], { env: GENV, encoding: 'utf8', stdio: 'pipe' }).trim();
  try {
    git('worktree', 'add', '-q', '--detach', '--force', w, main);
    try { g('revert', '--no-commit', '-m', '1', t.merged); g('commit', '-q', '--allow-empty', '-m', `Cofnięcie zadania #${t.id}: ${t.title}\n\nCofnął: ${by}`); }
    catch { throw new Oops('Nie da się cofnąć automatycznie, bo późniejsze zadania zmieniły te same miejsca. Dodaj nowe zadanie z opisem, co usunąć.', 409); }
    git('update-ref', 'refs/heads/main', g('rev-parse', 'HEAD'), main);
  } finally { fs.rmSync(w, { recursive: true, force: true }); try { git('worktree', 'prune'); } catch {} }
}

// ---------- logowanie ----------
const sessions = new Map(Object.entries(S.sessions || {}).filter(([, v]) => v.exp > Date.now() && users[v.n - 1]?.login === v.login && v.p === passMark(v.n)));
const keepSessions = () => { S.sessions = Object.fromEntries([...sessions].filter(([, v]) => v.exp > Date.now()).slice(-40)); };
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const fails = new Map();
function guard(ip) { const f = fails.get(ip); if (f && f.n >= 8 && Date.now() < f.until) throw new Oops('Za dużo prób. Poczekaj 5 minut.', 429); }
function failed(ip) { const f = fails.get(ip); const n = f && Date.now() < f.until ? f.n + 1 : 1; fails.set(ip, { n, until: Date.now() + 300e3 }); if (fails.size > 5000) fails.clear(); }
function checkUser(login, pass, ip) {
  guard(ip);
  let ok = null;
  for (const u of users) { const l = same(login, u.login), p = same(pass, u.pass); if (l && p) ok = u; }
  if (!ok) failed(ip); else fails.delete(ip);
  return ok;
}
function sessionOf(req) {
  const m = /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '');
  const id = m && sha(m[1]).toString('hex'), s = m && sessions.get(id);
  if (!s || s.exp < Date.now()) return null;
  return { ...s, sid: id };
}
function basic(req) {
  const m = /^Basic (.+)$/.exec(req.headers.authorization || ''); if (!m) return null;
  const s = Buffer.from(m[1], 'base64').toString(); const i = s.indexOf(':');
  return i < 0 ? null : [s.slice(0, i), s.slice(i + 1)];
}

// ---------- HTTP ----------
function body(req, max = 1e6) {
  return new Promise((ok, no) => {
    let n = 0; const c = [];
    req.on('data', d => { n += d.length; if (n > max) { no(new Oops('Za duże.', 413)); req.destroy(); } else c.push(d); });
    req.on('end', () => { try { ok(c.length ? JSON.parse(Buffer.concat(c)) : {}); } catch { no(new Oops('Zły JSON.')); } });
    req.on('error', no);
  });
}
const json = (res, code, o, h = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h }); res.end(JSON.stringify(o)); };
const HTML = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const MOST = fs.readFileSync(path.join(__dirname, 'public', 'most.js'));

function gitHttp(req, res, url) {
  const ip = req.socket.remoteAddress;
  const deny = () => { res.writeHead(401, { 'www-authenticate': 'Basic realm="Repo gry"' }); res.end('Zaloguj sie'); };
  const b = basic(req); if (!b) return deny();
  let who, branch = '';
  const ag = /^agent([1-6])$/.exec(b[0]);
  guard(ip);
  if (ag && A(ag[1]) && same(b[1], A(ag[1]).token)) {
    who = b[0]; const j = A(ag[1]).job; if (j && j.kind === 'task') branch = task(j.task).branch;
  } else { const u = checkUser(b[0], b[1], ip); if (!u) return deny(); who = 'gracz' + u.n; }
  const p = spawn('git', ['http-backend'], { env: {
    PATH: process.env.PATH, GIT_PROJECT_ROOT: DATA, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: url.pathname.slice(4), QUERY_STRING: url.search.slice(1),
    REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] || '', REMOTE_USER: who, REMOTE_ADDR: ip, DOZWOLONA_GALAZ: branch,
    ...(req.headers['content-length'] ? { CONTENT_LENGTH: req.headers['content-length'] } : {}),
    ...(req.headers['content-encoding'] ? { HTTP_CONTENT_ENCODING: req.headers['content-encoding'] } : {}),
    ...(req.headers['git-protocol'] ? { GIT_PROTOCOL: req.headers['git-protocol'] } : {}),
  } });
  req.pipe(p.stdin); p.stdin.on('error', () => {});
  p.stderr.on('data', d => console.error('git:', d.toString().trim()));
  let head = Buffer.alloc(0), sent = false;
  p.stdout.on('data', d => {
    if (sent) return void res.write(d);
    head = Buffer.concat([head, d]); const i = head.indexOf('\r\n\r\n'); if (i < 0) return;
    const h = {}; let code = 200;
    for (const l of head.subarray(0, i).toString().split('\r\n')) { const k = l.indexOf(':'); const n = l.slice(0, k).toLowerCase(), v = l.slice(k + 1).trim(); if (n === 'status') code = parseInt(v); else h[n] = v; }
    res.writeHead(code, h); sent = true; res.write(head.subarray(i + 4));
  });
  res.once('close', () => p.kill());
  p.on('close', () => { if (!sent) res.writeHead(500); res.end(); });
  p.on('error', () => { if (!sent) res.writeHead(500); res.end(); });
}

async function agentApi(req, res, url) {
  const ip = req.socket.remoteAddress; guard(ip);
  const tok = (req.headers.authorization || '').replace(/^Bearer /, '');
  const a = agents.find(x => same(tok, x.token)); if (!a) { failed(ip); throw new Oops('Zły token agenta.', 401); }
  const b = await body(req, 5e6); a.seen = Date.now();
  if (url.pathname === '/agent/next') {
    if (a.job) finish(a, { ok: false, text: 'Agent zrestartował się w trakcie pracy.' });
    if (a.login !== !!b.login) { a.login = !!b.login; changed(false); }
    const q = cleanQuota(b.quota); if (JSON.stringify(q) !== JSON.stringify(a.quota)) { a.quota = q; changed(false); }
    if (!a.queue.length || !a.login) {
      await new Promise(ok => { const t = setTimeout(ok, 20e3); a.waiter = () => { clearTimeout(t); ok(); }; res.once('close', () => { clearTimeout(t); ok(); }); });
    }
    if (req.socket.destroyed) return;
    a.seen = Date.now();
    if (!a.login) return json(res, 200, {});
    const j = a.queue.shift(); if (!j) return json(res, 200, {});
    a.job = { ...j, started: Date.now(), stop: false }; useRun(a.n);
    let p; try { p = payload(a, a.job); } catch (e) { finish(a, { ok: false, text: e.message }); return json(res, 200, {}); }
    changed(); return json(res, 200, p);
  }
  if (!a.job || a.job.id !== b.id) return json(res, 200, { stop: true });
  if (url.pathname === '/agent/live') { if (typeof b.live === 'string' && b.live !== a.live) { a.live = b.live.slice(-6000); changed(false); } return json(res, 200, { stop: a.job.stop }); }
  if (url.pathname === '/agent/studio') return json(res, 200, await studioCall(a, b, res));
  if (url.pathname === '/agent/done') { finish(a, b); return json(res, 200, {}); }
  throw new Oops('Nie ma.', 404);
}

function cleanQuota(q) { // dane z programu AI, bierzemy tylko znane pola
  if (!q || !Array.isArray(q.rows)) return null;
  return { at: +q.at || 0, rows: q.rows.slice(0, 6).map(r => ({ name: String(r.name || '').slice(0, 80), left: Number.isFinite(r.left) ? r.left : null, reset: Number.isFinite(r.reset) ? r.reset : null, text: String(r.text || '').slice(0, 80) })) };
}
function stopJob(a) { if (a.job) a.job.stop = true; }
async function api(req, res, url) {
  const p = url.pathname;
  if (req.method === 'POST' && !/^application\/json/.test(req.headers['content-type'] || '')) throw new Oops('Zły typ danych.', 415);
  if (p === '/api/login' && req.method === 'POST') {
    const b = await body(req); const u = checkUser(b.login || '', b.haslo || '', req.socket.remoteAddress);
    if (!u) throw new Oops('Zły login albo hasło.', 401);
    const sid = crypto.randomBytes(32).toString('base64url'); sessions.set(sha(sid).toString('hex'), { n: u.n, login: u.login, p: passMark(u.n), exp: Date.now() + 14 * 864e5 }); keepSessions(); save();
    return json(res, 200, { n: u.n, login: u.login }, { 'set-cookie': `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${14 * 86400}` });
  }
  const me = sessionOf(req); if (!me) throw new Oops('Zaloguj się.', 401);
  if (p === '/api/me') return json(res, 200, { n: me.n, login: me.login });
  if (p === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    res.write(`data: ${JSON.stringify(view())}\n\n`); streams.add(res); req.on('close', () => streams.delete(res)); return;
  }
  if (p === '/api/gra.zip' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="gra.zip"', 'cache-control': 'no-store' });
    const z = spawn('git', ['-C', REPO, 'archive', '--format=zip', '--prefix=gra/', 'main']); z.stdout.pipe(res); z.on('error', () => res.destroy()); return;
  }
  let m = /^\/api\/tasks\/(\d+)\/diff$/.exec(p);
  const one = /^\/api\/tasks\/(\d+)$/.exec(p);
  if (one && req.method === 'GET') return json(res, 200, task(one[1]));
  if (m && req.method === 'GET') { const t = task(m[1]); const d = diff(t); return json(res, 200, { sha: t.sha, diff: d.slice(0, 400000), cut: d.length > 400000 }); }
  if (req.method !== 'POST') throw new Oops('Nie ma.', 404);
  const b = await body(req);
  if (p === '/api/logout') { sessions.delete(me.sid); keepSessions(); save(); return json(res, 200, {}, { 'set-cookie': 'sid=; Path=/; Max-Age=0' }); }
  if (p === '/api/chat') {
    const r = room(b.room || 1), text = String(b.text || '').trim(); if (!text) throw new Oops('Pusta wiadomość.');
    const a = b.agent ? A(b.agent) : null;
    if (b.agent && (!a || a.owner !== me.n)) throw new Oops('Możesz pytać tylko swojego agenta.', 403);
    say(me.login, text, 'user', r.id);
    try { if (a && !r.talk) enqueue(a.n, { kind: 'chat', by: me.login, room: r.id }); } finally { changed(); }
    return json(res, 200, {});
  }
  if (p === '/api/rooms') {
    const name = String(b.name || '').trim().replace(/^#/, '').slice(0, 40); if (!name) throw new Oops('Wpisz nazwę pokoju.');
    if (S.rooms.length >= 20) throw new Oops('Może być najwyżej 20 pokoi.');
    if (S.rooms.some(r => r.name.toLowerCase() === name.toLowerCase())) throw new Oops('Taki pokój już jest.');
    const r = { id: Math.max(...S.rooms.map(x => x.id)) + 1, name, members: [], talk: null }; S.rooms.push(r);
    say('Strona', `${me.login} utworzył pokój.`, 'info', r.id); changed(); return json(res, 200, { id: r.id });
  }
  const rm = /^\/api\/rooms\/(\d+)\/(join|talk|silence|delete)$/.exec(p);
  if (rm) {
    const r = room(rm[1]);
    if (rm[2] === 'delete') {
      if (r.id === 1) throw new Oops('Głównego pokoju nie da się usunąć.');
      if (r.talk || agents.some(a => a.job?.room === r.id || a.queue.some(j => j.room === r.id))) throw new Oops('Najpierw zatrzymaj AI w tym pokoju.', 409);
      S.rooms = S.rooms.filter(x => x !== r); S.msgs = S.msgs.filter(x => (x.room || 1) !== r.id); say('Strona', `${me.login} usunął pokój „${r.name}”.`, 'info');
    }
    if (rm[2] === 'join') {
      const a = A(b.agent); if (!a || a.owner !== me.n) throw new Oops('Możesz dodać tylko swojego agenta.', 403);
      const was = r.members.includes(a.n);
      if (b.on && !was) { r.members.push(a.n); say('Strona', `${me.login} dodał do pokoju: ${a.name}.`, 'info', r.id); }
      if (!b.on && was) {
        r.members = r.members.filter(n => n !== a.n); say('Strona', `${me.login} zabrał z pokoju: ${a.name}.`, 'info', r.id);
        const k = a.queue.length; a.queue = a.queue.filter(j => !(j.talk && j.room === r.id));
        if (a.job && a.job.talk && a.job.room === r.id) stopJob(a); else if (a.queue.length < k) nextTurn(r);
      }
    }
    if (rm[2] === 'talk') {
      if (r.talk) throw new Oops('AI już tu rozmawiają.', 409);
      if (r.members.filter(n => ready(A(n))).length < 2) throw new Oops('Potrzeba co najmniej dwóch dostępnych agentów w pokoju. Każdy dodaje swojego.');
      if (!inRoom(r.id).some(m => m.kind === 'user')) throw new Oops('Najpierw napisz, o czym mają rozmawiać.');
      const turns = Math.min(20, Math.max(2, parseInt(b.turns) || 6));
      r.talk = { id: nowId(), left: turns, last: 0, spoke: [], fails: 0 };
      say('Strona', `${me.login} zaczął rozmowę AI, najwyżej ${turns} wypowiedzi.`, 'info', r.id); nextTurn(r);
    }
    if (rm[2] === 'silence' && r.talk) { const t = r.talk.id; endTalk(r, `${me.login} zatrzymał rozmowę AI.`); for (const a of agents) if (a.job && a.job.talk === t) stopJob(a); }
    changed(); return json(res, 200, {});
  }
  if (p === '/api/tasks') {
    if (!String(b.title || '').trim()) throw new Oops('Wpisz tytuł zadania.');
    newTask(b.title, b.desc, pickAgent(b.agent, me.n), me.login); changed(); return json(res, 200, {});
  }
  if (p === '/api/auto') { S.auto[me.n] = !!b.on; say('Strona', `${me.login} ${b.on ? 'włączył' : 'wyłączył'} autopilota swoich agentów.`, 'info'); changed(); return json(res, 200, {}); }
  if (p === '/api/studio') {
    if (b.off) { delete S.most[me.n]; mosty[me.n].tools = []; changed(); return json(res, 200, {}); }
    for (const [k, v] of kody) if (v.n === me.n || v.exp < Date.now()) kody.delete(k);
    const kod = Array.from(crypto.randomBytes(8), x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('');
    kody.set(kod, { n: me.n, exp: Date.now() + 600e3 }); return json(res, 200, { kod: kod.slice(0, 4) + '-' + kod.slice(4) });
  }
  if (p === '/api/start-mine') {
    const l = S.tasks.filter(t => t.status === 'todo' && agentOf(t).owner === me.n && t.runs < MAX_RUNS && online(agentOf(t)) && agentOf(t).login); if (!l.length) throw new Oops('Nie ma zadań do uruchomienia albo Twoi agenci nie działają.');
    try { for (const t of l) startTask(t); } finally { changed(); }
    return json(res, 200, {});
  }
  if (p === '/api/stop') { stops++; S.auto = {}; for (const r of S.rooms) endTalk(r, 'Rozmowa AI zatrzymana.'); for (const a of agents) { for (const j of a.queue) unqueue(j); a.queue = []; stopJob(a); } say('Strona', `${me.login} zatrzymał wszystkich agentów i wyłączył autopilota.`, 'info'); changed(); return json(res, 200, {}); }
  m = /^\/api\/tasks\/(\d+)\/(start|stop|review|approve|reject|assign|edit|delete|revert)$/.exec(p); if (!m) throw new Oops('Nie ma.', 404);
  const t = task(m[1]), act = m[2];
  const busy = t.status === 'working' || t.reviewing || t.checking;
  if (act === 'stop') {
    if (t.checking) t.halt = true;
    for (const x of agents) { x.queue = x.queue.filter(j => j.task !== t.id || (unqueue(j), false)); if (x.job && x.job.task === t.id) stopJob(x); }
    changed(); return json(res, 200, {});
  }
  if (busy) throw new Oops('Poczekaj, agent teraz nad tym pracuje.', 409);
  if (act === 'revert') {
    if (t.status !== 'done') throw new Oops('Cofnąć można tylko zatwierdzone zadanie.');
    revert(t, me.login); t.status = 'rejected'; note(t, `Cofnął ${me.login}.`); say('Strona', `${me.login} cofnął zadanie #${t.id} „${t.title}”. Zniknęło z gry (git pull).`, 'info');
    changed(); return json(res, 200, {});
  }
  if (t.status === 'done' || t.status === 'rejected') throw new Oops('To zadanie jest już zamknięte.', 409);
  if (act === 'edit' || act === 'delete') {
    if (t.runs || t.sha) throw new Oops('Agent już nad tym pracował. Dopisz uwagi i kliknij „Popraw” albo odrzuć zadanie.');
    if (act === 'delete') S.tasks = S.tasks.filter(x => x !== t);
    else { if (!String(b.title || '').trim()) throw new Oops('Wpisz tytuł zadania.'); t.title = String(b.title).trim().slice(0, 150); t.desc = String(b.desc || '').trim().slice(0, 8000); }
  }
  if (act === 'assign') t.agent = pickAgent(b.agent, t.agent);
  if (act === 'start') {
    if (me.n !== agentOf(t).owner) throw new Oops(`Tego agenta może uruchomić tylko ${users[agentOf(t).owner - 1].login}, bo to jego konto.`, 403);
    if (t.runs >= MAX_RUNS) throw new Oops('Były już 3 rundy poprawek. Zdecydujcie sami: zatwierdź, odrzuć albo zrób nowe zadanie.');
    startTask(t);
    if (String(b.note || '').trim()) note(t, b.note.trim(), me.login);
  }
  if (act === 'review') { if (!t.sha || t.status !== 'review') throw new Oops('Nie ma jeszcze czego sprawdzać.'); 
    const mine = agents.filter(a => a.owner === me.n); const r = reviewer(t, mine) || mine.find(ready); if (!r) throw new Oops('Żaden z Twoich agentów nie jest teraz dostępny.');
    startReview(t, r.n); }
  if (act === 'approve') {
    if (!t.sha || t.status !== 'review') throw new Oops('Nie ma czego zatwierdzić.');
    if (b.sha !== t.sha) throw new Oops('Kod zmienił się od czasu, gdy go oglądałeś. Otwórz zadanie jeszcze raz.', 409);
    if (!t.check || t.check.ok === null || t.check.tree !== mergedTree('refs/heads/main', t.sha)) { if (!await checked(t) || t.status !== 'review') throw new Oops('Zadanie zmieniło się w trakcie. Otwórz je jeszcze raz.', 409); }
    if (t.check.ok === false && !b.force) throw new Oops('Ten kod ma błędy. Zobacz uwagi w zadaniu i kliknij „Popraw”.', 409);
    merge(t, me.login); t.status = 'done'; note(t, `Zatwierdził ${me.login}.`); say('Strona', `${me.login} zatwierdził zadanie #${t.id} „${t.title}”. Jest już w grze (git pull).`, 'info');
  }
  if (act === 'reject') { t.status = 'rejected'; note(t, `Odrzucił ${me.login}.`); }
  changed(); json(res, 200, {});
}
function unqueue(j) {
  const t = j.task && S.tasks.find(x => x.id === j.task); if (!t) return;
  if (j.kind === 'task') { t.status = t.sha && !t.partial ? 'review' : 'todo'; t.runs = Math.max(0, t.runs - 1); } else t.reviewing = false;
}

// ---------- codzienna kopia do folderu kopie/ ----------
const KOPIE = process.env.KOPIE || '/kopie';
async function backup() {
  const f = path.join(KOPIE, `auto-${today()}.tar.gz`); if (!fs.existsSync(KOPIE) || fs.existsSync(f)) return;
  const w = fs.mkdtempSync(path.join(DATA, 'kopia-'));
  try {
    await run('git', ['clone', '-q', '--mirror', REPO, path.join(w, 'gra.git')]); // spójna kopia bez zatrzymywania strony
    save(); fs.copyFileSync(STATE, path.join(w, 'stan.json'));
    await run('tar', ['-czf', f + '.tmp', '-C', w, '.']); fs.renameSync(f + '.tmp', f);
    for (const old of fs.readdirSync(KOPIE).filter(x => /^auto-.*\.tar\.gz$/.test(x)).sort().slice(0, -14)) fs.rmSync(path.join(KOPIE, old));
    console.log('Zapisano kopię', path.basename(f));
  } catch (e) { console.error('Kopia się nie udała:', e.message); } finally { fs.rmSync(w, { recursive: true, force: true }); }
}
setTimeout(backup, +(process.env.KOPIA_PO || 60e3)).unref(); setInterval(backup, 3600e3).unref();
for (const d of fs.readdirSync(DATA)) if (/^(spr|kopia|cofnij|start)-/.test(d)) fs.rmSync(path.join(DATA, d), { recursive: true, force: true });

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('x-frame-options', 'DENY'); res.setHeader('referrer-policy', 'no-referrer');
    if (url.pathname === '/zdrowie') return json(res, 200, { ok: true });
    if (/^\/git\/gra\.git\//.test(url.pathname)) return gitHttp(req, res, url);
    if (url.pathname.startsWith('/agent/') && req.method === 'POST') return await agentApi(req, res, url);
    const font = /^\/fonts\/(rubik-latin(?:-ext)?\.woff2)$/.exec(url.pathname);
    if (font) { res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000' }); return res.end(fs.readFileSync(path.join(__dirname, 'public', 'fonts', font[1]))); }
    if (url.pathname.startsWith('/most/') && req.method === 'POST') return await mostApi(req, res, url);
    if (url.pathname === '/most.js' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(MOST); }
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname === '/' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
      return res.end(HTML);
    }
    throw new Oops('Nie ma takiej strony.', 404);
  } catch (e) {
    if (!(e instanceof Oops)) console.error(e);
    if (!res.headersSent) json(res, e.code >= 400 && e instanceof Oops ? e.code : 500, { error: e instanceof Oops ? e.message : 'Błąd serwera, sprawdź logi.' }); else res.end();
  }
});
server.requestTimeout = 0;
server.listen(PORT, () => console.log(`Strona działa na porcie ${PORT}`));
save();
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { save(); process.exit(0); });
