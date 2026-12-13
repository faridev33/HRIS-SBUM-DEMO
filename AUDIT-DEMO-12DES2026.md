# Audit Aplikasi DEMO — Presensi & HRIS PT Sinar Bunga Mas

Tanggal audit: 12 Desember 2026
Objek: `C:\Users\ghiff\OneDrive\Dokumen\jquery\Presensi-PT-SINAR-BUNGA-EMAS\Demo`
Database yang diuji: Supabase demo `wakrttffavjmdzbewhxg` (50 akun demo, 42 aktif, 12.399 presensi)
Metode: baca kode (58.498 baris), uji angka dengan modul asli lewat esbuild, uji langsung 3 peran di browser, probe REST/RLS dengan akun demo, audit data payroll di DB.

---

## 1. Ringkasan verdict

| Area | Status | Inti |
|---|---|---|
| Tombol & kontrol | **Cukup aman secara struktur, tidak aman secara perilaku** | 371 tombol, 0 tanpa handler. Masalahnya bukan tombol mati, tapi 12 jalur yang gagal tanpa pesan, 1 jalur dobel-hitung, dan 7 aksi ireversibel tanpa konfirmasi. |
| Perhitungan pajak (PPh 21) | **Tarif benar, alur tidak lengkap** | Tabel TER cocok dengan PMK 168/2023 (6/6 contoh resmi), kecuali 1 batas TER C. Rekonsiliasi Desember tidak diterapkan ke slip. PPh bisa diubah sendiri oleh karyawan/supervisor. |
| Perhitungan gaji | **Tidak aman** | Tunjangan Rp 53.100.000/bulan milik 42 karyawan aktif tidak masuk slip. Cuti disetujui tidak dibayar. Lembur dibayar 1,5x untuk semua jam (seharusnya jam ke-2 dst 2x). |
| Otorisasi per peran | **Isolasi data baik, otorisasi kolom lemah** | RLS terbukti memisahkan data (karyawan hanya lihat 1/50 baris). Tapi gaji, PTKP, NPWP, rekening bisa ditulis lewat API oleh peran yang tidak berhak. |

---

## 2. Bukti pengujian (yang benar-benar dijalankan)

### 2.1 Statis & build
```
npx tsc --noEmit        -> 0 error
npm test                -> 104 test lulus, 0 gagal
npm run build           -> sukses (1788 modul, 1,32 s)
```

### 2.2 Struktur tombol
- `371` elemen `<button>` di seluruh `src/`.
- `0` tombol tanpa `onClick`/`type=submit`/spread props.
- `0` handler kosong `() => {}`, `0` `alert()` placeholder, `0` `TODO/FIXME`, `0` `disabled={true}` hardcoded, `0` `href="#"`.
- Tiga audit panel paralel memeriksa ulang `344` kontrol (87 payroll/PPh + 124 HRD + 133 karyawan/supervisor).

### 2.3 Uji langsung di browser (Vite preview + DB demo asli)
| Peran | Akun | Subpanel dibuka | Error konsol |
|---|---|---|---|
| Admin HRD | Bagus Prakoso | 17/17 subpanel Panel HRD | 0 |
| Supervisor | Taufik Hidayatullah | Dashboard, Panel Tim, 4 anggota tim | 0 |
| Karyawan | Aditya Mahendra | 6/6 tab (Presensi, Jadwal, Pengajuan, Dokumen, Pengaturan, Beranda) | 0 |

Angka yang tampil di UI Desember 2026: bruto **Rp 106.454.997**, potongan **Rp 15.227.087**, THP **Rp 91.308.546**.

### 2.4 Probe RLS (bukan asumsi — diuji dengan JWT akun demo)
| Uji | Hasil | Arti |
|---|---|---|
| Karyawan baca `employees` / `employee_profiles` / `user_payroll_configs` | 1 baris (dari 50/50/50) | Isolasi data benar |
| Karyawan baca `attendance_records` / `schedules` | 295 / 302 baris, **1 uid** | Semua miliknya sendiri |
| Supervisor baca data tim | 7 karyawan | Sesuai cakupan tim |
| Karyawan tulis `base_salary` sendiri | 0 baris | Ditolak (benar) |
| Karyawan tulis `ptkp_status` / `tax_employment_status` / `marital_status` / `children_count` sendiri | **200, 1 baris** | **Boleh — celah** |
| Supervisor tulis `base_salary` bawahan | **200, 1 baris** | **Boleh — celah** |
| Supervisor tulis `ptkp_status` bawahan | **200, 1 baris** | **Boleh — celah** |
| Supervisor naikkan peran bawahan jadi supervisor | **403 RLS** | Ditolak (benar) |

