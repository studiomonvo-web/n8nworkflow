// n8nworkflow listings service (OLX / Rumah123 / 99.co / Pinhome).
// Serves the latest extract-listings output as a small JSON API + embedded listings page.
// Run: PORT=4175 node server.mjs   (AUTO_REFRESH=1 re-runs extract-listings.mjs every 6h)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 4175);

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
function latestListingsFile() {
  try {
    const files = fs.readdirSync(DATA_DIR).filter((f) => /^listings-per-unit-.*\.csv$/.test(f)).sort();
    return files.length ? path.join(DATA_DIR, files[files.length - 1]) : null;
  } catch { return null; }
}
let cache = { file: null, mtime: 0, rows: [] };
function loadListings() {
  const file = latestListingsFile();
  if (!file) return { file: null, rows: [] };
  const mtime = fs.statSync(file).mtimeMs;
  if (cache.file !== file || cache.mtime !== mtime) {
    const rows = parseCSV(fs.readFileSync(file, 'utf8')).map((r) => ({ ...r, harga_rp: Number(r.harga_rp) || 0 }));
    cache = { file, mtime, rows };
  }
  return cache;
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
function stats(rows) {
  const out = {};
  for (const p of [...new Set(rows.map((r) => r.portal))]) {
    const sub = rows.filter((r) => r.portal === p);
    const prices = sub.map((r) => r.harga_rp);
    out[p] = { count: sub.length, min: Math.min(...prices), median: median(prices), max: Math.max(...prices) };
  }
  return out;
}
const json = (res, obj, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
const fmtRp = (n) => 'Rp ' + Number(n).toLocaleString('id-ID');
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const METHODS = [
  { portal: 'Rumah123', metode: 'Parse JSON __srp_seo_rescue di halaman pencarian (sort=price-asc halaman 1-4 + default)', sumber: 'rumah123.com/jual/surabaya/rumah/', field: 'title, url, price, location, shortDescription (LT/LB)', catatan: 'Listing termurah ikut memuat harga sewa dari iklan jual+sewa.' },
  { portal: '99.co', metode: 'Parse __NEXT_DATA__: objek properti dengan price.price berupa angka dan price_tag', sumber: '99.co/id/jual/rumah/surabaya', field: 'title, price, full_address, description (LT/LB), url', catatan: 'Untuk proyek developer, harga adalah harga mulai.' },
  { portal: 'Pinhome', metode: 'Parse JSON-LD ItemList (SingleFamilyResidence + offers.price)', sumber: 'pinhome.id/jual/rumah/jawa-timur/surabaya', field: 'name, offers.price, address, url, floorSize', catatan: 'Termasuk unit lelang bank di daftarnya.' },
  { portal: 'OLX', metode: 'Belum masuk dataset per unit: OLX memblokir browser otomatis dengan halaman error (aktivitas tidak biasa), baik dari IP datacenter box maupun headless lokal', sumber: 'olx.co.id/properti/rumah-dijual/surabaya/', field: 'Hanya ada di CSV SerpApi (snippet Google): harga-surabaya-2026-12-16.csv', catatan: 'Butuh browser residensial non-headless atau API resmi.' },
  { portal: 'SerpApi (Google) — terpisah', metode: 'Query Google lewat SerpApi (site:rumah123.com, site:olx.co.id, dst), harga di-parse dari snippet; dipakai workflow n8n ke Google Sheets dan file harga-surabaya-*.csv', sumber: 'serpapi.com/search.json engine=google, location=Surabaya', field: 'organic_results: title, link, snippet', catatan: 'Dataset per unit di halaman ini TIDAK memakai SerpApi. Cross-check 10 tool ada di data/crosscheck-report-2026-12-16.md.' },
];

function homePage(rows, file) {
  const s = stats(rows);
  const methodsHtml = METHODS.map((m) => `<li><b>${esc(m.portal)}.</b> ${esc(m.metode)}<br><span style="color:#9a9a9a">Sumber: ${esc(m.sumber)} · Field: ${esc(m.field)} · Catatan: ${esc(m.catatan)}</span></li>`).join('');
  const sumHtml = Object.entries(s).map(([p, v]) => `<tr><td>${esc(p)}</td><td>${v.count}</td><td>${fmtRp(v.min)}</td><td>${fmtRp(v.median)}</td><td>${fmtRp(v.max)}</td></tr>`).join('');
  const portals = [...new Set(rows.map((r) => r.portal))];
  const portalOpts = portals.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  const sorted = [...rows].sort((a, b) => a.harga_rp - b.harga_rp);
  const rowsHtml = sorted.map((r) => {
    const title = esc(r.judul || '-');
    const titleCell = /^https?:\/\//.test(r.link || '') ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">${title}</a>` : title;
    const search = esc(`${r.judul} ${r.lokasi} ${r.portal}`.toLowerCase());
    return `<tr data-portal="${esc(r.portal)}" data-price="${r.harga_rp}" data-search="${search}"><td>${esc(r.portal)}</td><td>${titleCell}</td><td class="price">${fmtRp(r.harga_rp)}</td><td>${esc(r.lokasi || '-')}</td><td>${esc(r.lt || '-')}</td><td>${esc(r.lb || '-')}</td><td>${esc(r.catatan || '-')}</td></tr>`;
  }).join('');
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>n8nworkflow — Listing Surabaya</title><style>
body{background:#000;color:#e6e6e6;font-family:Arial,sans-serif;margin:0;padding:24px}h1{font-size:22px;margin:0 0 6px}h2{font-size:16px;margin:26px 0 10px;color:#ff9e00}p{color:#9a9a9a;max-width:820px;line-height:1.6}a{color:#ff9e00}table{border-collapse:collapse;margin:12px 0}th,td{border:1px solid #333;padding:7px 10px;text-align:left;font-size:13px}th{text-align:left;color:#9a9a9a;font-family:Consolas,monospace;font-size:11px;letter-spacing:.08em}td.price{font-family:Consolas,monospace;white-space:nowrap;text-align:right;color:#fff}.controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0}.controls input,.controls select{background:#000;border:1px solid #444;color:#fff;padding:9px 10px;font-size:13.5px}.controls input{width:210px}.btn{display:inline-block;background:#ff9e00;color:#000;font-weight:700;text-decoration:none;padding:9px 16px;border:1px solid #ff9e00}.btn.ghost{background:#000;color:#ff9e00}#count{color:#9a9a9a;font-size:13px}.wrap{overflow:auto;max-width:100%}tbody tr:hover{background:#111}
</style></head><body>
<h1>Listing Rumah Surabaya — OLX, Rumah123, 99.co, Pinhome</h1>
<p>Isi halaman ini adalah seluruh isi file <b>${esc(file ? path.basename(file) : '(belum ada)')}</b> (${rows.length} unit), diekstrak per unit dari halaman portal — bukan dari snippet Google. Klik judul untuk membuka listing aslinya.</p>
<p><a class="btn" href="/download/listings.csv">Download CSV</a></p>
<h2>Metode Pengambilan Data</h2>
<p>Dataset per unit di halaman ini diambil langsung dari data terstruktur di halaman portal, <b>TANPA SerpApi</b>:</p>
<ul style="line-height:1.7;max-width:860px">${methodsHtml}</ul>
<h2>Ringkasan per portal</h2>
<table><thead><tr><th>Portal</th><th>Unit</th><th>Termurah</th><th>Median</th><th>Termahal</th></tr></thead><tbody>${sumHtml || '<tr><td colspan="5">Belum ada data</td></tr>'}</tbody></table>
<h2>Semua listing</h2>
<div class="controls">
<input id="q" type="search" placeholder="Cari judul / lokasi...">
<select id="portal"><option value="">Semua portal</option>${portalOpts}</select>
<input id="min" type="number" placeholder="Harga min (Rp)">
<input id="max" type="number" placeholder="Harga max (Rp)">
<select id="sort"><option value="asc">Harga terendah</option><option value="desc">Harga tertinggi</option></select>
<span id="count"></span>
</div>
<div class="wrap"><table id="listings"><thead><tr><th>Portal</th><th>Judul</th><th>Harga</th><th>Lokasi</th><th>LT</th><th>LB</th><th>Catatan</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="6">Belum ada data</td></tr>'}</tbody></table></div>
<p>API: <code>/api/listings?portal=rumah123.com&amp;q=Rungkut&amp;min=100000000&amp;max=1000000000</code> · <code>/api/stats</code> · Diperbarui otomatis tiap 6 jam di box ini. Workflow jadwal harian ke Google Sheets berjalan terpisah lewat n8n.</p>
<script>
(function(){
var tbody=document.querySelector('#listings tbody');
var allRows=[].slice.call(tbody.rows);
function apply(){
  var q=document.getElementById('q').value.toLowerCase();
  var portal=document.getElementById('portal').value;
  var min=parseFloat(document.getElementById('min').value)||0;
  var max=parseFloat(document.getElementById('max').value)||Infinity;
  var shown=0;
  allRows.forEach(function(r){
    var price=parseFloat(r.getAttribute('data-price'))||0;
    var ok=(!portal||r.getAttribute('data-portal')===portal)&&(!q||r.getAttribute('data-search').indexOf(q)>-1)&&price>=min&&price<=max;
    r.style.display=ok?'':'none'; if(ok) shown++;
  });
  document.getElementById('count').textContent='Menampilkan '+shown+' dari '+allRows.length+' unit';
}
function resort(){
  var dir=document.getElementById('sort').value;
  var visible=allRows.filter(function(r){return r.style.display!=='none';});
  var hidden=allRows.filter(function(r){return r.style.display==='none';});
  visible.sort(function(a,b){var d=(parseFloat(a.getAttribute('data-price'))||0)-(parseFloat(b.getAttribute('data-price'))||0);return dir==='desc'?-d:d;});
  visible.concat(hidden).forEach(function(r){tbody.appendChild(r);});
}
['q','portal','min','max'].forEach(function(id){document.getElementById(id).addEventListener('input',apply);});
document.getElementById('sort').addEventListener('change',function(){resort();apply();});
apply();
})();
</script>
</body></html>`;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const { file, rows } = loadListings();
  if (url.pathname === '/api/health') return json(res, { ok: true, service: 'n8nworkflow-listings', dataFile: file ? path.basename(file) : null, rows: rows.length, fetchedAt: new Date().toISOString() });
  if (url.pathname === '/api/stats') return json(res, { generatedAt: new Date().toISOString(), dataFile: file ? path.basename(file) : null, total: rows.length, portals: stats(rows) });
  if (url.pathname === '/api/methods') return json(res, { generatedAt: new Date().toISOString(), methods: METHODS });
  if (url.pathname === '/api/listings') {
    const portal = url.searchParams.get('portal') || '';
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const min = Number(url.searchParams.get('min') || 0);
    const max = Number(url.searchParams.get('max') || Infinity);
    const sort = url.searchParams.get('sort') || 'price-asc';
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 100)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
    let out = rows.filter((r) =>
      (!portal || r.portal === portal) &&
      (!q || `${r.judul} ${r.lokasi}`.toLowerCase().includes(q)) &&
      r.harga_rp >= min && r.harga_rp <= max);
    out.sort((a, b) => sort === 'price-desc' ? b.harga_rp - a.harga_rp : a.harga_rp - b.harga_rp);
    const total = out.length;
    out = out.slice(offset, offset + limit);
    return json(res, { meta: { total, returned: out.length, offset, limit, dataFile: file ? path.basename(file) : null }, items: out });
  }
  if (url.pathname === '/download/listings.csv') {
    if (!file) return json(res, { error: 'data file not found' }, 404);
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${path.basename(file)}"` });
    return fs.createReadStream(file).pipe(res);
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(homePage(rows, file));
  }
  return json(res, { error: 'not found' }, 404);
});
server.listen(PORT, () => console.log(`n8nworkflow listings service on http://localhost:${PORT}`));

// Optional: refresh extraction every 6 hours (portal pages only — no SerpApi/Sheets involved).
if (process.env.AUTO_REFRESH === '1') {
  let running = false;
  const refresh = () => {
    if (running) return; running = true;
    console.log('[refresh] running extract-listings.mjs');
    const child = spawn(process.execPath, [path.join(ROOT, 'extract-listings.mjs')], { cwd: ROOT, stdio: 'inherit' });
    child.on('close', (code) => { running = false; console.log(`[refresh] done code=${code}`); });
    child.on('error', (e) => { running = false; console.error('[refresh] error', e.message); });
  };
  setInterval(refresh, 6 * 60 * 60 * 1000);
  console.log('[refresh] AUTO_REFRESH=1 (every 6h)');
}
