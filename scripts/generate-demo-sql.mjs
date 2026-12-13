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
const bundleDir = path.join(root, 'tmp', 'demo-bundle');

mkdirSync(bundleDir, { recursive: true });
await build({
  entryPoints: [
    path.join(root, 'src', 'demo', 'demoAccounts.ts'),
    path.join(root, 'src', 'utils', 'hrisLogic.ts'),
  ],
  outdir: bundleDir,
  entryNames: '[name]',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  logLevel: 'warning',
});

const { DEMO_ACCOUNTS, DEMO_PASSWORD, DEMO_EMAIL_DOMAIN, DEMO_BOOTSTRAP_ADMIN_EMAIL } = await import(
  pathToFileURL(path.join(bundleDir, 'demoAccounts.js')).href
);
// Template perjanjian kerja memakai fungsi yang sama dengan aplikasi, supaya
// dokumen yang di-seed identik dengan hasil "Reset ke default" di UI HRD.
const { buildDefaultContractDocument } = await import(
  pathToFileURL(path.join(bundleDir, 'hrisLogic.js')).href
);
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
  const dependents = Math.min(3, Math.max(0, (account.childrenCount ?? 0) + (account.dependentsOthers ?? 0)));
  return `${account.maritalStatus === 'Menikah' ? 'K' : 'TK'}/${dependents}`;
}

const bootstrapAdmin = DEMO_ACCOUNTS.find((account) => account.email === DEMO_BOOTSTRAP_ADMIN_EMAIL);
const adminName = bootstrapAdmin?.name ?? 'Bagus Prakoso';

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
  String(account.leaveQuota),
  q(''),
  account.active ? 'TRUE' : 'FALSE',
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
  q(account.workRegion),
  q(account.projectName),
  q(account.maritalStatus),
  String(account.childrenCount),
  String(account.dependentsOthers),
  'NOW()',
  q(account.bankName),
  q(account.bankAccountNumber),
  q(account.bankAccountName),
  q(account.emergencyContactName),
  q(account.emergencyContactPhone),
  q(account.education),
  q(ptkpOf(account)),
  q(account.npwpNumber),
]);

const resignedAccounts = DEMO_ACCOUNTS.filter((account) => !account.active && account.resignDate);
const resignedPayrollConfigRows = resignedAccounts.map((account) => [
  q(demoUid(account.email)),
  '0',
  q(account.payoutStatus),
  q(account.resignDate),
  q(account.workRegion),
  'FALSE',
  'FALSE',
  q('baseSalary'),
]);

const exitClearanceRows = resignedAccounts.map((account, index) => [
  q(`demo-exit-${index + 1}`),
  q(demoUid(account.email)),
  supervisorUidLiteral(account),
  q(account.resignDate),
  q(account.resignReason || 'Mengundurkan diri atas kemauan sendiri.'),
  q('Disetujui'),
  q(adminName),
]);

const exitClearanceItemRows = resignedAccounts.flatMap((_account, index) => [
  [q(`demo-exit-${index + 1}-item-1`), q(`demo-exit-${index + 1}`), q('HRD'), q('Pengembalian ID Card & Seragam'), 'TRUE'],
  [q(`demo-exit-${index + 1}-item-2`), q(`demo-exit-${index + 1}`), q('Operasional'), q('Serah terima tugas & perlengkapan kerja'), 'TRUE'],
  [q(`demo-exit-${index + 1}-item-3`), q(`demo-exit-${index + 1}`), q('IT & Aset'), q('Penonaktifan kartu akses & akun kerja'), 'TRUE'],
  [q(`demo-exit-${index + 1}-item-4`), q(`demo-exit-${index + 1}`), q('Keuangan'), q('Verifikasi hak & kewajiban payroll akhir'), 'TRUE'],
]);

