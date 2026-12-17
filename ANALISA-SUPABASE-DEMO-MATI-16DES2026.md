# Analisa: Cloud HRIS Supabase Demo Mati / "Menghubungkan..." Berputar Terus

Tanggal: 16 Desember 2026 · Project: `wakrttffavjmdzbewhxg.supabase.co` (Supabase project **demo**)
Lingkup: aplikasi `Demo/` (localhost:5173) — bukan aplikasi produksi
Status saat dokumen ini ditulis: **belum pulih penuh** — per 20.37 WIB, `employees` timeout 25 detik dan `POST /auth/v1/token` timeout 30 detik (Auth & PostgREST masih bermasalah)

---

## 1. Ringkasan (verdict)

1. **Pemicunya: project Supabase di-pause, lalu di-restore.** Dashboard sendiri menampilkan "Recently restored projects can take up to 5 minutes to become fully operational." Selama pause, aplikasi tidak bisa login dan tidak bisa membaca tabel — itu yang membuat layar "Menghubungkan ke Cloud HRIS PT Sinar Bunga Mas..." berputar terus.
2. **Setelah restore, pemulihannya tidak bersih.** Sampai 20.29 WIB, layanan yang dibutuhkan aplikasi masih gagal: `Auth` (login) timeout 30 detik setiap percobaan, `PostgREST` (baca tulis tabel) membalas `500` dengan `57014 canceling statement due to statement timeout`, dan sesekali `200` setelah 14-27 detik.
3. **Data Anda tidak hilang.** `Database`, `Storage`, `Realtime`, `Edge Functions` berstatus Healthy. Tidak ada operasi tulis yang setengah jalan dari sisi aplikasi: aplikasi berhenti di tahap *membaca* profil.
4. **Satu bug di aplikasi memperburuk persepsi**: layar tunggu tidak punya batas waktu dan tidak punya pesan error, jadi gangguan server terlihat seperti aplikasi menggantung. Sudah diperbaiki (lihat §8).

---

## 2. Bukti terukur

### 2.1 Status layanan di dashboard (dari pengguna, 16 Des 2026 ±20.00 WIB)

| Layanan | Status | Arti untuk aplikasi ini |
|---|---|---|
| Database | Healthy | Proses database hidup; data aman |
| PostgREST | **Unhealthy** | Semua `from('tabel')` (baca/tulis tabel) gagal → aplikasi tidak bisa memuat profil, karyawan, presensi |
| Auth | **Unhealthy** | Login, refresh token, `getSession()` gagal → tidak bisa masuk aplikasi |
| Realtime | Healthy | Channel realtime hidup, tetapi datanya tidak bisa di-query |
| Storage | Healthy | Berkas/avatars aman |
| Edge Functions | Healthy | `provision-employee`, `delete-employee`, `send-push` siap |

Dua yang merah adalah **dua pintu masuk utama** aplikasi. Karena keduanya mati sementara sisanya hidup, gejalanya sangat spesifik: aplikasi bisa "connect" tapi tidak pernah selesai memuat.

### 2.2 Riwayat probe dari laptop ini (URL & anon key dari `Demo/.env`)

| Waktu (WIB) | Probe | Hasil |
|---|---|---|
| ±15.40 | `POST /auth/v1/token` (login) | **504** setelah 53 detik |
| ±15.40 | `GET /rest/v1/employees?select=uid&limit=1` | **500** setelah 21,7 detik |
| 17.14 | `GET /rest/v1/employees` | `200` setelah 12,9 detik |
| 17.16 | `GET /rest/v1/employee_profiles` | `200` setelah 3,6 detik |
| 17.18 | `GET /rest/v1/employees` | `200` setelah 4,4 detik |
| 20.24 | `rest` ulang | **500** `{"code":"57014","message":"canceling statement due to statement timeout"}` |
| 20.24 | `POST /auth/v1/token` | timeout 30 detik (5 percobaan berturut-turut semuanya timeout) |
| 20.27 | `GET /rest/v1/employees` | `200` setelah **27,3 detik** (payload `[]` — diblokir RLS, tapi query jalan) |
| 20.29 | `GET /auth/v1/health` | `200` tetapi **0,4-23,8 detik** (sangat bervariasi) |
| 20.37 | `GET /rest/v1/employees` & `POST /auth/v1/token` | timeout 25 s & timeout 30 s — **belum pulih** (gateway `401` tetap cepat 0,36 s) |

