// The ngrol website. Everything on screen is built as text and elements, never as HTML strings.
const app = document.getElementById('app'), say = document.getElementById('say');
const brand = location.hostname.endsWith('ngroq.de') ? 'ngroq' : 'ngrol'; document.title = brand;   // the site has the name of its domain; the command is ngroq on both
const SVG = 'http://www.w3.org/2000/svg';

function el(tag, props = {}, ...kids) {
  const [name, ...classes] = tag.split('.'), svg = ['svg', 'path', 'rect', 'text', 'g'].includes(name);
  const e = svg ? document.createElementNS(SVG, name) : document.createElement(name || 'div');
  if (classes.length) e.setAttribute('class', classes.join(' '));
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'value' || k === 'checked' || k === 'disabled') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false)); return e;
}
let sayTimer; const tell = t => { say.textContent = t; say.classList.add('on'); clearTimeout(sayTimer); sayTimer = setTimeout(() => say.classList.remove('on'), 2500); };

class Failed extends Error { constructor(text, status) { super(text); this.status = status; } }
async function ask(path, data) {
  let r; try { r = await fetch(`/api/${path}`, data === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); } catch { throw new Failed('No connection to the server.', 0); }
  const o = await r.json().catch(() => ({})); if (!r.ok) throw new Failed(o.error ?? 'Something went wrong.', r.status); return o;
}

// ---- how things are written
const MB = 1e6, GB = 1e9;
const plain = n => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const size = b => b >= GB ? `${plain(b / GB)} GB` : b >= MB || b === 0 ? `${plain(Math.round(b / MB * (b < 10 * MB ? 10 : 1)) / (b < 10 * MB ? 10 : 1))} MB` : `${plain(Math.max(1, Math.round(b / 1000)))} KB`;
const speed = b => b >= MB ? `${plain(b / MB)} MB/s` : `${plain(b / 1000)} KB/s`;
const longs = ms => { const m = Math.max(0, Math.floor(ms / 60000)), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? `${d} d ${h % 24} h` : h ? `${h} h ${m % 60} min` : m ? `${m} min` : 'Less than a minute'; };
const date = (t, o) => new Date(t).toLocaleDateString('en-GB', o);
const when = t => { const at = new Date(t), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5), clock = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); return `${days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date(t, { day: 'numeric', month: 'short' })} ${clock}`; };
const ago = t => Date.now() - t < 60000 ? 'Now' : Date.now() - t < 864e5 ? `${longs(Date.now() - t)} ago` : date(t, { day: 'numeric', month: 'short' });
const system = os => ({ windows: 'Windows', linux: 'Linux', darwin: 'Mac' })[os] ?? os;
const atATime = n => n === null ? 'No limit' : `${plain(n)} at a time`;
const usedOf = p => p.limits.traffic === null ? `${size(p.month.bytes)}, no limit` : `${size(p.month.bytes)} of ${size(p.limits.traffic)}`;

