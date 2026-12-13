# Perbaikan Hasil Audit — 12 Desember 2026

Objek: `Demo/` (React + Vite + Supabase demo)
Status verifikasi: `npx tsc --noEmit` 0 error · `npm test` **109 lulus / 0 gagal** (5 test baru) · `npm run build` sukses · smoke test browser 5 panel HRD: 0 error konsol.

---

## A. Perbaikan uang (P0)

### A1. Tunjangan lama kini dibayar
- `Employee` mendapat `positionAllowance` / `mealTransportAllowance`; `mapEmployeeFromDb` memetakan `position_allowance` & `meal_transport_allowance` (sebelumnya tidak pernah dibaca aplikasi).
- `resolvePayslipComponents` menambahkan baris `LEGACY_JABATAN` / `LEGACY_MAKAN` **hanya bila** komponen hasil migrasi 06 (`comp-jabatan-<uid>` / `comp-makan-<uid>`) belum ada → tidak dobel setelah migrasi.
- Dampak terukur di data demo: bruto **Rp 106.535.633 → Rp 160.032.775**, THP **Rp 91.308.546 → Rp 141.988.070** (42 karyawan, Desember 2026).

### A2. PPh 21 masa pajak terakhir (Desember)
- Rumus setahun dipindah ke satu fungsi `computeAnnualPph21()` di `pph21.ts`, dipakai slip Desember **dan** Kertas Kerja → angkanya tidak bisa lagi berbeda.
- Slip Desember: `PPh = PPh setahun − yang sudah dipotong Jan–Nov` (negatif = dikembalikan), ditandai `pph21DecemberReconciliation`.
- Hasil uji (gaji 8 jt, K/1): Jan–Nov 919.952 + Desember 553.048 = **1.473.000 = kewajiban setahun** (sebelumnya Desember hanya 83.632 → kurang potong 469.416/tahun).
- Kertas Kerja Tahunan ikut memakai fungsi yang sama; slip & rekap kini identik.

### A3. Cuti berbayar
- `countPaidLeaveDays()` + parameter `leaves` pada `calculatePayslip` (diteruskan dari 12 pemanggil: panel payroll, detail payroll, export, Kertas Kerja, invoice, dokumen karyawan, dsb).
- Cuti Tahunan / Izin Sakit / Izin Khusus yang **disetujui** menambah hari dibayar (Senin–Sabtu, tidak dobel dengan hari presensi). `Izin Pribadi` tetap tidak dibayar.
- Uji: 22 hari hadir + 4 hari cuti dari target 27 → gaji 4.333.333 (sebelumnya 3.666.667).

### A4. Lembur sesuai UU 13/2003 Pasal 78
- Jam pertama ×1,5, jam berikutnya **×2**; hari Minggu 7 jam ×2, jam ke-8 ×3, jam ke-9 dst ×4 (maks 11 jam).
- Uji: 4 jam lembur gaji 4,5 jt → **195.087** (sebelumnya 156.069); Minggu 4 jam → 208.092.

### A5. Termasuk status pajak
- `bukan_pegawai` → DPP **50% × bruto** × Pasal 17 (PMK 168/2023).
- `tidak_tetap` (dibayar bulanan) → TER bulanan, bukan lagi proyeksi Pasal 17.

### A6. Batas TER C
- `15.500.000 → 15.550.000`. Bruto 15.520.000 kini 5% = **776.000** (sebelumnya 6% = 931.200).
- Seluruh 125 lapisan TER A/B/C sudah dibandingkan 1:1 dengan lampiran PMK 168/2023; hanya baris ini yang berbeda.

---

## B. Perbaikan otorisasi

| Sebelum | Sesudah |
|---|---|
| Karyawan bisa mengubah PTKP/status pegawai/NPWP/rekening sendiri | Field di Pengaturan **read-only** untuk non-HRD; `updateEmployeeProfile` membuang perubahan kolom itu dari non-HRD |
| Supervisor bisa mengubah gaji/PTKP/rekening bawahan (UI + REST) | UI detail karyawan men-disable field pajak/rekening untuk non-HRD; kolom `base_salary`, `role`, `division`, `supervisorUid` hanya ditulis HRD |
| Tombol TTD kontrak aktif walau isi perjanjian belum ditetapkan | Tombol hanya muncul bila `employeeContracts[uid]` ada, + konfirmasi TTD |
| Penghasilan periodik (THR/bonus) bisa dobel | Upsert per `uid + periode + jenis` di panel (tambah & THR massal) |
| Config shift dilaporkan sukses walau `void` gagal | `addDivision` / `deleteDivision` / `clearAllDivisions` menunggu hasil sync dan mengembalikan error |

