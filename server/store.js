// Everything that is kept: people, limits, sign-ins, usage and history (SQLite, one file).
import { DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb), COST = { N: 32768, r: 8, p: 1, maxmem: 64 << 20 };
export const sha = s => createHash('sha256').update(s).digest('hex');
export const secret = (n = 32) => randomBytes(n).toString('base64url');
export const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

// null means no limit
export const LIMITS = { traffic: 500_000_000, requests: 100, addresses: 1, computers: 1, connections: 10, speed: 100_000 };
const FREE = Object.fromEntries(Object.keys(LIMITS).map(k => [k, null]));
export const RESERVED = new Set(['frpc', 'frp', 'ngrol', 'tunnel', 'store', 'www', 'adguard', 'apps', 'api', 'admin', 'mail', 'ns', 'cloud', 'vault', 'nextcloud', 'vaultwarden', 'dns', 'root', 'support', 'help', 'login', 'status']);
export const PORTS = [20000, 20100];

export class Refused extends Error { constructor(text, status = 400) { super(text); this.status = status; } }

export function checkLimits(given) {
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw new Refused('Those limits are not valid.');
  const out = {};
  for (const [k, v] of Object.entries(given)) {
    if (!(k in LIMITS)) throw new Refused(`There is no limit called ${k}.`);
    if (v !== null && !(Number.isSafeInteger(v) && v >= (k === 'speed' ? 1000 : k === 'traffic' ? 0 : 1))) throw new Refused(`The value for ${k} is not valid.`);
    out[k] = v;
  }
  return out;
}

