// Who may connect and what they may do. frp asks here for every login, address and TCP connection,
// Caddy asks here for every web request, and the meter reads the live connections from the system.
import { execFile } from 'node:child_process';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { day, PORTS, RESERVED, sha } from './store.js';

const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { maxBuffer: 32 << 20, timeout: 8000 }, (e, out) => e ? no(e) : ok(out)));
const QUIET = 75_000;           // a computer that said nothing for this long is gone (it reports every 30 seconds)
const STRANGER = 25_000;        // a connection to frp that never signed in is cut after this

// The system's own view of open connections. `ss` also cuts them.
export const system = {
  async open(ports) {
    const out = await run('ss', ['-tinHO', 'state', 'established', `( ${ports} )`]), list = [];
    for (const line of out.split('\n')) {
      const m = /^\s*\d+\s+\d+\s+(\S+):(\d+)\s+(\S+)\s/.exec(line); if (!m) continue;
      const n = k => Number(new RegExp(`\\b${k}:(\\d+)`).exec(line)?.[1] ?? 0);
      list.push({ port: +m[2], peer: m[3], down: n('bytes_acked'), up: n('bytes_received'), quiet: n('lastrcv') });
    }
    return list;
  },
  async cut(port, peer) { const i = peer.lastIndexOf(':'); await run('ss', ['-KH', 'state', 'connected', 'sport', '=', `:${port}`, 'dst', peer.slice(0, i), 'dport', '=', `:${peer.slice(i + 1)}`]).catch(() => {}); },
};

export class Engine {
  constructor(store, { zone, frpPort = 7000, sys = system, now = Date.now, hosting = { has: () => false } } = {}) {
    Object.assign(this, { store, zone, frpPort, sys, now, hosting });
    this.live = new Map();        // run -> { run, person, peer, computer, machine, os, started, seen: {down, up}, addresses: Map(proxy -> address) }
    this.hosts = new Map();       // web name -> address
    this.minutes = new Map(); this.strangers = new Map(); this.pending = new Map(); this.passKey = randomBytes(32); this.wrong = new Map(); this.guests = new Map(); this.shut = new Map();
    for (const s of store.all('SELECT * FROM sessions WHERE ended IS NULL')) {
      const session = { run: s.run, person: s.person, peer: s.peer, computer: s.computer, machine: s.machine, os: s.os, started: s.started, seen: null, addresses: new Map() }; this.live.set(s.run, session);
      for (const a of store.all('SELECT * FROM addresses WHERE run = ? AND ended IS NULL', s.run)) this.keep(session, { ...a });
    }
  }
  keep(session, a) { a.session = session; session.addresses.set(a.proxy, a); if (a.host) this.hosts.set(a.host, a); }
  of(person) { return [...this.live.values()].filter(s => s.person === person); }
  why(p) {
    if (p.state !== 'active') return 'Your account is blocked. Ask the owner of this server.';
    const most = this.store.limits(p).traffic; if (most !== null && this.store.month(p.id).bytes >= most) return 'You have used all your traffic for this month. It starts again on the first day of next month.';
    return null;
  }

