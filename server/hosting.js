// The networks of hosting companies, where nearly all bots live. The public list is fetched every day and kept beside the database.
// Without a usable list nobody is turned away.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

const LIST = 'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/datacenter/ipv4.txt';
const number = ip => { const p = String(ip).split('.'); if (p.length !== 4) return null; let n = 0; for (const x of p) { if (!/^\d{1,3}$/.test(x) || +x > 255) return null; n = n * 256 + +x; } return n; };

export function read(text) {
  const list = [];
  for (const line of text.split('\n')) {
    const m = /^([\d.]+)\/(\d{1,2})\s*$/.exec(line), n = m && number(m[1]); if (n === null || +m[2] < 8 || +m[2] > 32) continue;
    const size = 2 ** (32 - m[2]), from = n - n % size; list.push([from, from + size - 1]);
  }
  list.sort((a, b) => a[0] - b[0]); const out = [];
  for (const r of list) { const last = out.at(-1); if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]); else out.push(r); }
  return out;
}

export class Hosting {
  constructor(file) { this.file = file; this.ranges = []; try { this.take(readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.error('hosting networks', e.message); } }
  // A list that is cut short, or that covers much more of the internet than hosting does, is not used.
  take(text) {
    const r = read(text), share = r.reduce((n, [a, b]) => n + b - a + 1, 0) / 2 ** 32; if (r.length < 5000 || share > 0.25) throw new Error(`not a usable list: ${r.length} networks, ${Math.round(share * 100)}% of all addresses`);
    this.ranges = r;
  }
  async refresh() {
    try {
      const a = await fetch(LIST, { signal: AbortSignal.timeout(30_000) }); if (!a.ok) throw new Error(`the list answered ${a.status}`);
      const text = await a.text(); this.take(text); writeFileSync(`${this.file}.new`, text); renameSync(`${this.file}.new`, this.file); console.log(`hosting networks: ${this.ranges.length}`);
    } catch (e) { console.error('hosting networks', e.message); }
  }
  has(ip) {
    const n = number(ip); if (n === null) return false; let lo = 0, hi = this.ranges.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1, [a, b] = this.ranges[mid]; if (n < a) hi = mid - 1; else if (n > b) lo = mid + 1; else return true; }
    return false;
  }
}
