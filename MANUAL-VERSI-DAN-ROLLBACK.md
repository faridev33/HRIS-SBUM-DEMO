# Manual Versi & Rollback — Presensi SBM (Demo)

Panduan ini menjawab satu pertanyaan: **kalau aplikasi yang sudah live di Vercel
mendadak bug, bagaimana mengembalikannya ke versi sebelumnya tanpa panik?**

Jawabannya: bisa, dan Vercel sudah menyediakan tombolnya. Yang perlu Anda siapkan
hanyalah **penanda versi di git** (tag) supaya "versi sebelumnya" itu punya nama
dan bisa dibangun ulang kapan saja, bahkan setelah deployment lama dihapus.

---

## 1. Tiga lapis pengaman

| Lapis | Alat | Fungsi | Kecepatan |
| --- | --- | --- | --- |
| 1 | Tag git `v1.0.1` + `CHANGELOG.md` | Rekam kode versi apa pun, bisa dibangun ulang selamanya | — |
| 2 | Riwayat deployment Vercel | Kembalikan situs live ke build lama, tanpa build ulang | Detik |
| 3 | Backup database Supabase | Kembalikan **data/skema**, karena rollback kode tidak menyentuh DB | Menit |

Lapis 1 dan 2 hanya mengurus **kode tampilan/aplikasi**. Bug yang disebabkan data
salah, migrasi SQL, atau perubahan environment variable **tidak** ikut kembali —
itu tugas lapis 3.

---

## 2. Penomoran versi (Semantic Versioning)

Format `MAJOR.MINOR.PATCH`, contoh `1.2.3`:

- **PATCH** (`1.0.0 → 1.0.1`) — perbaikan bug, tidak mengubah cara pakai.
- **MINOR** (`1.0.1 → 1.1.0`) — fitur baru, masih kompatibel.
- **MAJOR** (`1.1.0 → 2.0.0`) — perubahan besar/breaking (mis. alur data berubah,
  butuh migrasi SQL).

Satu nomor versi = satu commit = satu tag = satu deployment produksi. Jangan
menumpuk beberapa perbaikan dalam satu nomor tanpa tag.

Nomor ini tampil di aplikasi (badge versi di login/Pengaturan/footer, dibaca dari
`src/utils/appVersion.ts`) dan ikut terkirim di telemetry, jadi saat ada laporan bug
Anda bisa langsung tahu pengguna sedang memakai versi berapa.

---

## 3. Alur rilis normal (5 menit)

Semua perintah dijalankan di folder `Demo/`.

```bash
# 0. Pastikan bersih & lihat posisi sekarang
node scripts/rilis.mjs status

# 1. Pratinjau rencana rilis (tanpa mengubah apa pun)
node scripts/rilis.mjs rilis 1.0.1 --pesan "fix(payroll): koreksi pembulatan PPh 21"

# 2. Eksekusi: build + naikkan versi + changelog + commit + tag + push
node scripts/rilis.mjs rilis 1.0.1 --pesan "fix(payroll): koreksi pembulatan PPh 21" --ya
```

Yang dilakukan langkah 2, berurutan:

1. `npm run build` — **build harus sukses**; kalau gagal, rilis dibatalkan sebelum
   ada commit (jadi tidak mungkin mengirim build rusak ke produksi).
2. Menulis `APP_VERSION` di `src/utils/appVersion.ts` dan `version` di `package.json`.
3. Menambah entri di `CHANGELOG.md`.
4. Commit `chore(rilis): v1.0.1` lalu tag anotasi `v1.0.1`.
5. `git push origin HEAD --follow-tags` → Vercel mendeteksi push ke `main` dan
   otomatis build + promosikan ke produksi.

Varian perintah:

| Perintah | Kapan dipakai |
| --- | --- |
| `--tanpa-build` | Sudah yakin build lokal lolos, ingin cepat |
| `--tanpa-push` | Ingin commit/tag lokal dulu, push nanti |
| tanpa `--ya` | Hanya pratinjau, tidak mengubah apa pun |

Melihat semua versi yang pernah dirilis:

```bash
node scripts/rilis.mjs daftar
```

---

## 4. Rollback — pilih sesuai jenis bug

### 4A. Rollback instan (paling cepat, tanpa build) — untuk bug tampilan/logika

Vercel menyimpan setiap deployment sebagai artefak permanen. Mengembalikan produksi
ke salah satunya berjalan dalam hitungan detik dan **tidak memicu build**.

Lewat dashboard:

1. Buka proyek di [vercel.com](https://vercel.com) → tab **Deployments**.
2. Cari deployment produksi terakhir yang masih sehat (kolom *Status* = Ready,
   *Environment* = Production, dan cek commit/tag-nya).
3. Klik menu **⋯** di kanan baris → **Promote to Production**
   (di UI lama: **Instant Rollback**).
4. Konfirmasi. Situs live langsung memakai build lama. Tidak ada downtime berarti.

Lewat CLI (kalau Vercel CLI sudah terpasang / login):

```bash
npx vercel ls                    # daftar deployment + URL-nya
npx vercel rollback              # interaktif, pilih deployment tujuan
npx vercel rollback <url-deployment>   # langsung
npx vercel promote <url-deployment>    # alternatif: promosikan deployment tertentu
```

Kelebihan: secepat kilat, riwayat git tidak berubah, cocok saat demo sedang dilihat
klien. Kekurangan: `main` di GitHub masih berisi kode yang bug — perbaikan tetap
harus dikerjakan, dan rilis berikutnya akan menimpa rollback ini.

### 4B. Rollback permanen lewat git — untuk bug yang butuh perbaikan nyata

Ini membuat satu commit **revert** baru (riwayat tidak dihapus, jadi masih bisa
dibatalkan lagi), lalu Vercel build ulang dari kode versi lama:

```bash
node scripts/rilis.mjs rollback v1.0.0          # pratinjau: lihat commit yang dibatalkan
node scripts/rilis.mjs rollback v1.0.0 --ya     # eksekusi: revert + commit + push
```

Kalau revert bentrok (konflik), skrip otomatis membatalkan diri dan menyarankan jalur
4A — jangan paksakan revert saat konflik; kembalikan dulu situs live dengan
Promote to Production, lalu perbaiki manual.

Setelah rollback, sebaiknya rilis patch berikutnya (mis. `1.1.1`) yang berisi
revert + perbaikan akar masalah, supaya penanda versi tidak mundur terus.

### 4C. Rollback database / migrasi SQL — untuk bug data

Rollback kode tidak mengembalikan tabel, kolom, atau baris data. Kalau bug berasal
dari migrasi (`sql-demo-*.sql`) atau data rusak:

1. **Hentikan** dulu penulisan yang merusak (rollback kode 4A supaya UI tidak
   menulis data bentuk baru).
2. Pulihkan dari backup. Repo ini sudah punya alur backup harian ke Google Drive
   (`.github/workflows/nightly-backup-gdrive.yml`) dan berkas cadangan manual
   `sql-demo-backup-tunjangan-lama.sql` di folder induk.
3. Restore lewat Supabase Dashboard → **Database → Backups** (PITR untuk paket
   berbayar) atau `psql < berkas-backup.sql` untuk berkas manual.
4. Baru setelah data pulih, rilis kode perbaikan.

Aturan praktis: **setiap perubahan skema = backup dulu**, dan catat migrasi
terbaru di `CHANGELOG.md` beserta nomor versi yang memakainya.

### 4D. Perubahan yang tidak tercakup kode

| Yang berubah | Cara mengembalikan |
| --- | --- |
| Environment variable Vercel (`VITE_SUPABASE_URL`, dll.) | Vercel → Settings → Environment Variables → ubah manual, lalu **Redeploy** |
| Edge Functions Supabase (`supabase/functions/*`) | `npx supabase functions deploy <nama>` dari kode versi lama (`git checkout v1.0.0 -- supabase/functions`) |
| Cloudflare Worker R2 (`r2-gateway/`) | `npx wrangler rollback` atau deploy ulang dari tag lama |
| Data & skema Supabase | Lihat 4C (backup/restore) |
| Domain, alias, DNS | Vercel → Settings → Domains (tidak terkait versi kode) |

---

## 5. Kebiasaan yang membuat rollback selalu mungkin

- **Jangan pernah** `git push --force` ke `main`. Rollback bergantung pada riwayat.
- **Jangan hapus deployment produksi lama** di Vercel — itu tombol darurat Anda.
- **Tag setiap rilis.** Tanpa tag, deployment lama hanya punya hash commit yang
  sulit dikenali saat panik.
- **Uji di preview dulu.** Push ke branch lain (`git push origin HEAD:staging`) akan
  membuat *Preview Deployment* dengan URL sendiri — cek di sana sebelum merge ke
  `main`. `main` = produksi.
- **Satu perubahan logis per commit.** Commit kecil membuat revert presisi.
- **Cek versi yang live** lewat badge versi di halaman login sebelum menyimpulkan
  "bug-nya masih ada" — bisa jadi pengguna masih memuat bundle lama dari cache.

Catatan cache/PWA: service worker aplikasi ini sengaja tidak melakukan caching aset,
tetapi browser tetap menyimpan `index.html` sebentar. Bila setelah rollback tampilan
tidak berubah, lakukan hard refresh (Ctrl+Shift+R). Untuk pengguna yang memasang PWA
di HP, minta tutup-lalu-buka aplikasi sekali.

---

## 6. Kalau deploy Vercel gagal

Deploy yang gagal **tidak menggantikan** produksi — situs lama tetap jalan. Periksa
tab *Build Logs*; penyebab umum pada proyek ini:

- `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` kosong atau salah bentuk di
  Environment Variables.
- `npm run build` lolos lokal tapi gagal di Vercel karena perbedaan versi Node —
  proyek ini mengunci `node: 22.x` di `package.json` dan `netlify.toml`.
- Berkas yang lupa di-commit tetapi diimpor (mis. `src/*.tsx` baru) — jalankan
  `git status` sebelum push.

Tidak perlu rollback bila deploy gagal; cukup perbaiki dan push ulang.

---

## 7. Ringkasan satu halaman

```
Bug muncul di produksi?
│
├─ Perlu situs sehat SEKARANG (klien sedang lihat)?
│   └─ Vercel → Deployments → deployment stabil → Promote to Production   (detik)
│
├─ Bug di kode/tampilan/logika?
│   └─ node scripts/rilis.mjs rollback v1.0.0 --ya   → lalu rilis patch perbaikan
│
├─ Bug di data / setelah migrasi SQL?
│   └─ rollback kode (4A) → restore backup Supabase (4C) → rilis perbaikan
│
└─ Bug karena env var / Edge Function / Worker?
    └─ kembalikan pengaturan/deploy masing-masing (4D), lalu Redeploy
```

Setelah situs sehat: catat kejadian di `CHANGELOG.md` pada versi perbaikan, dan
pertimbangkan menambah tes di `npm test` supaya bug yang sama tidak terulang.
