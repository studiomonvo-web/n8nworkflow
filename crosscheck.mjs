// Cross-check SerpApi (Google) results against 10 other tools/sources.
// Output: data/crosscheck-<date>.json + .md summary in console.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const env = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
const apiKey = env.match(/^SERPAPI_API_KEY=(.+)$/m)?.[1]?.trim();
const stamp = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const csvPath = path.join(ROOT, 'data', `harga-surabaya-${stamp}.csv`);

function parseCSV(text) {
  const rows = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
      else cell += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (row.length || cell) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ''])));
}
const normUrl = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '')).toLowerCase(); } catch { return ''; } };
async function fetchPage(url, timeout = 25000) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' }, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
    const text = await res.text();
    return { status: res.status, finalUrl: res.url, len: text.length, text, error: null };
  } catch (e) { return { status: 0, finalUrl: url, len: 0, text: '', error: String(e.message || e).slice(0, 120) }; }
}
function trimNum(n) { return String(Math.round(n * 100) / 100).replace('.', ','); }
function priceVariants(rp) {
  const v = new Set([Number(rp).toLocaleString('id-ID'), String(rp)]);
  if (rp >= 1e9) { const m = rp / 1e9; v.add(`${trimNum(m)} M`); v.add(`${trimNum(m)}M`); v.add(`${trimNum(m)} Milyar`); v.add(`${String(m).replace('.', ',')} M`); }
  else if (rp >= 1e6) { const j = rp / 1e6; v.add(`${trimNum(j)} Jt`); v.add(`${trimNum(j)} Juta`); v.add(`${trimNum(j)}Jt`); v.add(`${trimNum(j)} JT`); }
  return [...v];
}
const isChallenge = (t) => /just a moment|attention required|captcha|are you a robot/i.test(t.slice(0, 5000));

const rows = parseCSV(fs.readFileSync(csvPath, 'utf8'));
const pricedValid = rows.filter((r) => Number(r.harga_rp) >= 10_000_000);
const anomaly = rows.filter((r) => r.harga_rp !== '' && Number(r.harga_rp) < 10_000_000);
console.log(`serpapi rows=${rows.length} priced-valid=${pricedValid.length} anomaly=${anomaly.map((r) => r.judul + '=' + r.harga_rp).join('; ') || '-'}`);
const byQuery = {};
for (const r of rows) (byQuery[r.query] ??= []).push(r);
const QUERIES = Object.keys(byQuery);

const report = { generatedAt: new Date().toISOString(), serpapiRows: rows.length, pricedValid: pricedValid.length, tools: {}, detailChecks: [] };

// ---- T1: fetch the actual linked page, check the parsed price exists there ----
console.log('\n[T1] fetch halaman asli dari link SerpApi…');
let t1Found = 0;
for (const r of pricedValid) {
  const page = await fetchPage(r.link);
  const lower = page.text.toLowerCase();
  const found = priceVariants(Number(r.harga_rp)).filter((v) => lower.includes(v.toLowerCase()));
  const ok = found.length > 0;
  if (ok) t1Found++;
  report.detailChecks.push({ judul: r.judul, sumber: r.sumber, harga_rp: r.harga_rp, link: r.link, http: page.status, challenge: page.text ? isChallenge(page.text) : false, priceFound: ok, matchedVariant: found[0] || '', error: page.error });
  console.log(`  ${ok ? 'ADA' : 'TIDAK'} HTTP${page.status} Rp${Number(r.harga_rp).toLocaleString('id-ID')} ${r.sumber} ${r.judul.slice(0, 50)}`);
}
report.tools.T1_halamanAsli = { checked: pricedValid.length, priceFound: t1Found, accuracyPct: pricedValid.length ? Math.round((t1Found / pricedValid.length) * 100) : 0 };

// ---- generic engine overlap helper ----
function externalLinks(html) {
  const urls = new Set();
  for (const m of html.matchAll(/href="(https?:\/\/[^"]+)"/g)) {
    const u = m[1].replace(/&amp;/g, '&');
    try { const h = new URL(u).hostname; if (!/(bing\.com|brave\.com|yahoo\.com|duckduckgo\.com|google\.com|microsoft\.com)/.test(h)) urls.add(normUrl(u)); } catch {}
  }
  return urls;
}
async function engineOverlap(name, buildUrl) {
  let perQuery = [], hits = 0, total = 0;
  for (const q of QUERIES) {
    const page = await fetchPage(buildUrl(q), 30000);
    const found = externalLinks(page.text);
    const serp = new Set(byQuery[q].map((r) => normUrl(r.link)));
    const inter = [...serp].filter((u) => found.has(u));
    hits += inter.length; total += serp.size;
    perQuery.push({ query: q, serpapi: serp.size, overlap: inter.length, http: page.status, challenge: page.text ? isChallenge(page.text) : false, error: page.error });
    console.log(`  [${name}] "${q.slice(0, 40)}" overlap ${inter.length}/${serp.size} HTTP${page.status}`);
  }
  report.tools[name] = { hits, total, accuracyPct: total ? Math.round((hits / total) * 100) : 0, perQuery };
}