### 2.5 Uji angka dengan modul asli (`src/utils/pph21.ts`, `hrisLogic.ts`)
Contoh resmi PMK 168/2023 dijalankan lewat kode aplikasi:

| Contoh PMK | Bruto | Hasil app | Resmi |
|---|---|---|---|
| Tuan R (K/0) | 10.000.000 | 200.000 | 200.000 |
| Tuan H (K/2) | 6.800.000 | 34.000 | 34.000 |
| Tuan F (K/3) | 30.000.000 | 3.300.000 | 3.300.000 |
| Tuan B (TK/0) | 15.500.000 | 1.085.000 | 1.085.000 |
| Tuan D (TK/0) | 17.500.000 | 1.400.000 | 1.400.000 |
| Tuan P (TK/0) | 60.000.000 | 12.000.000 | 12.000.000 |

Tarif Pasal 17 juga benar di semua batas (60 jt, 250 jt, 500 jt, 5 M).

### 2.6 Audit data payroll di DB
- 42 karyawan aktif, semuanya masih menyimpan tunjangan di kolom lama: **Tunjangan Jabatan Rp 24.600.000 + Makan/Transport Rp 28.500.000 = Rp 53.100.000/bulan**.
- 10 dari 42 karyawan aktif **tanpa NPWP** → kena surcaj 20% (lihat temuan P1-9).
- 9 komponen gaji di `payslip_components`, 0 di antaranya mewakili tunjangan jabatan/makan di atas.

---

## 3. Temuan KRITIS (P0) — menyangkut uang langsung

### P0-1. Tunjangan Rp 53,1 juta/bulan tidak dibayarkan ke karyawan
- **Bukti:** `calculatePayslip` tidak pernah membaca `positionAllowance`/`mealTransportAllowance` (grep = 0 hasil di seluruh `src/`). Kolomnya masih terisi di `employees` untuk 42/42 karyawan aktif. Migrasi `06-migrate-allowances-to-components.sql` belum dijalankan.
- **Dampak:** gaji Desember yang tampil Rp 106.454.997 seharusnya ± Rp 159,5 juta. Selisih ± 33% dari bruto. PPh 21 juga kurang dihitung karena tunjangan itu objek pajak.
- **Perbaikan:** jalankan migrasi 06 (atau ubah `calculatePayslip` untuk menjumlahkan kolom lama sebagai komponen), lalu rekonsiliasi slip 3 bulan terakhir.

### P0-2. PPh 21 Desember tidak direkonsiliasi ke slip
- **Bukti:** slip selalu memakai TER bulanan (`hrisLogic.ts:2252`). Rekap setahun menghitung `pphDesember = PPh setahun − PPh Jan–Nov` (`pph21KertasKerja.ts:444`) tetapi angka itu hanya ditampilkan — tidak ada tombol/aksi untuk menerapkannya ke slip.
- **Angka nyata (gaji Rp 8 jt, K/1, 26 hari/bulan):**
  - slip 12 bulan memotong **Rp 1.003.584**
  - kewajiban setahun (Pasal 17) **Rp 1.473.000**
  - Desember seharusnya **Rp 553.048**, slip Desember memotong **Rp 83.632**
  - **kurang potong Rp 469.416 per karyawan per tahun**
- **Dampak:** PPh 21 kurang disetor; beban pajak karyawan muncul di SPT tahunan. Untuk 42 karyawan dampaknya miliaran rupiah-setara (tergantung gaji).
- **Perbaikan:** metode "masa pajak terakhir": di slip Desember pakai PPh setahun − akumulasi Jan–Nov (dengan opsi refund bila negatif), dan tampilkan di slip.

### P0-3. Cuti yang disetujui tidak dibayar
- **Bukti:** izin/cuti disetujui **memblokir absensi** (`HrisContext.tsx:3352`), sedangkan `attendanceDays` hanya menghitung baris presensi (`hrisLogic.ts:2123`). `findApprovedLeaveOnDate` hanya dipakai untuk memblokir, bukan untuk pembayaran.
- **Uji:** gaji 4,5 jt, 26 hari hadir → 5 hari cuti → hari dibayar 22/27 → gaji turun **Rp 666.667**; cuti sebulan penuh → THP **Rp 0**.
- **Dampak:** cuti tahunan (UU 13/2003 Pasal 79: upah penuh) tidak dibayar; potensi komplain/klaim ketenagakerjaan. Cutu juga tidak terlihat di kolom mana pun.
- **Perbaikan:** tambahkan `paidDays = attendanceDays + hari cuti berbayar` (jenis yang dibayar: Cuti Tahunan, Izin Sakit dengan surat) atau sediakan field "Hari Dibayar Manual" per karyawan per periode.

