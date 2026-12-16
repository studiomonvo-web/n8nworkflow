// Standalone job: pull Surabaya house listings via SerpApi (Google Search),
// parse prices, write CSV. Same logic as workflow-surabaya-harga-rumah.json.
// Usage: node run-job.mjs   (reads SERPAPI_API_KEY from ./.env)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const envText = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
const apiKey = envText.match(/^SERPAPI_API_KEY=(.+)$/m)?.[1]?.trim();
if (!apiKey || apiKey.startsWith('ISI_')) { console.error('SERPAPI_API_KEY belum terisi di .env'); process.exit(1); }

const QUERIES = [
  'site:rumah123.com rumah dijual Surabaya harga',
  'site:olx.co.id rumah dijual Surabaya harga',
  'rumah dijual Surabaya harga Rp',
  'perumahan dijual Surabaya harga Rp',
];
function parseHarga(text) {
  if (!text) return { teks: '', rp: null };
  const m = text.match(/Rp\.?\s*([\d.,]+)\s*(miliar|ribu|M|jt|juta)?/i);
  if (!m) return { teks: '', rp: null };
  const raw = m[1].trim();
  const suffix = (m[2] || '').toLowerCase();
  let rp = null;
  if (suffix === 'm' || suffix === 'miliar') rp = Math.round(parseFloat(raw.replace(/\./g, '').replace(',', '.')) * 1e9);
  else if (suffix === 'jt' || suffix === 'juta') rp = Math.round(parseFloat(raw.replace(/\./g, '').replace(',', '.')) * 1e6);
  else if (suffix === 'ribu') { const n = parseFloat(raw.replace(/[^0-9]/g, '')); rp = isNaN(n) ? null : n * 1000; }
  else { const n = parseFloat(raw.replace(/[^0-9]/g, '')); rp = isNaN(n) ? null : n; }
  if (rp !== null && rp < 10_000_000) rp = null; // guard: "Rp 65 ribu" fragments are not house prices
  return { teks: m[0].trim(), rp: isNaN(rp) ? null : rp };
}
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const tgl = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' });
const rows = [];
const seen = new Set();
for (const q of QUERIES) {
  const url = 'https://serpapi.com/search.json?' + new URLSearchParams({
    engine: 'google', q, api_key: apiKey, hl: 'id', gl: 'id',
    location: 'Surabaya', num: '20',
  });
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
  const data = await res.json().catch(() => ({}));
  if (data.error) { console.error(`[${q}] SerpApi error: ${data.error}`); continue; }
  const results = data.organic_results || [];
  console.log(`[${q}] ${results.length} hasil`);
  for (const r of results) {
    if (!r.link || seen.has(r.link)) continue;
    seen.add(r.link);
    const text = `${r.title || ''} ${r.snippet || ''}`;
    const h = parseHarga(text);
    let sumber = '';
    try { sumber = new URL(r.link).hostname.replace(/^www\./, ''); } catch {}
    rows.push({
      tanggal_cek: tgl,
      judul: r.title || '',
      harga_teks: h.teks,
      harga_rp: h.rp ?? '',
      link: r.link,
      sumber,
      luas_bangunan: text.match(/LB\s*(\d+)\s*m2/i)?.[1] || '',
      luas_tanah: text.match(/LT\s*(\d+)\s*m2/i)?.[1] || '',
      snippet: (r.snippet || '').replace(/\s+/g, ' ').slice(0, 300),
      query: q,
    });
  }
}
const priced = rows.filter((r) => r.harga_rp !== '');
const sorted = [...priced].sort((a, b) => a.harga_rp - b.harga_rp);
const stamp = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const outDir = path.join(ROOT, 'data');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `harga-surabaya-${stamp}.csv`);
const header = ['tanggal_cek', 'judul', 'harga_teks', 'harga_rp', 'link', 'sumber', 'luas_bangunan', 'luas_tanah', 'snippet', 'query'];
const csv = [header.join(','), ...rows.map((r) => header.map((k) => csvCell(r[k])).join(','))].join('\r\n');
fs.writeFileSync(outFile, csv);
console.log(`\nTOTAL ${rows.length} listing unik, ${priced.length} terdeteksi harganya`);
console.log('File:', outFile);
console.log('\nTermurah (ada harga):');
for (const r of sorted.slice(0, 5)) console.log(`- Rp ${Number(r.harga_rp).toLocaleString('id-ID')} | ${r.sumber} | ${r.judul.slice(0, 70)}`);
console.log('\nTermahal (ada harga):');
for (const r of sorted.slice(-5).reverse()) console.log(`- Rp ${Number(r.harga_rp).toLocaleString('id-ID')} | ${r.sumber} | ${r.judul.slice(0, 70)}`);
