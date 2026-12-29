// Two doors: `inside` (frp and Caddy, this machine only) and `outside` (the website and the ngrol command).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { Refused, checkLimits, day } from './store.js';

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
async function body(req, most = 20_000) { let n = 0; const parts = []; for await (const c of req) { if ((n += c.length) > most) throw new Refused('That is too long.', 413); parts.push(c); } return Buffer.concat(parts).toString(); }
const json = (res, status, o, head = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...head }); res.end(JSON.stringify(o)); };
const STYLE = `*{box-sizing:border-box}body{font:15px/1.5 Inter,system-ui,"Segoe UI",sans-serif;margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#F6F7F9;color:#15181E}main{width:min(380px,calc(100vw - 48px))}main.wide{width:min(560px,calc(100vw - 48px));text-align:center}
.card{background:#fff;border:1px solid #E1E5EA;border-radius:10px;padding:32px}h1{font-size:18px;margin:0 0 4px;overflow-wrap:anywhere}.wide h1{font-size:22px}p{margin:0;color:#5A6270}p.bad{color:#B3261E}label{display:block;font-weight:500;margin:20px 0 8px}input,button{font:inherit;width:100%;height:42px;border-radius:7px}input{border:1px solid #8A93A1;padding:0 14px}button{margin-top:16px;border:0;background:#2158D8;color:#fff;font-weight:500;cursor:pointer}:focus-visible{outline:3px solid #9DB9F5;outline-offset:1px}`;
// The two pages a visitor can meet instead of the address itself.
const page = (res, status, title, body, head = {}) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'", ...head });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>${STYLE}</style>${body}</html>`); };
const note = (res, status, title, text, head) => page(res, status, title, `<main class="wide"><h1>${esc(title)}</h1><p>${esc(text)}</p></main>`, head);
const lock = (res, host, wrong) => page(res, 401, host, `<main><form class="card" method="post" action="/__ngrol/open"><h1>${esc(host)}</h1><p${wrong ? ' class="bad" role="alert"' : ''}>${wrong ? 'That password is not right.' : 'This address needs a password.'}</p><label for="p">Password</label><input id="p" type="password" name="password" autocomplete="off" autofocus required><button>Open</button></form></main>`);

export function inside(engine) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x'), h = req.headers, host = h['x-forwarded-host'] ?? h.host, ip = String(h['x-forwarded-for'] ?? '').split(',').pop().trim();
      if (url.pathname === '/frp' && req.method === 'POST') { const { op, content } = JSON.parse(await body(req, 200_000)); return json(res, 200, await engine.ask(op, content)); }
      if (url.pathname === '/certificate') { res.writeHead(engine.mayHaveCertificate(url.searchParams.get('domain')) ? 200 : 404); return res.end(); }
      if (url.pathname === '/gate') { const g = engine.gate({ host, ip, cookie: h.cookie }); if (g.status === 200) { res.writeHead(200); return res.end(); } if (g.locked) return lock(res, host); return note(res, g.status, g.title ?? host, g.text, g.wait ? { 'retry-after': String(g.wait) } : {}); }
      if (url.pathname === '/__ngrol/open' && req.method === 'POST') {
        const pass = engine.unlock(host, new URLSearchParams(await body(req)).get('password') ?? '', ip); if (!pass) return lock(res, host, true);
        res.writeHead(303, { location: '/', 'set-cookie': `__Host-ngrol=${pass}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=43200`, 'cache-control': 'no-store' }); return res.end();
      }
      res.writeHead(404); res.end();
    } catch (e) { console.error('inside', e); if (!res.headersSent) res.writeHead(500); res.end(); }
  });
}