// ---- parts
const logo = link => el(link ? 'a.logo' : 'span.logo', link ? { href: '/' } : {}, el('img', { src: '/icon.svg', alt: '' }), brand);
const card = (title, extra, ...kids) => el('section.card', {}, title && el('div.title', {}, el('h2', {}, title), extra), ...kids);
const pairs = list => el('dl', {}, list.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd.num', {}, v))));
function meter(p) { if (p.limits.traffic === null) return null; const part = p.limits.traffic ? Math.min(1, p.month.bytes / p.limits.traffic) : 1, bar = el('i'); bar.style.width = `${Math.max(part * 100, p.month.bytes ? 2 : 0)}%`; return el(part > .95 ? 'div.meter.over' : 'div.meter', {}, bar); }
const button = (label, kind, run) => { const b = el(`button${kind ? `.${kind}` : ''}`, { type: 'button', onclick: async () => { b.disabled = true; try { await run(b); } catch (e) { fail(e); } finally { b.disabled = false; } } }, label); return b; };
async function copy(text, b) { await navigator.clipboard.writeText(text); const was = b.textContent; b.textContent = 'Copied'; setTimeout(() => { b.textContent = was; }, 1500); }
function fail(e) { if (e.status === 401) { me = null; return void draw(); } tell(e.message); if (!(e instanceof Failed)) console.error(e); }

function field(label, props, hint) { const id = `f${Math.random().toString(36).slice(2)}`; const input = el('input', { id, type: 'text', required: true, ...props }); return { input, box: el('div.field', {}, el('label', { for: id }, label), input, hint && el('p', {}, hint)) }; }
function form(kids, label, send) {
  const wrong = el('p.error', { role: 'alert', hidden: true }), go = el('button.main.full', { type: 'submit' }, label);
  return el('form', { onsubmit: async e => { e.preventDefault(); go.disabled = true; wrong.hidden = true; try { await send(); } catch (x) { wrong.textContent = x.message; wrong.hidden = false; } finally { go.disabled = false; } } }, kids, wrong, go);
}
function dialog(...kids) { const d = el('dialog', { onclose: () => d.remove() }, ...kids); document.body.append(d); d.showModal(); return d; }
const sure = (title, text, label, run) => { const d = dialog(el('h2', {}, title), el('p.muted', {}, text), el('div.buttons', {}, button(label, 'danger', async () => { await run(); d.close(); }), button('Cancel', '', () => d.close()))); };
function linkBox(name, link) { const d = dialog(el('h2', {}, `Send this link to ${name}`), el('p.muted', {}, 'It works once, for 7 days.'), el('code', {}, link), el('div.buttons', {}, button('Copy', 'main', b => copy(link, b)), button('Done', '', () => d.close()))); }

function online(p, close) {
  const open = p.online.flatMap(s => s.addresses.length ? s.addresses.map(a => ({ s, a })) : [{ s }]);
  const c = card('Online now', null, open.length ? open.map(({ s, a }) => el('div.online', {},
    a ? [el('div.address', {}, el('span.dot'), a.kind === 'http' ? el('a', { href: a.url, target: '_blank', rel: 'noreferrer' }, a.url) : el('span', {}, a.url)), el('p.muted', {}, a.kind === 'http' ? `Web address, ${a.password ? 'with a password' : 'no password'}` : 'TCP address')] : el('p.muted', {}, 'Connected, no open address'),
    pairs([['Computer', [s.computer || 'Unknown', system(s.os)].filter(Boolean).join(', ')], ['IP address', s.ip], ['Online for', longs(Date.now() - s.started)], ...(a?.kind === 'http' ? [['Requests', plain(a.requests)]] : [])]), a && button('Close', '', () => close(a)))) : el('p.muted', {}, 'No tunnel is open.'));
  c.classList.add('online-card'); return c;
}
function limitsCard(p) {
  const l = p.limits, c = card('Your limits', null, el('div', {}, pairs([['Traffic this month', usedOf(p)]]), meter(p) ?? el('br')),
    pairs([['Speed', l.speed === null ? 'No limit' : speed(l.speed)], ['Web requests', l.requests === null ? 'No limit' : `${plain(l.requests)} a minute`], ['Addresses', atATime(l.addresses)], ['Computers', atATime(l.computers)], ['TCP connections', atATime(l.connections)]]));
  c.classList.add('limits-card'); return c;
}
function chart(days) {
  const all = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10)), have = new Map(days.map(d => [d.day, d.down + d.up])), data = all.map(d => have.get(d) ?? 0);
  const steps = [1, 2, 5].flatMap(n => [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(e => n * 10 ** e)).sort((a, b) => a - b), step = steps.find(s => s * 3 >= Math.max(...data, 3 * MB)), top = step * 3;
  const small = innerWidth <= 640, W = small ? 310 : 672, H = small ? 120 : 180, right = small ? 52 : 64, w = W - right, each = w / 30, name = d => date(`${d}T12:00:00Z`, { day: 'numeric', month: 'short' }), note = el('span.muted.small.num', {}, 'Last 30 days');
  const svg = el('svg.chart', { viewBox: `0 0 ${W} ${H + 36}`, role: 'img', 'aria-label': `Traffic each day for the last 30 days, ${size(data.reduce((a, b) => a + b, 0))} in total` });
  for (let i = 0; i < 4; i++) { const y = 8 + H - H * i / 3; svg.append(el('rect.line', { x: 0, y, width: w, height: 1 }), el('text', { x: w + 10, y: y + 4 }, i ? size(step * i) : '0')); }
  const bars = data.map((v, i) => { const h = Math.max(v ? 2 : 0, H * v / top), x = i * each + 2, bw = each - 4, r = Math.min(4, h), y = 8 + H - h; return el('path.bar', { d: h ? `M${x} ${8 + H}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bw - r}Q${x + bw} ${y} ${x + bw} ${y + r}V${8 + H}Z` : 'M0 0' }); });
  svg.append(...bars); for (const i of small ? [0, 14, 29] : [0, 10, 20, 29]) svg.append(el('text', { x: i ? i * each + each / 2 : 0, y: H + 30, 'text-anchor': i === 29 ? 'end' : i ? 'middle' : 'start', ...(i === 29 && { x: w }) }, name(all[i])));
  // pointing at a day shows its number in the card's corner
  const read = i => { svg.classList.toggle('reading', i !== null); bars.forEach((b, n) => b.classList.toggle('on', n === i)); note.textContent = i === null ? 'Last 30 days' : `${name(all[i])}: ${size(data[i])}`; };
  svg.append(...data.map((_, i) => el('rect.hit', { x: i * each, y: 0, width: each, height: H + 8, onpointerenter: () => read(i) }))); svg.addEventListener('pointerleave', () => read(null));
  return card('Traffic each day', note, svg);
}
function history(list) {
  const c = card('History', null, list.length ? el('div.scroll', {}, el('table', {}, el('thead', {}, el('tr', {}, ['Computer', 'Address', 'Started', 'Time online'].map(t => el('th', {}, t)), el('th.right', {}, 'Traffic'))),
    el('tbody', {}, list.map(s => el('tr', {}, el('td', {}, s.computer || 'Unknown'), el('td.mono', {}, [...new Set(s.addresses.map(a => a.url.replace('https://', '')))].join(', ') || 'None'), el('td', {}, when(s.started)), el('td', {}, s.ended ? longs(s.ended - s.started) : el('span.at.good', {}, el('span.dot'), 'Online')), el('td.right.num', {}, size(s.bytes))))))) : el('p.muted', {}, 'Nothing yet.'));
  c.classList.add('all'); return c;
}