// ---------------------------------------------------------------------------
// Dokumen kontrak, dokumen KTP/KK, komponen gaji, template acuan & penghasilan
// periodik — supaya menu Kontrak, Dokumen, dan Gaji tidak kosong di demo.
// ---------------------------------------------------------------------------

/** Dokumen KTP/KK demo: gambar SVG ringkas (Data URL) berisi identitas karyawan. */
function demoDocumentDataUrl(account, kind) {
  const label = kind === 'ktp' ? 'KARTU TANDA PENDUDUK (KTP)' : 'KARTU KELUARGA (KK)';
  const number = kind === 'ktp' ? account.ktpNumber : account.kkNumber;
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">',
    '<rect width="640" height="400" rx="18" fill="#0f172a"/>',
    '<rect x="18" y="18" width="604" height="364" rx="12" fill="#f8fafc"/>',
    '<rect x="18" y="18" width="604" height="70" rx="12" fill="#1d4ed8"/>',
    '<rect x="18" y="60" width="604" height="28" fill="#1d4ed8"/>',
    `<text x="42" y="62" font-family="Arial,Helvetica,sans-serif" font-size="20" fill="#ffffff">${label}</text>`,
    '<text x="42" y="130" font-family="Arial,Helvetica,sans-serif" font-size="13" fill="#64748b">NAMA</text>',
    `<text x="42" y="156" font-family="Arial,Helvetica,sans-serif" font-size="20" fill="#0f172a">${account.name.toUpperCase()}</text>`,
    '<text x="42" y="200" font-family="Arial,Helvetica,sans-serif" font-size="13" fill="#64748b">NIK KARYAWAN</text>',
    `<text x="42" y="226" font-family="Arial,Helvetica,sans-serif" font-size="20" fill="#0f172a">${account.nik}</text>`,
    '<text x="42" y="270" font-family="Arial,Helvetica,sans-serif" font-size="13" fill="#64748b">NOMOR DOKUMEN</text>',
    `<text x="42" y="296" font-family="Arial,Helvetica,sans-serif" font-size="20" fill="#0f172a">${number}</text>`,
    '<text x="42" y="340" font-family="Arial,Helvetica,sans-serif" font-size="13" fill="#64748b">ALAMAT</text>',
    `<text x="42" y="362" font-family="Arial,Helvetica,sans-serif" font-size="14" fill="#0f172a">${account.address}</text>`,
    '<text x="470" y="62" font-family="Arial,Helvetica,sans-serif" font-size="11" fill="#dbeafe">DEMO - PT SINAR BUNGA MAS</text>',
    '</svg>',
  ].join('');
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

const CONTRACT_COLUMNS = [
  'employee_uid',
  'contract_number',
  'intro_text',
  'clauses',
  'notes',
  'updated_at',
];

const contractRows = DEMO_ACCOUNTS.map((account) => {
  const doc = buildDefaultContractDocument({
    nik: account.nik,
    contractType: account.contractType,
    baseSalary: account.baseSalary,
    leaveQuota: account.leaveQuota,
  });
  return [
    q(demoUid(account.email)),
    q(doc.contractNumber),
    q(doc.introText),
    `${q(JSON.stringify(doc.clauses))}::jsonb`,
    q(doc.notes),
    'NOW()',
  ];
});

const DOCUMENT_COLUMNS = [
  'id',
  'employee_uid',
  'kind',
  'file_url',
  'validation_status',
  'validation_notes',
  'validated_by',
  'validated_at',
];