export function outside({ store, engine, homes, files, frp = { host: homes[0], port: 7000 }, now = Date.now }) {
  const tries = new Map(), TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ps1': 'text/plain; charset=utf-8', '.sh': 'text/plain; charset=utf-8', '.crt': 'text/plain', '.txt': 'text/plain' };
  const slow = (key, most) => { const t = tries.get(key), at = now(); if (tries.size > 20_000) tries.clear(); if (!t || t.until < at) return void tries.set(key, { n: 1, until: at + 15 * 60_000 }); if (++t.n > most) throw new Refused('Too many tries. Wait 15 minutes.', 429); };
  const unset = p => p.email === 'owner@ngrol.de';   // the first account is made before its email is known
  const tables = homes.map((home, i) => {   // the same website on every domain, each showing its own addresses
  const zone = engine.zones[i];
  const link = code => `https://${home}/invite#${code}`;
  const address = a => ({ id: a.id, kind: a.kind, url: a.kind === 'http' ? `https://${a.host}.${zone}` : `${zone}:${a.port}`, started: a.started, requests: a.requests, password: !!a.locked });
  const online = p => engine.of(p.id).map(s => ({ computer: s.computer, os: s.os, ip: s.peer.slice(0, s.peer.lastIndexOf(':')), started: s.started, addresses: [...s.addresses.values()].map(address) }));
  const brief = p => ({ id: p.id, name: p.name, email: p.email, admin: !!p.admin, state: p.password ? p.state : p.state === 'active' ? 'invited' : p.state, limits: store.limits(p), own: JSON.parse(p.limits), month: store.month(p.id), online: online(p), created: p.created });
  const days = id => store.all('SELECT day, down, up, requests FROM usage WHERE person = ? AND day >= ? ORDER BY day', id, day(now() - 29 * 864e5));
  const history = (id, most = 50) => store.all('SELECT run, computer, os, peer, started, ended, bytes FROM sessions WHERE person = ? ORDER BY started DESC LIMIT ?', id, most)
    .map(({ run, peer, ...s }) => ({ ...s, ip: peer.slice(0, peer.lastIndexOf(':')), addresses: store.all('SELECT * FROM addresses WHERE run = ?', run).map(address) }));
  const cookie = (v, age) => ({ 'set-cookie': `__Host-session=${v}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}` });
  const closeOne = async (id, person) => { for (const s of engine.live.values()) if ((person === undefined || s.person === person) && [...s.addresses.values()].some(a => a.id === id)) return void await engine.close(s); throw new Refused('That address is already closed.', 404); };
  const other = (id, me) => { const p = store.person(Number(id)); if (!p) throw new Refused('That person is not here.', 404); if (me && p.id === me.id) throw new Refused('You can\'t do that to your own account.'); return p; };

  return {
    'POST /cli/login': async ({ req, ip }) => { slow(`cli ${ip}`, 30); const p = store.byToken(/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]); if (!p) throw new Refused('This token is not valid.', 401); const no = engine.why(p); if (no) throw new Refused(no, 403); return { name: p.name, server: frp.host, port: frp.port, url: `https://${p.name}.${zone}`, tcp: p.port && `${zone}:${p.port}` }; },
    'GET /api/invite': async ({ url, ip }) => { slow(`invite ${ip}`, 30); const p = store.invited(url.searchParams.get('code')); return { name: p.name, email: unset(p) ? '' : p.email, zone }; },
    'POST /api/invite': async ({ data, ip }) => { slow(`invite ${ip}`, 30); const p = store.invited(data.code); const email = unset(p) ? store.goodEmail(data.email, p.id) : p.email; await store.setPassword(p.id, data.password); store.run('UPDATE people SET email = ? WHERE id = ?', email, p.id); return [{ ok: true }, cookie(store.signIn(p.id), 2592000)]; },
    'POST /api/signin': async ({ data, ip }) => { slow(`in ${ip}`, 20); slow(`in ${String(data.email).toLowerCase()}`, 20); const p = await store.check(data.email, data.password); if (!p) throw new Refused('The email or the password is not right.', 401); tries.delete(`in ${p.email}`); return [{ ok: true }, cookie(store.signIn(p.id), 2592000)]; },
    'POST /api/signout': async ({ session }) => { store.signOut(session); return [{ ok: true }, cookie('', 0)]; },
    'GET /api/me': async ({ me }) => ({ ...brief(me), home, url: `https://${me.name}.${zone}`, tcp: me.port && `${zone}:${me.port}`, days: days(me.id), history: history(me.id, 20) }),
    'GET /api/me/token': async ({ me }) => ({ token: store.unbox(me.token_box) }),
    'POST /api/me/token': async ({ me }) => { const token = store.newToken(me.id); await engine.kick(me.id); return { token }; },
    'POST /api/me/close': async ({ me, data }) => { await closeOne(Number(data.id), me.id); return { ok: true }; },
    'GET /api/admin/people': async () => ({ people: store.all('SELECT * FROM people ORDER BY name').map(brief), defaults: store.defaults }),
    'GET /api/admin/person': async ({ url }) => { const p = other(url.searchParams.get('id')); return { ...brief(p), days: days(p.id), history: history(p.id), visits: store.all('SELECT address, ip, SUM(count) count, MAX(last) last FROM visits WHERE person = ? GROUP BY address, ip ORDER BY last DESC LIMIT 100', p.id) }; },
    'POST /api/admin/invite': async ({ data }) => { const p = store.add({ name: data.name, email: data.email, limits: data.limits ?? {} }); return { person: brief(p), link: link(store.invite(p.id)) }; },
    'POST /api/admin/link': async ({ data }) => { const p = other(data.id); return { link: link(store.invite(p.id)) }; },
    'POST /api/admin/limits': async ({ data }) => { const p = other(data.id), limits = checkLimits(data.limits); const slower = store.limits(p).speed; store.run('UPDATE people SET limits = ? WHERE id = ?', JSON.stringify(limits), p.id); if (store.limits(store.person(p.id)).speed !== slower) await engine.kick(p.id); return brief(store.person(p.id)); },
    'POST /api/admin/defaults': async ({ data }) => { store.defaults = data.limits; return { defaults: store.defaults }; },
    'POST /api/admin/block': async ({ me, data }) => { const p = other(data.id, me); store.run('UPDATE people SET state = ? WHERE id = ?', data.blocked ? 'blocked' : 'active', p.id); if (data.blocked) { store.run('DELETE FROM signins WHERE person = ?', p.id); await engine.kick(p.id); } return brief(store.person(p.id)); },
    'POST /api/admin/remove': async ({ me, data }) => { const p = other(data.id, me); await engine.kick(p.id); store.run('DELETE FROM people WHERE id = ?', p.id); return { ok: true }; },
    'POST /api/admin/close': async ({ data }) => { await closeOne(Number(data.id)); return { ok: true }; },
  };
  });

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x'), at = Math.max(0, homes.indexOf(req.headers.host)), f = tables[at][`${req.method} ${url.pathname}`], ip = String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim() || req.socket.remoteAddress;
      if (!f) { if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/cli/') || !['GET', 'HEAD'].includes(req.method)) return json(res, 404, { error: 'Not found.' }); return await file(req, res, url.pathname); }
      const web = url.pathname.startsWith('/api/'), session = /(?:^|;\s*)__Host-session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1], me = web ? store.signedIn(session) : null; let data = {};
      // people's own addresses are neighbours of this site, so only this exact site may send changes
      if (web && req.method === 'POST' && req.headers.origin !== `https://${homes[at]}`) throw new Refused('This request came from another site.', 403);
      if (!/^\/(cli\/|api\/(invite|signin|signout)$)/.test(url.pathname) && !me) throw new Refused('Sign in first.', 401);
      if (url.pathname.startsWith('/api/admin/') && !me.admin) throw new Refused('Only the owner can do this.', 403);
      if (req.method === 'POST') { const text = await body(req); if (text) { try { data = JSON.parse(text); } catch { throw new Refused('That is not valid.'); } } if (!data || typeof data !== 'object') throw new Refused('That is not valid.'); }
      const out = await f({ req, url, ip, session, me, data }); return Array.isArray(out) ? json(res, 200, ...out) : json(res, 200, out);
    } catch (e) { if (!(e instanceof Refused)) console.error('outside', e); if (!res.headersSent) json(res, e.status ?? 500, { error: e instanceof Refused ? e.message : 'Something went wrong on the server.' }); else res.end(); }
  });
  async function file(req, res, path) {
    let p = null; try { p = normalize(join(files, decodeURIComponent(path))); } catch {}
    if (!p || p.includes('\0') || !(p + sep).startsWith(normalize(files) + sep)) return json(res, 404, { error: 'Not found.' });
    if (!extname(p) && !path.startsWith('/dl/')) p = join(files, 'index.html');
    const s = await stat(p).catch(() => null); if (!s?.isFile()) return note(res, 404, 'Not found', 'There is no page at this address.');
    res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': path.startsWith('/dl/') ? 'public, max-age=300' : 'no-cache', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
      ...(extname(p) === '.html' && { 'content-security-policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" }) });
    if (req.method === 'HEAD') return res.end(); res.end(await readFile(p));
  }
}