### P0-4. Lembur dibayar lebih kecil dari aturan
- **Bukti:** `calculateOvertimePayForRequest` memakai `base/173 × jam × 1,5` untuk **semua** jam (`hrisLogic.ts:1938`).
- **Uji:** 4 jam lembur, gaji 4,5 jt → dibayar **Rp 156.069**; aturan UU 13/2003 (jam-1 1,5x, jam ke-2 dst 2x) = **Rp 195.087**. Kurang **Rp 39.018** per sesi 4 jam (±20%).
- **Dampak:** kurang bayar lembur + risiko sengketa; juga lembur hari libur tidak punya pengali 2x/3x.
- **Perbaikan:** hitung bertingkat jam-1 vs berikutnya, dan pengali terpisah untuk hari kerja/libur.

---

## 4. Temuan P1 — PPh 21

### P1-5. Satu batas TER C salah Rp 50.000
- `src/utils/pph21.ts:150` → `{ upTo: 15_500_000, rate: 0.05 }`; PMK 168/2023 lapisan 12 = **14.150.001 – 15.550.000 (5%)**.
- Dampak: bruto 15.500.001–15.550.000 dipotong **6%** bukan 5%. Contoh bruto 15.520.000: app **Rp 931.200**, seharusnya **Rp 776.000** → lebih potong **Rp 155.200** di bulan itu.
- TER A (44 lapisan) dan TER B (40 lapisan) 100% identik dengan lampiran PMK.

### P1-6. Pajak bisa diubah sendiri oleh yang tidak berhak
- Karyawan: form "Data Pribadi Saya" (`SettingsView.tsx:710, 715`) mengirim `ptkpStatus`, `taxEmploymentStatus`, `maritalStatus`, `childrenCount`; `updateEmployeeProfile` menulis `employee_profiles` tanpa cek peran (`HrisContext.tsx:2781-2815`); RLS `employee_profiles_update_own` mengizinkan. **Terbukti 200 + baris berubah saat diuji.**
- Supervisor: halaman detail bawahan (`EmployeeDetailPage.tsx:1204, 1328`) menampilkan NPWP & rekening bisa diedit, dan `Simpan Data` tidak dibatasi `isHrdActor`. **Terbukti supervisor bisa PATCH `base_salary` dan `ptkp_status` bawahan (200, 1 baris).**
- Dampak: PTKP K/0→K/3 menaikkan PTKP dari 58,5 jt ke 72 jt (pajak turun), atau sebaliknya; rekening bisa diarahkan. PPh 21 adalah tanggung jawab pemotong — risiko audit ditanggung perusahaan.
- Perbaikan: (a) jadikan field pajak read-only untuk non-HRD (atau alur approval), (b) RLS: pisahkan policy per kolom / pindahkan tulis PII ke RPC yang memeriksa `is_admin()`, (c) cabut hak supervisor menulis `bank_account_number`, `npwp_number`, `ptkp_*`.

### P1-7. Surcaj 20% non-NPWP kemungkinan keliru untuk 10 karyawan
- `hrisLogic`/`pph21.ts:314` memberi ×1,2 bila `npwpNumber` kosong. Sejak 2024 NIK berfungsi sebagai NPWP; bila NIK sudah terdaftar, surcaj tidak semestinya dikenakan.
- Dampak: 10/42 karyawan aktif dipotong 20% lebih tinggi. Perlu konfirmasi konsultan/kebijakan DJP sebelum mengubah.
- Perbaikan: opsi setting "NIK berlaku sebagai NPWP" (default: surcaj hanya bila NIK juga kosong/tidak valid).

### P1-8. Proyeksi setahun di sheet bulanan bukan kewajiban setahun
- `pph21KertasKerja.ts:581` `pphSetahun = slip.pph21 × 12` — di rekap bulanan ini proyeksi TER, sedangkan di rekap setahun `pphSetahun` = Pasal 17. Dua angka berbeda dengan nama kolom sama.
- Dampak: pembaca bisa menyimpulkan kurang/lebih potong yang salah.
- Perbaikan: ganti label menjadi "Proyeksi PPh (TER × 12)" pada sheet bulanan.

