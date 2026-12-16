// Per-unit listing extraction from portal search pages (server-rendered structured data).
// Sources: Rumah123 (__srp_seo_rescue JSON), 99.co (__NEXT_DATA__), Pinhome (JSON-LD ItemList).
// Output: data/listings-per-unit-<date>.csv/.json + console stats.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36';
const stamp = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const tgl = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' });

async function fetchPage(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  return { status: res.status, text };
}
function parseHarga(text) {
  if (!text) return { teks: '', rp: null };
  const m = String(text).match(/Rp\.?\s*([\d.,]+)\s*(miliar|ribu|M|jt|juta)?/i);
  if (!m) return { teks: '', rp: null };
  const raw = m[1].trim(); const suffix = (m[2] || '').toLowerCase();
  let rp = null;
  if (suffix === 'm' || suffix === 'miliar') rp = Math.round(parseFloat(raw.replace(/\./g, '').replace(',', '.')) * 1e9);
  else if (suffix === 'jt' || suffix === 'juta') rp = Math.round(parseFloat(raw.replace(/\./g, '').replace(',', '.')) * 1e6);
  else if (suffix === 'ribu') { const n = parseFloat(raw.replace(/[^0-9]/g, '')); rp = isNaN(n) ? null : n * 1000; }
  else { const n = parseFloat(raw.replace(/[^0-9]/g, '')); rp = isNaN(n) ? null : n; }
  if (rp !== null && rp < 10_000_000) rp = null;
  return { teks: m[0].trim(), rp: isNaN(rp) ? null : rp };
}
const ltLb = (t = '') => ({
  lt: t.match(/LT\s*(\d+(?:[.,]\d+)?)\s*m/i)?.[1] || t.match(/luas tanah[:\s]*(\d+(?:[.,]\d+)?)\s*m/i)?.[1] || '',
  lb: t.match(/LB\s*(\d+(?:[.,]\d+)?)\s*m/i)?.[1] || t.match(/luas bangunan[:\s]*(\d+(?:[.,]\d+)?)\s*m/i)?.[1] || '',
});
const listings = [];

// --- Rumah123 (cheapest-sorted pages + default first page; deduped later) ---
try {
  const urls = [
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((p) => `https://www.rumah123.com/jual/surabaya/rumah/?sort=price-asc&page=${p}`),
    'https://www.rumah123.com/jual/surabaya/rumah/',
    'https://www.rumah123.com/jual/surabaya/rumah/?page=2',
  ];
  let totalItems = 0;
  for (const u of urls) {
    const { status, text } = await fetchPage(u);
    const m = text.match(/<script id="__srp_seo_rescue" type="application\/json">([\s\S]*?)<\/script>/);
    const items = m ? (JSON.parse(m[1])?.listings || []) : [];
    totalItems += items.length;
    console.log(`rumah123 HTTP${status} ${u.split('?')[1] || '(default)'} listings=${items.length}`);
    for (const it of items) {
      const h = parseHarga(it.price);
      if (!h.rp) continue;
      const d = ltLb(it.shortDescription || '');
      const catatanRent = /sewa|disewakan/i.test(it.shortDescription || '') && h.rp < 200_000_000 ? 'kemungkinan harga sewa (cek deskripsi)' : '';
      listings.push({ portal: 'rumah123.com', judul: it.title || '', harga_teks: h.teks, harga_rp: h.rp, lokasi: it.location || 'Surabaya', lt: d.lt, lb: d.lb, link: it.url?.startsWith('http') ? it.url : 'https://www.rumah123.com' + (it.url || ''), catatan: catatanRent, tanggal_cek: tgl });
    }
  }
  console.log(`rumah123 total items dibaca=${totalItems}`);
} catch (e) { console.log('rumah123 ERROR', e.message); }