  // ---- frp asks
  async ask(op, c) {
    try {
      const f = { Login: this.login, NewProxy: this.newAddress, CloseProxy: this.closed, NewUserConn: this.visitor, NewWorkConn: this.known, Ping: this.known }[op];
      if (!f) throw new Error('This is not allowed here.');
      const content = await f.call(this, c); return content ? { reject: false, unchange: false, content } : { reject: false, unchange: true };
    } catch (e) { return { reject: true, reject_reason: op === 'Login' ? `ngrol: ${e.message}` : e.message }; }   // the ngrol command stops when it reads "ngrol:"
  }
  // Two logins of one person at the same moment must not both see "nobody is connected".
  login(c) { const token = sha(String(c.metas?.token ?? '')), before = this.pending.get(token) ?? Promise.resolve(), mine = before.catch(() => {}).then(() => this.signIn(c)); this.pending.set(token, mine); mine.catch(() => {}).finally(() => { if (this.pending.get(token) === mine) this.pending.delete(token); }); return mine; }
  async signIn(c) {
    const p = this.store.byToken(c.metas?.token); if (!p) throw new Error('This token is not valid. Run "ngrol login" with your token.');
    if (this.shut.has(c.run_id)) throw new Error('This tunnel was closed on the website.');
    const no = this.why(p); if (no) throw new Error(no);
    if (c.user !== p.name) throw new Error('Your account has changed. Run "ngrol login" again.');
    const open = new Map((await this.sys.open(`sport = :${this.frpPort}`)).map(o => [o.peer, o])), machine = String(c.metas.machine ?? '').slice(0, 64);
    const again = c.run_id && this.live.get(c.run_id); const same = again?.person === p.id ? again : null;
    const others = [];
    for (const s of this.of(p.id)) {
      const o = open.get(s.peer);
      if (s === same || !o || o.quiet > QUIET) { await this.end(s); continue; }
      others.push(s);
    }
    const { computers: most, addresses } = this.store.limits(p), away = others.filter(s => !machine || s.machine !== machine), count = new Set(away.map(s => s.machine || s.run)).size;
    if (away.length < others.length && addresses === 1) throw new Error('A tunnel is already running on this computer. Stop that one first.');
    if (most !== null && count >= most) throw new Error(`You are already connected from ${away[0].computer || 'another computer'}. Your account allows ${most} computer${most === 1 ? '' : 's'} at a time.`);
    const session = { run: randomBytes(12).toString('hex'), person: p.id, peer: c.client_address, computer: String(c.hostname ?? '').slice(0, 80), machine, os: String(c.os ?? '').slice(0, 20), started: this.now(), seen: { down: 0, up: 0 }, addresses: new Map() };
    this.store.run('INSERT INTO sessions (run, person, peer, computer, machine, os, started) VALUES (?,?,?,?,?,?,?)', session.run, p.id, session.peer, session.computer, machine, session.os, session.started);
    this.live.set(session.run, session); return { ...c, user: p.name, run_id: session.run };
  }
  session(c) { const s = this.live.get(c.user?.run_id); if (!s) throw new Error('This connection is no longer known. Start the tunnel again.'); return s; }
  known(c) { this.session(c); }
  newAddress(c) {
    const s = this.session(c), p = this.store.person(s.person), limits = this.store.limits(p), no = this.why(p); if (no) throw new Error(no);
    if (!c.proxy_name?.startsWith(`${p.name}.`) || c.proxy_name.length > 80) throw new Error('That name is not allowed.');
    if (c.proxy_type !== 'http' && c.proxy_type !== 'tcp') throw new Error('Only web and TCP addresses are allowed here.');
    if (this.of(p.id).some(x => x !== s && x.addresses.has(c.proxy_name))) throw new Error('This address is already open in another window.');
    const mine = this.of(p.id).flatMap(x => [...x.addresses.values()]).filter(a => a.proxy !== c.proxy_name);
    if (limits.addresses !== null && mine.length >= limits.addresses) throw new Error(`Your account allows ${limits.addresses} address${limits.addresses === 1 ? '' : 'es'} at a time.`);
    const out = { user: c.user, proxy_name: c.proxy_name, proxy_type: c.proxy_type, metas: {}, ...(limits.speed !== null && { bandwidth_limit: `${Math.max(1, Math.round(limits.speed / 1024))}KB`, bandwidth_limit_mode: 'server' }) };
    const a = { proxy: c.proxy_name, kind: c.proxy_type, host: null, port: null, locked: null, servers: +(c.metas?.servers === 'yes'), started: this.now(), requests: 0 };
    if (c.proxy_type === 'http') {
      a.host = this.webName(p, limits, String(c.subdomain ?? '').toLowerCase()); const there = this.hosts.get(a.host);
      if (there && there.proxy !== a.proxy) throw new Error(`${a.host}.${this.zone} is already in use.`);
      const pass = c.metas?.password; if (pass) a.locked = sha(`${a.host}\n${pass}`);
      Object.assign(out, { subdomain: a.host, host_header_rewrite: /^[\w.:-]{1,120}$/.test(c.host_header_rewrite ?? '') ? c.host_header_rewrite : '' });
    } else {
      const taken = new Set(mine.map(x => x.port)); a.port = p.port;
      if (!a.port || taken.has(a.port)) {
        const used = new Set([...this.store.all('SELECT port FROM people').map(r => r.port), ...[...this.live.values()].flatMap(x => [...x.addresses.values()].map(y => y.port))]); a.port = null;
        for (let i = PORTS[1]; i >= PORTS[0]; i--) if (!used.has(i)) { a.port = i; break; }
        if (!a.port) throw new Error('No TCP port is free right now.');
      }
      out.remote_port = a.port;
    }
    const old = s.addresses.get(a.proxy); if (old) this.drop(old);
    a.id = Number(this.store.run('INSERT INTO addresses (run, proxy, kind, host, port, locked, servers, started) VALUES (?,?,?,?,?,?,?,?)', s.run, a.proxy, a.kind, a.host, a.port, a.locked, a.servers, a.started).lastInsertRowid);
    this.keep(s, a); return out;
  }
  webName(p, limits, want) {
    if (!want || want === p.name) return p.name;
    if (!/^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(want)) throw new Error('A name may use letters, digits and dashes.');
    if (p.admin) { const owner = this.store.byName(want.split('-')[0]); if (RESERVED.has(want) || (owner && owner.id !== p.id)) throw new Error('That name is taken.'); return want; }
    if (limits.addresses === 1) throw new Error(`Your address is always ${p.name}.${this.zone}. Leave out the name.`);
    return want.startsWith(`${p.name}-`) ? want : `${p.name}-${want}`;
  }
  drop(a) { a.session.addresses.delete(a.proxy); if (a.host && this.hosts.get(a.host) === a) this.hosts.delete(a.host); this.store.run('UPDATE addresses SET ended = ?, requests = ? WHERE id = ?', this.now(), a.requests, a.id); }
  closed(c) { const a = this.live.get(c.user?.run_id)?.addresses.get(c.proxy_name); if (a) this.drop(a); }
  async visitor(c) {
    const s = this.session(c), a = s.addresses.get(c.proxy_name), p = this.store.person(s.person); if (!a) throw new Error('unknown address');
    const no = this.why(p); if (no) throw new Error(no);
    if (a.kind !== 'tcp') return;
    const most = this.store.limits(p).connections;
    if (most !== null) {   // count only those that were let in: many can arrive at the same moment
      const ports = [...new Set(this.of(p.id).flatMap(x => [...x.addresses.values()].map(y => y.port)).filter(Boolean))], open = new Set((await this.sys.open(ports.map(x => `sport = :${x}`).join(' or '))).map(o => o.peer));
      const inside = this.guests.get(p.id) ?? new Set(); this.guests.set(p.id, inside); for (const g of inside) if (!open.has(g)) inside.delete(g);
      if (inside.size >= most) throw new Error('too many connections'); inside.add(c.remote_addr);
    }
    this.seen(p.id, `tcp ${a.port}`, c.remote_addr.slice(0, c.remote_addr.lastIndexOf(':')));
  }