### P1-9. Metode untuk "bukan pegawai" tidak memakai DPP 50%
- `pph21.ts:316` menghitung `PKP = bruto×12 − PTKP` untuk `tidak_tetap` dan `bukan_pegawai`; PMK 168/2023: **bukan pegawai = 50% × bruto × Pasal 17**, dan pegawai tidak tetap harian memakai TER harian.
- Dampak: untuk staf berstatus "bukan pegawai" pajak bisa ~2x lebih tinggi; untuk "tidak tetap" bisa salah arah. Saat ini 0 karyawan memakai status itu, jadi laten — tapi satu klik di form bisa mengaktifkannya.
- Perbaikan: pisahkan tiga metode (tetap=TER, tidak tetap=TER harian/bulanan, bukan pegawai=50% Pasal 17) + peringatan saat status diubah.

---

## 5. Temuan P1 — integritas data & tombol

### P1-10. Kegagalan baca THR/bonus ditelan jadi "kosong" (4 tempat)
`AdminPayrollPanel.tsx:213`, `AdminUserPayrollDetailPage.tsx:167`, `KertasKerjaPph21Panel.tsx:83` & `:202`, `ExportAllPanel.tsx:72` semuanya `.catch(() => setPeriodIncomes([]))`.
- Dampak: slip, total "Harus Dibayarkan", Kertas Kerja PPh 21, dan **file ekspor resmi** kehilangan THR/bonus tanpa satu pesan pun. Nominal transfer default juga ikut kecil.
- Perbaikan: state `loading/error` + banner + blokir ekspor sampai data siap.

### P1-11. THR bisa dobel masuk slip
- `savePeriodIncome` membuat id acak (`periodIncomeStore.ts:36`), tabel hanya punya INDEX (bukan UNIQUE) di `(employee_uid, period_key, kind)` (`01-schema.sql:445-455, 595`), dan `calculatePayslip` menjumlahkan semua baris.
- Dampak: klik "Tambah" dua kali = THR dua kali di slip, PPh 21 dan rekap ikut dobel.
- Perbaikan: `UNIQUE(employee_uid, period_key, kind)` + upsert `onConflict`.

### P1-12. Simpan pengaturan gaji bisa setengah tersimpan
- `AdminUserPayrollDetailPage.tsx:618`: `baseSalary` ditulis lebih dulu via `updateEmployeeProfile`, lalu `updateUserPayrollConfig`; bila langkah 2 gagal → `return` tanpa rollback.
- Dampak: gaji baru + aturan lama (hari kerja/BPJS) → slip salah, sementara HRD diberi pesan gagal.
- Perbaikan: satu RPC/transaksi, atau rollback gaji bila langkah 2 gagal.

### P1-13. Tombol absen bisa macet "Menyimpan…" tanpa pesan
- `AttendanceModal.tsx:277`: `await recordClockIn(...)` tanpa `try/catch/finally`; `handleFirestoreError` **melempar**, jadi `setSubmitting(false)` & `setError` tak pernah jalan.
- Dampak: absen gagal tapi tombol terkunci, karyawan kehilangan presensi hari itu.
- Perbaikan: `try/catch/finally`.

### P1-14. Toast sukses padahal gagal (persetujuan & status)
- `reviewLeave`/`reviewExitClearance` mengembalikan `void`; `HrdView.tsx:763` dan `SupervisorPanelView.tsx:349` tetap menampilkan "disetujui". Bila `canReview` gagal, fungsi `return` senyap.
- `AdminInvoicePanel.tsx:627` memakai `void ...then(toast)` sehingga toast selalu sukses.
- `NonaktifEmployeePanel`/`HrdView.handleDeactivateEmployee` hanya `try/finally` tanpa `catch` → gagal = tidak ada pesan.
- Dampak: keputusan/status tidak tersimpan tapi UI bilang berhasil.