// --- 99.co ---
try {
  const { status, text } = await fetchPage('https://www.99.co/id/jual/rumah/surabaya');
  const m = text.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  const data = m ? JSON.parse(m[1]) : null;
  const found = [];
  const walk = (o, depth = 0) => {
    if (!o || typeof o !== 'object' || depth > 14) return;
    if (typeof o.title === 'string' && o.price && typeof o.price === 'object' && typeof o.price.price === 'number' && o.price.price > 0) found.push(o);
    for (const v of Object.values(o)) walk(v, depth + 1);
  };
  if (data) walk(data);
  const seen = new Set();
  console.log(`99.co HTTP${status} candidates=${found.length} keys0=${found[0] ? Object.keys(found[0]).join(',') : '-'}`);
  for (const o of found) {
    const id = o.business_id || o.id || o.title;
    if (seen.has(id)) continue; seen.add(id);
    const urlVal = Object.entries(o).find(([k, v]) => /url|link|path|slug/i.test(k) && typeof v === 'string' && v.length > 3)?.[1];
    const d = ltLb(o.description || '');
    listings.push({
      portal: '99.co', judul: o.title, harga_teks: o.price.price_tag || '', harga_rp: o.price.price,
      lokasi: (o.full_address || 'Surabaya').trim(), lt: d.lt, lb: d.lb,
      link: urlVal ? (urlVal.startsWith('http') ? urlVal : 'https://www.99.co' + urlVal) : `https://www.99.co/id/property/${o.business_id || ''}`,
      catatan: '',
      tanggal_cek: tgl,
    });
  }
} catch (e) { console.log('99.co ERROR', e.message); }

// --- Pinhome (JSON-LD ItemList) ---
try {
  const { status, text } = await fetchPage('https://www.pinhome.id/jual/rumah/jawa-timur/surabaya');
  const items = [];
  for (const m of text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      const lists = Array.isArray(j) ? j : [j];
      for (const node of lists) {
        if (node['@type'] === 'ItemList' && Array.isArray(node.itemListElement)) {
          for (const el of node.itemListElement) if (el?.item) items.push(el.item);
        }
      }
    } catch {}
  }
  console.log(`pinhome HTTP${status} ldjsonItems=${items.length} keys0=${items[0] ? Object.keys(items[0]).join(',') : '-'}`);
  for (const it of items) {
    const price = it.offers?.price;
    if (!price) continue;
    const loc = [it.address?.addressLocality, it.address?.addressRegion].filter(Boolean).join(', ') || 'Surabaya';
    listings.push({
      portal: 'pinhome.id', judul: it.name || '', harga_teks: 'Rp ' + Number(price).toLocaleString('id-ID'), harga_rp: Number(price),
      lokasi: loc, lt: it.floorSize?.value || '', lb: '', link: it.url || it['@id'] || 'https://www.pinhome.id/jual/rumah/jawa-timur/surabaya', catatan: '', tanggal_cek: tgl,
    });
  }
} catch (e) { console.log('pinhome ERROR', e.message); }

// dedupe + stats + write
for (const l of listings) l.catatan = l.catatan || '';
{
  const dupKey = (l) => `${l.harga_rp}|${String(l.judul || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 4).join(' ')}`;
  const groups = new Map();
  for (const l of listings) { const k = dupKey(l); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l); }
  for (const g of groups.values()) if (g.length > 1) for (const l of g) l.catatan = (l.catatan ? l.catatan + '; ' : '') + 'judul+harga sama di listing lain';
}
const uniq = new Map();
for (const l of listings) { const k = `${l.portal}|${l.link}|${l.judul}`; if (!uniq.has(k)) uniq.set(k, l); }
const rows = [...uniq.values()].sort((a, b) => a.harga_rp - b.harga_rp);
const outDir = path.join(ROOT, 'data'); fs.mkdirSync(outDir, { recursive: true });
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const header = ['portal', 'judul', 'harga_teks', 'harga_rp', 'lokasi', 'lt', 'lb', 'link', 'catatan', 'tanggal_cek'];
fs.writeFileSync(path.join(outDir, `listings-per-unit-${stamp}.csv`), [header.join(','), ...rows.map((r) => header.map((k) => csvCell(r[k])).join(','))].join('\r\n'));
fs.writeFileSync(path.join(outDir, `listings-per-unit-${stamp}.json`), JSON.stringify(rows, null, 2));
const fmt = (n) => 'Rp ' + Number(n).toLocaleString('id-ID');
for (const portal of [...new Set(rows.map((r) => r.portal))]) {
  const sub = rows.filter((r) => r.portal === portal);
  const prices = sub.map((r) => r.harga_rp).sort((a, b) => a - b);
  const median = prices[Math.floor(prices.length / 2)];
  console.log(`\n${portal}: ${sub.length} unit | termurah ${fmt(prices[0])} | median ${fmt(median)} | termahal ${fmt(prices[prices.length - 1])}`);
  console.log('  termurah:', sub[0].judul.slice(0, 60), '|', sub[0].lokasi);
  console.log('  termahal:', sub[sub.length - 1].judul.slice(0, 60), '|', sub[sub.length - 1].lokasi);
}
console.log(`\nTOTAL ${rows.length} unit → data/listings-per-unit-${stamp}.csv`);