const LIMITS = [['traffic', 'Traffic each month', 'MB', MB], ['speed', 'Speed', 'KB/s', 1000], ['requests', 'Web requests a minute', '', 1], ['addresses', 'Addresses at a time', '', 1], ['computers', 'Computers at a time', '', 1], ['connections', 'TCP connections at a time', '', 1]];
function limitForm(values, save, extra) {
  const rows = LIMITS.map(([key, label, unit, by]) => {
    const id = `l-${key}`, v = values[key], input = el('input', { id, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: v === null ? '' : String(v / by), disabled: v === null });
    const none = el('input', { type: 'checkbox', checked: v === null, 'aria-label': `No limit for: ${label}`, onchange: () => { input.disabled = none.checked; if (!none.checked) input.focus(); } });
    const read = () => { if (none.checked) return null; const n = Number(input.value.replace(/[\s,]/g, '')) * by; if (!input.value.trim() || !Number.isFinite(n) || n < (key === 'traffic' ? 0 : 1)) { input.focus(); throw new Failed(`Check the number for "${label}".`); } return Math.round(n); };
    return { key, read, box: el('div.limit', {}, el('label', { for: id }, label), el('div.value', {}, input, unit && el('span', {}, unit)), el('label.none', {}, none, 'No limit')) };
  });
  return [rows.map(r => r.box), el('div.buttons', {}, button('Save', 'main', async () => { await save(Object.fromEntries(rows.map(r => [r.key, r.read()]))); tell('Saved.'); }), extra)];
}

// ---- pages
let me = null, timer, turn = 0;
const shutAll = () => document.querySelectorAll('dialog').forEach(d => d.close());
const go = path => { window.history.pushState(null, '', path); shutAll(); draw(); };
addEventListener('popstate', () => { shutAll(); draw(); });
document.addEventListener('click', e => { const a = e.target.closest('a[href^="/"]'); if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey && !a.target) { e.preventDefault(); go(a.getAttribute('href')); } });
const gate = (...kids) => app.replaceChildren(el('div.gate', {}, logo(), ...kids));

