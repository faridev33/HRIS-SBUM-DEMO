# Setup Database Baru (Supabase) — Presensi, HRIS, Payroll & Invoice SBUM

Project baru: `ltlkfijzgcceirtgzqdf.supabase.co` (organisasi `Laabaksa33`)
Kunci publishable: `sb_publishable_xQzMd_Q2CmFDgAHK8eXlgw_r9_d0jJI`
Tujuan: mengganti project demo `wakrttffavjmdzbewhxg` yang mati/paused.

---

## 0. Status project baru (sudah saya ukur, 16 Des 2026 21.0x WIB)

| Probe | Hasil | Arti |
|---|---|---|
| `GET /rest/v1/` | `401` dalam **0,71 s** | Gateway hidup dan cepat |
| `GET /auth/v1/health` | `200` (GoTrue v2.199.0) dalam **1,53 s** | Auth sehat |
| `GET /rest/v1/employees` | `404` `PGRST205 Could not find the table 'public.employees'` | **Database benar-benar kosong** (belum ada tabel) |
| `node scripts/check-schema.mjs --url … --key …` | **0/34 tabel ada** | Sesuai harapan: skema belum dibuat |

**Pembaruan 21.5x WIB — skema sudah dibuat pemilik project:** hasil `npm run skema:cek` ke project baru = **ada 34/34 · belum ada 0**, dan kolom hasil migrasi lanjutan terbukti ada: `exit_clearance_requests.asset_checklist` (17), `employee_contracts.signed_scan_url` (18), `employee_contracts.signed_scan_review_status` (19), `contract_templates.title` (16).

**Pembaruan 22.2x WIB — sudah selesai dan terukur:** `04-demo-accounts.sql` dijalankan lewat koneksi Postgres langsung → **50 akun** (4 HRD, 6 supervisor, 40 karyawan), 12.817 jadwal, 12.551 presensi, 50 kontrak, 100 dokumen, 110 komponen gaji; grant admin `admin@demo.sbe.local` dipulihkan (berkas 04 menghapus `admin_grants`); login `admin@demo.sbe.local`, `hrd.kompensasi@`, `spv.ops1@` → token ES256; `.env` dan `r2-gateway/wrangler.toml` sudah menunjuk project baru; worker `sbe-r2-gateway-demo` dideploy ulang dengan `SUPABASE_ANON_KEY` baru (unggah + baca + hapus berkas uji → 200).

**Yang masih kurang:** 6 Edge Function (`POST /functions/v1/provision-employee` → `404`) — butuh `supabase login`; env `VITE_*` di Vercel/Netlify + deploy ulang; `SUPABASE_SERVICE_ROLE_KEY` di worker R2 (opsional — sebelumnya juga belum diset, hanya mengaktifkan akses HRD ke folder karyawan lain).

Bandingkan dengan project lama yang mati: query satu baris timeout 25-30 detik dan Auth timeout 30 detik.
Jadi project baru Anda **sehat** — yang kurang hanya deploy 6 Edge Function dan env `VITE_*` di hosting.

---

## 1. Yang harus dimasukkan: 34 tabel (2 pilihan cara)

### Pilihan A (paling cepat): satu berkas siap tempel
Berkas yang saya siapkan: **`Demo/sql-setup-project-baru.sql`** (145 KB, gabungan 17 berkas migrasi berurutan).

1. Supabase Dashboard → **SQL Editor** → New query.
2. Tempel seluruh isi berkas itu → **Run** (sekali saja).
3. Query baru lagi, jalankan: `NOTIFY pgrst, 'reload schema';`
4. Verifikasi: `npm run skema:cek` (lihat §5).

### Pilihan B: berurutan per berkas (kalau ingin bisa mengulang sebagian)
Jalankan **dengan urutan ini**, masing-masing satu kali:

| Urut | Berkas | Yang dibuat | Wajib? |
|---|---|---|---|
| 1 | `01-schema.sql` | **28 tabel inti**, index, constraint | Wajib (hanya sekali; berkas ini TIDAK punya `IF NOT EXISTS`) |
| 2 | `02-rls-seed.sql` | 90 policy RLS + seed master (5 divisi, 5 shift, 1 lokasi, pengaturan payroll) | Wajib |
| 3 | `03-self-service.sql` | policy karyawan mengubah datanya sendiri | Wajib |
| — | `04-demo-accounts.sql` | 50-70 akun demo + data setahun (371 KB) | **Opsional** (lihat §3) |
| 4 | `05-invoice-period-extras.sql` | kolom invoice per periode | Wajib (fitur invoice) |
| 5 | `06-migrate-allowances-to-components.sql` | pindah tunjangan lama → komponen gaji | Disarankan |
| 6 | `07-push-subscriptions.sql` | tabel `push_subscriptions` | Untuk notifikasi push |
| 7 | `08-push-outbox.sql` | tabel `notification_outbox` | Untuk notifikasi push |
| 8 | `10-schedule-events.sql` | trigger pengingat jadwal H-1 | Untuk notifikasi push |
| 9 | `11-push-hardening.sql` | `push_settings`, `push_clicks` | Untuk notifikasi push |
| 10 | `12-payroll-payouts.sql` | tabel `payroll_payouts` | Wajib untuk ekspor payroll |
| 11 | `13-payroll-payout-audit.sql` | tabel + trigger audit payout | Wajib untuk ekspor payroll |
| 12 | `14-hardening-pajak-rekening.sql` | trigger pengunci kolom pajak/rekening | Disarankan (keamanan) |
| 13 | `15-employee-document-kinds.sql` | jenis dokumen ijazah/sertifikat/lainnya | Wajib bila unggah dokumen |
| 14 | `16-contract-templates-and-signatures.sql` | `contract_templates` + tanda tangan kontrak | Wajib bila pakai kontrak |
| 15 | `17-employee-inventory.sql` | `inventory_items`, `employee_inventory` | Bila pakai inventaris |
| 16 | `18-contract-signed-scan.sql` | kolom pindaian kontrak | Bila pakai scan kontrak |
| 17 | `19-contract-scan-review.sql` | review/verifikasi hasil pindaian | Bila pakai scan kontrak |
| — | `09-push-cron.sql` | cron `send-push` tiap menit (butuh pg_cron, pg_net, Vault) | **Opsional** |

> `99-drop-all.sql` dan `99-wipe-data.sql` **jangan** dijalankan kecuali Anda memang ingin mengosongkan database.
> Untuk "mulai dari nol, sisakan satu HRD", pakai `21-reset-keep-hrd-only.sql` (lihat §3.1) — berkas itu ikut merapikan `auth.users` dan memulihkan master.

### Daftar 34 tabel (dikelompokkan)

| Kelompok | Tabel |
|---|---|
| Master & organisasi | `divisions`, `shift_templates`, `division_shift_rules`, `attendance_locations` |
| Kepegawaian | `employees`, `employee_profiles`, `admin_grants`, `user_payroll_configs` |
| Presensi & jadwal | `schedules`, `attendance_records` |
| Pengajuan | `leave_requests`, `overtime_requests`, `shift_swap_requests`, `exit_clearance_requests`, `exit_clearance_items` |
| Payroll | `payroll_settings`, `payslip_components`, `salary_acuan_templates`, `employee_period_incomes`, `payslips`, `payslip_line_items`, `payroll_payouts`, `payroll_payout_audit`, `invoice_settings` |
| Kontrak | `contract_templates`, `employee_contracts` |
| Dokumen & inventaris | `employee_documents`, `inventory_items`, `employee_inventory` |
| Tugas | `todo_tasks` |
| Notifikasi / web push | `push_subscriptions`, `notification_outbox`, `push_settings`, `push_clicks` |

Catatan: di kode ada nama koleksi `attendance` dan `todos` — itu **alias**, bukan tabel sungguhan (dipetakan ke `attendance_records` dan `todo_tasks` di `src/utils/supabaseDb.ts`).

---

## 2. Sudah saya buktikan berjalan (uji lokal PostgreSQL 18 dengan stub Supabase)

