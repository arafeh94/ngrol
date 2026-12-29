// The website with sample people, for looking at it on this computer: node tools/demo.js <cert.pem> <key.pem> [port]
import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { Store, day } from '../server/store.js';
import { Engine } from '../server/engine.js';
import { outside } from '../server/web.js';

const [, , cert, key, port = '9443'] = process.argv, store = new Store(':memory:', randomBytes(32)), socks = [];
const sys = { open: async () => socks.map(s => ({ ...s })), cut: async (p, peer) => { const i = socks.findIndex(s => s.peer === peer); if (i >= 0) socks.splice(i, 1); } };
const engine = new Engine(store, { zones: ['frp.ngrol.de'], sys }), home = `localhost:${port}`;
const owner = store.add({ name: 'owner', email: 'owner@ngrol.de', admin: true }), [sara, lina, omar, yousef] = ['sara', 'lina', 'omar', 'yousef'].map(name => store.add({ name, email: `${name}@example.com` }));
for (const p of [sara, lina, yousef]) await store.setPassword(p.id, 'a long password');
[0, 0, 4, 9, 6, 0, 0, 12, 18, 7, 11, 3, 0, 0, 16, 22, 9, 14, 5, 0, 2, 13, 19, 25, 8, 6, 0, 10, 17, 15].forEach((mb, i) => mb && store.run('INSERT INTO usage (person, day, down, up, requests) VALUES (?,?,?,?,?)', sara.id, day(Date.now() - (29 - i) * 864e5), mb * 9e5, mb * 1e5, mb * 40));
store.use(lina.id, { down: 498e6 }); store.run('UPDATE people SET limits = ?, state = ? WHERE id = ?', '{"traffic":2000000000}', 'blocked', yousef.id);
let n = 50000; const start = async (p, computer, ip, type = 'http', name = '') => {
  const peer = `${ip}:${++n}`; socks.push({ port: 7000, peer, down: 0, up: 0, quiet: 10 });
  const r = await engine.ask('Login', { user: p.name, client_address: peer, hostname: computer, os: 'windows', metas: { token: store.unbox(store.person(p.id).token_box), machine: computer } });
  return engine.ask('NewProxy', { user: { run_id: r.content.run_id }, proxy_name: `${p.name}.${type}`, proxy_type: type, subdomain: name });
};
await start(owner, 'DESKTOP-PC', '10.1.1.1', 'http', 'demo'); await start(sara, 'SARA-LAPTOP', '82.114.20.7'); await start(lina, 'LINA-PC', '91.186.4.20');
for (let i = 0; i < 60; i++) engine.gate({ host: 'sara.frp.ngrol.de', ip: `185.12.88.${i % 4}` });
const web = outside({ store, engine, homes: [home], files: fileURLToPath(new URL('../server/site', import.meta.url)) });
createServer({ cert: readFileSync(cert), key: readFileSync(key) }, (req, res) => web.emit('request', req, res)).listen(Number(port), '127.0.0.1', () => console.log(JSON.stringify({ owner: store.invite(owner.id), omar: store.invite(omar.id), sara: sara.id, yousef: yousef.id })));