### P1-15. Aksi ireversibel tanpa konfirmasi
| Tombol | File | Akibat salah klik |
|---|---|---|
| Validasi absensi (Valid) | `AttendanceValidationPanel.tsx:428` | foto selfie dipurge permanen, tak bisa dibatalkan |
| Finalisasi Exit Clearance | `HrisContext.tsx:4847` | semua checklist serah-terima dipaksa `cleared` |
| Nonaktifkan karyawan | `HrdView.tsx:1278`, `EmployeeDetailPage.tsx:897` | login & presensi langsung diblokir |
| Hapus scan KTP/KK | `EmployeeDetailPage.tsx:681`, `SettingsView.tsx:844` | presensi terkunci sampai validasi ulang |
| Hapus semua divisi | `DivisiShiftPanel.tsx:290` | aturan shift 42 karyawan jatuh ke default |
| Terapkan preset "Standar Nexa" | `AdminPayrollPanel.tsx:411` | BPJS Kes/JHT/JP & denda telat jadi 0% untuk semua orang |
| Setujui/tolak pengajuan | `ApprovalCard.tsx:85` | memotong kuota cuti, tanpa busy state (klik ganda) |

### P1-16. `pctToRate` menganggap field kosong = 0%
`AdminPayrollPanel.tsx:53`: `Number('') || 0` → 0. Simpan aturan global tanpa validasi minimum → potongan BPJS semua karyawan hilang dalam satu klik, toast hanya menyebut cut-off/hari kerja.

### P1-17. Ganti divisi menimpa gaji yang sudah diketik
`NewEmployeePage.tsx:276-291`: `handleDivisionChange` selalu mengisi ulang `baseSalary` (dan supervisor) dari nilai bawaan divisi, termasuk saat HRD sudah mengetik manual. Dampak: karyawan tercipta dengan gaji salah, tanpa peringatan.

### P1-18. Presensi bantu bisa untuk tanggal masa depan
`AssistedAttendancePanel.tsx:464` input tanggal tanpa `max`; context hanya memvalidasi format (`HrisContext.tsx:3606`) → absensi fiktif bisa masuk rekap & payroll.

### P1-19. Pengajuan bisa dobel
- Cuti: tidak ada cek overlap tanggal (`HrisContext.tsx:3821` hanya cek kuota Cuti Tahunan).
- Lembur: batas 12 jam hanya per pengajuan, tanpa cek total per tanggal/duplikat (`HrisContext.tsx:4085`).
- Durasi cuti >60 hari dipotong senyap menjadi 60 padahal `startDate/endDate` tetap (`HrisContext.tsx:3887`).

### P1-20. Saldo/durasi & field PII bisa ter-overwrite
- `SettingsView.tsx:243`: `childrenCount: user.childrenCount ?? 0` → null ("belum diisi") berubah jadi 0 saat karyawan menyimpan data pribadi; `...profile` mengirim semua field, bukan hanya yang berubah.
- Dampak: PTKP bergeser gara-gara karyawan ganti nomor HP.

### P1-21. Tanda tangan kontrak tanpa isi perjanjian
`DocumentsView.tsx:467`: tombol "Tanda Tangani Digital" hanya bergantung `!contractSigned`, bukan ada/tidaknya `employeeContracts[uid]` (kartu di atasnya sendiri mengaku "masih template bawaan").

### P1-22. Divisi dihapus tanpa memeriksa anggota
`DivisiShiftPanel.tsx:290` → `clearAllDivisions()`; konfirmasi hanya "Hapus semua 3 divisi?" tanpa jumlah anggota. Karyawan lama tetap memakai nama divisi yang sudah tidak ada.

### P1-23. Konfigurasi shift dilaporkan sukses walau gagal
`HrisContext.tsx:5926` (dan 5227/5587/5957) memakai `void syncShiftConfigToFirestore(...)` lalu `return {ok:true}` → panel bilang tersimpan padahal konfigurasi hilang setelah reload.

### P1-24. Ekspor rekap mengikuti filter, pesan menyebut semua
`AdminPayrollPanel.tsx:555-593`: file hanya berisi baris yang lolos filter status transfer, tapi toast menyebut `filteredEmployees.length` (seluruh karyawan). Arsip payroll tidak lengkap tanpa disadari.

---

## 6. Per peran

### Admin HRD — berfungsi, 17/17 subpanel tanpa error runtime
Sudah baik: guard peran di context untuk `deleteEmployee`, `toggleEmployeeActive`, `validateEmployeeDocument`, `saveAttendanceLocation`; dialog hapus user; ekspor diblokir saat status transfer/gagal; unique constraint `payroll_payouts` mencegah dobel tandai transfer; validasi NIK/NPWP/koordinat/radius berjalan.
Yang perlu diperbaiki: P0-1/P0-2/P0-3 di atas, konfirmasi aksi ireversibel (P1-15), dan pola error senyap (P1-10, P1-14).

