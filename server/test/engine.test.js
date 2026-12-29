import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Store } from '../store.js';
import { Engine } from '../engine.js';
import { inside, outside } from '../web.js';

function world(zones = ['ngrol.de']) {
  const store = new Store(':memory:', randomBytes(32)), socks = [], cuts = []; let t = Date.UTC(2026, 11, 28, 12), n = 1000;
  const sys = { open: async ports => socks.filter(s => ports.includes(`:${s.port}`)).map(s => ({ ...s })), cut: async (port, peer) => { cuts.push(peer); const i = socks.findIndex(s => s.peer === peer); if (i >= 0) socks.splice(i, 1); } };
  const engine = new Engine(store, { zones, sys, now: () => t });
  const login = (p, more = {}) => { const peer = `9.9.9.9:${++n}`; socks.push({ port: 7000, peer, down: 0, up: 0, quiet: 10 }); return engine.ask('Login', { user: p.name, client_address: peer, hostname: 'pc', metas: { token: store.unbox(store.person(p.id).token_box), machine: 'm1' }, ...more }).then(r => ({ ...r, peer })); };
  const open = (r, p, more = {}) => engine.ask('NewProxy', { user: { run_id: r.content.run_id }, proxy_name: `${p.name}.web`, proxy_type: 'http', ...more });
  return { store, engine, socks, cuts, login, open, later: ms => { t += ms; }, sock: peer => socks.find(s => s.peer === peer) };
}
const sara = { name: 'sara', email: 'sara@example.com' };

