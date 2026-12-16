# Cross-check SerpApi vs 10 tools lain — data harga rumah Surabaya

Tanggal: 2026-12-16. Sumber yang diuji: 31 hasil SerpApi (Google) dari `harga-surabaya-2026-12-16.csv`, 11 di antaranya berisi klaim harga yang terbaca parser (≥ Rp10 juta). Satu klaim lain (`Rp 65`) adalah salah parse dari frasa "Rp 65 ribu" — parser sudah diperbaiki (suffix `ribu` + guard harga minimum Rp10 juta) di `run-job.mjs` dan di workflow n8n.

## Hasil per tool

| # | Tool | Metode | Hasil |
|---|------|--------|-------|
| 1 | Halaman aslinya | Fetch langsung 11 link SerpApi, cek string harga ada di HTML | 3 dari 11 ditemukan verbatim (Brighton Rp830 jt, 99.co Rp110 jt, Pinhome Rp250,1 jt). 6 OLX gagal karena halaman OLX adalah shell JavaScript (tidak ada teks "Rp" sama sekali di HTML statis). 1 Lamudi balas HTTP 401. 1 PropNex tidak ditemukan (halaman kategori, isinya berganti). |
| 2 | Bing Search (web) | 4 query yang sama, link redirect Bing di-decode | Exact URL sama: 0/30. Level domain: query 1–3 portal yang sama muncul (rumah123, olx, 99.co, lamudi, pinhome, brighton); query 4 ("perumahan...") Bing mengembalikan hasil tidak relevan (go.id, Wikipedia). |
| 3 | Brave Search | Fetch search.brave.com untuk 4 query | Gagal: HTTP 429 (rate-limit/bot block) untuk semua query. Tidak ada data. |
| 4 | DuckDuckGo Lite (dari box Instabox) | Fetch lite.duckduckgo.com dari IP box | Gagal: HTTP 202 challenge (anti-bot), 0 hasil. Dari PC lokal juga gagal (fetch error). |
| 5 | Yahoo Search | Fetch search.yahoo.com untuk 4 query | Gagal: HTTP 500 untuk semua query dari jaringan lokal. |
| 6 | SerpApi engine=Bing | 4 query yang sama lewat engine Bing di API yang sama | Overlap exact URL 3/30 (10%), semuanya dari query generik "rumah dijual Surabaya harga Rp". |
| 7 | Rumah123 langsung | Fetch halaman pencarian Surabaya | HTTP 200, konten Surabaya termuat, 580 kemunculan "Rp". Portal bisa diakses langsung tanpa SerpApi. |
| 8 | OLX langsung | Fetch halaman properti Surabaya | HTTP 200, bukan challenge, tapi isi hanya shell JavaScript (0 kemunculan "Rp"). Harga baru muncul setelah render JS. |
| 9 | 99.co langsung | Fetch halaman jual rumah Surabaya | HTTP 200, 422 kemunculan "Rp", harga termuat di HTML server. |
| 10 | Lamudi langsung | Fetch halaman jual rumah Surabaya | HTTP 401 (dinding login/anti-bot). Pinhome (pelengkap): HTTP 200, 396 kemunculan "Rp". |

Data mentah: `crosscheck-2026-12-16.json`. Script: `crosscheck.mjs`, `bing-check.mjs`, `ddg-check.mjs`.

## Kesimpulan jujur

1. **Link-nya nyata.** Domain-domain hasil SerpApi (Rumah123, OLX, 99.co, Lamudi, Pinhome, Brighton) ditemukan juga oleh Bing, dan portal-portal itu bisa dibuka langsung (kecuali Lamudi 401). SerpApi tidak mengarang URL.
2. **Harga di snippet Google belum tentu milik satu listing yang jelas.** Hampir semua hasil adalah halaman kategori ("Rumah Dijual di Surabaya"), dan harga yang ter-parse adalah harga salah satu listing unggulan di dalam cuplikan — makanya hanya 3 dari 11 yang bisa ditemukan lagi verbatim di HTML halaman saat di-fetch ulang. Listing di halaman kategori juga berganti dari waktu ke waktu.
3. **Tiga tool tidak bisa dipakai dari jaringan yang tersedia**: Brave (429), DuckDuckGo (202 challenge, dari PC maupun box), Yahoo (500). Itu keterbatasan akses bot, bukan bukti datanya salah.
4. **Perbaikan yang sudah dilakukan dari temuan ini**: parser harga sekarang menangani suffix `ribu` dan membuang klaim harga di bawah Rp10 juta.

## Rekomendasi langkah berikut

- Ganti query dari kategori umum ke perumahan/area spesifik (nama perumahan + kecamatan), supaya hasil Google mengarah ke listing unit, bukan halaman kategori.
- Untuk OLX, verifikasi harga butuh render JavaScript (browser) atau API internal OLX — fetch HTML statis tidak cukup.
- Angka untuk Sheets sebaiknya disimpan bersama URL dan tanggal cek seperti sekarang, supaya perubahan harga antar-hari bisa dibandingkan.