/** Sebagian dokumen dibiarkan belum divalidasi / ditolak agar menu validasi hidup. */
const documentRows = DEMO_ACCOUNTS.flatMap((account, index) =>
  ['ktp', 'kk'].map((kind) => {
    const rejected = (index + (kind === 'ktp' ? 0 : 4)) % 13 === 5;
    const pending = !rejected && (index + (kind === 'ktp' ? 0 : 2)) % 7 === 3;
    const status = rejected ? 'Ditolak' : pending ? 'Menunggu' : 'Valid';
    const notes = rejected
      ? 'Hasil pindai buram dan terpotong. Mohon unggah ulang dokumen asli.'
      : pending
        ? ''
        : 'Dokumen sesuai dengan data kepegawaian.';
    return [
      q(`demo-doc-${account.nik}-${kind}`),
      q(demoUid(account.email)),
      q(kind),
      q(demoDocumentDataUrl(account, kind)),
      q(status),
      q(notes),
      status === 'Valid' || status === 'Ditolak' ? q(adminName) : q(''),
      status === 'Valid' || status === 'Ditolak'
        ? `(NOW() - interval '${3 + (index % 20)} days')`
        : 'NULL',
    ];
  })
);

const COMPONENT_COLUMNS = [
  'id',
  'name',
  'kind',
  'basis',
  'amount',
  'scope',
  'division_id',
  'employee_uid',
  'is_active',
];

const supervisorDemo = DEMO_ACCOUNTS.find((account) => account.local === 'spv.sec1');
const employeeDemo = DEMO_ACCOUNTS.find((account) => account.local === 'usr.201');
if (!supervisorDemo || !employeeDemo) throw new Error('Akun demo spv.sec1 / usr.201 tidak ditemukan');

/** Komponen gaji: global, per divisi, dan per karyawan (semua cakupan terisi). */
const componentRows = [
  [q('demo-comp-komunikasi'), q('Tunjangan Komunikasi'), q('earning'), q('nominal'), '150000', q('global'), 'NULL', 'NULL', 'TRUE'],
  [q('demo-comp-koperasi'), q('Potongan Koperasi Karyawan'), q('deduction'), q('nominal'), '100000', q('global'), 'NULL', 'NULL', 'TRUE'],
  [q('demo-comp-serikat'), q('Iuran Serikat Pekerja'), q('deduction'), q('nominal'), '25000', q('global'), 'NULL', 'NULL', 'TRUE'],
  [q('demo-comp-risiko'), q('Tunjangan Risiko Security'), q('earning'), q('nominal'), '300000', q('division'), q(DIVISION_ID.Security), 'NULL', 'TRUE'],
  [q('demo-comp-profesional-hrd'), q('Tunjangan Profesional HRD'), q('earning'), q('nominal'), '250000', q('division'), q(DIVISION_ID.HRD), 'NULL', 'TRUE'],
  [q('demo-comp-ketelitian-keu'), q('Tunjangan Ketelitian Data'), q('earning'), q('nominal'), '200000', q('division'), q(DIVISION_ID.Keuangan), 'NULL', 'TRUE'],
  [q('demo-comp-area-cs'), q('Tunjangan Area Cleaning Service'), q('earning'), q('nominal'), '200000', q('division'), q(DIVISION_ID['Cleaning Service']), 'NULL', 'TRUE'],
  [q('demo-comp-kehadiran-ops'), q('Tunjangan Kehadiran Operasional'), q('earning'), q('persenGajiPokok'), '5', q('division'), q(DIVISION_ID.Operasional), 'NULL', 'TRUE'],
  [q('demo-comp-jabatan-spv'), q('Tunjangan Jabatan Tambahan'), q('earning'), q('nominal'), '250000', q('employee'), 'NULL', uuidTextLiteral(supervisorDemo.email), 'TRUE'],
  [q('demo-comp-kasbon'), q('Potongan Kasbon Karyawan'), q('deduction'), q('nominal'), '150000', q('employee'), 'NULL', uuidTextLiteral(employeeDemo.email), 'TRUE'],
];

// Tunjangan tetap karyawan kini berupa komponen gaji scope 'employee'
// dengan nominal sama seperti tunjangan lama (dibayar penuh tiap bulan).
for (const account of DEMO_ACCOUNTS) {
  for (const component of account.payslipComponents) {
    componentRows.push([
      q(component.id),
      q(component.name),
      q(component.kind),
      q(component.basis),
      String(component.amount),
      q(component.scope),
      'NULL',
      uuidTextLiteral(account.email),
      'TRUE',
    ]);
  }
}