`sql-setup-project-baru.sql` dijalankan dengan `ON_ERROR_STOP=1` pada database kosong + stub `auth.uid()`, `auth.users`, role `anon/authenticated`, publication `supabase_realtime`:

```
exit = 0
tabel     : 34   (persis sama dengan daftar 34 di atas, tidak kurang/lebih)
fungsi    : 28
policy RLS: 90
trigger   : 33
seed master: divisions 5 · shift_templates 5 · attendance_locations 1 · payroll_settings 1
```

Artinya urutan 17 berkas itu **tidak saling bertabrakan** dan menghasilkan skema lengkap. Di Supabase asli objek `auth.*` sudah disediakan, jadi tidak perlu stub.

---

## 3. Akun pertama (tanpa akun, aplikasi tidak bisa login)

Ada tiga cara:

**A0. Satu akun HRD saja (paling ringan — sudah saya uji)**
Jalankan `supabase/20-bootstrap-admin.sql` di SQL Editor (ganti `v_email` dan `v_password` di dalam blok `do $$`).
Hasil terukur di PostgreSQL 18: 1 akun auth + 1 identitas + 1 baris `employees` + 1 `admin_grants`,
`public.is_admin()` = **true**, `public.is_active_employee()` = **true**, dan aman dijalankan dua kali
(kedua kalinya hanya `NOTICE: Akun … sudah ada — dilewati`).
Catatan: kartu "Masuk cepat" kini dibaca dari database (`supabase/22-login-directory.sql`), jadi
akun HRD ini muncul sebagai satu-satunya kartu. Kalau berkas itu belum dijalankan, tidak ada kartu
yang ditampilkan — ketik email & sandi di formulir login biasa yang ada di bawah kartu.

Kartu berlabel **Belum ada akun login** berarti barisnya ada di `employees` tetapi email itu belum
terdaftar di `Authentication → Users`; login pasti ditolak dengan "Email atau kata sandi salah".
Perbaiki dengan membuat akun loginnya (SQL Editor: `20-bootstrap-admin.sql`, atau berkas akun dari
seeder — `tmp/seed/akun-sc50.sql` untuk `npm run demo:seed50`).

**A. Pakai akun demo (paling cepat kalau ingin 50-70 akun + data setahun)**
Jalankan `supabase/04-demo-accounts.sql` di SQL Editor. Hasilnya 50-70 akun `@demo.sbe.local` dengan kata sandi `DemoSbe2026!`, termasuk HRD `admin@demo.sbe.local`.
Peringatan: kalau project baru ini nanti dipakai data sungguhan, seluruh akun `@demo.sbe.local` harus dihapus dulu.

**B. Akun asli buatan Anda**
1. Dashboard → Authentication → Sign In / Providers → matikan **Confirm email** (agar bisa langsung login).
2. Daftar lewat aplikasi (halaman login) dengan email Anda.
3. Jadikan HRD lewat SQL (nama kolomnya `division_id`, bukan `division`):
```sql
-- 1) jadikan HRD + aktif
UPDATE public.employees
SET role = 'hrd', division_id = 'div-hrd', is_active = true
WHERE email = 'email-anda@domain.com';

-- 2) beri hak admin (tabel admin_grants mewajibkan uid, email, granted_by)
INSERT INTO public.admin_grants (uid, email, granted_by)
SELECT uid, email, uid FROM public.employees WHERE email = 'email-anda@domain.com'
ON CONFLICT (uid) DO NOTHING;
```
4. Kalau akun Anda belum muncul di `employees`, cek dashboard → Authentication → Users, lalu pastikan baris `employees` untuk uid tersebut ada.
   ID divisi bawaan seed: `div-hrd`, `div-sec` (Security), `div-cs` (Cleaning Service), `div-ops` (Operasional), `div-fin` (Keuangan).

---

### 3.1 Mulai dari nol: sisakan hanya satu HRD

`supabase/21-reset-keep-hrd-only.sql` mengosongkan **seluruh** data kepegawaian, presensi, pengajuan, payroll, dokumen, kontrak, inventaris, todo, push, dan tabel monitoring — lalu menyisakan tepat **1 akun HRD** (login + baris `employees` + profil + `admin_grants`).