Pembanding pada jam yang sama (±17.17), project **produksi** `iabolqijqtqnzcvcwzlt`:

| Probe | Hasil |
|---|---|
| `GET /rest/v1/employees?select=uid&limit=1` | `200` setelah **0,60 detik** |
| `GET /rest/v1/employees` (ulang) | `200` setelah **2,56 detik** |

**Kesimpulan dari perbandingan ini**: jaringan kantor/laptop, DNS, dan sertifikat TLS **bukan** penyebab. Dua project Supabase diakses dari mesin yang sama pada saat yang sama; yang demo gagal, yang produksi normal. Waktu normal Supabase adalah < 0,5 detik, jadi project demo berada di 10-50x kondisi normal.

### 2.3 Bukti di browser (aplikasi asli, bukan simulasi)

Dengan sesi login disuntik agar melewati halaman login, `localhost:5173`:

| Detik | Yang tampil |
|---|---|
| 3 | "Menghubungkan ke Cloud HRIS PT Sinar Bunga Mas..." (spinner) |
| 14-30 | "Cloud HRIS belum merespons — Sudah menunggu … detik tanpa jawaban dari wakrttffavjmdzbewhxg.supabase.co" (setelah perbaikan §8) |
| 40-110 | Kembali ke halaman login karena refresh token ditolak Auth |
| sampai 2 menit | Panel HRD tidak pernah terbuka |

Ini membuktikan: yang gagal adalah **pemuatan data awal** (profil + koleksi), bukan render aplikasi. Halaman login tampil normal tanpa error konsol.

---

## 3. Apa yang sebenarnya terjadi (urutan mekanisme)

1. Project demo berhenti melayani request → di dashboard statusnya jadi *Paused* (dashboard kemudian menyebutnya "recently restored" setelah Anda memulihkan).
2. Selama paused: `Auth` dan `PostgREST` tidak punya proses; request dari aplikasi menggantung sampai gateway membalas `504 upstream request timeout` / `500`.
3. Anda restore project. Container database + storage + realtime menyala lebih dulu (karena tidak butuh memuat skema), sementara `PostgREST` harus membuka pool koneksi dan memuat *schema cache*, dan `Auth` harus menjalankan migrasi GoTrue ke database. Keduanya paling lama.
4. Database baru bangun = cache kosong, IOPS masih dingin. Query yang biasanya 0,2 detik bisa jadi 10-27 detik, dan sebagian melewati `statement_timeout` → `57014`.
5. Aplikasi, saat dibuka, langsung menembak 28 langganan realtime + pembacaan seluruh koleksi sekaligus. Semua request itu menumpuk di pool koneksi yang masih dingin, sehingga terjadi saling tunggu: login lambat, query timeout.
6. Layar tunggu aplikasi menunggu `currentUser` yang hanya terisi setelah langkah 5 selesai. Karena langkah 5 tidak pernah selesai, layar berputar tanpa batas waktu.

---

## 4. Kenapa dashboard bilang "Database Healthy" tapi aplikasi tetap mati

"Healthy" di dashboard = **proses** database hidup dan bisa dijangkau. Ia tidak mengukur apakah query selesai dalam batas waktu.

Bukti bahwa jalur query tetap sakit walau Database "Healthy": `GET /rest/v1/employees?select=uid&limit=1` (satu baris!) dibalas:

```
HTTP 500
{"code":"57014","details":null,"hint":null,"message":"canceling statement due to statement timeout"}
```

`57014` adalah kode PostgreSQL "statement dibatalkan karena melewati batas waktu". Query satu baris tidak akan pernah kena timeout kalau database sehat — artinya saat itu database sedang **jenuh atau terkunci**, bukan sekadar prosesnya hidup. Ini khas kondisi:
- pool koneksi habis (semua koneksi dipakai request yang menggantung), atau
- compute/IOPs Free tier sedang di-throttle setelah burst, atau
- ada transaksi/lock panjang yang menahan tabel, atau
- autovacuum/bloat berat.

