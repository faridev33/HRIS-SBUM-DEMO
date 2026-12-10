#!/usr/bin/env node
/**
 * Men-generate `supabase/04-demo-accounts.sql` dari `src/demo/demoAccounts.ts`.
 *
 * Sumber 50 akun demo tetap di TypeScript (dipakai UI login), dan berkas SQL
 * dihasilkan dari daftar yang sama supaya tombol login tidak pernah menyimpang
 * dari baris database. Semua id/UUID dihitung deterministik dari alamat email.
 *
 * Jalankan: npm run demo:sql
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const bundlePath = path.join(root, 'tmp', 'demoAccounts.mjs');

mkdirSync(path.join(root, 'tmp'), { recursive: true });
await build({
  entryPoints: [path.join(root, 'src', 'demo', 'demoAccounts.ts')],
  outfile: bundlePath,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  logLevel: 'warning',
});

const { DEMO_ACCOUNTS, DEMO_PASSWORD, DEMO_EMAIL_DOMAIN } = await import(pathToFileURL(bundlePath).href);

/** Ember acak deterministik (uuid v4 tiruan) dari alamat email demo. */
function demoUid(email) {
  const h = createHash('md5').update(`sbe-demo:${email}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const DIVISION_ID = {
  HRD: 'div-hrd',
  Security: 'div-sec',
  'Cleaning Service': 'div-cs',
  Operasional: 'div-ops',
  Keuangan: 'div-fin',
};

const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const quoteOrNull = (value) => (value === null || value === undefined ? 'NULL' : q(value));
const day = (offset) => (offset < 0 ? `(CURRENT_DATE - ${-offset})` : `(CURRENT_DATE + ${offset})`);

function insertMany(table, columns, rows) {
  const body = rows.map((row) => `  (${row.join(', ')})`).join(',\n');
  return `INSERT INTO ${table} (\n  ${columns.join(', ')}\n) VALUES\n${body}\nON CONFLICT DO NOTHING;`;
}

function uuidTextLiteral(email) {
  return q(demoUid(email));
}

function uuidLiteral(email) {
  return `${q(demoUid(email))}::uuid`;
}

function ptkpOf(account) {
  if (account.maritalStatus !== 'Menikah') return 'TK/0';
  return `K/${Math.min(account.childrenCount, 3)}`;
}

const accountByEmail = new Map(DEMO_ACCOUNTS.map((account) => [account.email, account]));
const accountByName = new Map(DEMO_ACCOUNTS.map((account) => [account.name, account]));

function supervisorUidLiteral(account) {
  return account.supervisorEmail ? uuidTextLiteral(account.supervisorEmail) : 'NULL';
}

// ---------------------------------------------------------------------------
// Baris akun (auth), karyawan, dan profil
// ---------------------------------------------------------------------------

const AUTH_COLUMNS = [
  'instance_id',
  'id',
  'aud',
  'role',
  'email',
  'encrypted_password',
  'email_confirmed_at',
  'created_at',
  'updated_at',
  'raw_app_meta_data',
  'raw_user_meta_data',
  // Kolom token/flag berikut WAJIB berisi nilai, bukan NULL: GoTrue membaca
  // kolom-kolom ini ke tipe Go non-pointer saat login, sehingga NULL membuat
  // `signInWithPassword` gagal dengan 500 unexpected_failure.
  'confirmation_token',
  'recovery_token',
  'email_change',
  'email_change_token_new',
  'is_super_admin',
];

const authRows = DEMO_ACCOUNTS.map((account) => [
  q('00000000-0000-0000-0000-000000000000'),
  uuidLiteral(account.email),
  q('authenticated'),
  q('authenticated'),
  q(account.email),
  `crypt(${q(DEMO_PASSWORD)}, gen_salt('bf'))`,
  'NOW()',
  'NOW()',
  'NOW()',
  `'{"provider":"email","providers":["email"]}'::jsonb`,
  q('{"email_verified":true}'),
  q(''),
  q(''),
  q(''),
  q(''),
  'FALSE',
]);

const IDENTITY_COLUMNS = [
  'id',
  'user_id',
  'identity_data',
  'provider',
  'provider_id',
  'last_sign_in_at',
  'created_at',
  'updated_at',
];

const identityRows = DEMO_ACCOUNTS.map((account) => [
  uuidLiteral(account.email),
  uuidLiteral(account.email),
  `jsonb_build_object('sub', ${q(demoUid(account.email))}, 'email', ${q(account.email)}, 'email_verified', true)`,
  q('email'),
  q(demoUid(account.email)),
  'NOW()',
  'NOW()',
  'NOW()',
]);

const EMPLOYEE_COLUMNS = [
  'uid',
  'nik',
  'name',
  'email',
  'phone',
  'address',
  'position',
  'division_id',
  'role',
  'supervisor_uid',
  'shift_code',
  'join_date',
  'contract_type',
  'contract_end',
  'contract_signed',
  'contract_signed_at',
  'base_salary',
  'position_allowance',
  'meal_transport_allowance',
  'leave_quota',
  'photo_url',
  'is_active',
  'attendance_exempt',
];

const employeeRows = DEMO_ACCOUNTS.map((account) => [
  q(demoUid(account.email)),
  q(account.nik),
  q(account.name),
  q(account.email),
  q(account.phone),
  q(account.address),
  q(account.position),
  q(DIVISION_ID[account.division]),
  q(account.role),
  supervisorUidLiteral(account),
  q(account.shiftCode),
  q(account.joinDate),
  q(account.contractType),
  q(account.contractEnd),
  'TRUE',
  q(`${account.joinDate}T08:00:00+07:00`),
  String(account.baseSalary),
  String(account.positionAllowance),
  String(account.mealTransportAllowance),
  String(account.leaveQuota),
  q(''),
  'TRUE',
  account.attendanceExempt ? 'TRUE' : 'FALSE',
]);

const PROFILE_COLUMNS = [
  'uid',
  'ktp_number',
  'kk_number',
  'full_name_ktp',
  'birth_place',
  'birth_date',
  'ktp_address',
  'gender',
  'mother_name',
  'work_region',
  'project_name',
  'marital_status',
  'children_count',
  'dependents_others',
  'family_verified_at',
  'bank_name',
  'bank_account_number',
  'bank_account_name',
  'emergency_contact_name',
  'emergency_contact_phone',
  'last_education',
  'ptkp_status',
  'npwp_number',
];

const profileRows = DEMO_ACCOUNTS.map((account) => [
  q(demoUid(account.email)),
  q(account.ktpNumber),
  q(account.kkNumber),
  q(account.name.toUpperCase()),
  q(account.birthPlace),
  q(account.birthDate),
  q(account.address),
  q(account.gender),
  q(account.motherName),
  q('DKI Jakarta'),
  q('Kantor Pusat PT Sinar Bunga Emas'),
  q(account.maritalStatus),
  String(account.childrenCount),
  String(account.dependentsOthers),
  'NOW()',
  q(account.bankName),
  q(account.bankAccountNumber),
  q(account.bankAccountName),
  q(`${account.name.split(' ')[0]} (keluarga)`),
  q(account.phone),
  q(account.education),
  q(ptkpOf(account)),
  q(account.npwpNumber),
]);

// ---------------------------------------------------------------------------
// Jadwal & riwayat presensi (dihitung di SQL agar selalu relatif hari ini)
// ---------------------------------------------------------------------------

const scheduleSql = [
  '-- Jadwal 3 bulan kalender terakhir s/d H+7 (Minggu libur) untuk semua akun yang wajib presensi.',
  'INSERT INTO public.schedules (id, employee_uid, schedule_date, shift_code, location, supervisor_uid)',
  'SELECT',
  "  'demo-sch-' || e.nik || '-' || to_char(d, 'YYYY-MM-DD'),",
  '  e.uid,',
  '  d::date,',
  '  e.shift_code,',
  "  'Kantor Pusat PT Sinar Bunga Emas',",
  '  e.supervisor_uid',
  'FROM public.employees e',
  'CROSS JOIN generate_series((date_trunc(\'month\', CURRENT_DATE) - interval \'3 months\')::date, CURRENT_DATE + 7, interval \'1 day\') AS d',
  "WHERE e.email LIKE '%" + `@${DEMO_EMAIL_DOMAIN}` + "'",
  '  AND e.attendance_exempt = FALSE',
  '  AND EXTRACT(ISODOW FROM d) <> 7',
  'ON CONFLICT DO NOTHING;',
].join('\n');

const attendanceSql = [
  '-- Riwayat presensi 3 bulan kalender terakhir + bulan berjalan (H-1 s/d awal bulan ke-3;',
  '-- hari ini sengaja kosong agar bisa dicoba absen).',
  '-- work_minutes dihitung mengikuti calculateWorkMinutes() di src/utils/hrisLogic.ts,',
  '-- termasuk penggeseran 24 jam untuk shift Security 24 Jam.',
  'WITH src AS (',
  '  SELECT',
  '    e.uid,',
  '    e.nik,',
  '    e.supervisor_uid,',
  '    d::date AS attendance_date,',
  '    e.shift_code,',
  '    st.start_time,',
  '    st.end_time,',
  '    st.tolerance_minutes,',
  '    CASE WHEN (EXTRACT(DAY FROM d)::int + length(e.nik)) % 5 = 0',
  '         THEN 6 + (EXTRACT(DAY FROM d)::int % 18)',
  '         ELSE EXTRACT(DAY FROM d)::int % 4',
  '    END AS late_minutes',
  '  FROM public.employees e',
  '  JOIN public.shift_templates st ON st.code = e.shift_code',
  'CROSS JOIN generate_series((date_trunc(\'month\', CURRENT_DATE) - interval \'3 months\')::date, CURRENT_DATE - 1, interval \'1 day\') AS d',
  "  WHERE e.email LIKE '%" + `@${DEMO_EMAIL_DOMAIN}` + "'",
  '    AND e.attendance_exempt = FALSE',
  '    AND EXTRACT(ISODOW FROM d) <> 7',
  '),',
  'calc AS (',
  '  SELECT',
  '    uid,',
  '    nik,',
  '    attendance_date,',
  '    shift_code,',
  '    supervisor_uid,',
  '    tolerance_minutes,',
  '    late_minutes,',
  "    (start_time + (late_minutes || ' minutes')::interval)::time AS clock_in_time,",
  '    (CASE WHEN end_time > start_time THEN end_time ELSE end_time + interval \'24 hours\' END',
  "      + ((EXTRACT(DAY FROM attendance_date)::int % 7) || ' minutes')::interval)::time AS clock_out_time,",
  '    (start_time = end_time) AS is_24_hour',
  '  FROM src',
  '),',
  'tally AS (',
  '  SELECT',
  '    *,',
  '    EXTRACT(EPOCH FROM (clock_out_time - clock_in_time))::int / 60',
  '      + CASE WHEN clock_out_time < clock_in_time THEN 1440 ELSE 0 END AS raw_minutes',
  '  FROM calc',
  ')',
  'INSERT INTO public.attendance_records (',
  '  id, employee_uid, attendance_date, shift_code, supervisor_uid, clock_in_time,',
  '  clock_in_photo_verified, clock_in_photo_url, clock_in_lat, clock_in_lng, clock_in_address,',
  '  clock_in_distance_meters, late_minutes, clock_out_time, clock_out_lat, clock_out_lng,',
  '  clock_out_address, work_minutes, status, admin_validation_status, validated_by, validated_at',
  ')',
  'SELECT',
  "  'demo-att-' || nik || '-' || to_char(attendance_date, 'YYYY-MM-DD'),",
  '  uid,',
  '  attendance_date,',
  '  shift_code,',
  '  supervisor_uid,',
  '  clock_in_time,',
  '  FALSE,',
  "  '',",
  '  -6.2000000 + (EXTRACT(DAY FROM attendance_date)::int % 4) * 0.00001,',
  '  106.8166667 + (EXTRACT(DAY FROM attendance_date)::int % 3) * 0.00001,',
  "  'Kantor Pusat PT Sinar Bunga Emas',",
  '  12.5 + (EXTRACT(DAY FROM attendance_date)::int % 5),',
  '  late_minutes,',
  '  clock_out_time,',
  '  -6.2000000 + (EXTRACT(DAY FROM attendance_date)::int % 4) * 0.00001,',
  '  106.8166667 + (EXTRACT(DAY FROM attendance_date)::int % 3) * 0.00001,',
  "  'Kantor Pusat PT Sinar Bunga Emas',",
  '  LEAST(1440, GREATEST(0,',
  '    CASE WHEN is_24_hour AND raw_minutes <= 180 THEN raw_minutes + 1440 ELSE raw_minutes END',
  '  )),',
  "  CASE WHEN late_minutes > tolerance_minutes THEN 'Terlambat' ELSE 'Selesai' END,",
  "  CASE WHEN attendance_date <= CURRENT_DATE - 3 THEN 'Valid' ELSE 'Menunggu' END,",
  "  CASE WHEN attendance_date <= CURRENT_DATE - 3 THEN 'Fikri Ramadhan' ELSE '' END,",
  '  CASE WHEN attendance_date <= CURRENT_DATE - 3',
  '       THEN (attendance_date + 1)::timestamptz + interval \'9 hours\'',
  '       ELSE NULL',
  '  END',
  'FROM tally',
  'ON CONFLICT DO NOTHING;',
].join('\n');

// ---------------------------------------------------------------------------
// Pengajuan (cuti/lembur) & tugas bawahan — memberi isi menu persetujuan
// ---------------------------------------------------------------------------

const localAccount = (value) => {
  const account = DEMO_ACCOUNTS.find((item) => item.local === value);
  if (!account) throw new Error(`Akun demo tidak dikenal: ${value}`);
  return account;
};

const reviewedStamp = (status) => (status === 'Menunggu' || status === '' ? 'NULL' : "NOW() - interval '2 days'");

/** [akun, jenis, mulai, selesai, jumlah hari, alasan, status, status supervisor, status HRD] */
const LEAVE_SEED = [
  ['kry.103', 'Cuti Tahunan', 3, 5, 3, 'Acara keluarga di luar kota.', 'Menunggu', 'Menunggu', ''],
  ['kry.107', 'Izin Sakit', -2, -1, 2, 'Demam, ada surat keterangan dokter.', 'Menunggu', 'Disetujui', 'Menunggu'],
  ['kry.115', 'Izin Pribadi', 7, 7, 1, 'Mengurus dokumen kependudukan.', 'Menunggu', 'Menunggu', ''],
  ['kry.121', 'Cuti Tahunan', 10, 12, 3, 'Liburan keluarga.', 'Disetujui', 'Disetujui', 'Disetujui'],
  ['kry.128', 'Izin Khusus', 2, 2, 1, 'Menghadiri wisuda adik.', 'Menunggu', 'Menunggu', ''],
  ['kry.132', 'Izin Sakit', -5, -4, 2, 'Rawat jalan, ada surat dokter.', 'Disetujui', 'Disetujui', 'Disetujui'],
  ['kry.137', 'Cuti Tahunan', 14, 16, 3, 'Keperluan keluarga di Surabaya.', 'Menunggu', 'Menunggu', ''],
  ['kry.110', 'Izin Pribadi', 1, 1, 1, 'Urusan pribadi mendesak.', 'Ditolak', 'Ditolak', ''],
];

const leaveRows = LEAVE_SEED.map(([who, type, start, end, days, reason, status, supervisorStatus, hrdStatus], index) => {
  const employee = localAccount(who);
  const supervisor = localAccount(employee.supervisorEmail.split('@')[0]);
  return [
    q(`demo-leave-${index + 1}`),
    uuidTextLiteral(employee.email),
    uuidTextLiteral(supervisor.email),
    q(type),
    day(start),
    day(end),
    String(days),
    q(reason),
    q(status),
    q(supervisorStatus),
    supervisorStatus === '' || supervisorStatus === 'Menunggu' ? q('') : q(supervisor.name),
    reviewedStamp(supervisorStatus),
    q(hrdStatus),
    hrdStatus === '' || hrdStatus === 'Menunggu' ? q('') : q('Fikri Ramadhan'),
    reviewedStamp(hrdStatus),
  ];
});

/** [akun, tanggal, jam mulai, jam selesai, jam, estimasi upah, alasan, status, status supervisor, status HRD] */
const OVERTIME_SEED = [
  ['kry.104', -2, '14:00', '16:00', 2, 100000, 'Mengawal pengiriman barang masuk.', 'Menunggu', 'Disetujui', 'Menunggu'],
  ['kry.109', -1, '19:00', '22:00', 3, 165000, 'Penggantian rekan yang izin.', 'Menunggu', 'Menunggu', ''],
  ['kry.124', -4, '17:00', '19:00', 2, 120000, 'Penyelesaian laporan bulanan.', 'Disetujui', 'Disetujui', 'Disetujui'],
  ['kry.129', 1, '17:00', '19:00', 2, 120000, 'Persiapan audit stok gudang.', 'Menunggu', 'Menunggu', ''],
  ['kry.136', -6, '17:00', '20:00', 3, 165000, 'Rekonsiliasi tagihan vendor.', 'Ditolak', 'Ditolak', ''],
];

const overtimeRows = OVERTIME_SEED.map(([who, date, start, end, hours, pay, reason, status, supervisorStatus, hrdStatus], index) => {
  const employee = localAccount(who);
  const supervisor = localAccount(employee.supervisorEmail.split('@')[0]);
  return [
    q(`demo-ot-${index + 1}`),
    uuidTextLiteral(employee.email),
    uuidTextLiteral(supervisor.email),
    day(date),
    q(start),
    q(end),
    String(hours),
    String(pay),
    q(reason),
    q(status),
    q(supervisorStatus),
    supervisorStatus === '' || supervisorStatus === 'Menunggu' ? q('') : q(supervisor.name),
    reviewedStamp(supervisorStatus),
    q(hrdStatus),
    hrdStatus === '' || hrdStatus === 'Menunggu' ? q('') : q('Fikri Ramadhan'),
    reviewedStamp(hrdStatus),
  ];
});

/**
 * Lembur disetujui pada tanggal 23 setiap bulan dari 3 bulan kalender sebelumnya
 * (digeser ke tanggal 22 bila jatuh pada Minggu), sehingga slip gaji setiap
 * periode memiliki baris lembur. Alasan & nominal sengaja seragam agar angka
 * slip mudah diperiksa.
 */
const historyOvertimeSql = [
  'INSERT INTO public.overtime_requests (',
  '  id, employee_uid, supervisor_uid, overtime_date, start_time, end_time, hours,',
  '  estimated_pay, reason, status, supervisor_status, supervisor_reviewed_by,',
  '  supervisor_reviewed_at, hrd_status, hrd_reviewed_by, hrd_reviewed_at',
  ')',
  'SELECT',
  "  'demo-ot-hist-' || e.nik || '-' || to_char(h.tanggal, 'YYYY-MM-DD'),",
  '  e.uid,',
  '  e.supervisor_uid,',
  '  h.tanggal,',
  "  '17:00'::time,",
  "  '19:00'::time,",
  '  2,',
  '  120000,',
  "  'Pekerjaan tambahan akhir bulan (data contoh 3 bulan terakhir).',",
  "  'Disetujui',",
  "  'Disetujui',",
  "  COALESCE(s.name, 'Fikri Ramadhan'),",
  "  (h.tanggal + 1)::timestamptz + interval '9 hours',",
  "  'Disetujui',",
  "  'Fikri Ramadhan',",
  "  (h.tanggal + 1)::timestamptz + interval '10 hours'",
  'FROM public.employees e',
  'LEFT JOIN public.employees s ON s.uid = e.supervisor_uid',
  'CROSS JOIN LATERAL (',
  '  SELECT CASE',
  "    WHEN EXTRACT(ISODOW FROM (date_trunc('month', CURRENT_DATE) - (m || ' month')::interval + interval '22 days')::date) = 7",
  "      THEN (date_trunc('month', CURRENT_DATE) - (m || ' month')::interval + interval '21 days')::date",
  "    ELSE (date_trunc('month', CURRENT_DATE) - (m || ' month')::interval + interval '22 days')::date",
  '  END AS tanggal',
  '  FROM generate_series(1, 3) AS m',
  ') AS h',
  "WHERE e.email LIKE '%" + `@${DEMO_EMAIL_DOMAIN}` + "'",
  '  AND e.attendance_exempt = FALSE',
  'ON CONFLICT DO NOTHING;',
].join('\n');

/**
 * Target hari kerja demo mengikuti pola jadwalnya (Senin-Sabtu, Minggu libur),
 * sehingga sebulan penuh presensi selalu setara gaji pokok penuh:
 * September 2026 = 26 hari, Oktober 2026 = 27 hari, November 2026 = 25 hari.
 */
const payrollSettingsSql = [
  'UPDATE public.payroll_settings',
  "SET work_days_target_mode = 'sixDaySchedule',",
  '    holidays_count = 0,',
  '    updated_at = NOW()',
  'WHERE id = 1;',
].join('\n');

/** [akun penerima, judul, status, keterangan] */
const TODO_SEED = [
  ['kry.101', 'Patroli malam gedung A', 'Sedang Dikerjakan', 'Patroli tiap 2 jam, unggah foto pos jaga.'],
  ['kry.114', 'Pembersihan lobby dan area parkir', 'Belum Dikerjakan', 'Selesai sebelum pukul 09.00.'],
  ['kry.123', 'Pengecekan stok ATK gudang', 'Menunggu Review', 'Laporkan sisa stok dalam bentuk foto dan pesan.'],
  ['kry.135', 'Rekap tagihan vendor bulan ini', 'Belum Dikerjakan', 'Kirim rekap dalam bentuk dokumen.'],
  ['kry.102', 'Laporan pemantauan CCTV minggu ini', 'Selesai', 'Catat kejadian penting pada log.'],
  ['kry.127', 'Perawatan rutin AC ruang server', 'Belum Dikerjakan', 'Koordinasikan dengan teknisi vendor.'],
];

const todoRows = TODO_SEED.map(([who, title, status, description], index) => {
  const employee = localAccount(who);
  const supervisor = localAccount(employee.supervisorEmail.split('@')[0]);
  return [
    q(`demo-todo-${index + 1}`),
    q(title),
    q(description),
    uuidTextLiteral(employee.email),
    q(DIVISION_ID[employee.division]),
    uuidTextLiteral(supervisor.email),
    day(7),
    q(status),
  ];
});

// ---------------------------------------------------------------------------
// Rakit berkas SQL
// ---------------------------------------------------------------------------

const outPath = path.join(root, 'supabase', '04-demo-accounts.sql');
const demoEmailLike = `'%@${DEMO_EMAIL_DOMAIN}'`;
const demoUidSelect = `(SELECT uid FROM public.employees WHERE email LIKE ${demoEmailLike})`;

const cleanupSql = [
  '-- Bersihkan seed demo sebelumnya supaya berkas ini aman dijalankan berulang.',
  `DELETE FROM public.payslip_line_items WHERE payslip_id IN (SELECT p.id FROM public.payslips p JOIN public.employees e ON e.uid = p.employee_uid WHERE e.email LIKE ${demoEmailLike});`,
  `DELETE FROM public.payslips WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.employee_period_incomes WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.user_payroll_configs WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.payslip_components WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.exit_clearance_items WHERE exit_request_id IN (SELECT id FROM public.exit_clearance_requests WHERE employee_uid IN ${demoUidSelect});`,
  `DELETE FROM public.exit_clearance_requests WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.todo_tasks WHERE assigned_to_uid IN ${demoUidSelect} OR assigned_by_uid IN ${demoUidSelect};`,
  `DELETE FROM public.shift_swap_requests WHERE employee_uid IN ${demoUidSelect} OR target_uid IN ${demoUidSelect};`,
  `DELETE FROM public.overtime_requests WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.leave_requests WHERE employee_uid IN ${demoUidSelect} OR backup_uid IN ${demoUidSelect};`,
  `DELETE FROM public.attendance_records WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.schedules WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.employee_documents WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.employee_contracts WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.employee_profiles WHERE uid IN ${demoUidSelect};`,
  `DELETE FROM public.admin_grants WHERE uid IN ${demoUidSelect};`,
  `DELETE FROM public.employees WHERE email LIKE ${demoEmailLike};`,
  `DELETE FROM auth.identities WHERE user_id IN (SELECT id FROM auth.users WHERE email LIKE ${demoEmailLike});`,
  `DELETE FROM auth.users WHERE email LIKE ${demoEmailLike};`,
].join('\n');

const header = [
  '-- =============================================================================',
  '-- 04. AKUN & DATA DEMO (50 akun) — DOKUMEN HASIL GENERATE, JANGAN DIUBAH MANUAL',
  '-- =============================================================================',
  '-- Berkas ini dihasilkan oleh `npm run demo:sql` dari src/demo/demoAccounts.ts.',
  '-- Jalankan SETELAH 01-schema.sql, 02-rls-seed.sql, dan 03-self-service.sql.',
  '--',
  `-- Kata sandi seluruh akun demo: ${DEMO_PASSWORD}`,
  '-- Semua akun memakai domain email @' + DEMO_EMAIL_DOMAIN + ' dan WAJIB dihapus bila',
  '-- proyek Supabase ini nanti dipakai untuk data sungguhan.',
  '--',
  '-- Isi: akun auth, karyawan, profil, jadwal, riwayat presensi (3 bulan kalender',
  '-- terakhir + bulan berjalan, ~100 hari), pengajuan cuti/lembur, dan tugas bawahan.',
  '-- =============================================================================',
  '',
  'BEGIN;',
].join('\n');

const verifySql = [
  '-- Ringkasan baris demo setelah seed (harus terisi semua).',
  'SELECT',
  '  (SELECT count(*) FROM auth.users WHERE email LIKE ' + demoEmailLike + ') AS akun_auth,',
  '  (SELECT count(*) FROM public.employees WHERE email LIKE ' + demoEmailLike + ') AS karyawan,',
  '  (SELECT count(*) FROM public.employee_profiles p JOIN public.employees e ON e.uid = p.uid WHERE e.email LIKE ' + demoEmailLike + ') AS profil,',
  '  (SELECT count(*) FROM public.schedules s JOIN public.employees e ON e.uid = s.employee_uid WHERE e.email LIKE ' + demoEmailLike + ') AS jadwal,',
  '  (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid WHERE e.email LIKE ' + demoEmailLike + ') AS presensi,',
  '  (SELECT count(*) FROM public.leave_requests l JOIN public.employees e ON e.uid = l.employee_uid WHERE e.email LIKE ' + demoEmailLike + ') AS cuti,',
  '  (SELECT count(*) FROM public.overtime_requests o JOIN public.employees e ON e.uid = o.employee_uid WHERE e.email LIKE ' + demoEmailLike + ') AS lembur,',
  '  (SELECT count(*) FROM public.todo_tasks t JOIN public.employees e ON e.uid = t.assigned_to_uid WHERE e.email LIKE ' + demoEmailLike + ') AS tugas;',
  '',
  '-- Cakupan riwayat presensi per periode gaji (3 periode penuh + bulan berjalan).',
  "SELECT to_char(a.attendance_date, 'YYYY-MM') AS periode,",
  '  count(*) AS baris_presensi,',
  '  count(DISTINCT a.employee_uid) AS karyawan,',
  '  min(a.attendance_date) AS tanggal_awal,',
  '  max(a.attendance_date) AS tanggal_akhir',
  'FROM public.attendance_records a',
  'JOIN public.employees e ON e.uid = a.employee_uid',
  `WHERE e.email LIKE ${demoEmailLike}`,
  'GROUP BY 1 ORDER BY 1;',
  '',
  '-- Daftar akun demo (kolom email dipakai tombol login di aplikasi).',
  'SELECT e.nik, e.name, e.role, d.name AS divisi, e.email, e.attendance_exempt',
  'FROM public.employees e',
  'JOIN public.divisions d ON d.id = e.division_id',
  `WHERE e.email LIKE ${demoEmailLike}`,
  'ORDER BY e.role, e.nik;',
].join('\n');

const file = [
  header,
  '-- 0. Bersihkan data demo lama',
  cleanupSql,
  '-- 1. Akun Supabase Auth (login email + kata sandi demo)',
  insertMany('auth.users', AUTH_COLUMNS, authRows),
  '-- 1b. Identitas provider email (wajib agar signInWithPassword menemukan pengguna)',
  insertMany('auth.identities', IDENTITY_COLUMNS, identityRows),
  '-- 2. Karyawan (supervisor lebih dulu karena atasan dirujuk oleh bawahannya)',
  insertMany('public.employees', EMPLOYEE_COLUMNS, employeeRows),
  '-- 3. Profil kepegawaian (KTP/KK, keluarga, rekening)',
  insertMany('public.employee_profiles', PROFILE_COLUMNS, profileRows),
  '-- 4. Jadwal kerja',
  scheduleSql,
  '-- 5. Riwayat presensi',
  attendanceSql,
  '-- 6. Pengajuan cuti',
  insertMany(
    'public.leave_requests',
    [
      'id', 'employee_uid', 'supervisor_uid', 'type', 'start_date', 'end_date', 'days', 'reason', 'status',
      'supervisor_status', 'supervisor_reviewed_by', 'supervisor_reviewed_at', 'hrd_status', 'hrd_reviewed_by', 'hrd_reviewed_at',
    ],
    leaveRows,
  ),
  '-- 7. Pengajuan lembur',
  insertMany(
    'public.overtime_requests',
    [
      'id', 'employee_uid', 'supervisor_uid', 'overtime_date', 'start_time', 'end_time', 'hours', 'estimated_pay',
      'reason', 'status', 'supervisor_status', 'supervisor_reviewed_by', 'supervisor_reviewed_at',
      'hrd_status', 'hrd_reviewed_by', 'hrd_reviewed_at',
    ],
    overtimeRows,
  ),
  '-- 7b. Lembur historis 3 bulan terakhir (agar slip gaji tiap periode berisi lembur)',
  historyOvertimeSql,
  '-- 7c. Pengaturan payroll demo: target hari kerja mengikuti pola 6 hari kerja',
  payrollSettingsSql,
  '-- 8. Tugas dari supervisor ke bawahan',
  insertMany(
    'public.todo_tasks',
    ['id', 'title', 'description', 'assigned_to_uid', 'assigned_to_division', 'assigned_by_uid', 'due_date', 'status'],
    todoRows,
  ),
  'COMMIT;',
  verifySql,
].join('\n\n');

writeFileSync(outPath, `${file}\n`, 'utf8');

const counts = {
  auth: authRows.length,
  employees: employeeRows.length,
  profiles: profileRows.length,
  leaves: leaveRows.length,
  overtimes: overtimeRows.length,
  todos: todoRows.length,
};
console.log(`04-demo-accounts.sql diperbarui: ${path.relative(root, outPath)}`);
console.log(`akun demo: ${JSON.stringify(counts)}`);




