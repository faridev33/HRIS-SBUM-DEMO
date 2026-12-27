#!/usr/bin/env node
/**
 * SEEDER SKENARIO 2 TAHUN — aplikasi DEMO PT Sinar Bunga Mas
 * ============================================================
 * Membangun ulang seluruh data operasional proyek DEMO
 * (Supabase `wakrttffavjmdzbewhxg`) menjadi skenario nyata
 * 1 Januari 2025  ->  15 Desember 2026 (± 2 tahun):
 *
 *   • 50 karyawan lama sudah bekerja sebelum periode data (masuk 2023–2024).
 *   • 20 karyawan baru masuk bertahap sepanjang 2026 (Jan, Feb, Mar, Mei, Jul, Sep, Nov, Des).
 *   • 10 karyawan lama resign di titik berbeda (2025-03 s/d 2026-10).
 *   • 4 karyawan baru resign 3–6 bulan setelah masuk.
 *   • 2 karyawan baru batal join (tidak pernah bekerja).
 *   • Sisanya tetap aktif per hari ini (54 orang) — total 70 baris karyawan.
 *   • Presensi + jadwal harian Senin–Sabtu (Security memakai rotasi PAGI/SIANG/MALAM),
 *     libur nasional, cuti disetujui, alpa ±5%, terlambat ±12%, validasi HRD.
 *   • Pengajuan cuti/izin, lembur (SPL), THR 2025 & 2026, kontrak kerja,
 *     dokumen KTP/KK, exit clearance untuk yang keluar, konfigurasi payroll per orang.
 *
 * Data master TIDAK dihapus (divisi, shift, lokasi absen, template kontrak,
 * setelan payroll/invoice, komponen gaji, acuan gaji) supaya aplikasi tetap jalan.
 *
 * Pemakaian (dari folder Demo/):
 *   node scripts/seed-demo-2years.mjs build      # susun dataset -> tmp/seed/dataset.json
 *   node scripts/seed-demo-2years.mjs akun       # buat 20 akun login baru via Edge Function
 *   node scripts/seed-demo-2years.mjs wipe       # kosongkan data kepegawaian + transaksi
 *   node scripts/seed-demo-2years.mjs insert     # masukkan dataset
 *   node scripts/seed-demo-2years.mjs verify     # hitung ulang & cetak ringkasan
 *   node scripts/seed-demo-2years.mjs all        # build -> akun -> wipe -> insert -> verify
 *
 * Kredensial hanya dibaca dari .env proyek (publishable key) + akun admin demo.
 * Tidak ada kunci rahasia yang ditulis/dicetak.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, 'tmp', 'seed');
const SNAPSHOT_FILE = path.join(TMP, 'snapshot.json');
const DATASET_FILE = path.join(TMP, 'dataset.json');
const AKUN_FILE = path.join(TMP, 'akun-baru.json');

// ---------------------------------------------------------------------------
// Konfigurasi skenario
// ---------------------------------------------------------------------------
const DATA_START = '2025-01-01';
const TODAY = process.env.SEED_TODAY || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
/** Selisih WIB (UTC+7) dalam milidetik — dipakai mengubah tanggal lokal jadi menit epoch. */
const WIB_OFFSET_MS = 7 * 3600e3;
/** "Sekarang" dalam menit epoch: data tanggal berjalan tidak boleh memuat jam yang belum terjadi. */
const NOW_ABS = Math.round(Date.now() / 60000);
const SEED = 20251215;
const EXCLUDE = new Set([
  '2025-01-01', '2025-03-31', '2025-04-01', '2025-05-29', '2025-08-17', '2025-12-25',
  '2026-01-01', '2026-03-20', '2026-03-21', '2026-05-14', '2026-08-17', '2026-12-25',
]);
const THR_PERIODS = ['2025-03', '2026-03'];
const LOCATION_NAME = 'Kantor Pusat PT Sinar Bunga Emas';