function signIn() {
  document.title = `Sign in - ${brand}`; const email = field('Email', { type: 'email', autocomplete: 'username' }), pass = field('Password', { type: 'password', autocomplete: 'current-password' });
  gate(el('section.card', {}, el('h1', {}, 'Sign in'), form([email.box, pass.box], 'Sign in', async () => { await ask('signin', { email: email.input.value, password: pass.input.value }); await draw(); })), el('p.muted', {}, 'No account? Ask the owner of this server for an invite.')); email.input.focus();
}
async function invite() {
  document.title = `Invite - ${brand}`; const code = location.hash.slice(1); let p; try { p = await ask(`invite?code=${encodeURIComponent(code)}`); } catch (e) { return gate(el('section.card', {}, el('h1', {}, 'This link doesn\'t work'), el('p.muted', {}, e.message))); }
  const email = field('Email', { type: 'email', autocomplete: 'username', value: p.email, readonly: !!p.email }), pass = field('Password', { type: 'password', autocomplete: 'new-password', minlength: 10 }, 'At least 10 characters');
  gate(el('section.card', {}, el('h1', {}, `Welcome, ${p.name}`), el('p.muted', {}, 'Your address will be ', el('span.mono', {}, `${p.name}.${p.zone}`)), form([email.box, pass.box], 'Start', async () => { await ask('invite', { code, email: email.input.value, password: pass.input.value }); go('/'); }), el('p.muted.small.foot', {}, 'This link works once, for 7 days.'))); (p.email ? pass : email).input.focus();
}
function frame(tab, ...kids) {
  const tabs = me.admin && el('nav', { 'aria-label': 'Pages' }, [['/', 'My tunnel'], ['/users', 'Users'], ['/limits', 'Limits']].map(([href, t]) => el('a', { href, 'aria-current': t === tab ? 'page' : null }, t)));
  app.replaceChildren(el('header.top', {}, el('div', {}, logo(true), tabs, el('span.who', {}, me.name), el('div.out', {}, button('Sign out', '', async () => { await ask('signout', {}); me = null; go('/'); })))), el('main', {}, ...kids)); document.title = `${tab} - ${brand}`;
}
const bones = (...heights) => heights.map(h => { const b = el('div.card.bone'); b.style.height = `${h}px`; return b; });

