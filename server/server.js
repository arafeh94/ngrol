import { readFileSync } from 'node:fs';
import { Store } from './store.js';
import { Engine } from './engine.js';
import { Hosting } from './hosting.js';
import { inside, outside } from './web.js';

const env = process.env, zone = env.ZONE ?? 'ngrol.de', home = `frpc.${zone}`, frpPort = Number(env.FRP_PORT ?? 7000);
const store = new Store(env.DATA ?? '/var/lib/ngrol/ngrol.db', readFileSync(env.KEY ?? '/etc/ngrol/key').subarray(0, 32));

if (process.argv[2] === 'owner') {              // server.js owner <name> <email>: the first account, or a new link for it
  const [, , , name, email] = process.argv, p = store.byName(name) ?? store.add({ name, email, admin: true });
  console.log(`https://${home}/invite#${store.invite(p.id)}`); process.exit(0);
}
const hosting = new Hosting(env.HOSTING ?? '/var/lib/ngrol/hosting.txt'); hosting.refresh(); setInterval(() => hosting.refresh(), 24 * 3600_000).unref();
const engine = new Engine(store, { zone: `frp.${zone}`, frpPort, hosting });
inside(engine).listen(Number(env.INSIDE ?? 9100), '127.0.0.1'); outside({ store, engine, home, files: env.FILES ?? new URL('./site', import.meta.url).pathname, frp: { host: home, port: frpPort } }).listen(Number(env.OUTSIDE ?? 9101), '127.0.0.1');
const meter = async () => { try { await engine.meter(); } catch (e) { console.error('meter', e); } setTimeout(meter, 5000); }; meter();
setInterval(() => store.tidy(), 6 * 3600_000).unref(); store.tidy();
console.log(`ngrol ready for *.frp.${zone}`);