// ---------------------------------------------------------------------------
// Util
// ---------------------------------------------------------------------------
const DAY = 86400000;
const d2n = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const n2d = (n) => new Date(n).toISOString().slice(0, 10);
const addDays = (s, k) => n2d(d2n(s) + k * DAY);
const dow = (s) => new Date(d2n(s)).getUTCDay();
const maxD = (a, b) => (d2n(a) >= d2n(b) ? a : b);
const minD = (a, b) => (d2n(a) <= d2n(b) ? a : b);
const pad = (n, w = 2) => String(n).padStart(w, '0');
const money = (n) => Math.max(0, Math.round(n));
const rp = (n) => Math.round(n / 1000) * 1000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(SEED);
const ri = (min, max) => min + Math.floor(rnd() * (max - min + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

function readEnv() {
  const env = {};
  for (const name of ['.env', '.env.local']) {
    let txt = '';
    try {
      txt = readFileSync(path.join(ROOT, name), 'utf8');
    } catch {
      continue;
    }
    for (const line of txt.split(/\r?\n/)) {
      const m = /^([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/.exec(line.trim());
      if (m) env[m[1]] = m[2];
    }
  }
  return env;
}
const ENV = readEnv();
const URL_BASE = ENV.NEXT_PUBLIC_SUPABASE_URL ?? ENV.VITE_SUPABASE_URL;
const ANON = ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ENV.VITE_SUPABASE_ANON_KEY;
const ADMIN_EMAIL = 'admin@demo.sbe.local';
const ADMIN_PASS = 'DemoSbe2026!';

async function adminToken() {
  const res = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASS }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`login admin gagal (${res.status}) ${JSON.stringify(body).slice(0, 200)}`);
  return body.access_token;
}

function restApi(token) {
  const headers = { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  return {
    async count(table) {
      const res = await fetch(`${URL_BASE}/rest/v1/${table}?select=*&limit=1`, {
        headers: { ...headers, Prefer: 'count=exact', Range: '0-0' },
      });
      const cr = res.headers.get('content-range');
      return { status: res.status, total: cr ? Number(cr.split('/')[1]) : NaN };
    },
    async del(table, filter) {
      const res = await fetch(`${URL_BASE}/rest/v1/${table}?${filter}`, {
        method: 'DELETE',
        headers: { ...headers, Prefer: 'return=minimal' },
      });
      if (!res.ok) throw new Error(`DELETE ${table} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
      return true;
    },
    async insert(table, rows, onConflict) {
      const url = onConflict ? `${URL_BASE}/rest/v1/${table}?on_conflict=${onConflict}` : `${URL_BASE}/rest/v1/${table}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          ...headers,
          Prefer: onConflict ? 'resolution=merge-duplicates,return=minimal' : 'return=minimal',
        },
        body: JSON.stringify(rows),
      });
      if (!res.ok) throw new Error(`INSERT ${table} (${rows.length}) -> ${res.status} ${(await res.text()).slice(0, 500)}`);
      return true;
    },
    async get(q) {
      const res = await fetch(`${URL_BASE}/rest/v1/${q}`, { headers });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
  };
}

// ---------------------------------------------------------------------------
// Katalog karyawan baru (20 akun login baru)
// ---------------------------------------------------------------------------
const NEW_HIRES = [
  ['Rizky Ramadhani', 'Operasional', 'Staff Operasional', '2025-08-04', 'Laki-laki', 'Belum Menikah', 0, 'SMA/SMK'],
  ['Salsabila Putri', 'Keuangan', 'Staf Keuangan', '2025-09-01', 'Perempuan', 'Belum Menikah', 0, 'S1'],
  ['Andi Firmansyah', 'Security', 'Anggota Security', '2025-10-06', 'Laki-laki', 'Menikah', 1, 'SMA/SMK'],
  ['Yuni Astuti', 'Cleaning Service', 'Petugas Kebersihan', '2025-12-01', 'Perempuan', 'Menikah', 2, 'SMP'],
  ['Reza Pratama', 'Operasional', 'Staff Operasional', '2026-03-02', 'Laki-laki', 'Belum Menikah', 0, 'SMA/SMK'],
  ['Dewa Anggara', 'Security', 'Koordinator Security', '2026-03-02', 'Laki-laki', 'Menikah', 2, 'S1'],
  ['Nabila Zahra', 'HRD', 'Staf HRD', '2026-03-02', 'Perempuan', 'Belum Menikah', 0, 'S1'],
  ['Gilang Ramadhan', 'Operasional', 'Staff Operasional', '2026-05-04', 'Laki-laki', 'Belum Menikah', 0, 'SMA/SMK'],
  ['Intan Permata', 'Keuangan', 'Staf Keuangan', '2026-05-04', 'Perempuan', 'Menikah', 1, 'S1'],
  ['Hendra Wijaya', 'Security', 'Anggota Security', '2026-05-04', 'Laki-laki', 'Menikah', 3, 'SMA/SMK'],
  ['Maya Sari', 'Cleaning Service', 'Petugas Kebersihan', '2026-07-01', 'Perempuan', 'Cerai Hidup', 1, 'SMA/SMK'],
  ['Fajar Nugroho', 'Operasional', 'Staff Operasional', '2026-07-01', 'Laki-laki', 'Belum Menikah', 0, 'D3'],
  ['Rina Marlina', 'Keuangan', 'Staf Keuangan', '2026-07-01', 'Perempuan', 'Menikah', 2, 'S1'],
  ['Doni Setiawan', 'Security', 'Anggota Security', '2026-07-01', 'Laki-laki', 'Belum Menikah', 0, 'SMA/SMK'],
  ['Ayu Lestari', 'Operasional', 'Staff Operasional', '2026-09-01', 'Perempuan', 'Belum Menikah', 0, 'S1'],
  ['Bayu Saputra', 'Security', 'Anggota Security', '2026-09-01', 'Laki-laki', 'Menikah', 1, 'SMA/SMK'],
  ['Citra Dewi', 'Keuangan', 'Staf Keuangan', '2026-09-01', 'Perempuan', 'Belum Menikah', 0, 'D3'],
  ['Eko Prasetyo', 'Operasional', 'Staff Operasional', '2026-11-02', 'Laki-laki', 'Menikah', 1, 'SMA/SMK'],
  ['Lestari Ningsih', 'Cleaning Service', 'Petugas Kebersihan', '2026-11-02', 'Perempuan', 'Menikah', 2, 'SMP'],
  ['Rangga Aditya', 'Operasional', 'Staff Operasional', '2026-12-01', 'Laki-laki', 'Belum Menikah', 0, 'SMA/SMK'],
];
/** indeks NEW_HIRES yang berhenti setelah beberapa bulan bekerja */
const NEW_RESIGN = { 3: '2026-06-15', 4: '2026-07-31', 10: '2026-09-30', 13: '2026-11-30' };
/** indeks NEW_HIRES yang batal join (tidak pernah bekerja) */
const NEW_BATAL = new Set([18, 19]);

/** tanggal resign karyawan lama (10 orang), dipilih dari role employee */
const OLD_RESIGN_DATES = [
  '2025-03-31', '2025-05-16', '2025-07-31', '2025-09-30', '2025-11-14',
  '2026-01-31', '2026-03-20', '2026-06-30', '2026-08-14', '2026-10-31',
];

const REASON_RESIGN = [
  'Pindah domisili mengikuti keluarga ke luar kota.',
  'Mendapat pekerjaan dengan kompensasi lebih baik.',
  'Alasan keluarga, harus merawat orang tua.',
  'Melanjutkan studi ke jenjang lebih tinggi.',
  'Kontrak kerja berakhir dan tidak diperpanjang atas permintaan sendiri.',
  'Kondisi kesehatan tidak memungkinkan bekerja shift malam.',
];

const DIVISION_ALIAS = {
  HRD: 'div-hrd',
  Security: 'div-sec',
  'Cleaning Service': 'div-cs',
  Operasional: 'div-ops',
  Keuangan: 'div-fin',
};

/** jam kerja per kode shift [mulai, selesai] dalam menit */
const SHIFT_WINDOW = {
  REGULER: [8 * 60, 17 * 60],
  PAGI: [6 * 60, 14 * 60],
  SIANG: [14 * 60, 22 * 60],
  MALAM: [22 * 60, 30 * 60], // lewat tengah malam
  SECURITY24: [7 * 60, 31 * 60],
};
const TOLERANCE = 15;

// ---------------------------------------------------------------------------
// Pembentuk profil & dokumen
// ---------------------------------------------------------------------------
const PLACES = ['Jakarta', 'Bogor', 'Depok', 'Tangerang', 'Bekasi', 'Bandung', 'Sukabumi', 'Karawang'];
const STREETS = ['Jl. Sudirman', 'Jl. Ahmad Yani', 'Jl. Veteran Raya', 'Jl. Merdeka', 'Jl. Diponegoro', 'Jl. Pahlawan', 'Jl. Melati', 'Jl. Kenanga'];
const BANKS = ['BCA', 'BRI', 'Mandiri', 'BNI', 'CIMB Niaga'];
const MOTHERS = ['Siti Aminah', 'Sri Wahyuni', 'Endang Lestari', 'Rina Wati', 'Tuti Herawati', 'Nurhayati', 'Sumarni', 'Yuliana'];
const PROJECT = {
  'div-hrd': 'Kantor Pusat PT Sinar Bunga Mas',
  'div-sec': 'Pengamanan Gedung & Area Kantor Pusat',
  'div-cs': 'Kebersihan Gedung & Area Kantor Pusat',
  'div-ops': 'Operasional & Logistik Kantor Pusat',
  'div-fin': 'Administrasi Keuangan & Payroll Klien',
};

function ptkpOf(marital, children, others) {
  const n = Math.min(3, (children || 0) + (others || 0));
  return `${marital === 'Menikah' ? 'K' : 'TK'}/${n}`;
}

function ktpNumber(birthDate, gender) {
  const [y, m, d] = birthDate.split('-');
  let dd = Number(d);
  if (gender === 'Perempuan') dd += 40;
  const area = pick(['317101', '317102', '317103', '317104', '327301', '360301']);
  return `${area}${pad(dd)}${m}${y.slice(2)}${pad(ri(1, 9999), 4)}`;
}

function buildProfile(emp) {
  const birthYear = 1980 + ri(0, 22);
  const birthDate = `${birthYear}-${pad(ri(1, 12))}-${pad(ri(1, 28))}`;
  const addr = `${pick(STREETS)} No. ${ri(1, 120)}, ${pick(PLACES)}`;
  const bank = pick(BANKS);
  const nameUpper = emp.name.toUpperCase();
  return {
    uid: emp.uid,
    ktp_number: ktpNumber(birthDate, emp.gender),
    kk_number: `3171${pad(ri(1, 12))}${pad(ri(1, 28))}${String(birthYear)}${pad(ri(1, 9999), 4)}`.slice(0, 16),
    full_name_ktp: nameUpper,
    birth_place: pick(PLACES),
    birth_date: birthDate,
    ktp_address: addr,
    gender: emp.gender,
    mother_name: pick(MOTHERS),
    work_region: pick(['DKI Jakarta', 'Jawa Barat', 'Banten']),
    project_name: PROJECT[emp.division_id],
    marital_status: emp.marital,
    children_count: emp.children,
    dependents_others: 0,
    family_verified_at: `${emp.join_date}T03:00:00+00:00`,
    bank_name: bank,
    bank_account_number: String(ri(1000000000, 8999999999)),
    bank_account_name: nameUpper,
    emergency_contact_name: `${emp.name.split(' ')[0]} (Keluarga)`,
    emergency_contact_phone: `08${ri(11, 89)}${pad(ri(1000000, 9999999), 8)}`.slice(0, 13),
    last_education: emp.education,
    ptkp_status: ptkpOf(emp.marital, emp.children, 0),
    ptkp_scheme: 'otomatis',
    tax_employment_status: 'tetap',
    npwp_number: '',
  };
}

function svgCard(kind, emp, nik) {
  const isKtp = kind === 'ktp';
  const label = isKtp ? 'KARTU TANDA PENDUDUK (KTP)' : 'KARTU KELUARGA (KK)';
  const number = isKtp ? emp.ktp_number : emp.kk_number;
  const rows = [
    ['NAMA', emp.name.toUpperCase()],
    [isKtp ? 'NIK' : 'NO. KK', number],
    ['LAHIR', `${emp.birth_place}, ${emp.birth_date}`],
    ['ALAMAT', emp.ktp_address],
  ];
  const body = rows
    .map(([k, v], i) => {
      const y = 150 + i * 52;
      return `<text x="42" y="${y}" font-family="Arial" font-size="12" fill="#64748b">${k}</text>` +
        `<text x="42" y="${y + 22}" font-family="Arial" font-size="17" fill="#0f172a">${String(v).replace(/[<>&]/g, '')}</text>`;
    })
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">` +
    `<rect width="640" height="400" rx="18" fill="#0f172a"/>` +
    `<rect x="18" y="18" width="604" height="364" rx="12" fill="#f8fafc"/>` +
    `<rect x="18" y="18" width="604" height="70" rx="12" fill="#1d4ed8"/>` +
    `<rect x="18" y="60" width="604" height="28" fill="#1d4ed8"/>` +
    `<text x="42" y="62" font-family="Arial" font-size="19" fill="#ffffff">${label}</text>` +
    `<text x="470" y="62" font-family="Arial" font-size="11" fill="#dbeafe">DEMO - PT SINAR BUNGA MAS</text>` +
    body +
    `<text x="470" y="360" font-family="Arial" font-size="11" fill="#94a3b8">${nik}</text>` +
    `</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function shiftForDay(emp, date) {
  if (emp.division_id === 'div-sec') {
    const week = Math.floor(d2n(date) / (7 * DAY));
    return ['PAGI', 'SIANG', 'MALAM'][week % 3];
  }
  return emp.shift_code === 'SECURITY24' ? 'REGULER' : emp.shift_code;
}

function minutesToTime(mins) {
  const m = ((mins % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}:00`;
}

// ---------------------------------------------------------------------------
// BUILD — susun seluruh dataset di memori (tidak menyentuh database)
// ---------------------------------------------------------------------------
function build() {
  const snapshot = JSON.parse(readFileSync(SNAPSHOT_FILE, 'utf8'));
  const masterDiv = snapshot.masters.divisions;
  const acuan = Object.fromEntries(snapshot.masters.salary_acuan_templates.map((t) => [t.id, t]));
  const oldProfiles = Object.fromEntries(snapshot.data.employee_profiles.map((p) => [p.uid, p]));
  const contractTpl = snapshot.data.employee_contracts[0] || {};

  const oldEmps = [...snapshot.data.employees].sort((a, b) => a.email.localeCompare(b.email));
  const oldByRole = (role) => oldEmps.filter((e) => e.role === role);

  // --- karyawan lama: tanggal masuk tersebar 2023-02 .. 2024-07, resign 10 orang
  const resignSet = new Map();
  const employeeRoleOld = oldByRole('employee');
  [1, 4, 7, 10, 13, 16, 19, 22, 25, 28].forEach((idx, i) => {
    const emp = employeeRoleOld[idx];
    if (emp) resignSet.set(emp.uid, OLD_RESIGN_DATES[i]);
  });

  const employees = [];
  const profiles = [];
  oldEmps.forEach((e, i) => {
    const joinDate = addDays('2023-02-06', i * 11);
    const resign = resignSet.get(e.uid) ?? null;
    const contractType = e.contract_type || 'PKWT';
    // PKWT diperpanjang berkala: masa kontrak selalu di depan tanggal hari ini.
    let contractEnd = contractType === 'PKWTT' ? addDays(joinDate, 1825) : addDays(joinDate, 365);
    while (contractType !== 'PKWTT' && d2n(contractEnd) < d2n(addDays(TODAY, 45))) {
      contractEnd = addDays(contractEnd, 365);
    }
    const emp = {
      uid: e.uid,
      nik: e.role === 'hrd' ? `HRD${joinDate.slice(0, 7).replace('-', '')}${pad(i + 1, 5)}`
        : e.role === 'supervisor' ? `SPV${joinDate.slice(0, 7).replace('-', '')}${pad(i + 1, 5)}`
          : `KRY${joinDate.slice(0, 7).replace('-', '')}${pad(i + 1, 5)}`,
      name: e.name,
      email: e.email,
      phone: e.phone,
      address: e.address,
      position: e.position,
      division_id: e.division_id,
      role: e.role,
      supervisor_uid: e.supervisor_uid,
      shift_code: e.shift_code,
      join_date: joinDate,
      contract_type: contractType,
      contract_end: contractEnd,
      base_salary: Number(e.base_salary),
      position_allowance: Number(e.position_allowance || 0),
      meal_transport_allowance: Number(e.meal_transport_allowance || 0),
      leave_quota: e.leave_quota ?? 12,
      attendance_exempt: e.role === 'hrd',
      is_active: !resign,
      resign_date: resign,
      gender: oldProfiles[e.uid]?.gender || 'Laki-laki',
      marital: oldProfiles[e.uid]?.marital_status || 'Belum Menikah',
      children: oldProfiles[e.uid]?.children_count ?? 0,
      education: oldProfiles[e.uid]?.last_education || 'SMA/SMK',
    };
    employees.push(emp);
    if (oldProfiles[e.uid]) {
      profiles.push({ ...oldProfiles[e.uid], uid: e.uid, npwp_number: '', tax_employment_status: 'tetap', ptkp_scheme: 'otomatis' });
    } else {
      profiles.push(buildProfile(emp));
    }
  });

  // --- 20 karyawan baru (akun dibuat lebih dulu oleh perintah `akun`)
  const akun = existsSync(AKUN_FILE) ? JSON.parse(readFileSync(AKUN_FILE, 'utf8')) : [];
  const akunByEmail = Object.fromEntries(akun.map((a) => [a.email, a]));
  NEW_HIRES.forEach(([name, division, position, joinDate, gender, marital, children, education], idx) => {
    const divId = DIVISION_ALIAS[division];
    const local = division === 'HRD' ? 'hrd.payroll'
      : division === 'Security' && position.startsWith('Koordinator') ? 'spv.sec3'
        : `usr.${241 + idx}`;
    const email = `${local}@demo.sbe.local`;
    const acc = akunByEmail[email];
    if (!acc) throw new Error(`akun ${email} belum dibuat — jalankan perintah "akun" lebih dulu`);
    const tplKey = {
      'div-hrd': 'demo-tpl-hrd-staf', 'div-sec': position.startsWith('Koordinator') ? 'demo-tpl-sec-koordinator' : 'demo-tpl-sec-anggota',
      'div-cs': 'demo-tpl-cs-petugas', 'div-ops': 'demo-tpl-ops-staf', 'div-fin': 'demo-tpl-keu-staf',
    }[divId];
    const tpl = acuan[tplKey];
    const role = local === 'spv.sec3' ? 'supervisor' : local === 'hrd.payroll' ? 'hrd' : 'employee';
    const resign = NEW_RESIGN[idx] ?? null;
    const batal = NEW_BATAL.has(idx);
    const emp = {
      uid: acc.uid,
      nik: `${role === 'hrd' ? 'HRD' : role === 'supervisor' ? 'SPV' : 'KRY'}${joinDate.slice(0, 7).replace('-', '')}${pad(500 + idx, 5)}`,
      name,
      email,
      phone: `08${ri(11, 89)}${pad(ri(1000000, 9999999), 8)}`.slice(0, 13),
      address: `${pick(STREETS)} No. ${ri(1, 120)}, ${pick(PLACES)}`,
      position,
      division_id: divId,
      role,
      supervisor_uid: role === 'employee'
        ? (employees.find((e) => e.division_id === divId && e.role === 'supervisor' && e.is_active)?.uid ?? null)
        : null,
      shift_code: divId === 'div-sec' ? 'SECURITY24' : divId === 'div-cs' ? 'PAGI' : 'REGULER',
      join_date: joinDate,
      contract_type: role === 'supervisor' ? 'PKWTT' : 'PKWT',
      contract_end: addDays(joinDate, role === 'supervisor' ? 1825 : 730),
      base_salary: Number(tpl?.base_salary ?? 4_500_000),
      position_allowance: Number(tpl?.position_allowance ?? 300_000),
      meal_transport_allowance: Number(tpl?.meal_allowance ?? 650_000),
      leave_quota: 12,
      attendance_exempt: role === 'hrd',
      is_active: !resign && !batal,
      resign_date: batal ? joinDate : resign,
      gender,
      marital,
      children,
      education,
      payout_status: batal ? 'batal_join' : resign ? (resign >= '2026-10-01' ? 'resign_hold' : 'resign_paid') : 'active',
    };
    employees.push(emp);
    profiles.push(buildProfile(emp));
  });

  for (const e of employees) {
    if (e.payout_status) continue;
    e.payout_status = e.resign_date ? (e.resign_date >= '2026-10-01' ? 'resign_hold' : 'resign_paid') : 'active';
  }

  // Kontrak karyawan yang sudah keluar berakhir pada hari kerja terakhirnya.
  for (const e of employees) {
    if (e.resign_date && e.payout_status !== 'batal_join') e.contract_end = e.resign_date;
  }
  // Tiga kontrak aktif sengaja mendekati habis supaya notifikasi perpanjangan muncul wajar.
  const nearExpiry = employees.filter((e) => e.is_active && e.contract_type === 'PKWT').slice(0, 3);
  nearExpiry.forEach((e, i) => { e.contract_end = addDays(TODAY, 4 + i * 4); });

  // --- supervisor per divisi (untuk schedules/attendance/pengajuan)
  const supervisorOf = {};
  for (const div of masterDiv) {
    supervisorOf[div.id] = employees.find((e) => e.division_id === div.id && e.role === 'supervisor' && e.is_active)?.uid ?? null;
  }
  const adminUid = employees.find((e) => e.role === 'hrd' && e.is_active)?.uid ?? employees[0].uid;
  const adminName = employees.find((e) => e.uid === adminUid)?.name ?? 'Bagus Prakoso';
  for (const e of employees) {
    if (e.role === 'employee' && !e.supervisor_uid) e.supervisor_uid = supervisorOf[e.division_id];
  }
  // Supervisor/HRD tidak menjadi bawahan dirinya sendiri: pengajuan & presensi mereka tanpa atasan.
  const supOf = (e) => (e.role === 'supervisor' ? null : (supervisorOf[e.division_id] ?? null));
  const supNameOf = (e) => {
    const uid = supOf(e);
    return employees.find((x) => x.uid === uid)?.name ?? '';
  };

  // --- pengajuan cuti/izin (juga menentukan hari tanpa presensi)
  const leaves = [];
  const leaveByEmp = {};
  const leaveTypes = [
    ['Cuti Tahunan', [2, 3], 'Keperluan keluarga di luar kota.'],
    ['Izin Sakit', [1, 2], 'Demam dan sakit tenggorokan, ada surat keterangan dokter.'],
    ['Izin Khusus', [1, 1], 'Mengurus dokumen kependudukan di kelurahan.'],
    ['Izin Pribadi', [1, 1], 'Keperluan pribadi yang tidak dapat ditunda.'],
  ];
  for (const e of employees) {
    if (e.attendance_exempt) continue;
    const end = e.resign_date ?? TODAY;
    const years = ['2025', '2026'];
    let seq = 0;
    for (const year of years) {
      for (const [type, [minDays, maxDays], reason] of leaveTypes) {
        if (rnd() < 0.25) continue;
        const monthPool = type === 'Cuti Tahunan' ? [6, 7, 8] : [1, 2, 3, 4, 5, 9, 10, 11];
        const month = pad(pick(monthPool));
        const start = `${year}-${month}-${pad(ri(1, 24))}`;
        const days = ri(minDays, maxDays);
        const endDate = addDays(start, days - 1);
        if (d2n(start) < d2n(maxD(e.join_date, DATA_START)) || d2n(start) > d2n(end)) continue;
        const recent = d2n(start) > d2n(addDays(TODAY, -45));
        const undecided = recent && rnd() < 0.55;
        const rejected = !undecided && rnd() < 0.08;
        const status = undecided ? 'Menunggu' : rejected ? 'Ditolak' : 'Disetujui';
        const sup = supOf(e);
        leaves.push({
          id: `lv-${e.nik}-${year}-${seq + 1}`,
          employee_uid: e.uid,
          supervisor_uid: sup,
          type,
          start_date: start,
          end_date: endDate,
          days,
          reason,
          attachment_url: '',
          backup_uid: null,
          backup_activated: false,
          status,
          supervisor_status: status === 'Menunggu' ? (rnd() < 0.5 ? 'Menunggu' : '') : status,
          supervisor_reviewed_by: status === 'Menunggu' ? '' : (supNameOf(e) || adminName),
          supervisor_reviewed_at: status === 'Menunggu' ? null : `${addDays(start, -2)}T03:00:00+00:00`,
          hrd_status: status === 'Menunggu' ? '' : status,
          hrd_reviewed_by: status === 'Menunggu' ? '' : adminName,
          hrd_reviewed_at: status === 'Menunggu' ? null : `${addDays(start, -1)}T03:00:00+00:00`,
          reviewed_by: status === 'Menunggu' ? '' : adminName,
          created_at: `${addDays(start, -4)}T02:00:00+00:00`,
          updated_at: `${addDays(start, -1)}T03:00:00+00:00`,
        });
        seq += 1;
        if (status === 'Disetujui') {
          for (let k = 0; k < days; k += 1) {
            const d = addDays(start, k);
            (leaveByEmp[e.uid] ??= new Set()).add(d);
          }
        }
      }
    }
  }

  // --- jadwal + presensi harian
  const schedules = [];
  const attendance = [];
  const loc = snapshot.masters.attendance_locations[0] || { lat: -6.2, lng: 106.8166667 };
  const stats = { kerja: 0, hadir: 0, terlambat: 0, alpa: 0, cuti: 0, ditolak: 0, belumMulai: 0 };

  for (const e of employees) {
    if (e.attendance_exempt) continue;
    if (e.payout_status === 'batal_join') continue;
    const start = maxD(e.join_date, DATA_START);
    const end = minD(e.resign_date ?? TODAY, TODAY);
    if (d2n(start) > d2n(end)) continue;
    let cursor = start;
    while (d2n(cursor) <= d2n(end)) {
      const date = cursor;
      cursor = addDays(cursor, 1);
      stats.kerja += 1;
      if (dow(date) === 0 || EXCLUDE.has(date)) continue; // Minggu & libur nasional
      const shift = shiftForDay(e, date);
      schedules.push({
        id: `sch-${e.nik}-${date}`,
        employee_uid: e.uid,
        schedule_date: date,
        shift_code: shift,
        location: LOCATION_NAME,
        notes: '',
        patrol_completed: e.division_id === 'div-sec' && d2n(date) < d2n(addDays(TODAY, -2)) && rnd() < 0.9,
        supervisor_uid: supOf(e),
        is_backup: false,
        replaced_uid: null,
      });
      if (leaveByEmp[e.uid]?.has(date)) { stats.cuti += 1; continue; }
      if (rnd() < 0.05) { stats.alpa += 1; continue; }

      const [sIn, sOut] = SHIFT_WINDOW[shift] ?? SHIFT_WINDOW.REGULER;
      const late = rnd() < 0.12;
      const inMins = sIn + (late ? ri(6, 45) : ri(-8, 4));
      const lateMinutes = Math.max(0, inMins - (sIn + TOLERANCE));
      const isToday = date === TODAY;
      // Jam pulang hampir selalu ada; yang kosong hanya kelalaian sesekali (lupa clock out).
      const lupaOut = rnd() < 0.015;
      const outMins = lupaOut ? null : sOut + ri(-6, 22);
      // Waktu absolut (menit epoch, 00.00 WIB = tengah malam lokal) supaya data tanggal
      // berjalan tidak memuat jam yang belum terjadi saat seeder dijalankan.
      const midnightAbs = (d2n(date) - WIB_OFFSET_MS) / 60000;
      const inAbs = midnightAbs + inMins;
      const outAbs = outMins === null ? null : midnightAbs + outMins;
      if (inAbs > NOW_ABS) { stats.belumMulai += 1; continue; } // shift belum mulai -> belum ada presensi
      // Masih di tengah shift (jam pulang belum lewat) atau memang lupa clock out.
      const missingOut = lupaOut || (outAbs !== null && outAbs > NOW_ABS);
      // Semantik kolom `status` disamakan dengan aplikasi (HrisContext):
      //   clock-in terlambat  -> 'Terlambat' (bertahan walau sudah clock-out)
      //   clock-in tepat      -> 'Tepat Waktu' bila belum clock-out, 'Selesai' bila sudah
      const status = lateMinutes > 0 ? 'Terlambat' : missingOut ? 'Tepat Waktu' : 'Selesai';
      const workMinutes = missingOut ? 0 : outMins - inMins;
      const recent = d2n(date) > d2n(addDays(TODAY, -21));
      const validation = isToday
        ? (rnd() < 0.75 ? 'Menunggu' : 'Valid')
        : recent
          ? (rnd() < 0.45 ? 'Menunggu' : rnd() < 0.97 ? 'Valid' : 'Ditolak')
          : (rnd() < 0.985 ? 'Valid' : 'Ditolak');
      if (validation === 'Ditolak') stats.ditolak += 1;
      if (lateMinutes > 0) stats.terlambat += 1;
      stats.hadir += 1;
      attendance.push({
        id: `att-${e.nik}-${date}`,
        employee_uid: e.uid,
        attendance_date: date,
        shift_code: shift,
        supervisor_uid: supOf(e),
        clock_in_time: minutesToTime(inMins),
        clock_in_photo_verified: true,
        clock_in_photo_url: '',
        clock_in_lat: Number(loc.lat) + (rnd() - 0.5) * 0.0006,
        clock_in_lng: Number(loc.lng) + (rnd() - 0.5) * 0.0006,
        clock_in_address: LOCATION_NAME,
        clock_in_distance_meters: Math.round(ri(5, 95) * 100) / 100,
        late_minutes: lateMinutes,
        clock_out_time: outMins === null ? null : minutesToTime(outMins),
        clock_out_photo_verified: outMins !== null,
        clock_out_photo_url: '',
        clock_out_lat: outMins === null ? null : Number(loc.lat) + (rnd() - 0.5) * 0.0006,
        clock_out_lng: outMins === null ? null : Number(loc.lng) + (rnd() - 0.5) * 0.0006,
        clock_out_address: outMins === null ? '' : LOCATION_NAME,
        work_minutes: workMinutes,
        status,
        admin_validation_status: validation,
        admin_validation_notes: validation === 'Ditolak' ? 'Foto presensi buram, wajib absen ulang.' : '',
        validated_by: validation === 'Menunggu' ? '' : adminName,
        validated_at: validation === 'Menunggu' ? null : `${addDays(date, 1)}T02:00:00+00:00`,
      });
    }
  }

  // --- lembur (SPL): ±6 per orang per tahun untuk divisi operasional
  const overtime = [];
  const OT_REASON = ['Mengawal pengiriman barang masuk.', 'Penggantian rekan yang izin.', 'Pekerjaan pengecekan stok gudang.', 'Persiapan audit internal kantor.'];
  let otSeq = 0;
  for (const e of employees) {
    if (e.attendance_exempt || e.payout_status === 'batal_join') continue;
    if (!['div-sec', 'div-ops', 'div-cs'].includes(e.division_id)) continue;
    const end = e.resign_date ?? TODAY;
    for (const year of ['2025', '2026']) {
      const n = ri(4, 8);
      for (let k = 0; k < n; k += 1) {
        const date = `${year}-${pad(ri(1, 12))}-${pad(ri(1, 27))}`;
        if (d2n(date) < d2n(maxD(e.join_date, DATA_START)) || d2n(date) > d2n(end)) continue;
        if (dow(date) === 0 || EXCLUDE.has(date)) continue;
        const hours = ri(1, 4);
        const startMins = SHIFT_WINDOW[shiftForDay(e, date)][1];
        const sup = supOf(e);
        const recent = d2n(date) > d2n(addDays(TODAY, -45));
        const undecided = recent && rnd() < 0.6;
        const status = undecided ? 'Menunggu' : rnd() < 0.075 ? 'Ditolak' : 'Disetujui';
        overtime.push({
          id: `ot-${e.nik}-${year}-${otSeq + 1}`,
          employee_uid: e.uid,
          supervisor_uid: sup,
          overtime_date: date,
          start_time: minutesToTime(startMins),
          end_time: minutesToTime(startMins + hours * 60),
          hours,
          estimated_pay: rp((e.base_salary / 173) * 1.5 * hours),
          reason: pick(OT_REASON),
          status,
          supervisor_status: status === 'Menunggu' ? 'Menunggu' : status,
          supervisor_reviewed_by: status === 'Menunggu' ? '' : (supNameOf(e) || adminName),
          supervisor_reviewed_at: status === 'Menunggu' ? null : `${addDays(date, -1)}T04:00:00+00:00`,
          hrd_status: status === 'Menunggu' ? '' : status,
          hrd_reviewed_by: status === 'Menunggu' ? '' : adminName,
          hrd_reviewed_at: status === 'Menunggu' ? null : `${addDays(date, 1)}T02:00:00+00:00`,
          reviewed_by: status === 'Menunggu' ? '' : adminName,
          created_at: `${addDays(date, -2)}T02:00:00+00:00`,
          updated_at: `${addDays(date, 1)}T02:00:00+00:00`,
        });
        otSeq += 1;
      }
    }
  }

  // --- exit clearance untuk karyawan keluar
  const exits = [];
  const exitItems = [];
  const resigners = employees.filter((e) => e.resign_date && e.payout_status !== 'batal_join');
  resigners.forEach((e, i) => {
    const id = `exit-${e.nik}`;
    exits.push({
      id,
      employee_uid: e.uid,
      supervisor_uid: supOf(e),
      last_working_date: e.resign_date,
      reason: REASON_RESIGN[i % REASON_RESIGN.length],
      status: 'Disetujui',
      reviewed_by: adminName,
      created_at: `${addDays(e.resign_date, -14)}T02:00:00+00:00`,
      updated_at: `${addDays(e.resign_date, -1)}T02:00:00+00:00`,
    });
    [
      ['HRD', 'Pengembalian ID Card & Seragam'],
      ['Operasional', 'Serah terima tugas & perlengkapan kerja'],
      ['IT & Aset', 'Pengembalian akses sistem & akun email'],
      ['Keuangan', 'Perhitungan gaji terakhir & potongan'],
    ].forEach(([dept, task], j) => {
      exitItems.push({
        id: `${id}-item-${j + 1}`,
        exit_request_id: id,
        department: dept,
        task,
        cleared: true,
        cleared_at: `${addDays(e.resign_date, -3 - j)}T03:00:00+00:00`,
      });
    });
  });

  // --- THR + bonus periodik
  const incomes = [];
  for (const e of employees) {
    if (e.payout_status === 'batal_join') continue;
    THR_PERIODS.forEach((period, i) => {
      const payDate = addDays(`${period}-15`, 0);
      if (d2n(e.join_date) > d2n(payDate)) return;
      if (e.resign_date && d2n(e.resign_date) < d2n(payDate)) return;
      // THR proporsional masa kerja (penuh bila >= 12 bulan), sama dengan aturan di aplikasi.
      const bulanKerja = (d2n(payDate) - d2n(e.join_date)) / (30.44 * DAY);
      const faktor = Math.min(1, bulanKerja / 12);
      if (faktor < 1 / 12) return;
      incomes.push({
        id: `inc-THR-${e.nik}-${period}`,
        employee_uid: e.uid,
        period_key: period,
        kind: 'THR',
        amount: rp(e.base_salary * faktor),
        note: `Tunjangan Hari Raya Idul Fitri ${i === 0 ? '1446' : '1447'} H.${faktor < 1 ? ` (proporsional ${Math.round(faktor * 100)}% masa kerja)` : ''}`,
        created_by: adminName,
      });
    });
    if (rnd() < 0.18 && e.resign_date === null) {
      incomes.push({
        id: `inc-BONUS-${e.nik}-2026-06`,
        employee_uid: e.uid,
        period_key: '2026-06',
        kind: 'BONUS',
        amount: rp(e.base_salary * 0.5),
        note: 'Bonus kinerja semester I 2026.',
        created_by: adminName,
      });
    }
  }

  // --- dokumen KTP & KK, kontrak, konfigurasi payroll
  const documents = [];
  const contracts = [];
  const configs = [];
  const clausesBase = Array.isArray(contractTpl.clauses) ? contractTpl.clauses : [];
  for (const e of employees) {
    const p = profiles.find((x) => x.uid === e.uid);
    const docReady = rnd() < 0.86;
    for (const kind of ['ktp', 'kk']) {
      if (!docReady && kind === 'kk') continue;
      documents.push({
        id: `doc-${e.nik}-${kind}`,
        employee_uid: e.uid,
        kind,
        file_url: svgCard(kind, { ...p, name: e.name }, e.nik),
        validation_status: docReady ? 'Valid' : rnd() < 0.5 ? 'Menunggu' : 'Ditolak',
        validation_notes: docReady ? 'Dokumen sesuai dengan data kepegawaian.' : 'Hasil pindai kurang tajam, mohon unggah ulang.',
        validated_by: docReady ? adminName : '',
        validated_at: docReady ? `${addDays(e.join_date, 3)}T02:00:00+00:00` : null,
        created_at: `${e.join_date}T01:00:00+00:00`,
        updated_at: `${addDays(e.join_date, 3)}T02:00:00+00:00`,
      });
    }
    contracts.push({
      employee_uid: e.uid,
      contract_number: `No. SBM/HRD/${e.contract_type}/${e.nik}/${e.join_date.slice(0, 4)}`,
      intro_text: contractTpl.intro_text ?? '',
      clauses: clausesBase.length
        ? clausesBase.map((c) => String(c)
          .replace(/\[Gaji Pokok\]/g, `Rp ${Math.round(e.base_salary).toLocaleString('id-ID')}`)
          .replace(/\[Hak Cuti\]/g, String(e.leave_quota)))
        : ['Kompensasi bulanan sesuai kesepakatan kerja.'],
      notes: '',
      template_id: contractTpl.template_id ?? null,
      template_title: contractTpl.template_title ?? '',
      contract_type: e.contract_type,
      assigned_at: `${e.join_date}T01:30:00+00:00`,
      assigned_by: adminName,
      signature_data_url: '',
      consent_at: `${e.join_date}T01:40:00+00:00`,
      signed_at: `${e.join_date}T02:00:00+00:00`,
      updated_at: `${addDays(e.join_date, 1)}T02:00:00+00:00`,
    });
    configs.push({
      employee_uid: e.uid,
      work_days_target: 0,
      late_deduction_per_minute: 1000,
      overtime_rate_mode: 'perJam',
      overtime_hourly_multiplier: 1.5,
      overtime_session_rate: 0,
      payout_status: e.payout_status,
      resign_date: e.resign_date,
      work_branch: p?.work_region ?? 'DKI Jakarta',
      include_in_invoice: true,
      employer_bpjs_active: true,
      bpjs_base_mode: 'baseSalary',
      bpjs_bpu_amount: 0,
      bos_addition: 0,
      bos_deduction: 0,
      bos_note: '',
      po_number: '',
    });
  }

  // --- tugas (todo) contoh untuk beberapa divisi
  const todoSeed = [
    ['Patroli malam gedung A', 'Patroli tiap 2 jam, unggah foto pos jaga.', 'div-sec', 'Sedang Dikerjakan'],
    ['Pembersihan lobby dan area parkir', 'Selesai sebelum pukul 09.00.', 'div-cs', 'Belum Dikerjakan'],
    ['Rekap absensi mingguan', 'Kirim rekap tiap Jumat sore.', 'div-hrd', 'Menunggu Review'],
    ['Pengecekan stok ATK gudang', 'Cocokkan dengan kartu stok.', 'div-ops', 'Belum Dikerjakan'],
    ['Rekonsiliasi tagihan klien', 'Bandingkan invoice dengan bukti transfer.', 'div-fin', 'Belum Dikerjakan'],
  ];
  const todos = todoSeed.map(([title, description, div, status], i) => {
    const assignee = employees.find((e) => e.division_id === div && e.is_active && e.role !== 'supervisor');
    return {
      id: `todo-${i + 1}`,
      title,
      description,
      assigned_to_uid: assignee?.uid ?? adminUid,
      assigned_to_division: div,
      assigned_by_uid: adminUid,
      due_date: addDays(TODAY, 3 + i),
      report_types: ['pesan'],
      status,
    };
  });

  const employeeRows = employees.map((e) => ({
    uid: e.uid,
    nik: e.nik,
    name: e.name,
    email: e.email,
    phone: e.phone,
    address: e.address,
    position: e.position,
    division_id: e.division_id,
    role: e.role,
    supervisor_uid: e.supervisor_uid,
    shift_code: e.shift_code,
    join_date: e.join_date,
    contract_type: e.contract_type,
    contract_end: e.contract_end,
    contract_signed: true,
    contract_signed_at: `${addDays(e.join_date, 1)}T02:00:00+00:00`,
    base_salary: e.base_salary,
    position_allowance: e.position_allowance,
    meal_transport_allowance: e.meal_transport_allowance,
    leave_quota: e.leave_quota,
    photo_url: '',
    is_active: e.is_active,
    attendance_exempt: e.attendance_exempt,
  }));

  const dataset = {
    generatedAt: new Date().toISOString(),
    today: TODAY,
    dataStart: DATA_START,
    stats,
    employees: employeeRows,
    employee_profiles: profiles,
    employee_documents: documents,
    employee_contracts: contracts,
    user_payroll_configs: configs,
    schedules,
    attendance_records: attendance,
    leave_requests: leaves,
    overtime_requests: overtime,
    exit_clearance_requests: exits,
    exit_clearance_items: exitItems,
    employee_period_incomes: incomes,
    todo_tasks: todos,
  };
  mkdirSync(TMP, { recursive: true });
  writeFileSync(DATASET_FILE, JSON.stringify(dataset));
  const ringkas = {
    karyawan: employeeRows.length,
    aktif: employeeRows.filter((r) => r.is_active).length,
    keluar: configs.filter((c) => String(c.payout_status).startsWith('resign')).length,
    batal_join: configs.filter((c) => c.payout_status === 'batal_join').length,
    jadwal: schedules.length,
    presensi: attendance.length,
    cuti: leaves.length,
    lembur: overtime.length,
    thr: incomes.length,
    exit: exits.length,
    dokumen: documents.length,
    kontrak: contracts.length,
    stats,
  };
  console.log('dataset tersimpan:', DATASET_FILE);
  console.log(JSON.stringify(ringkas, null, 1));
  const perMonth = {};
  for (const a of attendance) {
    const k = a.attendance_date.slice(0, 7);
    perMonth[k] = (perMonth[k] || 0) + 1;
  }
  console.log('presensi per bulan:', JSON.stringify(perMonth));
  return dataset;
}

// ---------------------------------------------------------------------------
// AKUN — buat 20 akun login baru lewat Edge Function provision-employee
// ---------------------------------------------------------------------------
async function buatAkun() {
  const token = await adminToken();
  const akun = existsSync(AKUN_FILE) ? JSON.parse(readFileSync(AKUN_FILE, 'utf8')) : [];
  const sudah = new Set(akun.map((a) => a.email));
  const hasil = [...akun];
  for (let idx = 0; idx < NEW_HIRES.length; idx += 1) {
    const [name, division, position, joinDate] = NEW_HIRES[idx];
    const local = division === 'HRD' ? 'hrd.payroll'
      : division === 'Security' && position.startsWith('Koordinator') ? 'spv.sec3'
        : `usr.${241 + idx}`;
    const email = `${local}@demo.sbe.local`;
    if (sudah.has(email)) { console.log('sudah ada :', email); continue; }
    const res = await fetch(`${URL_BASE}/functions/v1/provision-employee`, {
      method: 'POST',
      headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: ADMIN_PASS,
        displayName: name,
        employee: { role: 'employee', division, joinDate, position },
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.uid) throw new Error(`provision ${email} -> ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
    hasil.push({ email, uid: body.uid, name, joinDate, division, position });
    console.log('dibuat    :', email, body.uid);
  }
  writeFileSync(AKUN_FILE, JSON.stringify(hasil, null, 1));
  console.log(`total akun baru: ${hasil.length}`);
}

// ---------------------------------------------------------------------------
// WIPE — kosongkan data kepegawaian + transaksi (master tetap)
// ---------------------------------------------------------------------------
/**
 * Kosongkan satu tabel. Tabel besar (presensi & jadwal) dihapus per bulan —
 * satu DELETE untuk 25 ribu baris melewati statement timeout PostgREST (57014).
 */
async function kosongkan(api, table, key) {
  const before = await api.count(table);
  if (!Number.isFinite(before.total)) return { table, before: NaN, after: NaN };
  if (before.total === 0) return { table, before: 0, after: 0 };
  const dateCol = { attendance_records: 'attendance_date', schedules: 'schedule_date' }[table];
  if (dateCol) {
    for (let y = 2024; y <= 2027; y += 1) {
      for (let m = 1; m <= 12; m += 1) {
        const start = `${y}-${pad(m)}-01`;
        const end = `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-01`;
        await api.del(table, `${dateCol}=gte.${start}&${dateCol}=lt.${end}`);
      }
    }
  } else {
    await api.del(table, `${key}=not.is.null`);
  }
  const after = await api.count(table);
  return { table, before: before.total, after: after.total };
}

const WIPE_ORDER = [
  ['payslip_line_items', 'id'],
  ['payslips', 'id'],
  ['payroll_payout_audit', 'id'],
  ['payroll_payouts', 'id'],
  ['employee_period_incomes', 'id'],
  ['user_payroll_configs', 'employee_uid'],
  ['todo_tasks', 'id'],
  ['exit_clearance_items', 'id'],
  ['exit_clearance_requests', 'id'],
  ['shift_swap_requests', 'id'],
  ['overtime_requests', 'id'],
  ['leave_requests', 'id'],
  ['attendance_records', 'id'],
  ['schedules', 'id'],
  ['employee_inventory', 'id'],
  ['inventory_items', 'id'],
  ['employee_documents', 'id'],
  ['employee_contracts', 'employee_uid'],
  ['admin_grants', 'uid'],
  ['employee_profiles', 'uid'],
  ['employees', 'uid'],
];

async function wipe() {
  const token = await adminToken();
  const api = restApi(token);
  for (const [table, key] of WIPE_ORDER) {
    const r = await kosongkan(api, table, key);
    console.log(`${table.padEnd(28)} ${String(r.before).padStart(6)} -> ${r.after}`);
  }
}

// ---------------------------------------------------------------------------
// INSERT — masukkan dataset (idempoten: bersihkan dulu tabel yang diisi)
// ---------------------------------------------------------------------------
const INSERT_ORDER = [
  'employees', 'employee_profiles', 'employee_documents', 'employee_contracts',
  'user_payroll_configs', 'employee_period_incomes', 'schedules', 'attendance_records',
  'leave_requests', 'overtime_requests', 'exit_clearance_requests', 'exit_clearance_items',
  'todo_tasks',
];

// PostgREST menolak satu batch bila kunci objek tidak seragam, jadi baris
// dikelompokkan menurut tanda tangan kolomnya sebelum dikirim.
function bucketByKeys(rows) {
  const buckets = new Map();
  for (const row of rows) {
    const sig = Object.keys(row).sort().join(',');
    if (!buckets.has(sig)) buckets.set(sig, []);
    buckets.get(sig).push(row);
  }
  return [...buckets.values()];
}

const PK_COLUMN = {
  employees: 'uid',
  employee_profiles: 'uid',
  employee_documents: 'id',
  employee_contracts: 'employee_uid',
  user_payroll_configs: 'employee_uid',
  employee_period_incomes: 'id',
  schedules: 'id',
  attendance_records: 'id',
  leave_requests: 'id',
  overtime_requests: 'id',
  exit_clearance_requests: 'id',
  exit_clearance_items: 'id',
  todo_tasks: 'id',
};

async function insert({ bersihkan = true } = {}) {
  if (!existsSync(DATASET_FILE)) throw new Error('dataset.json belum ada — jalankan "build" dulu');
  const dataset = JSON.parse(readFileSync(DATASET_FILE, 'utf8'));
  const token = await adminToken();
  const api = restApi(token);
  const CHUNK = 500;
  if (bersihkan) {
    // idempoten: kosongkan dulu tabel target (anak -> induk) supaya insert bisa diulang
    for (const table of [...INSERT_ORDER].reverse()) {
      const r = await kosongkan(api, table, PK_COLUMN[table]);
      if (r.before > 0) console.log(`bersih ${table.padEnd(28)} ${r.before} -> ${r.after}`);
    }
  }
  for (const table of INSERT_ORDER) {
    const rows = dataset[table] ?? [];
    if (!rows.length) { console.log(`${table.padEnd(28)} 0 baris`); continue; }
    const started = Date.now();
    for (const bucket of bucketByKeys(rows)) {
      for (let i = 0; i < bucket.length; i += CHUNK) {
        await api.insert(table, bucket.slice(i, i + CHUNK));
      }
    }
    console.log(`${table.padEnd(28)} ${String(rows.length).padStart(6)} baris  ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
}

// ---------------------------------------------------------------------------
// MASTER — pulihkan baris master yang ikut terhapus oleh FK (mis. komponen gaji
// scope employee yang menunjuk uid karyawan) supaya aplikasi tetap lengkap.
// ---------------------------------------------------------------------------
const MASTER_KEYS = {
  divisions: 'id',
  shift_templates: 'code',
  division_shift_rules: 'id',
  attendance_locations: 'id',
  contract_templates: 'id',
  payroll_settings: 'id',
  invoice_settings: 'id',
  salary_acuan_templates: 'id',
  payslip_components: 'id',
};

async function pulihkanMaster() {
  const snapshot = JSON.parse(readFileSync(SNAPSHOT_FILE, 'utf8'));
  const token = await adminToken();
  const api = restApi(token);
  for (const [table, key] of Object.entries(MASTER_KEYS)) {
    const rows = snapshot.masters[table] ?? [];
    if (!rows.length) continue;
    const before = await api.count(table);
    if (!Number.isFinite(before.total)) { console.log(`master ${table.padEnd(24)} (tidak bisa dibaca)`); continue; }
    if (before.total === rows.length) { console.log(`master ${table.padEnd(24)} ${before.total} (utuh)`); continue; }
    await api.insert(table, rows, key);
    const after = await api.count(table);
    console.log(`master ${table.padEnd(24)} ${before.total} -> ${after.total}`);
  }
}

// ---------------------------------------------------------------------------
// VERIFY
// ---------------------------------------------------------------------------
async function verify() {
  const token = await adminToken();
  const api = restApi(token);
  const tables = [
    'employees', 'employee_profiles', 'employee_documents', 'employee_contracts',
    'user_payroll_configs', 'employee_period_incomes', 'schedules', 'attendance_records',
    'leave_requests', 'overtime_requests', 'exit_clearance_requests', 'exit_clearance_items',
    'todo_tasks', 'divisions', 'shift_templates', 'attendance_locations',
    'salary_acuan_templates', 'payslip_components', 'payroll_settings', 'invoice_settings',
    'contract_templates',
  ];
  for (const t of tables) {
    const c = await api.count(t);
    console.log(`  ${t.padEnd(28)} ${c.status} ${Number.isNaN(c.total) ? '-' : c.total}`);
  }

  const emps = await api.get('employees?select=uid,name,email,role,division_id,join_date,is_active&limit=500');
  const cfg = await api.get('user_payroll_configs?select=employee_uid,payout_status,resign_date&limit=500');
  const employees = emps.body ?? [];
  const configs = cfg.body ?? [];
  const aktif = employees.filter((e) => e.is_active).length;
  const keluar = configs.filter((c) => c.payout_status.startsWith('resign')).length;
  const batal = configs.filter((c) => c.payout_status === 'batal_join').length;
  console.log(`\nKaryawan total ${employees.length} | aktif ${aktif} | resign ${keluar} | batal join ${batal}`);
  const joinByYear = {};
  for (const e of employees) joinByYear[e.join_date.slice(0, 4)] = (joinByYear[e.join_date.slice(0, 4)] || 0) + 1;
  console.log('masuk per tahun:', JSON.stringify(joinByYear));
  const resignByYear = {};
  for (const c of configs) {
    if (!c.resign_date) continue;
    resignByYear[c.resign_date.slice(0, 4)] = (resignByYear[c.resign_date.slice(0, 4)] || 0) + 1;
  }
  console.log('keluar per tahun:', JSON.stringify(resignByYear));
  const byDiv = {};
  for (const e of employees.filter((x) => x.is_active)) byDiv[e.division_id] = (byDiv[e.division_id] || 0) + 1;
  console.log('aktif per divisi:', JSON.stringify(byDiv));

  const att = await api.get('attendance_records?select=attendance_date&order=attendance_date.asc&limit=5');
  const attLast = await api.get('attendance_records?select=attendance_date&order=attendance_date.desc&limit=5');
  console.log('presensi paling awal:', (att.body ?? []).map((r) => r.attendance_date).join(', '));
  console.log('presensi terakhir  :', (attLast.body ?? []).map((r) => r.attendance_date).join(', '));
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
const cmd = process.argv[2] || 'all';
const t0 = Date.now();
if (cmd === 'build') build();
else if (cmd === 'akun') await buatAkun();
else if (cmd === 'wipe') await wipe();
else if (cmd === 'insert') await insert();
else if (cmd === 'master') await pulihkanMaster();
else if (cmd === 'verify') await verify();
else if (cmd === 'all') {
  await buatAkun();
  build();
  await wipe();
  await insert();
  await pulihkanMaster();
  await verify();
} else {
  console.error('perintah tidak dikenal:', cmd);
  process.exit(1);
}
console.log(`\nselesai dalam ${((Date.now() - t0) / 1000).toFixed(1)}s`);