### Supervisor — cakupan benar, ada 3 kebocoran
- Benar: hanya melihat 4–7 anggota timnya; tidak bisa menaikkan peran (403); panel payroll/PPh tidak dirender untuknya; `canReview` dipakai di semua antrean.
- Bocor: bisa **mengubah gaji & PTKP bawahan lewat API** (UI menyembunyikan, DB tidak) — P1-6; halaman detail bawahan menampilkan NPWP/rekening editable; toast selalu hijau (kegagalan terbaca sukses) — P1-14.
- Tambahan: "Atur Pengganti" di panel notifikasi mengarah ke form izin milik supervisor sendiri, bukan ke penetapan pengganti → alur buntu.

### Karyawan (staff) — alur jalan, otorisasi pajak bocor
- Benar: tombol absen sudah dijaga jadwal, jendela shift, radius GPS, izin aktif, dokumen KTP/KK, dan "sudah absen"; pesan blokir tampil; kuota cuti dicek; unggah dokumen divalidasi tipe/ukuran.
- Bocor: bisa mengubah PTKP/status pegawai/rekening sendiri (P1-6) → memengaruhi pajaknya.
- Rusak: tombol absen macet saat gagal (P1-13); feedback pengajuan hilang saat pindah tab; TTD kontrak sebelum isi ditetapkan (P1-21).

### Catatan khusus build DEMO
`LoginView.tsx` **selalu** menampilkan 50 tombol "masuk satu klik" (tanpa syarat `DEV`), dan `DEMO_PASSWORD = 'DemoSbe2026!'` ikut ter-bundle. Selama hanya untuk demo lokal ini wajar; **jangan deploy folder `Demo/` ke URL publik** karena siapa pun bisa masuk sebagai Admin HRD.

---

## 7. Yang sudah aman / terbukti benar (layak dipertahankan)
1. Isolasi data RLS: karyawan hanya melihat barisnya sendiri di 7 tabel yang diuji.
2. Supervisor tidak bisa meninggikan peran bawahan (403).
3. Tabel TER A & B identik dengan PMK 168/2023; 6/6 contoh resmi cocok.
4. Tarif Pasal 17 progresif benar di semua batas; PKP dibulatkan ke bawah ribuan (benar).
5. Biaya jabatan 5% dengan cap Rp 500.000/bulan-benar; JHT/JP dikurangkan, BPJS Kesehatan tidak (benar).
6. Premi JKK/JKM/Kes pemberi kerja menambah dasar PPh, JHT/JP pemberi kerja tidak (benar).
7. Prorata gaji dan potongan keterlambatan konsisten; presensi ganda per tanggal sudah didedupe.
8. Cut-off 18–17 benar (18 Des 2025 – 17 Jan 2026, 27 hari kerja).
9. Invoice klien: PPN 12% × DPP 11/12 dan PPh 23 2% × management fee — hasil cocok dengan hitung manual.
10. 371 tombol punya handler; 0 tombol mati; tsc/test/build bersih; tidak ada error runtime di semua panel yang dibuka.

---

## 8. Yang belum bisa saya buktikan
1. Apakah `DELETE` dari `auth.users` benar-benar cascade ke semua tabel anak (perlu cek constraint di DB live, bukan file SQL).
2. Apakah R2 benar-benar menghapus objek saat dokumen dihapus (butuh log Worker).
3. Perilaku di HP/WebView Android (kamera, GPS, back button) — hanya web yang diuji.
4. Kebijakan produk: apakah karyawan memang boleh mengedit data pajak/rekening (kalau ya, temuan P1-6 jadi "kebijakan", bukan bug).
5. Apakah preset "Standar Nexa" memang sengaja menolkan BPJS (temuan P1-15 baris 6).

---

## 9. Urutan perbaikan yang disarankan
1. **P0-1** jalankan migrasi tunjangan 06 + rekonsiliasi slip (dampak terbesar: Rp 53,1 jt/bulan).
2. **P0-2** terapkan rekonsiliasi PPh Desember ke slip.
3. **P0-3** bayar cuti berbayar / sediakan hari dibayar manual.
4. **P1-6** kunci field pajak & rekening ke HRD (UI + RLS), cabut hak tulis supervisor.
5. **P1-13/P1-14/P1-10** benahi penanganan error (absen, persetujuan, THR) — ini yang membuat "tombol terasa tidak bekerja".
6. **P1-15** tambah konfirmasi untuk 7 aksi ireversibel.
7. **P1-5** betulkan batas TER C 15.550.000 (satu baris).
8. Sisanya (P1-11, P1-12, P1-16…P1-24) bisa masuk sprint berikutnya.