Auth memakai database yang sama, jadi login ikut menggantung (5/5 percobaan timeout 30 detik).

---

## 5. Mengapa project bisa ter-pause

Dashboard Anda menunjukkan project **pernah** ter-pause dan baru dipulihkan. Ada empat jalur yang bisa membuat itu terjadi; mana yang berlaku bisa dipastikan dari log/riwayat project (lihat §7).

| # | Kandidat | Bukti yang cocok | Bukti yang menyangkal |
|---|---|---|---|
| 1 | **Auto-pause karena tidak ada aktivitas** (khas Free tier, ±7 hari idle) | Dashboard menyebut "recently restored"; status layanan persis pola bangun dari pause | Aplikasi dipakai hari itu juga (±15.11 Anda memakai chat AI) → kecil kemungkinan 7 hari idle |
| 2 | **Kuota Free tier terlampaui / compute di-throttle** | `57014` pada query sepele; latensi 10-27 detik; terjadi tepat setelah aktivitas berat (presensi & payroll sebulan penuh) | Dashboard tidak menampilkan peringatan kuota yang Anda sebutkan |
| 3 | **Restore/pause manual** (tidak sengaja mengklik Pause, atau anggota lain di project) | Banner restore; tidak ada aktivitas berat saat itu | Pesan "If services stay unhealthy" mengarah ke kegagalan boot, bukan ke pause manual |
| 4 | **Insiden platform Supabase (region)** | PostgREST+Auth unhealthy sementara layanan lain sehat | Project produksi (juga Supabase, region sama) **normal 0,6 detik** pada jam yang sama → insiden platform luas tidak cocok |

Kandidat paling masuk akal berdasarkan bukti yang ada: **(2) lalu (1)** — project kemungkinan terkena pause/restore, dan setelah bangun ia belum sanggup melayani beban aplikasi ini. Kandidat (3) hanya bisa disangkal/dibenarkan lewat log project.

---

## 6. Faktor dari sisi aplikasi yang memperbesar masalah (terukur dari kode)

Ini bukan penyebab matinya Supabase, tapi ini yang menentukan kenapa *aplikasi ini* hancur total ketika Supabase lambat, bukan sekadar melambat.

| Faktor | Angka dari kode | Efek |
|---|---|---|
| Langganan realtime per klien | **28** `onSnapshot` di `src/context/HrisContext.tsx`, masing-masing membuat satu `client.channel()` di `src/utils/supabaseDb.ts` | 28 channel per tab; 3 tab terbuka = 84 channel |
| Refetch penuh pada setiap perubahan | tiap channel `postgres_changes` memanggil `fetchLatest(true)` (debounce 80 ms) yang **membaca ulang seluruh koleksi**, bukan menerapkan diff | Satu absen masuk → semua klien menarik ulang koleksinya (beban ~kuadratik terhadap jumlah karyawan, satu query per channel) |
| Boot mengambil semua koleksi sekaligus | seluruh koleksi dibaca saat aplikasi dibuka | Saat database dingin, semua request bertumpuk di pool |
| Volume data | 26 ribu baris `attendance_records`, 70 akun, dokumen base64 | Setiap refetch penuh = payload besar |
| Layar tunggu tanpa batas waktu | `Demo/src/App.tsx` baris 319 & 338 (sebelum perbaikan) | Gangguan server tampil seperti aplikasi macet selamanya |
| Tidak ada mode baca-dari-cache | — | Tidak bisa membuka aplikasi sama sekali saat cloud lambat |

Konsekuensinya: pada project Free tier, **satu** sesi yang menumpuk query sudah cukup untuk membuat query satu baris pun timeout.

---

## 7. Cara memastikan penyebabnya (butuh akses dashboard — saya tidak punya PAT/login)

