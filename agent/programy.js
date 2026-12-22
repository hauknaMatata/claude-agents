'use strict';
// Trzy oficjalne programy: Claude Code, Antigravity CLI (Gemini), Codex CLI (ChatGPT).
// Każdy: logged(), prepare(), command(), parse(), quota().
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const HOME = process.env.HOME || '/home/node';
const pct = n => Math.max(0, Math.min(100, Math.round(n)));

function capture(bin, args, env, { input = '', ms = 20e3, until } = {}) {
  return new Promise(ok => {
    let out = ''; const p = spawn(bin, args, { env, cwd: HOME, stdio: ['pipe', 'pipe', 'ignore'] });
    const end = () => { clearTimeout(t); p.kill('SIGKILL'); ok(out); }; const t = setTimeout(end, ms);
    p.stdin.on('error', () => {}); p.stdin.write(input); if (!until) p.stdin.end();
    p.stdout.on('data', d => { out += d; if (until && until(out)) end(); }); p.on('error', end); p.on('close', end);
  });
}
const lines = s => s.split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });

const VERB = { Read: 'czyta', Glob: 'szuka', Grep: 'szuka', Edit: 'zmienia', Write: 'zapisuje' };
const claude = {
  name: 'Claude', bin: 'claude', keys: [],
  logged: (bin, env) => spawnSync(bin, ['auth', 'status'], { env, timeout: 30e3 }).status === 0,
  command({ edit, prompt, rules, studio, url }) {
    const base = edit ? 'Read,Glob,Grep,Edit,Write' : 'Read,Glob,Grep';
    return { input: prompt, args: ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--tools', base, ...(studio ? ['--mcp-config', JSON.stringify({ mcpServers: { studio: { type: 'http', url: `${url}/studio` } } }), '--allowedTools', 'mcp__studio'] : ['--disallowedTools', 'mcp__*']),
      '--permission-mode', edit ? 'acceptEdits' : 'default', '--permission-prompts', 'none',
      '--setting-sources', 'user', '--strict-mcp-config', '--max-turns', process.env.LIMIT_KROKOW || '60', '--append-system-prompt', rules] };
  },
  parse(e, root) {
    if (e.type === 'stream_event' && e.event?.delta?.type === 'text_delta') return { live: e.event.delta.text };
    if (e.type === 'assistant') return { live: (e.message?.content || []).filter(c => c.type === 'tool_use').map(c => `\n[${VERB[c.name] || c.name.replace('mcp__studio__', 'Studio: ')} ${c.input?.file_path ? path.relative(root, c.input.file_path) : c.input?.pattern || ''}]\n`).join('') };
    if (e.type === 'result') { const ok = !e.is_error && e.subtype === 'success'; return { result: { ok, text: e.subtype === 'error_max_turns' ? 'Za dużo kroków. Podziel zadanie na mniejsze.' : e.result || '' } }; }
    return {};
  },
  async quota(bin, env) { // /usage nie zużywa limitu
    const out = lines(await capture(bin, ['-p', '--output-format', 'stream-json', '--verbose', '--setting-sources', 'user', '--strict-mcp-config'], env, { input: '/usage' }));
    const l = out.map(e => e.usage_report || e.message?.usage_report).find(Boolean)?.rate_limits?.limits;
    const N = { session: '5 godz.', five_hour: '5 godz.', weekly: 'tydzień', seven_day: 'tydzień', weekly_all: 'tydzień' };
    return (l || []).map(x => ({ name: x.scope?.model?.display_name ? `tydzień, ${x.scope.model.display_name}` : N[x.kind] || N[x.group] || x.kind, left: pct(100 - x.percent), reset: x.resets_at ? Date.parse(x.resets_at) || null : null }));
  },
};

