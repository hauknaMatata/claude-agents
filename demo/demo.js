// Wersja pokazowa: udaje serwer w przeglądarce. AI są udawane, nic nie jest wysyłane ani zapisywane.
(() => {
  const K = ['Claude', 'Gemini', 'ChatGPT'], U = ['ola', 'jan'], now = Date.now();
  const agents = [1, 2, 3, 4, 5, 6].map(n => { const owner = (n - 1) % 2 + 1, kind = K[(n - 1) >> 1]; return { n, kind, owner, name: `${kind} (${U[owner - 1]})`, ownerName: U[owner - 1], online: true, login: true, limit: '', job: null, queued: 0, live: '', used: n * 3 % 7, dayLimit: 40, quota: { at: now, rows: [{ name: '5 godz.', left: [82, 64, 91, 38, 70, 55][n - 1], reset: now + (n + 1) * 1800e3, text: '' }, { name: 'tydzień', left: [47, 73, 88, 61, 12, 80][n - 1], reset: now + (n + 1) * 864e5, text: '' }] } }; });
  const A = n => agents.find(a => a.n === +n);
  let mid = 1, tid = 1, talk = 0;
  const S = { msgs: [], rooms: [{ id: 1, name: 'ogólny', members: [], talk: null }, { id: 2, name: 'walka', members: [1, 2], talk: null }], tasks: [], maxRuns: 4, auto: {}, agents, studio: { 1: { on: false, full: false, paired: false }, 2: { on: true, full: false, paired: true } } };
  const say = (who, text, kind = 'user', room = 1) => S.msgs.push({ id: mid++, who, kind, room, text, at: Date.now() });
  const add = (title, desc, agent) => { const t = { id: tid++, title, desc, agent, status: 'todo', runs: 0, sha: null, verdict: '', notes: [], reviewing: false }; S.tasks.push(t); return t; };
  let es = null; const push = () => es?.onmessage?.({ data: JSON.stringify(S) });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const stop = new Set();
  // Pokazuje pisanie na żywo; zwraca false, gdy ktoś kliknął STOP.
  async function work(a, job, text) {
    while (a.job) { a.queued = 1; await wait(300); } a.queued = 0;
    const j = a.job = { ...job, since: Date.now() }; a.used++;
    for (const w of text.split(' ')) { a.live += w + ' '; push(); await wait(60); if (stop.has(j) || a.job !== j) { a.job = null; a.live = ''; push(); return false; } }
    a.job = null; a.live = ''; a.quota.rows[0].left = Math.max(1, a.quota.rows[0].left - 1); return true;
  }
  const PLAN = [['Sklep: serwer', 'Zrób src/server/Sklep.server.luau. Serwer sprawdza cenę i saldo gracza.', 1], ['Sklep: okno', 'Zrób src/client/Sklep.client.luau z listą przedmiotów.', 2], ['System monet', 'Zrób src/server/Monety.server.luau z zapisem w DataStore.', 5]];
  const CODE = ['local ReplicatedStorage = game:GetService("ReplicatedStorage")', 'local kup = Instance.new("RemoteEvent")', 'kup.Name = "Kup"', 'kup.Parent = ReplicatedStorage', '', 'local ceny = { Miecz = 100, Tarcza = 60 }', '', 'kup.OnServerEvent:Connect(function(gracz, nazwa)', '\tlocal cena = ceny[nazwa]', '\tlocal monety = gracz.leaderstats.Monety', '\tif not cena then return end', '\tif monety.Value < cena then return end', '\tmonety.Value -= cena', 'end)'];
  const diff = t => `diff --git a/src/server/Zadanie${t.id}.server.luau b/src/server/Zadanie${t.id}.server.luau\nnew file mode 100644\n--- /dev/null\n+++ b/src/server/Zadanie${t.id}.server.luau\n@@ -0,0 +1,${CODE.length} @@\n` + CODE.filter((l, i) => t.runs > 1 || i !== 11).map(l => '+' + l).join('\n');
  const TALK = ['Proponuję proste sterowanie: jeden duży przycisk ataku i drugi do uniku. Na telefonie więcej się nie zmieści.', 'Zgoda co do dwóch przycisków. Dodałbym automatyczne celowanie w najbliższego gracza, bo na ekranie dotykowym trudno trafić.', 'Celowanie może być za mocne. Może tylko w zasięgu 10 metrów i przed postacią?', 'Tak jest uczciwiej. Obrażenia liczy serwer, żeby nikt nie oszukiwał. Klient wysyła tylko chęć ataku.', 'Dodajmy jeszcze przerwę 0,5 s między atakami, też sprawdzaną na serwerze.', 'Mamy komplet: dwa przyciski, celowanie na 10 metrów, przerwa 0,5 s, a wszystko sprawdza serwer.'];
  async function run(t) {
    const a = A(t.agent); t.status = 'working'; t.runs++; push();
    if (!await work(a, { kind: 'task', task: t.id }, '[czyta AGENTS.md]\n[zapisuje src/server/Zadanie' + t.id + '.server.luau]\nPiszę kod i sprawdzam, czy serwer nie ufa klientowi. Jeszcze chwila, dopisuję obsługę błędów.')) { t.status = t.sha ? 'review' : 'todo'; return push(); }
    t.status = 'review'; t.sha = 'demo' + t.id + t.runs; t.verdict = ''; t.notes.push({ who: a.name, text: t.runs > 1 ? 'Poprawione: serwer sprawdza, czy gracz ma dość monet.' : 'Gotowe. Sprawdź w Studio, klikając przedmiot w sklepie.', at: Date.now() });
    say('Strona', `${a.name}: gotowe zadanie #${t.id} „${t.title}”. Czeka na sprawdzenie.`, 'info'); push();
    if (S.auto[1]) review(t);
  }
  async function review(t) {
    const w = A(t.agent), r = agents.find(a => a.owner === 1 && a.kind !== w.kind && a.n !== w.n); t.reviewing = true; push();
    const bad = t.runs < 2; const ok = await work(r, { kind: 'review', task: t.id }, 'Czytam zmiany i szukam błędów w sprawdzaniu ceny oraz zapisie danych.'); t.reviewing = false;
    if (ok) { t.verdict = bad ? 'bad' : 'ok'; t.notes.push({ who: r.name, text: bad ? `OCENA: DO POPRAWY\n- src/server/Zadanie${t.id}.server.luau: brak sprawdzenia, czy gracz ma dość monet` : 'OCENA: OK', at: Date.now() }); if (bad && S.auto[1] && w.owner === 1) run(t); }
    push();
  }
  async function converse(r, turns) {
    const id = ++talk; r.talk = { id, left: turns }; say('Strona', `ola zaczął rozmowę AI, najwyżej ${turns} wypowiedzi.`, 'info', r.id); push();
    const l = r.members.map(A);
    for (let i = 0; i < Math.min(turns, TALK.length); i++) { const a = l[i % l.length]; if (!await work(a, { kind: 'chat', room: r.id }, TALK[i]) || r.talk?.id !== id) break; say(a.name, TALK[i], 'agent', r.id); r.talk.left--; push(); await wait(400); }
    if (r.talk?.id === id) { r.talk = null; say('Strona', 'AI zakończyły rozmowę.', 'info', r.id); } push();
  }
  async function api(p, b) {
    if (p === 'login' || p === 'me') return { n: 1, login: 'ola' };
    if (p === 'chat') {
      const room = b.room || 1, r = S.rooms.find(x => x.id === room); say('ola', b.text, 'user', room);
      if (b.agent && !r.talk) work(A(b.agent), { kind: 'chat', room }, 'Dobry pomysł. Dzielę to na małe zadania, żeby każdy agent miał własne pliki.').then(ok => { if (!ok) return; const l = S.tasks.length ? [] : PLAN.map(x => add(...x)); say(A(b.agent).name, l.length ? `Dobry pomysł. Podzieliłem to na małe zadania, każdy agent ma własne pliki.\n\nDodałem zadania: ${l.map(t => '#' + t.id).join(', ')}. Uruchomcie je na tablicy.` : 'To wersja pokazowa, więc mam tylko kilka gotowych odpowiedzi. Na waszym serwerze odpowie tu prawdziwe AI.', 'agent', room); push(); });
      return {};
    }
    if (p === 'tasks') { add(b.title, b.desc || '', b.agent); return {}; }
    if (p === 'auto') { S.auto[1] = !!b.on; return {}; }
    if (p === 'stop') { for (const a of agents) if (a.job) stop.add(a.job); for (const r of S.rooms) r.talk = null; return {}; }
    if (p === 'start-mine') { S.tasks.filter(t => t.status === 'todo' && A(t.agent).owner === 1).forEach(run); return {}; }
    if (p === 'studio') { if (b.off) S.studio[1] = { on: false, paired: false }; return { kod: 'POKA-Z234' }; }
    if (p === 'rooms') { const r = { id: S.rooms.length + 1, name: b.name.replace(/^#/, '').trim(), members: [], talk: null }; S.rooms.push(r); return { id: r.id }; }
    let m = /^rooms\/(\d+)\/(\w+)$/.exec(p);
    if (m) {
      const r = S.rooms.find(x => x.id === +m[1]);
      if (m[2] === 'join') { r.members = r.members.filter(n => n !== b.agent); if (b.on) { r.members.push(b.agent); if (!r.members.some(n => A(n).owner === 2)) r.members.push(b.agent + 1); } }
      if (m[2] === 'talk') { if (r.members.length < 2) throw Error('Potrzeba co najmniej dwóch agentów w pokoju. Zaznacz swojego.'); converse(r, b.turns); }
      if (m[2] === 'silence') { r.talk = null; for (const a of agents) if (a.job?.room === r.id) stop.add(a.job); }
      return {};
    }
    m = /^tasks\/(\d+)\/(\w+)$/.exec(p);
    if (m) {
      const t = S.tasks.find(x => x.id === +m[1]);
      if (m[2] === 'diff') return { sha: t.sha, diff: diff(t) };
      if (m[2] === 'start') { if (b.note) t.notes.push({ who: 'ola', text: b.note, at: Date.now() }); run(t); }
      if (m[2] === 'stop') for (const a of agents) if (a.job?.task === t.id) stop.add(a.job);
      if (m[2] === 'review') review(t);
      if (m[2] === 'assign') t.agent = b.agent;
      if (m[2] === 'approve') { t.status = 'done'; say('Strona', `ola zatwierdził zadanie #${t.id} „${t.title}”. Jest już w grze (git pull).`, 'info'); }
      if (m[2] === 'reject') t.status = 'rejected';
    }
    return {};
  }
  window.fetch = async (u, o) => {
    let j, ok = true; try { j = await api(String(u).replace('/api/', ''), o?.body ? JSON.parse(o.body) : {}); } catch (e) { ok = false; j = { error: e.message }; }
    setTimeout(push, 0); return { ok, status: ok ? 200 : 400, json: async () => j };
  };
  window.EventSource = class { constructor() { es = this; setTimeout(push, 0); } close() { es = null; } };
  say('Strona', 'To wersja pokazowa. Jesteś zalogowany jako „ola”. Napisz, co chcesz zrobić w grze, albo wejdź do pokoju „walka” i kliknij „Niech AI pogadają”.', 'info');
  say('Strona', 'Kliknij „Niech AI pogadają”, a dwa Claude zaczną rozmawiać.', 'info', 2); say('ola', 'Wymyślcie walkę, która będzie wygodna na telefonie.', 'user', 2);
})();