1. **Riwayat pause/restore**: Dashboard → Project Settings → General (lihat status & alasan pause terakhir), atau Organization → Audit/Logs. Kalau tertulis "paused after 7 days of inactivity" → kandidat (1). Kalau tidak ada alasan otomatis → kandidat (3).
2. **Kuota**: Dashboard → Usage / Billing. Cek Database size, Egress, Realtime peak connections, Edge Function invocations terhadap batas Free tier.
3. **Log PostgREST**: tombol "View logs" pada PostgREST. Yang dicari:
   - `could not connect to server` / `too many connections` → pool/pooler habis.
   - `schema cache` gagal dimuat → ada objek skema bermasalah (kasus berbeda, perlu perbaikan SQL).
4. **Log Auth**: `upstream request timeout`, `dial tcp … timeout` → GoTrue tidak bisa menghubungi database.
5. **Performance**: Reports → Database → grafik CPU, IOPS, dan koneksi 6 jam terakhir. Kalau CPU/IOPS mentok 100% sejak ±15.30 → kandidat (2) kuat.

---

## 8. Yang sudah saya perbaiki di aplikasi (tidak menyentuh Supabase)

**Masalah**: layar "Menghubungkan ke Cloud HRIS…" hanya spinner, tanpa batas waktu dan tanpa pesan gagal, sehingga gangguan server terlihat seperti aplikasi menggantung.

**Perbaikan** (working tree `Demo/`, belum di-commit):

| Berkas | Isi |
|---|---|
| `src/utils/cloudStatus.ts` (baru) | Aturan murni: ambang 12 detik (`CLOUD_SLOW_WARN_MS`), `shouldWarnSlowCloud()`, `describeCloudTarget()` (host project untuk diagnosis), `formatWaitSeconds()` |
| `src/utils/cloudStatus.test.ts` (baru) | 3 unit test |
| `src/App.tsx` | Komponen `CloudConnectingSplash`: setelah 12 detik berubah jadi "Cloud HRIS belum merespons" + nama host + penghitung waktu + tombol **Coba lagi** dan **Tetap tunggu** |

**Bukti di browser asli** (`localhost:5173`, sesi login disuntik, DB dalam kondisi rusak):

```
detik 3  : Menghubungkan ke Cloud HRIS PT Sinar Bunga Mas...
detik 14 : Cloud HRIS belum merespons
           Sudah menunggu 14 detik tanpa jawaban dari wakrttffavjmdzbewhxg.supabase.co.
           Servernya sedang lambat, sedang bangun dari mode tidur, atau tidak dapat dihubungi
           — data Anda tidak hilang.        [Coba lagi] [Tetap tunggu]
```

**Baterai verifikasi**: `npx tsc --noEmit` 0 error · `npx eslint .` bersih · `npm test` **215 lulus** · `npm run build` 2,45 s.

---

## 9. Dampak

| Aspek | Status |
|---|---|
| Data karyawan, presensi, payroll | Aman — tidak ada operasi tulis yang berjalan saat gangguan |
| Login pengguna | Gagal selama Auth unhealthy |
| Membaca/menulis tabel | Gagal selama PostgREST unhealthy (`57014`/timeout) |
| Realtime | Channel hidup, tetapi data awal tidak pernah termuat → tidak ada yang ditampilkan |
| Upload dokumen / Edge Functions | Layanan sehat, tetapi tidak berguna sebelum login berhasil |
| Aplikasi produksi (`iabolqijqtqnzcvcwzlt`) | **Tidak terpengaruh** (terukur 0,60 s) |

---

## 10. Rekomendasi berprioritas

### P0 — sekarang (tanpa mengubah kode)
1. Pantau dashboard sampai **PostgREST & Auth Healthy**. Kalau lewat 15-20 menit tetap merah: Settings → General → **Restart project**.
2. Kalau setelah restart tetap merah, ambil log PostgREST & Auth (poin §7.3-7.4) lalu kirim ke saya — saya petakan ke tindakan konkret.
3. Sementara ini: jangan buka banyak tab aplikasi demo sekaligus. Setiap tab menambah 28 channel dan refetch penuh.

