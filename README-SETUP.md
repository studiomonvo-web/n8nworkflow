# n8n Self-Host + Harga Rumah Surabaya → Google Sheets

## Jawaban singkat soal biaya
- **JANGAN subscribe n8n Cloud.** Self-host di PC ini = gratis, unlimited workflow/execution, tidak ada "kredit token n8n habis".
- Kredit yang habis itu milik **OpenAI** (platform.openai.com) dan/atau kuota **SerpApi** — itu layanan terpisah, mau pakai n8n Cloud pun tetap bayar sendiri. Workflow ini **tanpa OpenAI sama sekali** (parse harga pakai regex), jadi nol biaya AI.
- SerpApi: gratis 100 pencarian/bulan di serpapi.com. Cukup untuk cek harian (4 query/hari ≈ 120/bulan — kalau kurang, kurangi query di node `Buat Query`).

## Yang sudah terpasang otomatis
- n8n 2.50.14 di `C:\Users\rahmi\n8n-selfhost\` (Node v26 yang sudah ada dipakai, tidak install Docker)
- `start-n8n.bat` / `start-n8n.ps1` — jalankan n8n di http://localhost:5678 (timezone Asia/Jakarta, data persisten di folder ini)
- `enable-autostart.ps1` — daftar auto-start tiap login Windows (Scheduled Task `n8n-selfhost`)
- Workflow `workflow-surabaya-harga-rumah.json` — sudah di-import (cek di UI n8n: "Harga Rumah Surabaya - SerpApi ke Google Sheets")

## Setup kamu (sekali, ~5 menit, tidak bisa otomatis karena login Google & API key pribadi)
1. Buka http://localhost:5678 → buat akun owner n8n (email + password bebas, ini lokal saja).
2. Isi SerpApi key: edit `.env` di folder ini → `SERPAPI_API_KEY=...` → restart n8n (`start-n8n.bat`).
3. Google Sheet: buat spreadsheet baru, tab bernama `Data Harga`, baris 1 header:
   `tanggal_cek | judul | harga_teks | harga_rp | link | sumber | luas_bangunan | luas_tanah | snippet`
4. Di workflow, node `Append ke Google Sheets`: tempel Spreadsheet ID (dari URL sheet, setelah `/d/`), klik credential → **Sign in with Google**.
5. (Opsional) Edit node `Buat Query` untuk fokus perumahan tertentu, mis. `site:rumah123.com Citraland Surabaya harga`.
6. Test: klik **Execute Workflow**. Kalau sukses, aktifkan toggle **Active** → jalan otomatis tiap hari 08:00 WIB.

## Kenapa tidak scrape OLX/Rumah123 langsung?
Server OLX & Rumah123 memblokir request otomatis (403/CAPTCHA) dari IP rumahan/datacenter. SerpApi mengambil hasil Google Search untuk query `site:olx.co.id ...` / `site:rumah123.com ...` lewat API resmi mereka — itu jalan yang disarankan n8n AI builder kemarin, dan memang cara yang benar.

## Harian
- Nyalakan PC → n8n auto-start (setelah `enable-autostart.ps1` dijalankan sekali) → buka http://localhost:5678
- Update n8n: masuk folder ini, `npm install n8n@latest`, restart.
- Log auto-start: `n8n.log` / `n8n.err.log`