const TEMPLATE_COLUMNS = [
  'id',
  'name',
  'branch',
  'base_salary',
  'meal_allowance',
  'position_allowance',
  'bpjs_base_amount',
  'employee_bpjs_kes_rate',
  'employee_bpjs_tk_rate',
  'employer_bpjs_active',
  'bpjs_bpu_amount',
];

/** Template acuan gaji per jabatan (dipakai HRD saat menyusun gaji karyawan baru). */
const templateRows = [
  ['demo-tpl-hrd-staf', 'HRD - Staf', 'DKI Jakarta', 6100000, 800000, 600000, 6100000, 0.01, 0.03, 'TRUE', 0],
  ['demo-tpl-hrd-manajer', 'HRD - Manajer', 'DKI Jakarta', 9800000, 800000, 2500000, 9800000, 0.01, 0.03, 'TRUE', 0],
  ['demo-tpl-sec-anggota', 'Security - Anggota', 'DKI Jakarta', 4500000, 650000, 400000, 4500000, 0.01, 0.03, 'TRUE', 0],
  ['demo-tpl-sec-koordinator', 'Security - Koordinator', 'DKI Jakarta', 6000000, 750000, 1250000, 6000000, 0.01, 0.03, 'TRUE', 0],
  ['demo-tpl-cs-petugas', 'Cleaning Service - Petugas', 'DKI Jakarta', 4250000, 650000, 400000, 4250000, 0.01, 0.03, 'TRUE', 0],
  ['demo-tpl-ops-staf', 'Operasional - Staf', 'DKI Jakarta', 4650000, 650000, 400000, 4650000, 0.01, 0.03, 'TRUE', 0],
  ['demo-tpl-keu-staf', 'Keuangan - Staf', 'DKI Jakarta', 5100000, 650000, 400000, 5100000, 0.01, 0.03, 'TRUE', 0],
].map(([id, name, branch, base, meal, position, bpjsBase, kes, tk, employerActive, bpu]) => [
  q(id),
  q(name),
  q(branch),
  String(base),
  String(meal),
  String(position),
  String(bpjsBase),
  String(kes),
  String(tk),
  employerActive,
  String(bpu),
]);

const PERIOD_INCOME_COLUMNS = [
  'id',
  'employee_uid',
  'period_key',
  'kind',
  'amount',
  'note',
  'created_by',
];

/**
 * THR Maret 2026 untuk karyawan yang sudah bergabung & belum keluar saat THR
 * dibagikan, ditambah bonus/insentif contoh di periode lain.
 */
const periodIncomeRows = DEMO_ACCOUNTS.filter(
  (account) => !account.resignDate || account.resignDate >= '2026-03-01'
).map((account) => [
  q(`demo-income-thr-${account.nik}`),
  q(demoUid(account.email)),
  q('2026-03'),
  q('THR'),
  String(account.baseSalary),
  q('Tunjangan Hari Raya Idul Fitri 1447 H.'),
  q(adminName),
]);

for (const extra of [
  ['demo-income-bonus-hrd', 'admin', '2026-06', 'BONUS', 2000000, 'Bonus kinerja semester I 2026.'],
  ['demo-income-insentif-spv', 'spv.sec1', '2026-09', 'INSENTIF', 750000, 'Insentif pengelolaan shift Security.'],
  ['demo-income-insentif-usr', 'usr.201', '2026-09', 'INSENTIF', 500000, 'Insentif kedisiplinan kehadiran.'],
]) {
  const [id, local, periodKey, kind, amount, note] = extra;
  const account = DEMO_ACCOUNTS.find((item) => item.local === local);
  if (!account) throw new Error(`Akun demo tidak dikenal: ${local}`);
  periodIncomeRows.push([
    q(id),
    q(demoUid(account.email)),
    q(periodKey),
    q(kind),
    String(amount),
    q(note),
    q(adminName),
  ]);
}

