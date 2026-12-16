// T4: DuckDuckGo Lite overlap check (run on the Instabox box — different egress IP than local PC).
// Usage: node ddg-check.mjs <csv-path>
import fs from 'node:fs';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36';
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
const rows = parseCSV(fs.readFileSync(process.argv[2] || 'harga-surabaya-2026-12-16.csv', 'utf8'));
const byQuery = {};
for (const r of rows) (byQuery[r.query] ??= []).push(r);
let hits = 0, total = 0; const perQuery = [];
for (const q of Object.keys(byQuery)) {
  try {
    const res = await fetch('https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(q), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) });
    const html = await res.text();
    const blocked = /anomaly|captcha|challenge/i.test(html.slice(0, 8000));
    const found = new Set();
    for (const m of html.matchAll(/class="result-link" href="([^"]+)"/g)) {
      let u = m[1].replace(/&amp;/g, '&');
      try { const parsed = new URL(u); u = parsed.searchParams.get('uddg') || u; } catch {}
      found.add(normUrl(u));
    }
    const serp = new Set(byQuery[q].map((r) => normUrl(r.link)));
    const inter = [...serp].filter((u) => found.has(u));
    hits += inter.length; total += serp.size;
    perQuery.push({ query: q, overlap: inter.length, serpapi: serp.size, ddgResults: found.size, http: res.status, blocked });
    console.log(`[T4-DDG] "${q.slice(0, 45)}" overlap ${inter.length}/${serp.size} ddgLinks=${found.size} HTTP${res.status} blocked=${blocked}`);
  } catch (e) {
    perQuery.push({ query: q, overlap: 0, serpapi: byQuery[q].length, error: String(e.message).slice(0, 100) });
    console.log(`[T4-DDG] "${q.slice(0, 45)}" ERROR ${e.message}`);
  }
}
console.log('DDG_RESULT ' + JSON.stringify({ hits, total, accuracyPct: total ? Math.round((hits / total) * 100) : 0, perQuery }));