  // ---- Caddy asks, once for each web request
  gate({ host, ip, cookie }) {
    const name = this.nameOf(host), a = name && this.hosts.get(name);
    if (!a) return { status: 404, title: `${String(host ?? '').split(':')[0]} is not connected`, text: 'Its owner\'s computer is offline right now. Try again later.' };
    const p = this.store.person(a.session.person), no = this.why(p); if (no) return { status: 503, title: `${name}.${this.zone} is not available`, text: 'Try again later.' };
    if (!a.servers && this.hosting.has(ip) && ip !== a.session.peer.slice(0, a.session.peer.lastIndexOf(':'))) return { status: 403, title: 'This address is not open to servers', text: 'Visitors from hosting companies and some VPNs are turned away. If you use a VPN, turn it off and try again.' };
    const most = this.store.limits(p).requests, minute = Math.floor(this.now() / 60_000), m = this.minutes.get(p.id);
    const n = m?.minute === minute ? ++m.n : (this.minutes.set(p.id, { minute, n: 1 }), 1);
    if (most !== null && n > most) return { status: 429, title: 'Too many requests', text: 'Try again in a minute.', wait: 60 - Math.floor(this.now() / 1000) % 60 };
    if (a.locked && !this.passed(a, cookie)) return { status: 401, locked: true, text: 'This address needs a password.' };
    a.requests++; this.store.use(p.id, { requests: 1 }); this.seen(p.id, a.host, ip); return { status: 200 };
  }
  nameOf(host) { host = String(host ?? '').toLowerCase().split(':')[0]; const end = `.${this.zone}`; return host.endsWith(end) && !host.slice(0, -end.length).includes('.') ? host.slice(0, -end.length) : null; }
  mayHaveCertificate(host) { const n = this.nameOf(host); return !!n && !RESERVED.has(n) && (this.hosts.has(n) || this.store.byName(n)?.state === 'active'); }
  pass(a, until) { return `${until}.${createHmac('sha256', this.passKey).update(`${a.host}|${a.locked}|${until}`).digest('base64url')}`; }
  passed(a, cookie) { const v = /(?:^|;\s*)__Host-ngrol=([\w.-]+)/.exec(cookie ?? '')?.[1], until = Number(v?.split('.')[0]); if (!(until > this.now())) return false; const x = Buffer.from(v), y = Buffer.from(this.pass(a, until)); return x.length === y.length && timingSafeEqual(x, y); }
  unlock(host, password, ip) {
    const a = this.hosts.get(this.nameOf(host)), key = `${ip}|${host}`, w = this.wrong.get(key); if (!a?.locked) return null;
    if (w && w.until > this.now() && w.n >= 10) return null;
    if (sha(`${a.host}\n${password}`) === a.locked) { this.wrong.delete(key); return this.pass(a, this.now() + 12 * 3600_000); }
    this.wrong.set(key, { n: w && w.until > this.now() ? w.n + 1 : 1, until: this.now() + 10 * 60_000 }); return null;
  }
  seen(person, address, ip) { this.store.run('INSERT INTO visits VALUES (?,?,?,?,1,?) ON CONFLICT(person, address, ip, day) DO UPDATE SET count = count + 1, last = excluded.last', person, address, String(ip ?? '').slice(0, 45), day(this.now()), this.now()); }