// ---------------------------------------------------------------------------
// Jadwal & riwayat presensi (dihitung di SQL agar selalu relatif hari ini)
// ---------------------------------------------------------------------------

const scheduleSql = [
  '-- Jadwal dari tanggal masuk (2026-01-01) s/d H+7 (Minggu libur) untuk semua akun',
  '-- yang wajib presensi, dibatasi tanggal resign bagi karyawan yang sudah keluar.',
  'INSERT INTO public.schedules (id, employee_uid, schedule_date, shift_code, location, supervisor_uid)',
  'SELECT',
  "  'demo-sch-' || e.nik || '-' || to_char(d, 'YYYY-MM-DD'),",
  '  e.uid,',
  '  d::date,',
  '  e.shift_code,',
  "  'Kantor Pusat PT Sinar Bunga Emas',",
  '  e.supervisor_uid',
  'FROM public.employees e',
  'LEFT JOIN public.user_payroll_configs pc ON pc.employee_uid = e.uid',
  'CROSS JOIN LATERAL generate_series(',
  '  e.join_date,',
  '  LEAST(CURRENT_DATE + 7, COALESCE(pc.resign_date - 1, CURRENT_DATE + 7)),',
  "  interval '1 day') AS d",
  "WHERE e.email LIKE '%" + `@${DEMO_EMAIL_DOMAIN}` + "'",
  '  AND e.attendance_exempt = FALSE',
  '  AND EXTRACT(ISODOW FROM d) <> 7',
  'ON CONFLICT DO NOTHING;',
].join('\n');

const attendanceSql = [
  '-- Riwayat presensi dari tanggal masuk (2026-01-01) s/d kemarin, dibatasi',
  '-- tanggal resign; hari ini sengaja kosong agar bisa dicoba absen.',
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
  '  LEFT JOIN public.user_payroll_configs pc ON pc.employee_uid = e.uid',
  'CROSS JOIN LATERAL generate_series(',
  '    e.join_date,',
  '    LEAST(CURRENT_DATE - 1, COALESCE(pc.resign_date - 1, CURRENT_DATE - 1)),',
  "    interval '1 day') AS d",
  "  WHERE e.email LIKE '%" + `@${DEMO_EMAIL_DOMAIN}` + "'",
  '    AND e.attendance_exempt = FALSE',
  '    AND EXTRACT(ISODOW FROM d) <> 7',
  '  ),',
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
  `  CASE WHEN attendance_date <= CURRENT_DATE - 3 THEN ${q(adminName)} ELSE '' END,`,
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
  ['usr.202', 'Cuti Tahunan', 3, 5, 3, 'Acara keluarga di luar kota.', 'Menunggu', 'Menunggu', ''],
  ['usr.206', 'Izin Sakit', -2, -1, 2, 'Demam, ada surat keterangan dokter.', 'Menunggu', 'Disetujui', 'Menunggu'],
  ['usr.214', 'Izin Pribadi', 7, 7, 1, 'Mengurus dokumen kependudukan.', 'Menunggu', 'Menunggu', ''],
  ['usr.221', 'Cuti Tahunan', 10, 12, 3, 'Liburan keluarga.', 'Disetujui', 'Disetujui', 'Disetujui'],
  ['usr.228', 'Izin Khusus', 2, 2, 1, 'Menghadiri wisuda adik.', 'Menunggu', 'Menunggu', ''],
  ['usr.232', 'Izin Sakit', -5, -4, 2, 'Rawat jalan, ada surat dokter.', 'Disetujui', 'Disetujui', 'Disetujui'],
  ['usr.237', 'Cuti Tahunan', 14, 16, 3, 'Keperluan keluarga di Surabaya.', 'Menunggu', 'Menunggu', ''],
  ['usr.210', 'Izin Pribadi', 1, 1, 1, 'Urusan pribadi mendesak.', 'Ditolak', 'Ditolak', ''],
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
    hrdStatus === '' || hrdStatus === 'Menunggu' ? q('') : q(adminName),
    reviewedStamp(hrdStatus),
  ];
});