// ---- T2 Bing, T3 Brave, T5 Yahoo Search (local network) ----
console.log('\n[T2] Bing…');      await engineOverlap('T2_bing', (q) => 'https://www.bing.com/search?q=' + encodeURIComponent(q) + '&count=20');
console.log('\n[T3] Brave…');     await engineOverlap('T3_brave', (q) => 'https://search.brave.com/search?q=' + encodeURIComponent(q));
console.log('\n[T5] Yahoo…');     await engineOverlap('T5_yahoo', (q) => 'https://search.yahoo.com/search?p=' + encodeURIComponent(q));

// ---- T6 SerpApi engine=bing (different index, same API) ----
if (apiKey && !apiKey.startsWith('ISI_')) {
  console.log('\n[T6] SerpApi engine=bing…');
  let hits = 0, total = 0; const perQuery = [];
  for (const q of QUERIES) {
    const url = 'https://serpapi.com/search.json?' + new URLSearchParams({ engine: 'bing', q, api_key: apiKey, hl: 'id', num: '20' });
    try {
      const data = await (await fetch(url, { signal: AbortSignal.timeout(30000) })).json();
      const found = new Set((data.organic_results || []).map((r) => normUrl(r.link)));
      const serp = new Set(byQuery[q].map((r) => normUrl(r.link)));
      const inter = [...serp].filter((u) => found.has(u));
      hits += inter.length; total += serp.size;
      perQuery.push({ query: q, overlap: inter.length, serpapi: serp.size, error: data.error || null });
      console.log(`  [T6] "${q.slice(0, 40)}" overlap ${inter.length}/${serp.size} ${data.error || ''}`);
    } catch (e) { perQuery.push({ query: q, overlap: 0, serpapi: byQuery[q].length, error: String(e.message) }); }
  }
  report.tools.T6_serpapiBing = { hits, total, accuracyPct: total ? Math.round((hits / total) * 100) : 0, perQuery };
} else report.tools.T6_serpapiBing = { skipped: 'no api key' };

// ---- T7..T10 portal direct search pages ----
const PORTALS = {
  T7_rumah123_langsung: 'https://www.rumah123.com/jual/surabaya/rumah/',
  T8_olx_langsung: 'https://www.olx.co.id/properti/rumah-dijual/surabaya/',
  T9_99co_langsung: 'https://www.99.co/id/jual/rumah/surabaya',
  T10_lamudi_langsung: 'https://www.lamudi.co.id/jual/jawa-timur/surabaya/rumah/',
  T10b_pinhome_langsung: 'https://www.pinhome.id/jual/rumah/jawa-timur/surabaya',
};
console.log('\n[T7-T10] portal langsung…');
for (const [name, url] of Object.entries(PORTALS)) {
  const page = await fetchPage(url);
  const priceCount = (page.text.match(/Rp/g) || []).length;
  const hasSurabaya = /surabaya/i.test(page.text.slice(0, 200000));
  report.tools[name] = { url, http: page.status, challenge: page.text ? isChallenge(page.text) : false, hasSurabaya, rpMentions: priceCount, error: page.error };
  console.log(`  [${name}] HTTP${page.status} challenge=${report.tools[name].challenge} surabaya=${hasSurabaya} Rp x${priceCount} ${page.error || ''}`);
}

const outDir = path.join(ROOT, 'data');
fs.mkdirSync(outDir, { recursive: true });
const jsonFile = path.join(outDir, `crosscheck-${stamp}.json`);
fs.writeFileSync(jsonFile, JSON.stringify(report, null, 2));
console.log('\n=== RINGKASAN ===');
for (const [k, v] of Object.entries(report.tools)) {
  if (v.accuracyPct !== undefined) console.log(`${k}: overlap ${v.hits}/${v.total} = ${v.accuracyPct}%`);
  else if (v.http !== undefined) console.log(`${k}: HTTP${v.http} challenge=${v.challenge} Rp x${v.rpMentions}`);
  else console.log(`${k}: ${JSON.stringify(v).slice(0, 80)}`);
}
console.log('JSON:', jsonFile);