**Wajib dijalankan di Supabase SQL Editor:** `supabase/14-hardening-pajak-rekening.sql`
- Trigger menolak perubahan kolom pajak/rekening/gaji oleh non-admin (sudah diuji di PostgreSQL lokal: non-admin → `ERROR 42501`, admin → lolos).
- `UNIQUE(employee_uid, period_key, kind)` pada `employee_period_incomes` (dedupe otomatis) + `NOTIFY pgrst`.

---

## C. Perbaikan tombol & alur

**Gagal senyap → pesan jelas**
1. `AttendanceModal`: `try/catch/finally` — tombol tidak lagi macet "Menyimpan…" dan pesan gagal tampil; tombol tutup terkunci saat menyimpan.
2. `AssistedAttendancePanel`: `catch` mengisi pesan; tanggal dibatasi `max` hari ini.
3. `reviewLeave` / `reviewExitClearance` kini mengembalikan `{ok,error}`; seluruh pemanggil (HRD, dashboard, supervisor) menampilkan hasil sebenarnya.
4. `AdminInvoicePanel`: status payout di-`await`; bila gagal, pilihan dikembalikan + pesan error; `includeInInvoice` tidak lagi dipaksa `true`.
5. Panel payroll & detail payroll: status `incomeLoad` + banner merah bila THR/bonus gagal dimuat; ekspor rekap diblokir dan tombol "Tandai Sudah Transfer" menolak jalan.
6. `AdminUserContractDetailPage`: teks perjanjian disimpan **lebih dulu**; pesan membedakan "teks tersimpan, data kepegawaian gagal".
7. Kertas Kerja PPh 21: ekspor dibungkus `try/catch` (tidak lagi gagal tanpa pesan).
8. `NewEmployeePage`: ganti divisi tidak lagi menimpa gaji/kontrak yang sudah diketik HRD (dirty-check).

**Aksi ireversibel kini berkonfirmasi**
- Nonaktifkan karyawan (tabel HRD + halaman detail) · hapus scan KTP/KK (HRD & Pengaturan) · validasi absensi **Valid** (foto dipurge permanen) · finalisasi Exit Clearance (menyebut jumlah item belum dicentang) · hapus komponen gaji · hapus penghasilan periodik (THR/bonus) · hapus divisi (menyebut jumlah karyawan terdampak) · terapkan preset "Standar Nexa" (menyebut BPJS & denda jadi 0%) · ubah status payout ke Hold/Batal Join · nominal transfer berbeda dari THP · tanda tangan kontrak.
- Validasi absensi dikunci setelah status final; penolakan meminta alasan (tidak lagi hardcoded).

**Validasi & integritas**
- Simpan aturan payroll global menolak field persen kosong (tidak lagi jadi 0% diam-diam).
- `updateLeaveQuota`: clamp 0–60, mengembalikan nilai lama & melempar error bila gagal simpan.
- Pengajuan cuti: rentang > 60 hari **ditolak** (bukan dipotong) dan tanggal yang beririsan dengan pengajuan lain ditolak.
- Lembur: total per tanggal dibatasi 12 jam walau dipecah jadi beberapa pengajuan.
- `resignDate` payroll: tidak boleh sebelum tanggal masuk atau di masa depan.
- `SettingsView`: simpan hanya field yang berubah (PTKP/tanggungan tidak lagi tertimpa saat karyawan mengganti HP) dan `childrenCount` NULL tidak lagi berubah jadi 0.

---

## D. Test regresi baru (`src/utils/hrisLogic.test.ts`)
1. TER C: 5% berakhir di Rp15.550.000.
2. Tunjangan lama masuk slip & tidak dobel setelah migrasi komponen.
3. Cuti tahunan menambah hari dibayar; izin pribadi tidak.
4. Lembur 1,5x jam pertama, 2x berikutnya; hari Minggu 2x/3x/4x.
5. Desember: `PPh slip = setahun − Jan..Nov`, dan total 12 bulan = kewajiban setahun.

---

## E. Yang masih perlu Anda lakukan
1. **Jalankan** `supabase/14-hardening-pajak-rekening.sql` di proyek demo (dan produksi bila memakai `frontend/`), lalu verifikasi seperti catatan di akhir berkas SQL.
2. **Redeploy** bila memakai URL host (`npm run build` sudah lolos).
3. Migrasi `06-migrate-allowances-to-components.sql` **tidak wajib** lagi untuk membayar tunjangan (kode sudah membacanya), tetapi tetap disarankan agar data berpindah ke komponen resmi.
4. Perilaku Android WebView, purge objek R2, dan cascade delete `auth.users` masih belum diuji (di luar cakupan perbaikan ini).
