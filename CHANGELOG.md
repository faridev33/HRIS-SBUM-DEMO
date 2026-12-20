# Changelog

Semua perubahan penting pada aplikasi Presensi SBM (Demo) dicatat di berkas ini.
Format mengikuti [Keep a Changelog](https://keepachangelog.com/id/1.1.0/), dan versi
mengikuti [Semantic Versioning](https://semver.org/lang/id/).

Nomor versi di sini **harus sama** dengan `APP_VERSION` di `src/utils/appVersion.ts`
(ditampilkan di login, Pengaturan, dan footer) serta `version` di `package.json`.

Alur rilis dan rollback: lihat [MANUAL-VERSI-DAN-ROLLBACK.md](MANUAL-VERSI-DAN-ROLLBACK.md).

## [1.0.6] - 2026-12-17

- feat(login): kartu "Masuk cepat" dibaca dari database lewat RPC `public.login_directory()` (`supabase/22-login-directory.sql`), sehingga jumlah kartu = jumlah akun di tabel `employees` — project yang hanya berisi 1 akun HRD menampilkan tepat 1 kartu, bukan 70 akun demo bawaan. Kolom yang dibuka hanya nama, email, peran, jabatan, divisi, dan status aktif; NIK, gaji, dan data pribadi lain tidak ikut.
- feat(login): formulir email + kata sandi selalu tampil di bawah kartu (sebelumnya tidak ada, sehingga akun di luar daftar demo tidak bisa masuk dari UI). Kartu akun non-demo mengisi email lalu meminta kata sandi; kartu `@demo.sbe.local` tetap sekali klik.
- feat(login): daftar kosong menampilkan arahan membuat akun HRD pertama (`20-bootstrap-admin.sql`), kegagalan baca RPC menyembunyikan kartu akun dan hanya menampilkan peringatan + formulir (daftar demo dibuka manual lewat tautan "Tampilkan daftar akun demo"), serta tombol ↻ memuat ulang daftar dari database.
- fix(login): halaman login tidak lagi menampilkan akun demo (termasuk badge "Keluar") seolah-olah data database ketika RPC `login_directory` belum dipasang/gagal dibaca; kartu hanya berasal dari database atau dari daftar demo yang dibuka sendiri oleh pengguna.
- feat(infra): `npm run setup:sql` membangkitkan `sql-setup-project-baru.sql` dari `supabase/*.sql`; berkas gabungan itu kini memuat `22-login-directory.sql`.
- feat(login): ringkasan di atas daftar kartu ("N dari M akun belum punya akun login") dan pesan klik kartu kini menyebut berkas akun yang perlu ditempel (`tmp/seed/akun-sc50.sql`, sandi `DemoSbe2026!`).
- fix(login): kartu yang barisnya ada di `employees` tetapi belum punya akun `auth.users` (mis. data `demo:seed50` sebelum berkas akun SQL-nya ditempel) kini berlabel **Belum ada akun login** dan tidak mencoba masuk — sebelumnya satu klik selalu berakhir "Email atau kata sandi salah". Butuh `supabase/22-login-directory.sql` versi terbaru (kolom `has_login`).
- fix(login): pesan galat daftar akun menyebut langkah perbaikannya — galat `PGRST202` / "schema cache" diarahkan ke `supabase/22-login-directory.sql` lalu `notify pgrst, 'reload schema';`, sedangkan galat jaringan diarahkan ke `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.
- test(sql): `npm run demo:check` menjalankan `22-login-directory.sql` dan memeriksa jumlah kartu = jumlah karyawan, tujuh kolom yang dibuka, penanda `has_login`, SECURITY DEFINER, serta hak EXECUTE untuk anon.

## [1.0.5] - 2026-12-17

- feat(ai): pembuatan akun massal lewat chat (10 akun atau lebih dalam satu aksi) meminta kata sandi pemilik sesi HRD dan memverifikasinya langsung ke Supabase Auth; kata sandi tidak dikirim ke model AI, tidak disimpan, dan tidak masuk histori chat.
- feat(ai): chat bisa **memeriksa** data karyawan dari lampiran Excel/CSV tanpa membuat akun, menandai baris siap vs perlu diperbaiki, dan mengunduh hasil validasi sebagai Excel/CSV/Markdown.
- feat(ai): perintah "tambahkan divisi ..." dan "tambahkan jam kerja/shift untuk divisi ... pada jam ..." diusulkan sebagai kartu konfirmasi; shift baru otomatis masuk katalog dan diizinkan untuk divisinya.
- feat(ai): audit target hari kerja (bawaan 26 hari, mengikuti Pengaturan Payroll) serta audit kesiapan slip gaji per periode; slip yang gagal dibuat (gaji pokok kosong, hasil negatif, galat hitung) muncul di Panel Notifikasi HRD.
- fix(ai): penyusunan jadwal otomatis melewati penugasan yang bentrok dengan jadwal lama, sehingga tidak ada jadwal dobel yang saling menimpa.
- feat(brand): logo SBUM resmi (wordmark putih futuristik) dipakai di login, reset kata sandi, header, layar boot, favicon, dan ikon PWA.
- feat(profil): karyawan dapat mengisi sendiri NIK KTP dan Nomor Kartu Keluarga (KK) di Pengaturan → Identitas & Keluarga; wajib tepat 16 digit angka dan tersimpan ke `employee_profiles`.
- feat(inventaris): master barang (seragam, ID card, perangkat, kunci) + barang yang dipegang karyawan; snapshot barang otomatis masuk Exit Clearance, status Kembali/Hilang/Rusak, dan finalisasi diblokir selama barang wajib masih dipegang. Butuh migrasi `supabase/17-employee-inventory.sql`.
- feat(kontrak): HRD membuat template PKO/PKWT/PKWTT dan menyebarkannya ke banyak karyawan; karyawan menekan tombol "Saya Sudah Membaca dan Setuju" lalu menandatangani dengan coretan; HRD memantau status persetujuan, melihat gambar TTD, dan dapat meresetnya. Butuh migrasi `supabase/16-contract-templates-and-signatures.sql`.
- feat(kontrak): kontrak PKO/PKWT/PKWTT diunduh sebagai **PDF** (bukan Word) lengkap dengan pasal bernomor, identitas, gambar TTD elektronik, serta tempat **materai Rp10.000 dan tanda tangan basah** untuk kedua pihak; HRD dapat mengunggah hasil pindaian kontrak yang sudah ditandatangani basah & bermaterai (PDF/JPG/PNG) ke Cloudflare R2 langsung dari editor kontrak. Butuh migrasi `supabase/18-contract-signed-scan.sql`.
- feat(kontrak): karyawan dapat mengunggah sendiri hasil pindaian PKO/PKWT/PKWTT dari tab **Dokumen → PKO/PKWT** (PDF/JPG/PNG, maks. 8 MB) ke Cloudflare R2 folder `contracts/<uid>/`; HRD memverifikasi lewat tab **Validasi Dokumen** dengan status **Valid/Ditolak + catatan**, dan statusnya tampil kembali di halaman karyawan. Butuh migrasi `supabase/19-contract-scan-review.sql` dan deploy ulang Worker R2 (`contracts` folder).
- feat(kontrak): template PKO menyediakan contoh 18 pasal bernomor (termasuk 4A/14A/14B) yang bisa dimuat HRD; identitas Pihak Kedua (nama KTP, NIK, alamat, no. HP, posisi dan penempatan) terisi otomatis per karyawan; pratinjau menampilkan judul pasal + poin bernomor.
- feat(kontrak): template PKO kini mengikuti dokumen operasional — tanpa kalimat pembuka, kop “PT Sinar Bunga Mas Mitra Operasional Penjualan (DSE/Telemarketing)”, tabel identitas Pihak Kedua saja (Pihak Pertama tetap tampil di kop dan kolom TTD), serta tombol **Template PKO** sekali klik di Panel HRD.
- feat(koneksi): layar boot menampilkan peringatan, tombol coba lagi, dan "tetap tunggu" bila Cloud HRIS tidak merespons dalam 12 detik.
- feat(infra): endpoint purge media absensi di Worker R2, skrip `check-schema.mjs`, `purge-r2-attendance.mjs`, `seed-demo-2years.mjs`, SQL `20-bootstrap-admin.sql`/`21-reset-keep-hrd-only.sql`, dan `sql-setup-project-baru.sql` untuk proyek demo baru.

## [1.0.4] - 2026-12-13

- feat(ai): asisten bisa mengajukan pembuatan akun karyawan lewat chat (format Nama | email | Divisi | Jabatan atau bahasa alami) dengan kartu konfirmasi, validasi, dan kata sandi otomatis

## [1.0.3] - 2026-12-13

- feat(ai): jawaban asisten dirender sebagai Markdown (tebal, daftar, blok kode, kutipan, tabel GFM) lewat parser lokal tanpa HTML mentah

## [1.0.2] - 2026-12-13

- feat(dokumen): unggah PDF/Word/Excel sebagai dokumen pendukung, impor karyawan massal dari Excel (template .xlsx, validasi per baris, kata sandi awal otomatis), plus NIK baru berbasis peran dan tanggal masuk
- feat(kepegawaian): NIK baru = kode peran (SPV/HRD/KRY) + tahun-bulan masuk + nomor urut 5 digit yang reset tiap bulan.
- Dokumen pendukung membutuhkan migrasi `supabase/15-employee-document-kinds.sql` (memperluas CHECK constraint jenis dokumen ke ijazah/sertifikat/lainnya).

## [1.0.1] - 2026-12-13

- feat(ai): navbar HRD (Panel Admin/Panel HRD/AI/Pengaturan), panel AI dengan chatbot plus histori RAG, dan Pengaturan -> Asisten AI untuk base, API key, serta model (cek base dan daftar model otomatis)

## [1.0.0] - 2026-12-13

Rilis basis (baseline pertama yang diberi tag). Isi:

- Presensi GPS + radius lokasi, kamera live ber-watermark, QR pos/area, bantu presensi,
  dan validasi absensi oleh supervisor/HRD.
- Jadwal & shift: template shift, jadwal per divisi, kalender, jam operasional,
  izin tukar shift.
- Pengajuan izin/cuti dan lembur dengan persetujuan berjenjang.
- Data karyawan: profil, unggah & validasi KTP/KK, kontrak (PKWT/PKO/PKWTT),
  invoice klien, panduan keluar/nonaktif.
- Payroll: slip gaji per periode, THR/bonus, potongan BPJS & PPh 21, Kertas Kerja
  PPh 21 (rekap bulanan dan setahun), ekspor Excel/CSV dengan cek-list kolom.
- Bukti transfer gaji dengan snapshot nominal/rekening dan riwayat audit.
- Tiga peran (HRD/Admin, Supervisor, Karyawan) ditegakkan RLS Supabase.
- Mode gelap/terang, notifikasi & daftar tugas, PWA + Web Push, telemetry penggunaan,
  dashboard monitoring 50 pengguna demo.
- Halaman demo: 50 akun siap pakai (HRD 4, Supervisor 6, Karyawan 40).