1. Buka berkas itu, ganti satu nilai: `v_keep_email text := 'admin@demo.sbe.local';` dengan email HRD yang ingin dipertahankan. Akun itu **harus sudah ada** di Authentication → Users dan punya baris `employees` (kalau belum, jalankan `20-bootstrap-admin.sql` dulu).
2. Supabase Dashboard → SQL Editor → tempel seluruh isi berkas → **Run** (satu transaksi; kalau ada error, tidak ada yang terhapus).
3. Baca NOTICE di tab hasil: semua tabel data = 0, `employees` = 1, `auth.users` = 1, master tetap (`divisions` 5, `shift_templates` 5, `attendance_locations` 1, `payroll_settings` 1, `invoice_settings` 1).
4. Login dengan akun HRD tersebut. Halaman login menampilkan **satu** kartu akun (kartu dibaca dari `public.login_directory()`, jadi jumlahnya mengikuti isi tabel `employees`). `npm run skema:cek` tetap menunjukkan **34/34** karena struktur tidak disentuh.

Yang **tidak** dihapus: struktur tabel, RLS policy, fungsi, trigger, dan config (`divisions`, `shift_templates`, `division_shift_rules`, `attendance_locations`, `payroll_settings`, `invoice_settings`, `contract_templates`, `push_settings`). Baris HRD dinetralkan: `photo_url` kosong, `base_salary` 0, kontrak belum ditandatangani, data KTP/rekening/emergency contact dikosongkan.

Media di Cloudflare R2 tidak ikut terhapus SQL: hapus folder `profiles/`, `documents/`, `contracts/`, `attendance/`, `todos/`, `leaves/`, `payroll/` lewat Cloudflare Dashboard → R2 → bucket HRIS. `node scripts/purge-r2-attendance.mjs --apply` hanya bisa dipakai kalau Worker R2 sudah diberi secret `SUPABASE_SERVICE_ROLE_KEY`.

> Berkas 21 aman dijalankan ulang (run kedua tidak mengubah apa pun) dan **membatalkan diri** bila email HRD tidak ditemukan — data tidak tersentuh.

## 4. Hal selain tabel yang WAJIB diurus

### 4.1 `.env` aplikasi (`Demo/.env`)
```env
VITE_SUPABASE_URL="https://ltlkfijzgcceirtgzqdf.supabase.co"
VITE_SUPABASE_ANON_KEY="sb_publishable_xQzMd_Q2CmFDgAHK8eXlgw_r9_d0jJI"
```
- `VITE_*` dibekukan saat build → **restart `npm run dev`** (dan build ulang bila deploy).
- Kunci `sb_publishable_…` aman ada di bundle (memang publik); yang melindungi data adalah RLS.

### 4.2 Auth URL Configuration (Dashboard → Authentication → URL Configuration)
- Site URL: alamat aplikasi (`http://localhost:5173` untuk lokal, atau domain Vercel-nya).
- Redirect URLs: `http://localhost:5173/**`, `http://localhost:5174/**`, plus domain deploy.
- Tanpa ini, link reset sandi/verifikasi akan mendarat di `localhost` atau ditolak.

### 4.3 Edge Functions (dipakai aplikasi untuk membuat akun, hapus akun, ganti sandi, push)
```bash
cd Demo
npx supabase link --project-ref ltlkfijzgcceirtgzqdf
npx supabase functions deploy provision-employee
npx supabase functions deploy delete-employee
npx supabase functions deploy reset-employee-password
npx supabase functions deploy set-employee-active
npx supabase functions deploy send-push
npx supabase functions deploy telemetry
```
- `provision-employee` dan kawan-kawan memakai service role yang otomatis tersedia di runtime Supabase — tidak perlu diisi manual.
- `send-push` butuh secret `VAPID_PRIVATE_KEY`/`VAPID_PUBLIC_KEY` + `PUSH_CRON_SECRET`:
  `npx supabase secrets set --project-ref ltlkfijzgcceirtgzqdf VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=…`
- Tanpa fungsi ini: Impor Excel / buat akun karyawan akan gagal walau tabelnya sudah ada.