  // ---- the meter: live traffic for each computer, every few seconds
  async meter() {
    const open = new Map((await this.sys.open(`sport = :${this.frpPort}`)).map(o => [o.peer, o])), now = this.now(), peers = new Set(), over = new Set();
    for (const s of [...this.live.values()]) {
      const o = open.get(s.peer); peers.add(s.peer);
      if (!o) { if (now - s.started > 15_000) await this.end(s, false); continue; }
      if (o.quiet > QUIET) { await this.end(s); continue; }
      const was = s.seen ?? o, down = Math.max(0, o.down - was.down), up = Math.max(0, o.up - was.up); s.seen = { down: o.down, up: o.up };
      if (down + up) { this.store.use(s.person, { down, up }); this.store.run('UPDATE sessions SET bytes = bytes + ? WHERE run = ?', down + up, s.run); }
      s.rate = down + up; if (this.why(this.store.person(s.person))) over.add(s.person);
    }
    for (const a of this.hosts.values()) if (a.requests) this.store.run('UPDATE addresses SET requests = ? WHERE id = ?', a.requests, a.id);
    for (const id of over) await this.kick(id);
    for (const peer of open.keys()) {   // a connection that never signed in, or carries traffic outside its login
      if (peers.has(peer)) { this.strangers.delete(peer); continue; }
      const since = this.strangers.get(peer); if (!since) this.strangers.set(peer, now); else if (now - since > STRANGER) { await this.sys.cut(this.frpPort, peer); this.strangers.delete(peer); }
    }
    for (const peer of this.strangers.keys()) if (!open.has(peer)) this.strangers.delete(peer);
    for (const [k, w] of this.wrong) if (w.until < now) this.wrong.delete(k);
  }
  async end(s, cut = true) { this.live.delete(s.run); for (const a of [...s.addresses.values()]) this.drop(a); this.store.run('UPDATE sessions SET ended = ? WHERE run = ?', this.now(), s.run); if (cut) await this.sys.cut(this.frpPort, s.peer); }
  async close(s) { this.shut.set(s.run, this.now()); for (const [k, t] of this.shut) if (this.now() - t > 864e5) this.shut.delete(k); await this.end(s); }
  async kick(person) { for (const s of this.of(person)) await this.end(s); }
}