let os = /Linux|X11/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent) ? 'Linux' : 'Windows';
function connect(p) {
  const box = el('div'), seg = el('div.seg'), install = { Windows: ['Install, in PowerShell', `irm https://${p.home}/install.ps1 | iex`], Linux: ['Install', `curl -fsSL https://${p.home}/install.sh | sh`] };
  const step = (n, t, shown, get) => el('div.step', {}, el('p', {}, `${n}. ${t}`), el('div', {}, el('code', { tabindex: 0 }, shown), button('Copy', '', async b => copy(await get(), b))));
  const fill = () => { seg.replaceChildren(...['Windows', 'Linux'].map(o => el('button', { type: 'button', 'aria-pressed': String(o === os), onclick: () => { os = o; fill(); } }, o))); const [t, c] = install[os];
    box.replaceChildren(step(1, t, c, () => c), step(2, 'Sign in with your token', `ngroq login ngr_${'•'.repeat(24)}`, async () => `ngroq login ${(await ask('me/token')).token}`), step(3, 'Open a port', 'ngroq 3000', () => 'ngroq 3000')); };
  fill(); const c = card('Connect a computer', seg, box, el('p.muted.phone', {}, 'Open this page on the computer you want to connect, and copy the commands.')); c.classList.add('connect-card'); return c;
}
// A page that keeps itself up to date: `fixed` parts are made once, the others are drawn again every few seconds.
async function live(tab, load, build) {
  const mine = ++turn; let data = await load(); if (mine !== turn) return; const parts = build(data), at = {}; frame(tab, ...parts.around({ put: (k, f) => at[k] = f(data) }));
  const again = async () => { clearTimeout(timer); if (mine !== turn) return; try { if (!document.hidden) { data = await load(); if (mine !== turn) return; for (const [k, f] of Object.entries(parts.changing)) { const text = JSON.stringify(f.of ? f.of(data) : data); if (at[k] && at[k].was !== text) { const n = f.make(data); n.was = text; at[k].replaceWith(n); at[k] = n; } } } } catch (e) { if (e.status === 401) return fail(e); } timer = setTimeout(again, 5000); };
  clearTimeout(timer); timer = setTimeout(again, 5000); return again;
}
function home() {
  let again; const shut = async a => { await ask('me/close', { id: a.id }); await again?.(); };
  const changing = { online: { make: p => online(p, shut) }, limits: { of: p => [p.limits, p.month], make: limitsCard }, chart: { of: p => p.days, make: p => chart(p.days) }, history: { of: p => p.history, make: p => history(p.history) } };
  return live('My tunnel', () => ask('me'), p => ({ changing, around: ({ put }) => [el('div.grid', {}, connect(p), put('online', changing.online.make), put('chart', changing.chart.make), put('limits', changing.limits.make), put('history', changing.history.make)),
    el('div.head', { }, el('span.muted', {}, 'Token lost or shared by mistake?'), button('Replace', '', () => sure('Replace your token?', 'The old token stops working at once. You sign in again on your computer with the new one.', 'Replace', async () => { await ask('me/token', {}); tell('You have a new token. Copy step 2 again.'); })))] })).then(f => { again = f; const h = app.querySelector('main > .head'); if (h) h.style.margin = '20px 0 0'; });
}
function users() {
  const rows = d => el('section.card.people', {}, el('div.scroll', {}, el('table', {}, el('thead', {}, el('tr', {}, ['Name', 'Address', 'Computer', 'Traffic this month', 'Limits'].map(t => el('th', {}, t)), el('th.go'))), el('tbody', {}, d.people.map(p => {
    const open = p.online.flatMap(s => s.addresses), own = Object.keys(p.own).length, href = `/users/${p.id}`;
    return el('tr', { onclick: e => { if (!e.target.closest('a')) go(href); } }, el('td', {}, el('a.name', { href }, p.name), el('div.muted.small', {}, p.email)),
      el('td', {}, p.state === 'blocked' ? el('span.bad', {}, 'Blocked') : p.online.length ? (open.length ? open.map(a => el('div.at.mono', {}, el('span.dot'), a.url.replace('https://', ''))) : el('div.at', {}, el('span.dot'), 'Connected')) : el('span.muted', {}, p.state === 'invited' ? 'Invited, not joined yet' : 'Offline')),
      el('td', {}, p.online.map(s => s.computer).join(', ')), el('td.num', {}, usedOf(p), meter(p)), el('td', {}, own ? 'Own' : el('span.muted', {}, p.admin ? 'None' : 'Default')), el('td.go', {}, arrow('M9 6l6 6l-6 6')));
  })))));
  const tiles = d => el('div.tiles', {}, [['Online now', `${d.people.filter(p => p.online.length).length} of ${d.people.length}`], ['Open addresses', d.people.flatMap(p => p.online.flatMap(s => s.addresses)).length], ['Traffic this month', size(d.people.reduce((n, p) => n + p.month.bytes, 0))]].map(([k, v]) => el('section.card', {}, el('span.muted', {}, k), el('b.num', {}, String(v)))));
  const changing = { tiles: { make: tiles }, rows: { make: rows } };
  return live('Users', () => ask('admin/people'), () => ({ changing, around: ({ put }) => [el('div.head', {}, el('h1', {}, 'Users'), el('div.end', {}, button('Invite', 'main', inviteUser))), put('tiles', tiles), put('rows', rows)] }));
}
const arrow = d => el('svg', { width: 24, height: 24, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, el('path', { d, fill: 'none', stroke: '#5A6270', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
function inviteUser() {
  const name = field('Name', { autocomplete: 'off', maxlength: 20, autocapitalize: 'none', spellcheck: 'false' }, 'Small letters and digits. It can\'t be changed later.'), email = field('Email', { type: 'email', autocomplete: 'off' });
  const f = form([name.box, email.box, el('p.muted.field', {}, 'Default limits apply. You can change them after.')], 'Invite', async () => { const r = await ask('admin/invite', { name: name.input.value, email: email.input.value }); d.close(); linkBox(r.person.name, r.link); draw(); });
  const send = f.querySelector('button'); send.classList.remove('full'); const row = el('div.buttons', {}); send.replaceWith(row); row.append(send, button('Cancel', '', () => d.close())); const d = dialog(el('h2', {}, 'Invite a user'), f);
}
function person(id) {
  let again; const shut = async a => { await ask('admin/close', { id: a.id }); await again?.(); };
  const visitors = p => card('Visitors', null, p.visits.length ? el('div.scroll', {}, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'IP address'), el('th.right', {}, 'Visits'), el('th.right', {}, 'Last'))), el('tbody', {}, p.visits.slice(0, 8).map(v => el('tr', {}, el('td.mono', {}, v.ip), el('td.right.num', {}, plain(v.count)), el('td.right.muted', {}, ago(v.last))))))) : el('p.muted', {}, 'Nobody yet.'));
  const used = p => el('section.card', {}, pairs([['Traffic this month', usedOf(p)]]), meter(p));
  const title = p => el('div.head', {}, el('h1', {}, p.name), el('span.muted', {}, `${p.email}, ${p.state === 'invited' ? 'invited' : 'joined'} ${date(p.created, { day: 'numeric', month: 'long' })}`), p.state === 'blocked' && el('span.bad', {}, 'Blocked'), el('div.end', {}, button('New link', '', async () => linkBox(p.name, (await ask('admin/link', { id: p.id })).link)),
    p.id !== me.id && [p.state === 'blocked' ? button('Unblock', '', async () => { await ask('admin/block', { id: p.id, blocked: false }); await again?.(); }) : button('Block', 'danger', () => sure(`Block ${p.name}?`, 'Their tunnels close at once, and they can\'t sign in until you unblock them.', 'Block', async () => { await ask('admin/block', { id: p.id, blocked: true }); await again?.(); })),
      button('Remove', 'danger', () => sure(`Remove ${p.name}?`, 'Their account, history and name are deleted. This can\'t be undone.', 'Remove', async () => { await ask('admin/remove', { id: p.id }); go('/users'); }))]));
  const changing = { title: { of: p => [p.state, p.email], make: title }, online: { make: p => online(p, shut) }, used: { of: p => [p.month, p.limits], make: used }, chart: { of: p => p.days, make: p => chart(p.days) }, visitors: { of: p => p.visits, make: visitors }, history: { of: p => p.history, make: p => history(p.history) } };
  const limits = (p, defaults) => { const c = card('Limits', null, limitForm(p.limits, async all => { const own = p.admin ? all : Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== defaults[k])); Object.assign(p, await ask('admin/limits', { id: p.id, limits: own })); await again?.(); }, button('Default', '', async () => { const n = await ask('admin/limits', { id: p.id, limits: {} }); c.replaceWith(limits({ ...p, ...n }, defaults)); tell('Default limits are back.'); await again?.(); }))); return c; };
  return live('Users', () => ask(`admin/person?id=${id}`), p => ({ changing, around: ({ put }) => { const spot = el('div.card.bone'); ask('admin/people').then(d => spot.replaceWith(limits(p, d.defaults)), fail);
    return [el('a.back', { href: '/users' }, arrow('M15 6l-6 6l6 6'), 'Users'), put('title', title), el('div.grid', {}, spot, el('div.stack', {}, put('online', changing.online.make), put('used', used)), put('chart', changing.chart.make), put('visitors', visitors), put('history', changing.history.make))]; } })).then(f => { again = f; });
}
async function defaults() {
  const mine = ++turn; clearTimeout(timer); const d = await ask('admin/people'); if (mine !== turn) return; const c = card(null, null, limitForm(d.defaults, all => ask('admin/defaults', { limits: all }))); c.style.maxWidth = '720px';
  frame('Limits', el('div.head', {}, el('h1', {}, 'Default limits')), el('p.muted.lead', {}, 'For every user, unless you give them their own. You have no limits yourself.'), c); app.querySelector('.lead').style.margin = '-12px 0 20px';
}
async function draw() {
  clearTimeout(timer); const path = location.pathname, mine = ++turn;
  if (path === '/invite') return invite();
  try {
    if (!me) { me = await ask('me'); if (mine !== turn) return; }
    const one = /^\/users\/(\d+)$/.exec(path); frame(!me.admin || path === '/' ? 'My tunnel' : path === '/limits' ? 'Limits' : 'Users', el('div.grid', {}, bones(336, 336, 304, 304)));
    await (!me.admin ? home() : one ? person(one[1]) : path === '/users' ? users() : path === '/limits' ? defaults() : home());
  } catch (e) { if (e.status === 401) { me = null; return signIn(); } if (me) frame('My tunnel', el('section.card', {}, el('p', { role: 'alert' }, e.message), el('div.buttons', {}, button('Try again', '', draw)))); else gate(el('section.card', {}, el('p', { role: 'alert' }, e.message), el('div.buttons', {}, button('Try again', '', draw)))); if (!(e instanceof Failed)) console.error(e); }
}
draw();