test('only a valid token gets in, and never with a chosen session id', async () => {
  const w = world(), p = w.store.add(sara);
  assert.equal((await w.login(p, { metas: { token: 'ngr_wrong' } })).reject, true); assert.equal((await w.login(p, { metas: {} })).reject, true); assert.equal((await w.login(p, { user: 'other' })).reject, true);
  const r = await w.login(p, { run_id: 'someone-elses' }); assert.equal(r.reject, false); assert.notEqual(r.content.run_id, 'someone-elses');
  assert.equal((await w.engine.ask('NewWorkConn', { user: { run_id: 'x' } })).reject, true); assert.equal((await w.engine.ask('Anything', {})).reject, true);
});
test('one address, one computer, and the name is always their own', async () => {
  const w = world(), p = w.store.add(sara), r = await w.login(p), a = await w.open(r, p, { custom_domains: ['store.ngrol.de'], locations: ['/x'], group: 'g', bandwidth_limit: '99MB' });
  assert.equal(a.content.subdomain, 'sara'); assert.deepEqual(a.content.custom_domains, []); assert.equal(a.content.locations, undefined); assert.equal(a.content.group, undefined); assert.equal(a.content.bandwidth_limit, '98KB'); assert.equal(a.content.bandwidth_limit_mode, 'server');
  assert.match((await w.open(r, p, { proxy_name: 'sara.two' })).reject_reason, /1 address/); assert.equal((await w.open(r, p, { subdomain: 'store' })).reject, true); assert.equal((await w.open(r, p, { proxy_name: 'omar.web' })).reject, true); assert.equal((await w.open(r, p, { proxy_type: 'xtcp' })).reject, true);
  assert.match((await w.login(p)).reject_reason, /already running/); assert.match((await w.login(p, { metas: { token: w.store.unbox(p.token_box), machine: 'm2' } })).reject_reason, /1 computer/);
});
test('two logins at the same moment: only one wins', async () => { const w = world(), p = w.store.add(sara), r = await Promise.all([w.login(p), w.login(p, { metas: { token: w.store.unbox(p.token_box), machine: 'm2' } })]); assert.equal(r.filter(x => !x.reject).length, 1); });
test('a computer that vanished does not lock its owner out', async () => { const w = world(), p = w.store.add(sara), r = await w.login(p); w.sock(r.peer).quiet = 90_000; assert.equal((await w.login(p)).reject, false); assert.ok(w.cuts.includes(r.peer)); });
test('requests a minute', async () => {
  const w = world(), p = w.store.add(sara), r = await w.login(p); await w.open(r, p); const go = () => w.engine.gate({ host: 'sara.ngrol.de', ip: '1.1.1.1' }).status;
  for (let i = 0; i < 100; i++) assert.equal(go(), 200); assert.equal(go(), 429); w.later(60_000); assert.equal(go(), 200); assert.equal(w.store.month(p.id).requests, 101); assert.equal(w.engine.gate({ host: 'nobody.ngrol.de' }).status, 404);
});
test('traffic is counted while it flows, and the limit cuts the connection', async () => {
  const w = world(), p = w.store.add(sara), r = await w.login(p); await w.open(r, p); Object.assign(w.sock(r.peer), { down: 1000, up: 5000 }); await w.engine.meter(); assert.equal(w.store.month(p.id).bytes, 6000);
  w.sock(r.peer).up = 500_000_000; await w.engine.meter(); assert.ok(w.cuts.includes(r.peer)); assert.equal(w.engine.gate({ host: 'sara.ngrol.de' }).status, 404); assert.match((await w.login(p)).reject_reason, /all your traffic/);
  w.store.run('UPDATE people SET limits = ? WHERE id = ?', '{"traffic":null}', p.id); assert.equal((await w.login(p)).reject, false);
});
test('connections that never sign in are cut, signed-in ones are not', async () => { const w = world(), p = w.store.add(sara), r = await w.login(p); w.socks.push({ port: 7000, peer: '6.6.6.6:1', down: 0, up: 0, quiet: 0 }); await w.engine.meter(); w.later(26_000); await w.engine.meter(); assert.deepEqual(w.cuts, ['6.6.6.6:1']); assert.ok(w.sock(r.peer)); });
test('ten TCP connections at once', async () => {
  const w = world(), p = w.store.add(sara), r = await w.login(p), a = await w.open(r, p, { proxy_name: 'sara.tcp', proxy_type: 'tcp', remote_port: 22 }); assert.equal(a.content.remote_port, 20000);
  const come = i => { w.socks.push({ port: 20000, peer: `5.5.5.5:${i}`, quiet: 0 }); return w.engine.ask('NewUserConn', { user: { run_id: r.content.run_id }, proxy_name: 'sara.tcp', remote_addr: `5.5.5.5:${i}` }); };
  const all = await Promise.all(Array.from({ length: 13 }, (_, i) => come(i))); assert.equal(all.filter(x => !x.reject).length, 10); await w.engine.sys.cut(20000, '5.5.5.5:0'); assert.equal((await come(50)).reject, false); assert.equal((await come(51)).reject, true);
});
test('a password on an address', async () => {
  const w = world(), p = w.store.add(sara), r = await w.login(p); await w.open(r, p, { metas: { password: 'open sesame' } }); const at = c => w.engine.gate({ host: 'sara.ngrol.de', ip: '1.1.1.1', cookie: c }).status;
  assert.equal(at(), 401); assert.equal(w.engine.unlock('sara.ngrol.de', 'no', '1.1.1.1'), null); const c = `__Host-ngrol=${w.engine.unlock('sara.ngrol.de', 'open sesame', '1.1.1.1')}`; assert.equal(at(c), 200); assert.equal(at(c.slice(0, -2) + 'xx'), 401); w.later(13 * 3600_000); assert.equal(at(c), 401);
  for (let i = 0; i < 10; i++) w.engine.unlock('sara.ngrol.de', 'no', '2.2.2.2'); assert.equal(w.engine.unlock('sara.ngrol.de', 'open sesame', '2.2.2.2'), null);
});
test('the owner has no limits and may choose free names only', async () => {
  const w = world(), p = w.store.add({ name: 'owner', email: 'a@example.com', admin: true }); w.store.add(sara); const r = await w.login(p), a = await w.open(r, p, { subdomain: 'demo' }); assert.equal(a.content.subdomain, 'demo'); assert.equal(a.content.bandwidth_limit, undefined);
  for (const s of ['sara', 'store', 'sara-x', 'a.b']) assert.equal((await w.open(r, p, { proxy_name: `owner.${s}`, subdomain: s })).reject, true, s); assert.equal(w.engine.mayHaveCertificate('demo.ngrol.de'), true); assert.equal(w.engine.mayHaveCertificate('random.ngrol.de'), false); assert.equal(w.engine.mayHaveCertificate('a.sara.ngrol.de'), false);
});
test('the website: invite, sign in, owner only, no other site', async t => {
  const w = world(), owner = w.store.add({ name: 'owner', email: 'a@example.com', admin: true }), s = outside({ store: w.store, engine: w.engine, homes: ['frpc.ngrol.de'], files: import.meta.dirname }).listen(0, '127.0.0.1'), i = inside(w.engine).listen(0, '127.0.0.1'); t.after(() => { s.close(); i.close(); }); await new Promise(ok => setTimeout(ok, 50));
  const call = async (method, path, data, cookie, origin = 'https://frpc.ngrol.de') => { const r = await fetch(`http://127.0.0.1:${s.address().port}${path}`, { method, headers: { origin, ...(cookie && { cookie }) }, body: data && JSON.stringify(data) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], ...(await r.json().catch(() => ({}))) }; };
  const code = w.store.invite(owner.id); assert.equal((await call('POST', '/api/invite', { code, password: 'short' })).status, 400); const me = await call('POST', '/api/invite', { code, password: 'a long password' }); assert.equal(me.status, 200); assert.equal((await call('POST', '/api/invite', { code, password: 'a long password' })).status, 404);
  const made = await call('POST', '/api/admin/invite', sara, me.cookie); assert.equal(made.status, 200); assert.equal(made.person.state, 'invited'); assert.equal((await call('POST', '/api/admin/invite', { name: 'omar', email: 'o@example.com' }, me.cookie, 'https://sara.ngrol.de')).status, 403);
  const her = await call('POST', '/api/invite', { code: made.link.split('#')[1], password: 'another password' }); assert.equal((await call('GET', '/api/admin/people', null, her.cookie)).status, 403); assert.equal((await call('GET', '/api/me')).status, 401); assert.equal((await call('GET', '/api/me', null, her.cookie)).limits.addresses, 1);
  assert.equal((await call('POST', '/api/signin', { email: 'sara@example.com', password: 'wrong password' })).status, 401); assert.equal((await call('POST', '/api/signin', { email: 'SARA@example.com', password: 'another password' })).status, 200);
  const r = await w.login(w.store.byName('sara')); await w.open(r, sara); await call('POST', '/api/admin/block', { id: made.person.id, blocked: true }, me.cookie); assert.ok(w.cuts.includes(r.peer)); assert.equal((await call('GET', '/api/me', null, her.cookie)).status, 401); assert.equal((await w.login(w.store.byName('sara'))).reject, true); assert.equal((await call('POST', '/api/admin/block', { id: owner.id, blocked: true }, me.cookie)).status, 400);
  assert.equal((await call('POST', '/api/admin/limits', { id: made.person.id, limits: { speed: 500_000, traffic: null } }, me.cookie)).limits.traffic, null); assert.equal((await call('POST', '/api/admin/limits', { id: made.person.id, limits: { speed: -1 } }, me.cookie)).status, 400);
  for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/store.js', '/dl/../../store.js']) assert.equal((await fetch(`http://127.0.0.1:${s.address().port}${p}`)).status, 404, p);
  assert.equal((await fetch(`http://127.0.0.1:${s.address().port}/frp`, { method: 'POST', body: '{}' })).status, 404);
});
test('an address closed on the website stays closed, with the reason', async () => {
  const w = world(), p = w.store.add(sara), r = await w.login(p); await w.open(r, p); await w.engine.close(w.engine.of(p.id)[0]);
  const again = await w.login(p, { run_id: r.content.run_id }); assert.equal(again.reject, true); assert.match(again.reject_reason, /^ngrol: .*closed on the website/); assert.equal((await w.login(p)).reject, false);
});
test('two tunnels on one computer, for people whose limits allow it', async () => {
  const w = world(), p = w.store.add({ name: 'owner', email: 'a@example.com', admin: true }), one = await w.login(p), two = await w.login(p); assert.equal(two.reject, false);
  assert.equal((await w.open(one, p)).reject, false); assert.equal((await w.open(two, p, { proxy_name: 'owner.instructwin', subdomain: 'instructwin' })).content.subdomain, 'instructwin'); assert.match((await w.open(two, p)).reject_reason, /another window/);
  const s = w.store.add({ ...sara, limits: { addresses: 3 } }); assert.equal((await w.login(s)).reject, false); assert.equal((await w.login(s)).reject, false); assert.match((await w.login(s, { metas: { token: w.store.unbox(s.token_box), machine: 'm2' } })).reject_reason, /1 computer/);
});
test('addresses are under frp.ngrol.de, and nothing directly under ngrol.de', async () => {
  const w = world(['frp.ngrol.de']), p = w.store.add(sara), r = await w.login(p); await w.open(r, p);
  assert.equal(w.engine.gate({ host: 'sara.frp.ngrol.de', ip: '1.1.1.1' }).status, 200); assert.equal(w.engine.mayHaveCertificate('sara.frp.ngrol.de'), true);
  for (const h of ['sara.ngrol.de', 'frp.ngrol.de', 'store.frp.ngrol.de', 'a.sara.frp.ngrol.de', 'sara.frp.ngrol.de.evil.com']) { assert.equal(w.engine.gate({ host: h, ip: '1.1.1.1' }).status, 404, h); assert.equal(w.engine.mayHaveCertificate(h), false, h); }
});
test('a second domain: the same address, password and website on both', async t => {
  const w = world(['frp.ngrol.de', 'frp.ngroq.de']), p = w.store.add(sara), r = await w.login(p), a = await w.open(r, p, { custom_domains: ['store.ngroq.de'], metas: { password: 'open sesame' } });
  assert.equal(a.content.subdomain, 'sara'); assert.deepEqual(a.content.custom_domains, ['sara.frp.ngroq.de']);
  for (const z of ['ngrol.de', 'ngroq.de']) { const host = `sara.frp.${z}`, cookie = `__Host-ngrol=${w.engine.unlock(host, 'open sesame', '1.1.1.1')}`; assert.equal(w.engine.gate({ host }).status, 401); assert.equal(w.engine.gate({ host, cookie }).status, 200); assert.equal(w.engine.mayHaveCertificate(host), true); }
  for (const h of ['sara.ngroq.de', 'frp.ngroq.de', 'store.frp.ngroq.de', 'a.sara.frp.ngroq.de']) { assert.equal(w.engine.gate({ host: h }).status, 404, h); assert.equal(w.engine.mayHaveCertificate(h), false, h); }
  for (let i = 0; i < 10; i++) w.engine.unlock(`sara.frp.${i % 2 ? 'ngrol' : 'ngroq'}.de`, 'no', '2.2.2.2'); assert.equal(w.engine.unlock('sara.frp.ngroq.de', 'open sesame', '2.2.2.2'), null);
  const s = outside({ store: w.store, engine: w.engine, homes: ['frpc.ngrol.de', 'frpc.ngroq.de'], files: import.meta.dirname }).listen(0, '127.0.0.1'); t.after(() => s.close()); await new Promise(ok => s.once('listening', ok));
  const { request } = await import('node:http'), cookie = `__Host-session=${w.store.signIn(p.id)}`;
  const call = (method, path, host, origin) => new Promise((ok, no) => { const q = request({ port: s.address().port, host: '127.0.0.1', method, path, headers: { host, cookie, ...(origin && { origin }) } }, async res => { let b = ''; for await (const c of res) b += c; ok({ status: res.statusCode, ...JSON.parse(b) }); }); q.on('error', no); q.end(); });
  for (const z of ['ngrol.de', 'ngroq.de']) { const me = await call('GET', '/api/me', `frpc.${z}`); assert.equal(me.home, `frpc.${z}`); assert.equal(me.url, `https://sara.frp.${z}`); assert.equal(me.online[0].addresses[0].url, `https://sara.frp.${z}`); }
  assert.equal((await call('POST', '/api/me/token', 'frpc.ngroq.de', 'https://frpc.ngrol.de')).status, 403); assert.equal((await call('POST', '/api/me/token', 'frpc.ngroq.de', 'https://sara.frp.ngroq.de')).status, 403); assert.equal((await call('POST', '/api/me/token', 'frpc.ngroq.de', 'https://frpc.ngroq.de')).status, 200);
});