/** [akun, tanggal, jam mulai, jam selesai, jam, estimasi upah, alasan, status, status supervisor, status HRD] */
const OVERTIME_SEED = [
  ['usr.204', -2, '14:00', '16:00', 2, 100000, 'Mengawal pengiriman barang masuk.', 'Menunggu', 'Disetujui', 'Menunggu'],
  ['usr.209', -1, '19:00', '22:00', 3, 165000, 'Penggantian rekan yang izin.', 'Menunggu', 'Menunggu', ''],
  ['usr.224', -4, '17:00', '19:00', 2, 120000, 'Penyelesaian laporan bulanan.', 'Disetujui', 'Disetujui', 'Disetujui'],
  ['usr.229', 1, '17:00', '19:00', 2, 120000, 'Persiapan audit stok gudang.', 'Menunggu', 'Menunggu', ''],
  ['usr.236', -6, '17:00', '20:00', 3, 165000, 'Rekonsiliasi tagihan vendor.', 'Ditolak', 'Ditolak', ''],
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
    hrdStatus === '' || hrdStatus === 'Menunggu' ? q('') : q(adminName),
    reviewedStamp(hrdStatus),
  ];
});

/**
 * Lembur disetujui pada tanggal 23 setiap bulan sejak bulan masuk (Januari 2026)
 * s/d bulan sebelum bulan berjalan (digeser ke tanggal 22 bila jatuh pada
 * Minggu), dibatasi tanggal resign, sehingga slip gaji setiap periode memiliki
 * baris lembur. Alasan & nominal sengaja seragam agar angka slip mudah diperiksa.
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
  `  COALESCE(s.name, ${q(adminName)}),`,
  "  (h.tanggal + 1)::timestamptz + interval '9 hours',",
  "  'Disetujui',",
  `  ${q(adminName)},`,
  "  (h.tanggal + 1)::timestamptz + interval '10 hours'",
  'FROM public.employees e',
  'LEFT JOIN public.user_payroll_configs pc ON pc.employee_uid = e.uid',
  'LEFT JOIN public.employees s ON s.uid = e.supervisor_uid',
  'CROSS JOIN LATERAL (',
  '  SELECT CASE',
  "    WHEN EXTRACT(ISODOW FROM (mo + interval '22 days')::date) = 7",
  "      THEN (mo + interval '21 days')::date",
  "    ELSE (mo + interval '22 days')::date",
  '  END AS tanggal',
  '  FROM generate_series(',
  "    date_trunc('month', e.join_date),",
  "    date_trunc('month', CURRENT_DATE) - interval '1 month',",
  "    interval '1 month') AS mo",
  ') AS h',
  "WHERE e.email LIKE '%" + `@${DEMO_EMAIL_DOMAIN}` + "'",
  '  AND e.attendance_exempt = FALSE',
  "  AND h.tanggal < COALESCE(pc.resign_date, DATE '9999-12-31')",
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
  ['usr.201', 'Patroli malam gedung A', 'Sedang Dikerjakan', 'Patroli tiap 2 jam, unggah foto pos jaga.'],
  ['usr.213', 'Pembersihan lobby dan area parkir', 'Belum Dikerjakan', 'Selesai sebelum pukul 09.00.'],
  ['usr.223', 'Pengecekan stok ATK gudang', 'Menunggu Review', 'Laporkan sisa stok dalam bentuk foto dan pesan.'],
  ['usr.235', 'Rekap tagihan vendor bulan ini', 'Belum Dikerjakan', 'Kirim rekap dalam bentuk dokumen.'],
  ['usr.202', 'Laporan pemantauan CCTV minggu ini', 'Selesai', 'Catat kejadian penting pada log.'],
  ['usr.227', 'Perawatan rutin AC ruang server', 'Belum Dikerjakan', 'Koordinasikan dengan teknisi vendor.'],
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
  `DELETE FROM public.employee_period_incomes WHERE id LIKE 'demo-income-%' OR employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.user_payroll_configs WHERE employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.payslip_components WHERE id LIKE 'demo-comp-%' OR employee_uid IN ${demoUidSelect};`,
  `DELETE FROM public.salary_acuan_templates WHERE id LIKE 'demo-tpl-%';`,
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
  '-- Isi: akun auth, karyawan, profil, jadwal, riwayat presensi (Januari 2026 s/d',
  '-- hari ini, hampir setahun), dokumen KTP/KK, dokumen kontrak kerja, komponen',
  '-- gaji + template acuan, THR/bonus, pengajuan cuti/lembur, dan tugas bawahan.',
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
  '  (SELECT count(*) FROM public.todo_tasks t JOIN public.employees e ON e.uid = t.assigned_to_uid WHERE e.email LIKE ' + demoEmailLike + ') AS tugas,',
  '  (SELECT count(*) FROM public.employee_contracts c JOIN public.employees e ON e.uid = c.employee_uid WHERE e.email LIKE ' + demoEmailLike + ') AS kontrak,',
  '  (SELECT count(*) FROM public.employee_documents d JOIN public.employees e ON e.uid = d.employee_uid WHERE e.email LIKE ' + demoEmailLike + ') AS dokumen,',
  '  (SELECT count(*) FROM public.payslip_components) AS komponen_gaji,',
  '  (SELECT count(*) FROM public.salary_acuan_templates) AS template_acuan,',
  '  (SELECT count(*) FROM public.employee_period_incomes i JOIN public.employees e ON e.uid = i.employee_uid WHERE e.email LIKE ' + demoEmailLike + ') AS penghasilan_periodik;',
  '',
  '-- Cakupan riwayat presensi per periode gaji (seluruh periode sejak Januari 2026).',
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
  '-- 3b. Status payroll & exit clearance karyawan keluar kerja (Februari-November 2026)',
  insertMany(
    'public.user_payroll_configs',
    [
      'employee_uid',
      'work_days_target',
      'payout_status',
      'resign_date',
      'work_branch',
      'include_in_invoice',
      'employer_bpjs_active',
      'bpjs_base_mode',
    ],
    resignedPayrollConfigRows,
  ),
  insertMany(
    'public.exit_clearance_requests',
    ['id', 'employee_uid', 'supervisor_uid', 'last_working_date', 'reason', 'status', 'reviewed_by'],
    exitClearanceRows,
  ),
  insertMany(
    'public.exit_clearance_items',
    ['id', 'exit_request_id', 'department', 'task', 'cleared'],
    exitClearanceItemRows,
  ),
  '-- 3c. Dokumen KTP & KK (gambar demo Data URL, sebagian belum divalidasi)',
  insertMany('public.employee_documents', DOCUMENT_COLUMNS, documentRows),
  '-- 3d. Dokumen perjanjian kerja (template bawaan aplikasi)',
  insertMany('public.employee_contracts', CONTRACT_COLUMNS, contractRows),
  '-- 3e. Komponen gaji (global/divisi/karyawan) & template acuan gaji',
  insertMany('public.payslip_components', COMPONENT_COLUMNS, componentRows),
  insertMany('public.salary_acuan_templates', TEMPLATE_COLUMNS, templateRows),
  '-- 3f. Penghasilan periodik (THR Maret 2026, bonus & insentif contoh)',
  insertMany('public.employee_period_incomes', PERIOD_INCOME_COLUMNS, periodIncomeRows),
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
  '-- 7b. Lembur historis sejak Januari 2026 (agar slip gaji tiap periode berisi lembur)',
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




