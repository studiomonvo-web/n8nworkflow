// T2 redo: Bing overlap with proper ck/a redirect decoding.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
function parseCSV(text) {
  const rows = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c; }
    else if (c === '"') inQ = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (row.length || cell) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ''])));
}
const normUrl = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '')).toLowerCase(); } catch { return ''; } };
function decodeBingHref(href) {
  try {
    const u = new URL(href.replace(/&amp;/g, '&'));
    if (u.hostname.endsWith('bing.com') && u.pathname.includes('/ck/a')) {
      const raw = u.searchParams.get('u') || '';
      const b64 = raw.replace(/^a1/, '').replace(/-/g, '+').replace(/_/g, '/');
      const decoded = Buffer.from(b64 + '='.repeat((4 - (b64.length % 4)) % 4), 'base64').toString('utf8');
      if (decoded.startsWith('http')) return decoded;
    }
    return href;
  } catch { return href; }
}
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36';
const stamp = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const rows = parseCSV(fs.readFileSync(path.join(ROOT, 'data', `harga-surabaya-${stamp}.csv`), 'utf8'));
const byQuery = {};
for (const r of rows) (byQuery[r.query] ??= []).push(r);
let hits = 0, total = 0; const perQuery = [];
for (const q of Object.keys(byQuery)) {
  const res = await fetch('https://www.bing.com/search?q=' + encodeURIComponent(q) + '&count=20', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  const html = await res.text();
  const found = new Set();
  for (const m of html.matchAll(/href="(https?:\/\/[^"]+)"/g)) {
    const decoded = decodeBingHref(m[1].replace(/&amp;/g, '&'));
    try { const h = new URL(decoded).hostname; if (!/(bing\.com|microsoft\.com)/.test(h)) found.add(normUrl(decoded)); } catch {}
  }
  const serp = new Set(byQuery[q].map((r) => normUrl(r.link)));
  const inter = [...serp].filter((u) => found.has(u));
  hits += inter.length; total += serp.size;
  const serpDomains = new Set([...serp].map((u) => u.split('/')[0]));
  const foundDomains = new Set([...found].map((u) => u.split('/')[0]));
  const domainHits = [...serpDomains].filter((d) => foundDomains.has(d));
  perQuery.push({ query: q, overlap: inter.length, serpapi: serp.size, bingLinks: found.size, http: res.status, domainOverlap: `${domainHits.length}/${serpDomains.size}`, bingDomains: [...foundDomains].slice(0, 8) });
  console.log(`[T2-BingFix] "${q.slice(0, 45)}" exact ${inter.length}/${serp.size} domain ${domainHits.length}/${serpDomains.size} bingLinks=${found.size} HTTP${res.status} domains=${[...foundDomains].slice(0, 6).join(',')}`);
}
console.log('BING_RESULT ' + JSON.stringify({ hits, total, accuracyPct: total ? Math.round((hits / total) * 100) : 0, perQuery }));