export class Store {
  constructor(file, key) {
    this.key = key; const db = this.db = new DatabaseSync(file);
    db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE, password TEXT, admin INTEGER NOT NULL DEFAULT 0,
        state TEXT NOT NULL DEFAULT 'active', token_hash TEXT NOT NULL UNIQUE, token_box TEXT NOT NULL, limits TEXT NOT NULL DEFAULT '{}', port INTEGER UNIQUE, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS signins (hash TEXT PRIMARY KEY, person INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, person INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS usage (person INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, day TEXT NOT NULL, down INTEGER NOT NULL DEFAULT 0, up INTEGER NOT NULL DEFAULT 0,
        requests INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (person, day));
      CREATE TABLE IF NOT EXISTS sessions (run TEXT PRIMARY KEY, person INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, peer TEXT NOT NULL, computer TEXT, machine TEXT, os TEXT,
        started INTEGER NOT NULL, ended INTEGER, bytes INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS addresses (id INTEGER PRIMARY KEY, run TEXT NOT NULL REFERENCES sessions(run) ON DELETE CASCADE, proxy TEXT NOT NULL, kind TEXT NOT NULL, host TEXT, port INTEGER,
        locked TEXT, started INTEGER NOT NULL, ended INTEGER, requests INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS visits (person INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, address TEXT NOT NULL, ip TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, last INTEGER NOT NULL,
        PRIMARY KEY (person, address, ip, day));
      CREATE INDEX IF NOT EXISTS sessions_open ON sessions(ended); CREATE INDEX IF NOT EXISTS addresses_open ON addresses(ended);`);
    if (!db.prepare('PRAGMA table_info(addresses)').all().some(c => c.name === 'servers')) db.exec('ALTER TABLE addresses ADD COLUMN servers INTEGER NOT NULL DEFAULT 0');   // open to hosting networks
    this.made = new Map();
  }
  q(sql) { let s = this.made.get(sql); if (!s) this.made.set(sql, s = this.db.prepare(sql)); return s; }
  all(sql, ...a) { return this.q(sql).all(...a); }
  one(sql, ...a) { return this.q(sql).get(...a); }
  run(sql, ...a) { return this.q(sql).run(...a); }

  box(text) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', this.key, iv); return Buffer.concat([iv, c.update(text), c.final(), c.getAuthTag()]).toString('base64'); }
  unbox(b64) { const b = Buffer.from(b64, 'base64'), d = createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12)); d.setAuthTag(b.subarray(-16)); return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString(); }

  get defaults() { const r = this.one('SELECT value FROM settings WHERE name = ?', 'limits'); return { ...LIMITS, ...(r && JSON.parse(r.value)) }; }
  set defaults(v) { this.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value', 'limits', JSON.stringify({ ...this.defaults, ...checkLimits(v) })); }
  limits(p) { return { ...this.defaults, ...(p.admin ? FREE : {}), ...JSON.parse(p.limits) }; }

  person(id) { return this.one('SELECT * FROM people WHERE id = ?', id); }
  byName(name) { return this.one('SELECT * FROM people WHERE name = ?', name); }
  byToken(token) { return typeof token === 'string' && token ? this.one('SELECT * FROM people WHERE token_hash = ?', sha(token)) : undefined; }

  add({ name, email, admin = false, limits = {} }) {
    name = String(name ?? '').trim().toLowerCase(); email = String(email ?? '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9]{1,19}$/.test(name)) throw new Refused('A name has 2 to 20 letters and digits, and starts with a letter.');
    if (RESERVED.has(name)) throw new Refused('That name is kept for the server. Choose another one.');
    if (this.byName(name)) throw new Refused('That name is taken.', 409);
    email = this.goodEmail(email);
    const used = new Set(this.all('SELECT port FROM people').map(r => r.port)); let port = null;
    for (let i = PORTS[0]; i <= PORTS[1]; i++) if (!used.has(i)) { port = i; break; }
    const token = `ngr_${secret()}`;
    const r = this.run('INSERT INTO people (name, email, admin, token_hash, token_box, limits, port, created) VALUES (?,?,?,?,?,?,?,?)', name, email, +admin, sha(token), this.box(token), JSON.stringify(checkLimits(limits)), port, Date.now());
    return this.person(r.lastInsertRowid);
  }
  goodEmail(email, own = 0) {
    email = String(email ?? '').trim().toLowerCase();
    if (!/^[^\s@<>"]{1,64}@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email) || email.length > 200) throw new Refused('That email address is not valid.');
    if (this.one('SELECT 1 FROM people WHERE email = ? AND id <> ?', email, own)) throw new Refused('Someone with that email is already here.', 409);
    return email;
  }
  newToken(id) { const t = `ngr_${secret()}`; this.run('UPDATE people SET token_hash = ?, token_box = ? WHERE id = ?', sha(t), this.box(t), id); return t; }
  invite(id) { const c = secret(); this.run('DELETE FROM invites WHERE person = ? OR expires < ?', id, Date.now()); this.run('INSERT INTO invites VALUES (?,?,?)', sha(c), id, Date.now() + 7 * 864e5); return c; }
  invited(code) { const r = this.one('SELECT person FROM invites WHERE hash = ? AND expires > ?', sha(String(code ?? '')), Date.now()), p = r && this.person(r.person); if (!p || p.state !== 'active') throw new Refused('This link is no longer valid. Ask for a new one.', 404); return p; }

  async setPassword(id, password) {
    if (typeof password !== 'string' || password.length < 10 || password.length > 200) throw new Refused('Use a password of at least 10 characters.');
    const salt = randomBytes(16), h = await scrypt(password, salt, 32, COST);
    this.run('UPDATE people SET password = ? WHERE id = ?', `${salt.toString('base64')}.${h.toString('base64')}`, id);
    this.run('DELETE FROM invites WHERE person = ?', id); this.run('DELETE FROM signins WHERE person = ?', id);
  }
  async check(email, password) {
    const p = this.one('SELECT * FROM people WHERE email = ?', String(email ?? '').trim().toLowerCase()), [salt, want] = (p?.password ?? `${'A'.repeat(22)}==.${'A'.repeat(43)}=`).split('.');
    const got = await scrypt(String(password ?? '').slice(0, 200), Buffer.from(salt, 'base64'), 32, COST);   // the same work for unknown people
    return timingSafeEqual(got, Buffer.from(want, 'base64')) && p?.password && p.state === 'active' ? p : null;
  }
  signIn(id) { const s = secret(); this.run('DELETE FROM signins WHERE expires < ?', Date.now()); this.run('INSERT INTO signins VALUES (?,?,?)', sha(s), id, Date.now() + 30 * 864e5); return s; }
  signedIn(s) { const r = s && this.one('SELECT person FROM signins WHERE hash = ? AND expires > ?', sha(s), Date.now()), p = r && this.person(r.person); return p?.state === 'active' ? p : null; }
  signOut(s) { this.run('DELETE FROM signins WHERE hash = ?', sha(s ?? '')); }

  use(id, { down = 0, up = 0, requests = 0 }) {
    this.run('INSERT INTO usage VALUES (?,?,?,?,?) ON CONFLICT(person, day) DO UPDATE SET down = down + excluded.down, up = up + excluded.up, requests = requests + excluded.requests', id, day(), down, up, requests);
  }
  month(id) { const r = this.one(`SELECT COALESCE(SUM(down),0) down, COALESCE(SUM(up),0) up, COALESCE(SUM(requests),0) requests FROM usage WHERE person = ? AND day >= ?`, id, day().slice(0, 8) + '01'); return { ...r, bytes: r.down + r.up }; }
  tidy() { const old = Date.now() - 180 * 864e5; this.run('DELETE FROM visits WHERE day < ?', day(old)); this.run('DELETE FROM sessions WHERE ended < ?', old); }
}