### P1 — minggu ini (mencegah terulang)
4. **Keep-alive otomatis** untuk project demo: satu `GET /rest/v1/<tabel>?select=uid&limit=1` tiap 3 hari (GitHub Action di `Demo/.github/workflows/` atau cron lokal). Ini mencegah auto-pause; **tidak** menyembuhkan saturasi query.
5. Naikkan project ke paket berbayar bila demo dipakai untuk presentasi/ujian: Pro tidak auto-pause dan punya IOPS lebih tinggi.
6. Saya tambahkan skrip "status cloud" siap pakai (memakai probe di `tmp/probe/uptime-demo.cjs`, dirapikan ke `monitoring/scripts/`) agar Anda bisa memeriksa sendiri sebelum demo.

### P2 — perbaikan arsitektur (akar masalah beban)
7. **Kurangi jumlah langganan realtime**: gabungkan/hentikan `onSnapshot` yang tidak sedang dipakai tab aktif (dari 28 → mis. 8). Ini yang paling besar efeknya terhadap beban DB.
8. **Ganti refetch penuh dengan penerapan diff** pada handler `postgres_changes`, atau beri jeda/debounce 2-3 detik, supaya satu absen tidak memicu 70 refetch.
9. **Batas waktu + retry eksplisit** pada semua query boot (bukan hanya layer UI), plus mode "baca dari cache lokal" agar aplikasi tetap terbuka saat cloud lambat.
10. **Pagination** untuk `attendance_records` di panel berat (jangan menarik 26 ribu baris ke klien).

---

## 11. Lampiran: perintah probe siap pakai

```bash
cd "C:/Users/ghiff/OneDrive/Dokumen/jquery/Presensi-PT-SINAR-BUNGA-EMAS/Demo"
URL=$(grep VITE_SUPABASE_URL .env | cut -d= -f2 | tr -d '\r"')
KEY=$(grep VITE_SUPABASE_ANON_KEY .env | cut -d= -f2 | tr -d '\r"')

# 1) gerbang REST hidup? (cepat = gateway OK)
curl -s -o /dev/null -w "root=%{http_code} %{time_total}s\n" "$URL/rest/v1/" -H "apikey: $KEY"

# 2) jalur query sehat? (ini yang menentukan aplikasi bisa dipakai)
curl -s -o /dev/null -w "employees=%{http_code} %{time_total}s\n" \
  "$URL/rest/v1/employees?select=uid&limit=1" -H "apikey: $KEY" -H "Authorization: Bearer $KEY"

# 3) login sehat?
curl -s -o /dev/null -w "token=%{http_code} %{time_total}s\n" -X POST \
  "$URL/auth/v1/token?grant_type=password" -H "apikey: $KEY" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@demo.sbe.local","password":"DemoSbe2026!"}'
```

Cara membaca:

| Hasil | Arti |
|---|---|
| `root=401` dalam < 0,3 s | Gateway hidup (normal) |
| `employees=200` dalam < 1 s | Semua sehat — aplikasi akan terbuka normal |
| `employees=200` dalam > 3 s | Sudah pulih tapi masih jenuh — boot aplikasi akan terasa 30-60 detik |
| `employees=500` + `57014` | Database jenuh/lock — belum siap dipakai |
| `employees` timeout / `token=504` | PostgREST/Auth belum siap — tunggu atau restart project |

---

## 12. Kesimpulan satu paragraf

Project Supabase **demo** berhenti melayani (di-pause, lalu di-restore), dan setelah restore dua layanan yang dipakai aplikasi — PostgREST dan Auth — belum sanggup melayani query dalam batas waktu: query satu baris pun kena `57014 statement timeout`, dan login timeout 30 detik. Dashboard menyebut Database "Healthy" karena prosesnya hidup, bukan karena query-nya cepat. Aplikasi lalu tampak "menghubungkan" tanpa akhir karena layar tunggunya tidak punya batas waktu — itu bagian yang sudah saya perbaiki dan buktikan di browser. Data aman, project produksi tidak terpengaruh, dan langkah berikutnya adalah memastikan PostgREST/Auth benar-benar Healthy (restart bila perlu), lalu mengurangi beban boot aplikasi (28 channel realtime + refetch penuh) agar project Free tier tidak tumbang lagi.