const gemini = {
  name: 'Gemini', bin: 'agy',
  setup(env, mcp) {
    let key = ''; try { key = fs.readFileSync(path.join(HOME, '.klucz-gemini'), 'utf8').trim(); } catch {}
    if (key) env.GEMINI_API_KEY = key; else delete env.GEMINI_API_KEY;
    const dir = path.join(HOME, '.gemini', 'antigravity-cli'), f = path.join(dir, 'settings.json');
    let s = {}; try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
    if (key) s.modelProvider = 'gemini'; else if (s.modelProvider === 'gemini') delete s.modelProvider;
    s.toolPermission = 'request-review';
    // Zakazy działają w każdym trybie: bez terminala, internetu i plików konta.
    s.permissions = { allow: mcp ? ['mcp(studio/*)'] : [], ask: [], deny: ['command(*)', 'read_url(*)', 'execute_url(*)', ...(mcp ? [] : ['mcp(*)']), `read_file(${HOME})`, 'read_file(/proc)', 'read_file(/praca/git)'] };
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(s, null, 2));
    const c = path.join(HOME, '.gemini', 'config'); fs.mkdirSync(c, { recursive: true });
    fs.writeFileSync(path.join(c, 'mcp_config.json'), JSON.stringify({ mcpServers: mcp ? { studio: { serverUrl: mcp } } : {} }));
  },
  logged(bin, env) { this.setup(env); return !!env.GEMINI_API_KEY || spawnSync(bin, ['login', '--status'], { env, timeout: 30e3 }).status === 0; },
  command({ prompt, rules, studio, url, env }) {
    this.setup(env, studio && `${url}/studio`);
    return {
      args: ['--input-format', 'stream-json', '--output-format', 'stream-json', '--mode', 'accept-edits', '--disable-slash-commands', ...(process.env.MODEL_GEMINI ? ['--model', process.env.MODEL_GEMINI] : [])],
      input: JSON.stringify({ event: 'user', message: { content: `${rules}\n\n${prompt}` } }) + '\n',
    };
  },
  parse(m) { // dane zdarzenia leżą poziom niżej: {event:'result', result:{status,...}}
    const kind = m.event || m.type, e = m[kind] && typeof m[kind] === 'object' ? m[kind] : m;
    if (kind === 'result') { const ok = e.status === 'SUCCESS'; return { result: { ok, text: ok ? e.response || '' : (typeof e.error === 'string' ? e.error : e.error?.message) || e.response || e.status || '' } }; }
    if (e.text_delta && e.step_type !== 'user_input') return { live: e.text_delta };
    if (e.step_type === 'tool' && e.state === 'ACTIVE') return { live: `\n[${e.tool_name || e.tool_info?.name || 'narzędzie'}]\n` };
    return {};
  },
  async quota(bin, env) {
    if (env.GEMINI_API_KEY) return [{ name: 'klucz API', text: 'zużycie widać w AI Studio' }];
    // Układ tabeli nie jest opisany w dokumentacji, więc pokazujemy wiersze tak, jak są.
    return (await capture(bin, ['usage'], env)).replace(/\x1b\[[\d;]*m/g, '').split('\n').map(l => l.replace(/[│|]/g, ' ').trim().replace(/\s{2,}/g, ', ')).filter(l => /\d/.test(l)).slice(0, 6)
      .map(l => { const m = /(\d+(?:\.\d+)?)\s*%/.exec(l); return m ? { name: l.replace(m[0], '').replace(/^[ ,]+|[ ,]+$/g, '').replace(/, ,/g, ',').slice(0, 70), left: pct(+m[1]) } : { name: l.slice(0, 80), text: '' }; });
  },
};

const T = s => JSON.stringify(s); // napis w TOML
const chatgpt = {
  name: 'ChatGPT', bin: 'codex',
  dir: path.join(HOME, '.codex'),
  setup(url, studio) {
    fs.mkdirSync(this.dir, { recursive: true });
    const off = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'remote_plugin', 'multi_agent', 'image_generation', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'hooks', 'view_image', 'tool_suggest', 'skill_mcp_dependency_install', 'sleep_tool'];
    const srv = n => `\n[mcp_servers.${n}]\nurl = ${T(`${url}/${n}`)}\ndefault_tools_approval_mode = "approve"\ntool_timeout_sec = 180\n`;
    fs.writeFileSync(path.join(this.dir, 'config.toml'), `cli_auth_credentials_store = "file"\napproval_policy = "never"\nsandbox_mode = "read-only"\nweb_search = "disabled"\ncheck_for_update_on_startup = false\n${process.env.MODEL_CHATGPT ? `model = ${T(process.env.MODEL_CHATGPT)}\n` : ''}${process.env.TEST_CODEX || ''}\n[features]\n${off.map(f => `${f} = false`).join('\n')}\n${url ? srv('pliki') + (studio ? srv('studio') : '') : ''}`, { mode: 0o600 });
  },
  logged(bin, env) { this.setup(); return spawnSync(bin, ['login', 'status'], { env, timeout: 30e3 }).status === 0; },
  command({ prompt, rules, studio, url }) {
    this.setup(url, studio);
    return { input: `${rules} Pliki gry czytasz i zmieniasz tylko narzędziami serwera „pliki”.\n\n${prompt}`, args: ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-'] };
  },
  last: '',
  parse(e) {
    const i = e.item || {};
    if (e.type === 'turn.started') this.last = '';
    if (e.type === 'item.completed' && i.type === 'agent_message') { this.last = i.text || ''; return { live: `\n${i.text}\n` }; }
    if (e.type === 'item.started' && i.type === 'mcp_tool_call') return { live: `\n[${i.server === 'studio' ? 'Studio: ' : ''}${i.tool} ${i.arguments?.sciezka || ''}]\n` };
    if (e.type === 'turn.completed') return { result: { ok: true, text: this.last } };
    if (e.type === 'turn.failed' || e.type === 'error') { let m = e.error?.message || e.message || ''; try { m = JSON.parse(m).error?.message || m; } catch {} return /^Reconnecting/.test(m) ? {} : { result: { ok: false, text: m } }; }
    return {};
  },
  async quota(bin, env) {
    this.setup();
    const q = [{ id: 1, method: 'initialize', params: { clientInfo: { name: 'claude-agents', title: null, version: '1' }, capabilities: null } }, { method: 'initialized' }, { id: 2, method: 'account/rateLimits/read', params: { excludeResetCreditDetails: true } }];
    const r = lines(await capture(bin, ['app-server'], env, { input: q.map(x => JSON.stringify(x)).join('\n') + '\n', until: o => lines(o).some(e => e.id === 2) })).find(e => e.id === 2)?.result?.rateLimits;
    if (!r) return [];
    const n = m => !m ? 'limit' : m < 1440 ? `${Math.round(m / 60)} godz.` : m === 10080 ? 'tydzień' : `${Math.round(m / 1440)} dni`;
    return [r.primary, r.secondary].filter(Boolean).map(w => ({ name: n(w.windowDurationMins), left: pct(100 - w.usedPercent), reset: w.resetsAt ? w.resetsAt * 1000 : null }));
  },
};
module.exports = { claude, gemini, chatgpt };
