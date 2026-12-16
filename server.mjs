// n8nworkflow listings service (OLX / Rumah123 / 99.co / Pinhome).
// Serves the latest extract-listings output as a small JSON API + status page.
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

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const { file, rows } = loadListings();
  if (url.pathname === '/api/health') return json(res, { ok: true, service: 'n8nworkflow-listings', dataFile: file ? path.basename(file) : null, rows: rows.length, fetchedAt: new Date().toISOString() });
  if (url.pathname === '/api/stats') return json(res, { generatedAt: new Date().toISOString(), dataFile: file ? path.basename(file) : null, total: rows.length, portals: stats(rows) });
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
  if (url.pathname === '/' || url.pathname === '/index.html') {
    const s = stats(rows);
    const rowsHtml = Object.entries(s).map(([p, v]) => `<tr><td>${p}</td><td>${v.count}</td><td>${fmtRp(v.min)}</td><td>${fmtRp(v.median)}</td><td>${fmtRp(v.max)}</td></tr>`).join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>n8nworkflow — Listing Surabaya</title><style>body{background:#000;color:#e6e6e6;font-family:Arial,sans-serif;margin:0;padding:28px}h1{font-size:22px;margin:0 0 6px}p{color:#9a9a9a;max-width:760px;line-height:1.6}table{border-collapse:collapse;margin:18px 0}th,td{border:1px solid #333;padding:8px 12px;text-align:right;font-family:Consolas,monospace;font-size:13px}th:first-child,td:first-child{text-align:left;color:#ff9e00}code{background:#111;border:1px solid #333;padding:10px 12px;display:block;overflow:auto;font-size:12.5px;margin:8px 0}</style></head><body><h1>Listing Rumah Surabaya — OLX, Rumah123, 99.co, Pinhome</h1><p>Data diekstrak per unit dari halaman portal (bukan snippet). File sumber: <b>${file ? path.basename(file) : '(belum ada)'}</b> · total ${rows.length} unit. API: <code>/api/listings?portal=rumah123.com&amp;q=Rungkut&amp;min=100000000&amp;max=1000000000&amp;sort=price-asc&amp;limit=50</code><code>/api/stats</code></p><table><thead><tr><th>Portal</th><th>Unit</th><th>Termurah</th><th>Median</th><th>Termahal</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="5">Belum ada data</td></tr>'}</tbody></table><p>Diperbarui otomatis tiap 6 jam di box ini. Workflow jadwal harian ke Google Sheets tetap berjalan terpisah lewat n8n.</p></body></html>`);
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