### 4.4 Cloudflare R2 gateway demo (unggah dokumen & foto presensi)
Worker `sbe-r2-gateway-demo` memverifikasi JWT terhadap `SUPABASE_URL` di `Demo/r2-gateway/wrangler.toml`, yang sekarang masih menunjuk project **lama**. Harus diubah lalu deploy ulang, kalau tidak semua unggahan akan ditolak `401`:
```toml
SUPABASE_URL = "https://ltlkfijzgcceirtgzqdf.supabase.co"
BOOTSTRAP_ADMIN_EMAIL = "admin@demo.sbe.local"   # atau email admin baru Anda
```
```bash
cd Demo/r2-gateway && npx wrangler@3 deploy
```

### 4.5 Data awal di luar tabel
- Seed divisi/shift/lokasi/pengaturan **sudah** dilakukan `02-rls-seed.sql` (terbukti di uji lokal).
- Data kepegawaian & transaksi contoh: `npm run demo:seed2y` (±2,5 menit) atau isi lewat aplikasi / Impor Excel.

---

## 5. Verifikasi setelah setup

```bash
cd Demo
npm run skema:cek          # membaca .env, mencetak 34 tabel: ada / belum ada
```
Atau untuk project tertentu tanpa mengubah `.env`:
```bash
node scripts/check-schema.mjs --url "https://ltlkfijzgcceirtgzqdf.supabase.co" --key "sb_publishable_xQzMd_Q2CmFDgAHK8eXlgw_r9_d0jJI"
```
Target: `Ringkasan: ada 34/34 · belum ada 0 · gagal diperiksa 0`.

Probe minimal lain:
```bash
curl -s -o /dev/null -w "employees=%{http_code} %{time_total}s\n" \
  "https://ltlkfijzgcceirtgzqdf.supabase.co/rest/v1/employees?select=uid&limit=1" \
  -H "apikey: sb_publishable_xQzMd_Q2CmFDgAHK8eXlgw_r9_d0jJI"
# 200 dalam <0,5 s = sehat · 404 PGRST205 = tabel belum dibuat · 400 kolom uid = tabel ada
```

---

## 6. Jebakan yang sudah diketahui

| Gejala | Sebab | Tindakan |
|---|---|---|
| `relation "divisions" already exists` | `01-schema.sql` dijalankan dua kali | Pakai database kosong; atau `99-drop-all.sql` dulu (menghapus semua) |
| `57014 canceling statement due to statement timeout` saat tempel `04-demo-accounts.sql` | Berkas 371 KB, ribuan baris | Jalankan per bagian (`BEGIN … COMMIT` per blok), atau pakai `npm run demo:seed2y` yang mencicil |
| Tabel sudah dibuat tapi aplikasi bilang tidak ada | Cache skema PostgREST | `NOTIFY pgrst, 'reload schema';` |
| Buat akun karyawan gagal / Impor Excel error | Edge Function `provision-employee` belum di-deploy ke project baru | §4.3 |
| Unggah foto/dokumen gagal `401` / `NetworkError` | Worker R2 masih memverifikasi JWT project lama | §4.4 |
| Login berhasil tapi halaman kosong | RLS aktif tapi baris `employees` untuk uid itu belum ada | Buat baris `employees` / jalankan §3 |
| `09-push-cron.sql` error | `pg_cron`/`pg_net` belum aktif | Dashboard → Database → Extensions → aktifkan keduanya; cron ini opsional |

---

## 7. Soal connection string yang Anda tempel

`postgresql://postgres:[YOUR-DATABASE-PASSWORD]@db.ltlkfijzgcceirtgzqdf.supabase.co:5432/postgres`

- Untuk setup skema, **tidak perlu**: SQL Editor Dashboard cukup, dan tidak ada sandi yang perlu dipegang.
- Jangan menyimpan string ini (atau sandi `postgres`) di `.env`, repo, atau chat. Kalau sandi itu pernah tersebar, reset di Dashboard → Project Settings → Database → Reset database password.
- Aplikasi hanya butuh `VITE_SUPABASE_URL` + publishable key.
