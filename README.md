# DEMO — Absensi GPS & HRIS Terpadu PT Sinar Bunga Mas

> Aplikasi demo presensi (GPS + kamera live ber-watermark, QR pos/area) dan HRIS terpadu PT Sinar Bunga Mas — bisa dicoba dalam hitungan menit dengan 70 akun siap pakai dan riwayat 2 tahun.

[![React](https://img.shields.io/badge/React-19.0.1-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0.2-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8.3.0-646CFF?logo=vite&logoColor=white)](https://vite.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3.3-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_15-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-R2-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com)
[![Node](https://img.shields.io/badge/Node-22.x-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Lisensi](https://img.shields.io/badge/Lisensi-Proprietary-red)](#lisensi--kontak)

## Masalah & Solusi

Pencatatan kehadiran yang masih manual (buku absen atau Excel) membuat rekap keterlambatan, lembur, dan cuti rawan salah hitung; validasi KTP/KK tercecer, pengajuan izin–lembur–tukar shift lewat pesan pribadi, dan slip gaji harus dihitung ulang tiap periode — termasuk PPh 21 dan potongan BPJS. Semuanya tidak terpusat, sehingga HRD dan supervisor bekerja dari data yang berbeda.

Aplikasi ini menyatukan seluruh alur tersebut dalam satu antarmuka web: karyawan absen memakai titik GPS dan kamera live ber-watermark, supervisor serta HRD memvalidasi dari panel yang sama, lalu jadwal shift, pengajuan, dokumen kontrak, invoice klien, dan slip gaji (dengan Kertas Kerja PPh 21) dihitung dari satu sumber data. Versi **DEMO** di folder ini memakai proyek Supabase dan bucket Cloudflare R2 yang **terpisah dari produksi**, dilengkapi 70 akun demo dan simulasi 2 tahun (Januari 2025 sampai hari ini) supaya bisa langsung dinilai tanpa menyentuh data sungguhan.

## Tangkapan Layar

![Halaman login dengan pemilih akun demo](screenshots/01-login.png)
*Halaman login: 3 tab akun demo (HRD 4, Supervisor 6, Karyawan 40) — satu klik langsung masuk. Daftar lengkap ada di [Akun Demo](#akun-demo).*

![Beranda admin HRD dan status koneksi cloud](screenshots/02-hrd-dashboard.png)
*Beranda Admin: status koneksi Supabase/Cloudflare, panel notifikasi (kelengkapan data, kontrak, validasi KTP/KK), dan ringkasan tindakan.*

![Panel Slip Gaji per periode](screenshots/03-slip-gaji.png)
*Panel HRD → Slip Gaji: rekap per periode, penghasilan periodik (THR/bonus), potongan, dan export rekap Excel.*

> Live demo: **belum dideploy**. Untuk memasangnya sendiri di Vercel/Netlify, lihat bagian [Deploy](#deploy).

## Fitur Utama

- **Presensi** — absen masuk/pulang dengan titik **GPS + radius lokasi**, foto **kamera live ber-watermark**, QR pos/area, bantu presensi (HRD/supervisor mencatatkan untuk karyawan), serta validasi absensi oleh supervisor/HRD.
- **Jadwal & shift** — template shift, jadwal per divisi, kalender jadwal, jam operasional divisi, dan izin tukar shift.
- **Pengajuan** — izin/cuti dan lembur dengan persetujuan berjenjang (supervisor → HRD), beserta riwayat statusnya.
- **Data & dokumen karyawan** — profil, unggahan KTP/KK, validasi dokumen, kontrak kerja (PKWT/PKO/PKWTT), panduan keluar/nonaktif, dan invoice klien.
- **Template PKO/PKWT + unggah dokumen** — HRD membuat template perjanjian (termasuk tombol **Muat Contoh PKO** berisi 18 pasal lengkap), memilih karyawan penerima, dan menyebarkannya sekaligus. Identitas Pihak Kedua (nama KTP, NIK, alamat, no. HP, posisi/penempatan) otomatis diambil dari profil masing-masing karyawan. Tidak ada tanda tangan digital di aplikasi: dokumen dapat diunduh sebagai **PDF** berisi pasal bernomor, identitas, **tanda tangan Direktur Farendra untuk Pihak Pertama tanpa materai**, serta **tempat materai Rp10.000 dan garis tanda tangan basah** untuk Pihak Kedua. Setelah dicetak, ditandatangani basah oleh Pihak Kedua, dan diberi materai, **karyawan atau staf HRD mengunggah hasil pindaiannya (PDF/JPG/PNG) dari tab Dokumen → PKO/PKWT atau editor kontrak**; berkas disimpan di Cloudflare R2 folder `contracts/<uid>/`. Unggahan karyawan masuk antrean verifikasi HRD: HRD membuka berkas, lalu menandai **Valid** atau **Ditolak + catatan** di tab **Validasi Dokumen**. Status dan catatan tampil di halaman karyawan; unggah ulang mereset status ke **Menunggu**. Unggahan dari editor PKO/PKWT langsung **Valid**. Mengubah isi kontrak otomatis menghapus hasil pindaian lama; kontrak yang dokumennya sudah diunggah dilewati saat distribusi kecuali HRD memilih untuk menimpanya.
- **Inventaris karyawan** — master barang yang bisa ditambah HRD (seragam, ID card, perangkat, kunci, dll), pencatatan barang yang dipegang tiap karyawan (jumlah, tanggal serah, kondisi), serta status pengembalian. Barang yang masih dipegang otomatis dibawa ke Exit Clearance; HRD menandai **Kembali / Hilang / Rusak** dan finalisasi diblokir selama masih ada barang wajib kembali.
- **Payroll & pajak** — slip gaji per periode (bulan kalender atau cut-off), penghasilan periodik (THR/bonus), potongan BPJS & PPh 21, Kertas Kerja PPh 21 dengan rekap bulanan (Januari–Desember, input tahun) dan total setahun penuh (biaya jabatan, PTKP/PKP, PPh Pasal 21 Desember), serta ekspor Excel/CSV per bulan atau setahun dengan cek-list kolom (termasuk Nama/Nomor REG, NPWP, data BPJS, dan rekap PPh 21) dan lembar rekap PTKP/TER.
- **Bukti transfer gaji** — HRD menandai gaji periode yang sudah masuk rekening (nominal, tanggal, referensi bank, dan screenshot bukti opsional); karyawan melihat status **Sudah/Belum ditransfer** beserta tanggal, rekening tujuan, referensi, dan bukti gambar langsung di slip. Nominal & rekening disnapshot saat transfer agar bukti tidak berubah bila absensi dikoreksi. Setiap pencatatan, perubahan, dan pembatalan tercatat di riwayat audit (aktor + waktu).
- **Asisten AI (HRD)** — menu **AI** berisi chatbot untuk pekerjaan HRD/Admin dan **histori percakapan** yang dipakai ulang lewat pencarian RAG lokal (TF-IDF + cosine, tanpa indeks vektor eksternal). Base URL, kunci API, dan model diatur dari **Pengaturan → Asisten AI** dan disimpan hanya di perangkat: tombol *Cek Base & Muat Model* menguji `GET /models` lalu mengisi daftar model otomatis, ditambah tombol *Uji Kirim* untuk membuktikan `POST /chat/completions` benar-benar menjawab. Jawaban model dirender sebagai **Markdown** (tebal, miring, daftar, blok kode, kutipan, dan **tabel GFM**) oleh parser lokal `src/utils/markdown.ts` — tanpa `dangerouslySetInnerHTML`, dan tautan `javascript:` otomatis ditolak.
- **Perintah AI untuk HRD** — selain tanya-jawab, chat AI menjalankan aksi yang dihitung aplikasi dari data nyata: `cek input data user menggunakan excel` + lampiran (validasi baris sebelum impor), `tambahkan divisi Marketing`, `tambahkan shift Malam untuk divisi Security jam 22:00-06:00`, `cek apakah user akan 26 hari kerja bulan ini`, `cek apakah slip gaji masuk`, dan `buat jadwal Security minggu depan` (bentrok dengan jadwal lama dilewati, tidak ditimpa). Pembuatan akun, divisi, dan shift selalu lewat kartu konfirmasi; hasil audit hari kerja/slip gaji bisa diunduh Excel/CSV/Markdown, dan slip yang gagal dibuat muncul di Panel Notifikasi HRD. Pembuatan akun massal (10 akun atau lebih dalam satu aksi) meminta kata sandi pemilik sesi HRD dan memverifikasinya langsung ke Supabase Auth — kata sandi tidak pernah dikirim ke model, tidak disimpan, dan tidak masuk histori chat.
- **Dokumen karyawan** — selain foto KTP/KK terkompresi, HRD bisa mengunggah **PDF, Word, Excel** (Ijazah, Sertifikat, Dokumen lain) langsung dari halaman Detail Karyawan; berkas disimpan apa adanya di Cloudflare R2 (maks. 8 MB) dan diunduh kembali lewat tautan sementara.
- **Impor & ekspor Excel karyawan** — tombol **Impor Excel** di Data Karyawan menyediakan template `.xlsx` siap isi, membaca `.xlsx/.xls/.csv`, memvalidasi tiap baris (email unik, divisi terdaftar, tanggal, gaji) sebelum membuat akun, dan menampilkan hasil per baris termasuk kata sandi awal yang dibuatkan otomatis. Ekspor Data Karyawan (Excel/CSV) tetap memakai pop-up kolom pilihan.
- **Tiga peran** — HRD/Admin, Supervisor, dan Karyawan, masing-masing dengan navigasi dan hak akses berbeda (ditegakkan RLS di database).
- **Lain-lain** — mode gelap/terang, notifikasi & daftar tugas, telemetry penggunaan fungsi, dan dashboard monitoring 50 pengguna.

## Tech Stack

| Lapisan | Teknologi | Versi |
| --- | --- | --- |
| UI | React + React DOM | 19.0.1 |
| Bahasa | TypeScript | 7.0.2 |
| Build tool | Vite | 8.3.0 |
| Styling | Tailwind CSS (plugin `@tailwindcss/vite`) | 4.3.3 |
| Ikon & animasi | lucide-react, motion | 0.546.0, 12.23.24 |
| Peta & QR | Leaflet, jsQR | 1.9.4, 1.4.0 |
| Database & auth | Supabase (PostgreSQL 15, Auth/GoTrue, PostgREST, RLS, Realtime) | `@supabase/supabase-js` 2.120.0 |
| Backend fungsi | Supabase Edge Functions (Deno) — `supabase/functions/` | — |
| Media (foto) | Cloudflare Workers + R2 — `r2-gateway/` | wrangler |
| Uji SQL offline | PGlite (PostgreSQL WASM) | 0.6.2 |
| Uji unit | Node test runner + esbuild | Node 22, esbuild 0.28.0 |
| Lint | ESLint | 10.15.0 |
| Runtime | Node.js | 22.x |
| Hosting | Vercel / Netlify (SPA statis; `vercel.json`, `netlify.toml` sudah disiapkan) | — |

## Prasyarat

Wajib:

- **Node.js 22.x** dan npm 10+ (dideklarasikan pada `engines` di `package.json`).
- **Git**.
- **Proyek Supabase** (paket gratis cukup) untuk database dan autentikasi — tanpa ini aplikasi hanya menampilkan halaman login.

Opsional (fitur terkait tetap jalan tanpa ini):

- **Akun Cloudflare** — untuk Worker + bucket R2 penyimpan foto (profil, KTP, KK, presensi, tugas). Tanpa `VITE_R2_GATEWAY_URL`, unggah foto memakai fallback data URL dan aksi khusus R2 menjawab "VITE_R2_GATEWAY_URL belum dikonfigurasi."
- **Supabase CLI** — dipakai lewat `npx supabase`, tidak perlu instalasi global, hanya untuk deploy Edge Functions.
- PostgreSQL lokal **tidak** diperlukan: verifikasi skema memakai PGlite di dalam Node.

## Instalasi & Konfigurasi

### 1. Clone dan install

```bash
git clone https://github.com/faridev33/HRIS-SBUM-DEMO.git
cd HRIS-SBUM-DEMO
npm install
```

### 2. Siapkan berkas `.env`

```bash
cp .env.example .env
```

Windows (PowerShell): `Copy-Item .env.example .env`

| Variabel | Wajib | Isi |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Ya | Project URL proyek Supabase **demo**, bentuk `https://<ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Ya | Publishable/anon key proyek demo (`sb_publishable_…` atau JWT `eyJ…`) |
| `VITE_R2_GATEWAY_URL` | Tidak | URL Worker R2 demo, mis. `https://sbe-r2-gateway-demo.<akun>.workers.dev` |

Nilai boleh disalin apa adanya dari dasbor Supabase — Vite memulihkan key yang ikut terbawa teks label, dan build gagal dengan pesan jelas bila URL/key kosong atau salah bentuk.

### 3. Setup database dan seeding data demo

1. Buat proyek Supabase **baru** (jangan pakai proyek produksi). Catat *Project URL* dan *publishable key*, lalu isikan ke `.env`.
2. Buka **SQL Editor**, jalankan berkas berikut **berurutan** (satu per satu, tekan Run):
   1. `supabase/01-schema.sql` — skema tabel.
   2. `supabase/02-rls-seed.sql` — data master (divisi, shift, aturan payroll) + seluruh policy RLS. Bootstrap admin: `admin@demo.sbe.local`.
   3. `supabase/03-self-service.sql` — RPC aksi mandiri karyawan.
   4. `supabase/04-demo-accounts.sql` — **seeding 50 akun demo** + jadwal, presensi, cuti, lembur, dan tugas. Query terakhir pada berkas ini menampilkan ringkasan jumlah baris dan daftar akun.
   5. `supabase/05-invoice-period-extras.sql` — migrasi tambahan untuk instalasi lama: kolom `period_extras` (nota tambahan invoice per periode, mis. peminjaman seragam). Skema segar dari `01-schema.sql` sudah memuat kolom ini; berkas ini idempoten.
   6. `supabase/06-migrate-allowances-to-components.sql` — **wajib untuk database yang sudah berisi data**: memindahkan Tunjangan Jabatan & Tunjangan Makan/Transport dari kolom `employees` menjadi komponen gaji (`payslip_components` scope `employee`), lalu menghapus kolomnya. Idempoten; skema segar dari `01-schema.sql` sudah tidak memuat kolom itu, dan `04-demo-accounts.sql` yang dibangkitkan ulang sudah menyisipkan komponennya.
   7. `supabase/07-push-subscriptions.sql` — tabel langganan Web Push per perangkat + RPC register/revoke. Opsional bila Web Push tidak dipakai.
   8. `supabase/08-push-outbox.sql` — outbox notifikasi dan RPC klaim/selesai untuk Edge Function `send-push`.
   9. `supabase/10-schedule-events.sql` — trigger perubahan jadwal + pengingat H-1 (opsional, bagian Web Push).
   10. `supabase/11-push-hardening.sql` — saklar pengiriman, metrik HRD, dan pencatatan klik (opsional, bagian Web Push).
   11. `supabase/12-payroll-payouts.sql` — tabel bukti transfer gaji bulanan + RLS + realtime. **Wajib untuk database yang sudah berjalan**; skema segar dari `01-schema.sql` sudah memuat tabel ini.
   12. `supabase/13-payroll-payout-audit.sql` — kolom aktor tepercaya (`recorded_by_uid`) + tabel riwayat `payroll_payout_audit` + trigger insert/update/delete. **Wajib setelah 12** untuk database yang sudah berjalan; skema segar sudah memuatnya.
   13. `supabase/16-contract-templates-and-signatures.sql` — tabel `contract_templates`, kolom distribusi/persetujuan/coretan TTD pada `employee_contracts`, RLS, realtime, dan RPC `submit_my_contract_signature`. **Wajib** sebelum memakai template PKO/PKWT dan tanda tangan coretan; skema segar dari `01-schema.sql` sudah memuat tabel/kolomnya.
   14. `supabase/17-employee-inventory.sql` — tabel `inventory_items` + `employee_inventory`, kolom `asset_checklist` pada pengajuan Exit Clearance, RLS, trigger, dan realtime. **Wajib** sebelum memakai menu HRD → Inventaris Karyawan.
   15. `supabase/18-contract-signed-scan.sql` — kolom `signed_scan_url` + `signed_scan_uploaded_at` pada `employee_contracts` untuk hasil pindaian kontrak bertanda tangan basah & bermaterai. **Wajib** sebelum mengunggah hasil pindaian kontrak.
   16. `supabase/19-contract-scan-review.sql` — kolom status verifikasi HRD, catatan, aktor pengunggah/verifikator, RPC `submit_my_contract_scan`, dan RPC `review_contract_scan`. **Wajib** agar karyawan bisa mengunggah hasil pindaian dan HRD memverifikasinya.
   17. `supabase/22-login-directory.sql` — fungsi `public.login_directory()` (SECURITY DEFINER, anon boleh memanggil, hanya tujuh kolom: nama, email, peran, jabatan, divisi, status aktif, `has_login`) yang membuat kartu login mengikuti isi tabel `employees` dan menandai baris yang belum punya akun `auth.users` dengan badge **Belum ada akun login**. **Wajib** supaya project yang hanya berisi 1 akun tidak menampilkan 70 kartu demo yang tidak ada. Tanpa berkas ini **tidak ada kartu akun yang ditampilkan** (hanya peringatan + formulir email/kata sandi); daftar demo bisa dibuka manual lewat tautan "Tampilkan daftar akun demo". Sudah ikut di `sql-setup-project-baru.sql`.
3. Akun demo dibuat langsung di `auth.users` dengan `email_confirmed_at` terisi, jadi bisa langsung masuk tanpa verifikasi email.

> **Status:** `.env` dan `r2-gateway/wrangler.toml` di folder ini sudah menunjuk proyek demo `ltlkfijzgcceirtgzqdf` yang berkas 01→19 sudah dijalankan di dalamnya (50 akun demo + data Januari 2026→hari ini). Fitur bukti transfer memerlukan `12-payroll-payouts.sql` dan `13-payroll-payout-audit.sql`; jalankan keduanya di SQL Editor sebelum memakai panel bukti transfer. Template PKO/PKWT + TTD coretan memerlukan `16-contract-templates-and-signatures.sql`. Menu Inventaris Karyawan memerlukan `17-employee-inventory.sql`. Unggah + verifikasi kontrak bertanda tangan basah + materai memerlukan `18-contract-signed-scan.sql` lalu `19-contract-scan-review.sql`. Ulangi langkah di atas hanya bila Anda memakai proyek Supabase lain.

Berkas `04-demo-accounts.sql` adalah **hasil generate**: sumber kebenarannya `src/demo/demoAccounts.ts`, dibangkitkan dengan `npm run demo:sql`. Jangan menyuntingnya manual.

### 4. Edge Functions (opsional — mengaktifkan menu Kelola Karyawan)

Menu **Tambah Karyawan**, **Reset kata sandi**, **Nonaktifkan**, dan **Hapus karyawan** memanggil Edge Function. Tanpa langkah ini menu tersebut menjawab error "fungsi tidak ditemukan"; fitur lain (presensi, jadwal, cuti, lembur, tugas, validasi, payroll) tetap berjalan.

```bash
npx supabase login
npx supabase link --project-ref <ref-proyek-demo>   # mengisi project_id pada supabase/config.toml
npx supabase config push                            # menerapkan verify_jwt + site_url/redirect demo
npx supabase functions deploy
npx supabase secrets set APP_ORIGIN="http://localhost:5173"
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY` disuntik otomatis oleh Supabase. `APP_ORIGIN` dipakai fungsi reset kata sandi untuk menyusun tautan — tanpa diisi, tautannya menunjuk domain produksi.

### 5. Cloudflare R2 (opsional — unggah foto)

1. Login Cloudflare lewat CLI: `npx wrangler login`.
2. Dari folder `r2-gateway/`:

   ```bash
   npx wrangler r2 bucket create sbe-hris-media-demo
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY   # service_role key proyek demo
   npx wrangler secret put SUPABASE_ANON_KEY           # publishable/anon key proyek demo
   npx wrangler deploy
   ```

3. Sesuaikan `r2-gateway/wrangler.toml` pada `[vars]` sebelum deploy: `SUPABASE_URL` (sama dengan `VITE_SUPABASE_URL`) dan `ALLOWED_ORIGINS` (tambahkan alamat deploy demo).
4. Salin URL Worker hasil deploy ke `VITE_R2_GATEWAY_URL` di `.env`.
5. Folder `payroll/` dipakai untuk screenshot bukti transfer gaji, dan `contracts/` untuk hasil pindaian kontrak PKO/PKWT/PKWTT. Deploy ulang Worker setelah memperbarui `r2-gateway/src/index.ts` agar kedua folder ini diizinkan; aksesnya dibatasi ke pemilik file dan HRD (supervisor tidak bisa membuka bukti gaji maupun kontrak).

### 6. Web Push (opsional — notifikasi jadwal)

Fase 1 (langganan perangkat), Fase 2 (pengirim outbox), Fase 3 (trigger perubahan jadwal + pengingat H-1), dan Fase 4 (kill switch + metrik + klik) sudah tersedia. Panduan pilot dan rollback ada di [`docs/push-rollout.md`](docs/push-rollout.md).

1. Jalankan `supabase/07-push-subscriptions.sql`, `supabase/08-push-outbox.sql`, `supabase/10-schedule-events.sql`, dan `supabase/11-push-hardening.sql`.
2. Buat pasangan kunci: `npm run vapid:generate`.
3. Simpan **public key** ke `VITE_VAPID_PUBLIC_KEY` di `.env` (dibaca saat build), lalu set Supabase secrets:

   ```bash
   npx supabase secrets set \
     VAPID_PUBLIC_KEY="<public-key>" \
     VAPID_PRIVATE_KEY="<private-key>" \
     VAPID_SUBJECT="mailto:hrd@sinarbungamas.co.id" \
     PUSH_CRON_SECRET="<random-panjang>"
   ```

4. Deploy fungsi: `npx supabase functions deploy send-push`.
5. Aktifkan ekstensi `pg_cron` dan `pg_net`, buat vault secret `push_function_url` + `push_cron_secret`, lalu jalankan `supabase/09-push-cron.sql` **setelah** `10-schedule-events.sql` dan `11-push-hardening.sql` (cron mengirim outbox setiap menit dan mengisi pengingat H-1 pukul 19:00 WIB).
6. Di iPhone/iPad, karyawan harus memasang aplikasi ke Home Screen agar Web Push berjalan.

Verifikasi tanpa mengirim push sungguhan: `npm run push:check`.

### 7. Jalankan aplikasi

```bash
npm run dev
```

Buka **http://localhost:5173**. Halaman login membaca daftar akun dari database lewat `public.login_directory()`, jadi kartu "Masuk cepat" sama dengan isi tabel `employees`: **1 akun di database = 1 kartu**, 50 akun = 50 kartu, 0 akun = tidak ada kartu. Kartu `@demo.sbe.local` masuk sekali klik (kata sandi demo terisi sendiri); akun lain mengisi email lalu meminta kata sandi. Formulir email + kata sandi selalu tersedia di bawah kartu, dan tombol ↻ memuat ulang daftar dari database. Kalau fungsinya belum dipasang, tidak ada kartu akun yang ditampilkan — hanya peringatan berisi berkas SQL yang perlu dijalankan plus formulir email + kata sandi, karena menampilkan daftar demo sebagai pengganti database pernah membuat halaman login memperlihatkan karyawan yang tidak ada di database (termasuk badge "Keluar"). Butuh akun demo? Buka tautan "Tampilkan daftar akun demo (bukan dari database)".

### 8. Asisten AI (opsional — chatbot + histori RAG)

Menu **AI** (khusus HRD/Admin) berisi chatbot dan histori percakapan yang dipakai ulang lewat pencarian RAG lokal. Servernya diatur **dari dalam aplikasi**, di **Pengaturan → Asisten AI**, tanpa mengubah `.env` atau rebuild:

1. **Base** — alamat endpoint bergaya OpenAI, bawaan `http://localhost:20128/v1`. Tombol **Cek Base & Muat Model** menguji `GET /models` lalu menampilkan latensi dan jumlah model. Pada 9router lokal responsnya ±417 KB / 839 model dan butuh ±8 detik karena daftar model dirakit ulang tiap permintaan (karena itu batas tunggunya 25 detik, bukan 10).
2. **API** — dikirim sebagai `Authorization: Bearer <kunci>`; kosongkan bila server tidak meminta kunci. Catatan: 9router lokal **tetap menolak `/chat/completions` tanpa kunci** walau `/v1/models` terbuka, jadi isi kunci agar chat berjalan.
3. **Model** — daftar model terisi otomatis dari base (bisa dicari dan dikelompokkan per penyedia). Bila server tidak menyediakan `/models`, kolomnya menjadi isian manual.

Ketiga nilai hanya disimpan di `localStorage` perangkat — tidak dikirim ke Supabase, tidak masuk repo, dan tidak ikut ter-build. Bila situs dibuka lewat **https** (mis. Vercel) sementara base masih **http://localhost**, browser memblokir permintaan (mixed content); jalankan demo di `localhost` untuk memakai 9router lokal.

**Menyusun jadwal shift dari chat** — tulis "buat jadwal Security minggu depan", "susun shift Operasional bulan depan", atau dengan tanggal eksplisit ("2026-12-21 s/d 2026-12-27"). Asisten menampilkan **usulan jadwal**: pratinjau 7 hari pertama (jumlah staf per shift per hari), total penugasan, dan tombol **Simpan Jadwal** / **Batal**. Baris jadwal dihitung `src/utils/schedulePlanner.ts` dari data nyata — karyawan aktif divisi itu, shift yang diizinkan aturan divisi, dan cuti/izin yang sudah disetujui (dilewati otomatis). Rotasi merata & bergilir: karyawan ke-i pada hari ke-d memakai shift `(i + d) mod jumlahShift`, jadi tidak ada yang selalu kena shift malam. Menyimpan memakai `saveShiftRoster` (menimpa jadwal tanggal yang sama). Rentang yang dikenali: hari ini, besok, minggu ini/depan, bulan ini/depan, "N hari", "seminggu", atau tanggal ISO.

**Audit identitas (KTP & KK)** — tulis "cek KTP dan KK karyawan, cocokkan dengan data" atau sebut satu orang ("cek KTP Budi Santoso"). Aplikasi memeriksa **lokal** (nomor identitas tidak dikirim ke model): struktur NIK 16 digit (kode wilayah, tanggal lahir DDMMYY — tanggal +40 untuk perempuan, nomor urut), kecocokan tanggal lahir & jenis kelamin hasil NIK dengan profil, nama KTP vs nama karyawan, kemiripan alamat KTP vs domisili, nomor KK 16 digit, nama ibu kandung, serta status foto KTP/KK (belum diunggah / menunggu / ditolak). Hasilnya berupa ringkasan skor per karyawan + kartu tabel yang bisa diunduh (Excel/CSV/Markdown); NIK & KK **disamarkan** (4 digit awal + 4 digit akhir) di kartu chat, data utuh tetap di Detail Karyawan. Logika: `src/utils/identityAudit.ts`.

**Ekspor berkas dari chat** — minta "buatkan file Excel semua karyawan", "ekspor karyawan divisi Security ke CSV", atau tempel baris data lalu "jadikan excel". Asisten menampilkan **kartu unduhan** berisi pratinjau tabel + tombol **Excel (.xlsx) / CSV / Markdown (.md)**. Untuk data karyawan, barisnya dibangun aplikasi langsung dari database (`src/utils/aiExport.ts`) — model tidak menulis nama/gaji sendiri, jadi tidak ada data karangan. Baris yang Anda tempel diekspor apa adanya. Berkas dibuat di peramban (xlsx via SheetJS, CSV dengan BOM + pemisah `;` agar rapi di Excel Indonesia); kolom yang diekspor: nama, email, divisi, jabatan, peran, status, tanggal masuk, shift — NIK, rekening, dan gaji tidak ikut.

**Lampiran dokumen di chat** — ikon klip di kolom pesan menerima **PDF, Word (.docx), Excel/CSV, TXT/MD** (maks **8 MB**, sampai 3 berkas per pesan). Berkas dikonversi **di peramban** menjadi **Markdown** (`src/utils/documentToMarkdown.ts`): PDF → teks per halaman (pdf.js), Word → Markdown (mammoth), Excel/CSV → tabel Markdown per sheet (SheetJS), TXT/MD → apa adanya. Setiap lampiran tampil sebagai chip berisi nama `.md`, tombol **Lihat** (pratinjau Markdown) dan **Unduh .md**, dan isinya ikut dikirim ke model (dipotong 12.000 karakter) sehingga asisten bisa membaca serta merangkum dokumen. Format Office lama `.doc`/`.ppt` sengaja ditolak dengan pesan "simpan ulang sebagai .docx/.xlsx" karena tidak bisa dibaca di peramban.

### 9. Dokumen PDF/Word/Excel & impor karyawan dari Excel

Dua fitur ini butuh satu migrasi SQL tambahan di Supabase SQL Editor:

```sql
-- isi berkas supabase/15-employee-document-kinds.sql
alter table public.employee_documents drop constraint if exists employee_documents_kind_check;
alter table public.employee_documents add constraint employee_documents_kind_check
  check (kind in ('ktp','kk','ijazah','sertifikat','lainnya'));
notify pgrst, 'reload schema';
```

Tanpa migrasi itu, unggahan dokumen pendukung ditolak database (`23514 violates check constraint employee_documents_kind_check`) dan aplikasi menampilkan pesan yang menyebut berkas migrasinya — bukan error generik.

**Unggah dokumen**: buka **Panel HRD → Data Karyawan → Detail** karyawan, bagian **Dokumen Pendukung (PDF / Word / Excel)**. Tiga slot: Ijazah, Sertifikat, Dokumen lain. Berkas PDF/Word/Excel/CSV/gambar (JPEG/PNG/WebP) maksimal **8 MB** disimpan apa adanya di R2 (worker `sbe-r2-gateway-demo` sudah mengizinkan tipe Office dan ukuran 8 MB untuk folder `documents`), sedangkan foto KTP/KK tetap dikompres 250 KB.

**Impor karyawan**: **Panel HRD → Data Karyawan → Impor Excel**.

1. **Unduh Template Excel** — menghasilkan `.xlsx` dua sheet: `Data Karyawan` (header + satu baris contoh) dan `Petunjuk Kolom`.
2. Isi satu baris per karyawan. Kolom wajib: **Nama Lengkap, Email, Divisi, Jabatan**. Opsional: Peran, Tanggal Masuk, Tipe Kontrak, Akhir Kontrak, Gaji Pokok, Kuota Cuti, Telepon, Alamat, Shift, Email Atasan, Kata Sandi Awal.
3. Unggah kembali berkasnya (`.xlsx`, `.xls`, `.csv`). Aplikasi menampilkan **pratinjau per baris**: hijau = siap, merah = dilewati beserta alasannya (email tidak valid/ganda, divisi belum terdaftar, tanggal atau gaji salah, peran HRD di luar divisi HRD).
4. Klik **Impor N Karyawan**. Setiap baris memakai alur yang sama dengan tombol *Input Karyawan Baru* (Edge Function `provision-employee`), jadi akun login benar-benar dibuat. Kolom **Kata Sandi Awal** boleh dikosongkan — kata sandi acak 12 karakter dibuatkan dan ditampilkan di daftar hasil agar bisa diserahkan ke karyawan.

Catatan: impor bersifat **menambah** (bukan memperbarui). Email yang sudah terdaftar otomatis dilewati sehingga aman mengunggah berkas yang sama dua kali.

**Input karyawan lewat chat** — dua cara. (1) Tulis **"buatkan user"**: asisten bertanya *dia siapa, apakah HRD/Admin atau karyawan divisi lain (divisi apa)*, lalu menampilkan formulir data wajib (nama lengkap, email, divisi, jabatan, peran) yang langsung berubah menjadi kartu konfirmasi. (2) Kirim format cepat `Nama | email | Divisi | Jabatan` (satu baris per karyawan, boleh banyak baris) untuk langsung ke kartu konfirmasi. Akun baru dibuat hanya setelah HRD menekan **Buat N akun** (Edge Function `provision-employee`, kata sandi awal 12 karakter dibuat otomatis dan ditampilkan). Model juga boleh mengusulkan sendiri lewat blok JSON `create_employees`, tetapi tetap tidak pernah menulis ke database tanpa konfirmasi — baris yang datanya kurang (mis. divisi kosong) ditandai merah beserta alasannya.

## Akun Demo

Kata sandi **semua** akun demo: `DemoSbe2026!`

### Akun HRD & Supervisor

| Email | Nama | Peran | Divisi | Masuk | Status |
| --- | --- | --- | --- | --- | --- |
| `admin@demo.sbe.local` | Bagus Prakoso | Admin HRD | HRD | 2023-02-06 | Aktif |
| `hrd.kompensasi@demo.sbe.local` | Nadia Kusuma | Admin HRD | HRD | 2023-02-17 | Aktif |
| `hrd.personalia@demo.sbe.local` | Ratih Purnamasari | Admin HRD | HRD | 2023-02-28 | Aktif |
| `hrd.rekrut@demo.sbe.local` | Dimas Prasetya | Admin HRD | HRD | 2023-03-11 | Aktif |
| `hrd.payroll@demo.sbe.local` | Nabila Zahra | Admin HRD | HRD | 2026-03-02 | Aktif |
| `spv.sec1@demo.sbe.local` | Taufik Hidayatullah | Supervisor | Security | 2023-05-05 | Aktif |
| `spv.sec2@demo.sbe.local` | Antonius Wibowo | Supervisor | Security | 2023-05-16 | Aktif |
| `spv.sec3@demo.sbe.local` | Dewa Anggara | Supervisor | Security | 2026-03-02 | Aktif |
| `spv.cs1@demo.sbe.local` | Endang Sulistyowati | Supervisor | Cleaning Service | 2023-03-22 | Aktif |
| `spv.ops1@demo.sbe.local` | Wahyu Nugraha | Supervisor | Operasional | 2023-04-13 | Aktif |
| `spv.ops2@demo.sbe.local` | Rendi Kurnia | Supervisor | Operasional | 2023-04-24 | Aktif |
| `spv.keu1@demo.sbe.local` | Melinda Hartono | Supervisor | Keuangan | 2023-04-02 | Aktif |

`admin@demo.sbe.local` adalah administrator utama: satu-satunya akun yang boleh mengelola akun HRD lain (padanan `BOOTSTRAP_ADMIN_EMAIL` di aplikasi produksi).

### Akun karyawan

40 akun lama memakai pola `usr.201@demo.sbe.local` … `usr.240@demo.sbe.local` (Security 12, Cleaning Service 9, Operasional 13, Keuangan 6). 20 akun berikut adalah karyawan yang **masuk di tengah skenario 2 tahun**; semuanya ikut tampil di kartu "Masuk cepat" (halaman login membaca `src/demo/demoAccounts.ts` + `src/demo/demoSeededAccounts.ts`, yang terakhir disalin dari database sesudah seeder jalan) sehingga totalnya 70 kartu — yang sudah keluar ditandai badge **Keluar**. Mulai 1.0.6 kartu ini dibaca dari database (`public.login_directory()`); dua berkas TypeScript itu hanya cadangan bila fungsinya belum dipasang.

| Email | Nama | Divisi | Masuk | Status |
| --- | --- | --- | --- | --- |
| `usr.241@demo.sbe.local` | Rizky Ramadhani | Operasional | 2025-08-04 | Aktif |
| `usr.242@demo.sbe.local` | Salsabila Putri | Keuangan | 2025-09-01 | Aktif |
| `usr.243@demo.sbe.local` | Andi Firmansyah | Security | 2025-10-06 | Aktif |
| `usr.244@demo.sbe.local` | Yuni Astuti | Cleaning Service | 2025-12-01 | Resign 2026-06-15 |
| `usr.245@demo.sbe.local` | Reza Pratama | Operasional | 2026-03-02 | Resign 2026-07-31 |
| `spv.sec3@demo.sbe.local` | Dewa Anggara | Security | 2026-03-02 | Aktif (supervisor) |
| `hrd.payroll@demo.sbe.local` | Nabila Zahra | HRD | 2026-03-02 | Aktif |
| `usr.248@demo.sbe.local` | Gilang Ramadhan | Operasional | 2026-05-04 | Aktif |
| `usr.249@demo.sbe.local` | Intan Permata | Keuangan | 2026-05-04 | Aktif |
| `usr.250@demo.sbe.local` | Hendra Wijaya | Security | 2026-05-04 | Aktif |
| `usr.251@demo.sbe.local` | Maya Sari | Cleaning Service | 2026-07-01 | Resign 2026-09-30 |
| `usr.252@demo.sbe.local` | Fajar Nugroho | Operasional | 2026-07-01 | Aktif |
| `usr.253@demo.sbe.local` | Rina Marlina | Keuangan | 2026-07-01 | Aktif |
| `usr.254@demo.sbe.local` | Doni Setiawan | Security | 2026-07-01 | Resign 2026-11-30 |
| `usr.255@demo.sbe.local` | Ayu Lestari | Operasional | 2026-09-01 | Aktif |
| `usr.256@demo.sbe.local` | Bayu Saputra | Security | 2026-09-01 | Aktif |
| `usr.257@demo.sbe.local` | Citra Dewi | Keuangan | 2026-09-01 | Aktif |
| `usr.258@demo.sbe.local` | Eko Prasetyo | Operasional | 2026-11-02 | Aktif |
| `usr.259@demo.sbe.local` | Lestari Ningsih | Cleaning Service | 2026-11-02 | Batal join |
| `usr.260@demo.sbe.local` | Rangga Aditya | Operasional | 2026-12-01 | Batal join |

### Skenario data 2 tahun (1 Jan 2025 – hari ini)

| Data | Jumlah | Keterangan |
| --- | --- | --- |
| Karyawan | 70 | 54 aktif, 14 resign, 2 batal join |
| Masuk kerja | 30 (2023) + 20 (2024) + 4 (2025) + 16 (2026) | Karyawan lama sudah bekerja sebelum periode data |
| Keluar | 5 (2025) + 11 (2026) | Exit clearance + status pencairan (Hold/Dicairkan) |
| Jadwal | 27.921 | Senin–Sabtu, libur nasional dilewati, Security rotasi PAGI/SIANG/MALAM |
| Riwayat presensi | 26.171 | 24 bulan penuh; 2.349 terlambat (9%), ±5% alpa, 364 tanpa clock out (1,4%) |
| Validasi presensi | 340 "Menunggu" | Terkonsentrasi 3 minggu terakhir agar menu validasi terisi |
| Pengajuan cuti/izin | 271 | Disetujui / ditolak / menunggu (pengajuan terbaru) |
| Pengajuan lembur | 364 | 320 disetujui, 14 menunggu, sisanya ditolak |
| THR | 2 periode | Maret 2025 & Maret 2026 (proporsional bila masa kerja < 12 bulan) |
| Kontrak kerja | 70 | PKWT diperpanjang; 3 kontrak sengaja mendekati habis |
| Dokumen KTP/KK | 133 | 126 valid; sisanya sengaja menunggu validasi/ditolak |

Membangun ulang seluruh skenario ini (destruktif — mengosongkan data kepegawaian & transaksi proyek demo):

```bash
npm run demo:seed2y            # build -> buat 20 akun baru -> wipe -> insert -> pulihkan master -> verifikasi
node scripts/seed-demo-2years.mjs build   # hanya menyusun dataset ke tmp/seed/dataset.json
node scripts/seed-demo-2years.mjs verify  # hitung ulang isi database
```

Data master (divisi, shift, lokasi absen, template kontrak, setelan payroll/invoice, komponen gaji, acuan gaji) **tidak** dihapus. Kredensial dibaca dari `.env` proyek + akun `admin@demo.sbe.local` — tidak ada kunci rahasia di repo.

Tanggal berjalan mengikuti jam saat seeder dijalankan: presensi hanya dibuat untuk shift yang **sudah dimulai**, dan shift yang belum selesai dibiarkan tanpa jam pulang. Kalau seeder dijalankan pukul 02.00 WIB, kartu "Hadir Hari Ini" memang 0 dan riwayat penuh berakhir kemarin — itu benar, bukan data hilang. Jalankan ulang `npm run demo:seed2y` untuk menyegarkan skenario ke tanggal berjalan (data lama dibangun ulang, bukan ditumpuk).

> **Jangan menjalankan `supabase/04-demo-accounts.sql` atau `npm run demo:sql` setelah seeding 2 tahun.** Berkas itu membuat ulang skenario lama (50 akun, semua masuk 1 Jan 2026) dan menimpa data hasil seeder ini. `99-wipe-data.sql` tetap boleh untuk mengosongkan, tetapi setelahnya jalankan `npm run demo:seed2y` lagi. Untuk mengosongkan dan menyisakan satu akun HRD (siap data sungguhan), pakai `supabase/21-reset-keep-hrd-only.sql` — lihat `SETUP-DATABASE-BARU-16DES2026.md` §3.1.

### Skenario 50 orang: Security 24 jam & Cleaning Service (pagi/sore)

Pengisi data alternatif bila yang diinginkan hanya dua divisi lapangan — 25 Security + 25 Cleaning Service, jadwal & presensi 2 tahun (1 Januari 2025 → hari ini):

| Isi | Nilai |
| --- | --- |
| Karyawan | 50 (1 koordinator + 24 anggota di tiap divisi) |
| Security | shift `SECURITY24` (07:00–07:00), pola 24 jam kerja / 24 jam libur, tetap jaga Sabtu–Minggu & libur nasional |
| Cleaning Service | Senin–Sabtu; nomor ganjil `PAGI` (06:00–14:00), genap `SIANG` (14:00–22:00) |
| Gaji pokok | Security Rp 5.000.000 · Cleaning Service Rp 4.000.000 (target hari kerja 13 / 22) |
| Jadwal · presensi | ±24.000 jadwal · ±23.300 presensi (±3% alpa, ±12% terlambat, ±1,5% tanpa clock out) |

```bash
npm run demo:seed50                                   # build -> master -> wipe -> insert -> verify (+ SQL akun)
node scripts/seed-security-cleaning-50.mjs verify     # hitung ulang isi database
node scripts/seed-security-cleaning-50.mjs akun-sql   # tulis tmp/seed/akun-sc50.sql (50 akun login)
```

Seeder ini menampilkan kembali shift `PAGI`/`SIANG`, mengisi `division_shift_rules` div-cs (PAGI 06:00–14:00 sebagai default + SIANG 14:00–22:00, toleransi telat 15 menit) dan div-sec (`SECURITY24`), lalu membangun ulang **hanya** data 50 karyawan tersebut — baris HRD dan data master lain tidak disentuh. Akun login 50 orang dibuat dengan menempelkan `tmp/seed/akun-sc50.sql` di Supabase SQL Editor (kata sandi `DemoSbe2026!`); tanpa langkah itu data tetap terlihat dari akun HRD.

### Memeriksa hitungan gaji

1. Masuk dengan `admin@demo.sbe.local`.
2. Buka **Panel HRD → Slip Gaji**; daftar periode kini mencakup **24 bulan** (Januari 2025 – Desember 2026).
3. Pilih **Desember 2026** (bulan berjalan) atau **Maret 2025** (bulan dengan THR).

Hasil terukur saat seeding terakhir: Desember 2026 → Rp 210.033.362 untuk 54 karyawan (bruto Rp 230.101.393 + lembur Rp 350.867 − potongan BPJS & telat Rp 20.418.898); Maret 2025 → Rp 438.167.912 termasuk THR 50 karyawan. Angka bergeser bila data diedit lewat aplikasi.

## Perintah

| Perintah | Fungsi |
| --- | --- |
| `npm run dev` | Jalankan aplikasi demo (Vite, http://localhost:5173) |
| `npm run build` | Build produksi ke `dist/` |
| `npm run preview` | Pratinjau hasil build |
| `npm test` | Seluruh `*.test.ts` (logika HRIS, export, kompresi media, aturan Firestore lama) |
| `npm run lint` | Typecheck aplikasi (`tsc --noEmit`; `r2-gateway/` dan Edge Function/Deno dikecualikan karena punya runtime sendiri) |
| `npm run demo:sql` | Bangkitkan ulang `supabase/04-demo-accounts.sql` dari `src/demo/demoAccounts.ts` |
| `npm run demo:check` | Jalankan 01→08 + 10 + 11 di PostgreSQL bersih (PGlite), parse template cron 09, lalu cek jumlah akun, integritas atasan, kata sandi bcrypt, RPC push, trigger jadwal, pengingat H-1, kill switch, metrik, klik, dan keamanan seed ulang |
| `npm run demo:seed2y` | Bangun ulang skenario data 2 tahun (70 karyawan, presensi 2025–2026) di proyek demo — **destruktif** |
| `npm run setup:sql` | Bangkitkan ulang `sql-setup-project-baru.sql` dari `supabase/*.sql` (jalankan setiap kali ada migrasi baru) |
| `npm run demo:seed50` | Bangun ulang skenario 50 orang Security 24 jam + Cleaning Service (presensi & jadwal 2025–2026) — menghapus & mengisi ulang data 50 karyawan itu saja |
| `npm run vapid:generate` | Buat pasangan kunci VAPID untuk Web Push |
| `npm run push:check` | Typecheck + uji enkripsi/header Web Push tanpa mengirim ke FCM (butuh Deno via `npx`) |
| `cd r2-gateway && npm install && npm run typecheck` | Typecheck Worker R2 (`@cloudflare/workers-types`) |

### Verifikasi sebelum push

```bash
npm run lint
npm run demo:check
npm test
npm run build
```

Empat perintah itu (typecheck, validasi SQL demo, uji unit, build produksi) adalah pemeriksaan standar sebelum perubahan di-commit. Jika menyentuh Web Push/Edge Function, jalankan juga `npm run push:check`. Mengubah daftar akun: sunting `src/demo/demoAccounts.ts`, jalankan `npm run demo:sql`, lalu jalankan ulang `supabase/04-demo-accounts.sql` di Supabase. `npm run demo:check` juga menjalankan `22-login-directory.sql` di PostgreSQL bersih dan memeriksa jumlah kartu, daftar kolom, dan hak akses anon. Menambah/mengubah berkas migrasi: jalankan `npm run setup:sql` agar `sql-setup-project-baru.sql` ikut memuat berkas baru.

## Deploy

Aplikasi ini SPA statis; `vercel.json` dan `netlify.toml` sudah menetapkan build command, output `dist/`, rewrite SPA, dan header keamanan.

1. Impor repo ini di Vercel/Netlify.
2. Isi tiga variabel `VITE_*` di dasbor hosting (minimal URL + anon key Supabase demo).
3. Deploy, lalu sesuaikan `site_url`/`additional_redirect_urls` (`supabase/config.toml`), `APP_ORIGIN` (secret Edge Function), dan `ALLOWED_ORIGINS` (`r2-gateway/wrangler.toml`) ke alamat deploy demo.

Pada Vercel, build gagal dengan pesan yang menyebut variabel mana yang salah bila `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` masih kosong atau salah bentuk.

### Versi & Rollback

Setiap rilis diberi nomor versi dan tag git, sehingga bug di produksi bisa dikembalikan ke versi sebelumnya:

```bash
npm run versi                                        # lihat versi/tag sekarang
npm run rilis -- 1.0.1 --pesan "fix: ..." --ya       # build + tag + push (memicu deploy)
npm run rollback -- v1.0.0 --ya                      # kembalikan kode ke tag lama
```

Rollback instan tanpa build tersedia di Vercel: **Deployments → deployment stabil → Promote to Production**. Panduan lengkap (termasuk batasan: database, Edge Function, dan env var tidak ikut rollback) ada di [MANUAL-VERSI-DAN-ROLLBACK.md](MANUAL-VERSI-DAN-ROLLBACK.md).

## Keamanan

- **`.env` tidak ikut ter-commit.** `.gitignore` memuat `.env*` dengan pengecualian `!.env.example`, jadi hanya contohnya yang masuk repo.
- **Hanya kunci publik di frontend.** `sb_secret_…`/`service_role` tidak pernah ada di `.env` aplikasi: nilainya ikut ter-bundle ke browser, dan build Vite menolaknya.
- **Kunci rahasia hanya di server.** `SUPABASE_SERVICE_ROLE_KEY` disimpan lewat `wrangler secret put` (Worker R2) dan otomatis tersedia di Edge Function.
- **Hak akses di database.** 25 tabel dengan policy RLS per peran; peran aplikasi tetap hanya melihat data sesuai jabatannya meski memanggil API langsung.
- **Data demo bukan data asli.** Jangan pernah mengisi data karyawan sungguhan ke proyek Supabase demo; seluruh isinya bisa dihapus (`DELETE` pada blok "0. Bersihkan data demo lama" di `04-demo-accounts.sql`).
- **Sebelum dibagikan.** Ganti `ALLOWED_ORIGINS`, `site_url`/`additional_redirect_urls`, dan `APP_ORIGIN` dari nilai `localhost` ke alamat deploy demo.

## Catatan Penting

- Proyek ini adalah salinan aplikasi produksi. Folder produksi (`frontend/`, `supabase/`, dan `r2-gateway/` di root proyek) tetap asli — perubahan di sini tidak menyentuh produksi, dan sebaliknya.
- Berkas `firebase.json`, `firestore.rules`, dan `functions/` adalah sisa versi Firebase lama. Aplikasi berjalan sepenuhnya di Supabase; aturan Firestore hanya masih ikut diuji oleh `npm test`.
- Menjalankan `04-demo-accounts.sql` berulang kali aman: blok `DELETE` di awal berkas membersihkan seed sebelumnya dan seluruh `INSERT` memakai `ON CONFLICT DO NOTHING`.
- `src/utils/supabaseDb.ts` membaca tabel secara **berhalaman** (`fetchAllPages`). PostgREST memotong hasil pada 1000 baris; tanpa paginasi, menu Gaji hanya melihat sebagian riwayat presensi dan upah terhitung kurang. Perbaikan ini belum ada di aplikasi produksi (`frontend/src/utils/supabaseDb.ts`).
- Tab **Validasi Absensi** (HRD & Supervisor) menampilkan 60 baris terbaru lebih dulu; sisanya lewat tombol **Tampilkan 60 baris lagi** agar 3.956 baris absensi tidak membuat halaman tersendat.
- Contoh surat/berkas (KTP, KK, lampiran izin) tidak disertakan — isinya kosong atau tautan R2 kosong sampai diunggah dari aplikasi.

## Lisensi & Kontak

**Proprietary — All rights reserved.** Kode dan aset pada repositori ini milik PT Sinar Bunga Mas dan hanya boleh digunakan untuk keperluan internal/demo perusahaan. Tidak ada lisensi open source yang diberikan; dilarang menyalin, memodifikasi, atau mendistribusikan tanpa izin tertulis.

Dikembangkan oleh **SBUM IT Division** (faridev33).

- Pengembang: faridev33 — <faridev33@gmail.com>
- Aplikasi produksi: <https://github.com/SiddiqBayu23/Fix-PT-Sinar-Bunga-Mas>
