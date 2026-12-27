#!/usr/bin/env node
/**
 * SEEDER 50 ORANG — SECURITY 24 JAM & CLEANING SERVICE PAGI/SORE
 * =============================================================
 * Mengisi proyek DEMO (Supabase, kredensial dari `.env`) dengan skenario:
 *
 *   • 50 karyawan: 25 Security (div-sec) + 25 Cleaning Service (div-cs).
 *     Satu koordinator (supervisor) di tiap divisi, sisanya anggota.
 *   • Periode data 1 Januari 2025 → hari ini (± 2 tahun = 24 bulan penuh).
 *   • Security memakai shift SECURITY24 (07:00 → 07:00 = 24 jam kerja),
 *     pola kerja 24 jam kerja / 24 jam libur — gedung dijaga nonstop, termasuk
 *     Sabtu, Minggu, dan libur nasional (pos jaga tidak boleh kosong).
 *   • Cleaning Service masuk Senin–Sabtu (Minggu & libur nasional libur):
 *     staf bernomor ganjil shift PAGI (06:00–14:00), genap shift SIANG
 *     (14:00–22:00) — jadi pagi dan sore sama-sama terisi.
 *   • Gaji pokok: Security Rp 5.000.000, Cleaning Service Rp 4.000.000.
 *     `work_days_target` per orang disetel ke hari kerja *terencana* pola
 *     shiftnya (Security 13 dari rotasi 24/24, Cleaning 22 dari Senin–Sabtu
 *     dikurangi libur nasional) supaya slip gaji bulanan terbayar penuh —
 *     `payroll_settings.cap_at_target_days` = true membatasi kelebihan hari,
 *     jadi bulan dengan 15–16 hari (Security) atau 25–27 hari (Cleaning) tetap
 *     penuh, sedangkan hari alpa tetap memotong gaji seperti seharusnya.
 *   • Presensi realistis: ±12% terlambat, ±3% alpa (jadwal tanpa presensi),
 *     ±1,5% lupa clock out, validasi HRD (Valid/Menunggu/Ditolak), koordinat
 *     dalam radius kantor. Shift yang belum mulai tidak diberi presensi, dan
 *     shift yang belum lewat jam pulang (termasuk shift 24 jam yang masih
 *     berjalan) tidak diberi jam pulang — jadi tidak ada orang "sudah pulang"
 *     di tengah shift.
 *
 * Data master yang disesuaikan (idempoten, tidak menghapus apa pun):
 *   • `shift_templates` PAGI & SIANG ditampilkan kembali (is_hidden = false),
 *     karena shift itu yang dipakai Cleaning Service.
 *   • `division_shift_rules` div-cs: PAGI (default) + SIANG; div-sec:
 *     SECURITY24 (default) — supaya validasi shift di UI HRD menerima datanya.
 *
 * Yang TIDAK disentuh: baris HRD yang sudah ada (mis. admin@demo.sbe.local),
 * divisi, lokasi absen, setelan payroll/invoice, kontrak, dan tabel lain.
 *
 * Pemakaian (dari folder Demo/):
 *   node scripts/seed-security-cleaning-50.mjs build      # susun dataset -> tmp/seed/sc50-dataset.json
 *   node scripts/seed-security-cleaning-50.mjs master     # perbaiki data master shift/divisi
 *   node scripts/seed-security-cleaning-50.mjs wipe       # hapus data 50 karyawan ini saja
 *   node scripts/seed-security-cleaning-50.mjs insert     # master -> wipe -> insert
 *   node scripts/seed-security-cleaning-50.mjs verify     # hitung ulang dari database
 *   node scripts/seed-security-cleaning-50.mjs akun-sql   # tulis SQL 50 akun login -> tmp/seed/akun-sc50.sql
 *   node scripts/seed-security-cleaning-50.mjs all        # build -> master -> wipe -> insert -> verify -> akun-sql
 *
 * Env opsional: SC50_SECURITY / SC50_CLEANING (jumlah orang, default 25/25),
 * SEED_TODAY (YYYY-MM-DD, default hari ini WIB).
 *
 * Akun login: 50 karyawan butuh baris `auth.users`. Seeder ini TIDAK menulis ke
 * skema `auth` (butuh service role); berkas SQL dari perintah `akun-sql`
 * dijalankan sekali di Supabase SQL Editor untuk membuatnya. Data kepegawaian
 * sudah bisa dilihat lewat akun HRD tanpa langkah itu.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, 'tmp', 'seed');
const DATASET_FILE = path.join(TMP, 'sc50-dataset.json');
const AKUN_SQL_FILE = path.join(TMP, 'akun-sc50.sql');

// ---------------------------------------------------------------------------
// Konfigurasi skenario
// ---------------------------------------------------------------------------
const DATA_START = '2025-01-01';
const TODAY = process.env.SEED_TODAY || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
/** Selisih WIB (UTC+7): dipakai mengubah tanggal lokal menjadi menit epoch. */
const WIB_OFFSET_MS = 7 * 3600e3;
/** "Sekarang" (menit epoch) supaya data hari berjalan tidak memuat jam yang belum terjadi. */
const NOW_ABS = Math.round(Date.now() / 60000);
const SEED = 20261217;
/** Libur nasional: jadwal Cleaning Service dilewati, Security tetap jaga. */
const EXCLUDE = new Set([
  '2025-01-01', '2025-03-31', '2025-04-01', '2025-05-29', '2025-08-17', '2025-12-25',
  '2026-01-01', '2026-03-20', '2026-03-21', '2026-05-14', '2026-08-17', '2026-12-25',
]);
const LOCATION_NAME = 'Kantor Pusat PT Sinar Bunga Emas';
const LOCATION = { lat: -6.2, lng: 106.8166667 };
const ADMIN_NAME = 'Bagus Prakoso';
const EMAIL_DOMAIN = 'demo.sbe.local';
const PASSWORD = 'DemoSbe2026!';

const SEC_COUNT = Number(process.env.SC50_SECURITY || 25);
const CS_COUNT = Number(process.env.SC50_CLEANING || 25);
const SALARY_SECURITY = 5_000_000;
const SALARY_CLEANING = 4_000_000;
/** Target hari kerja/bulan per pola shift (lihat header: cap_at_target_days = true). */
const TARGET_SECURITY = 13;
const TARGET_CLEANING = 22;
/** Peluang jadwal tanpa presensi (alpa). */
const ALPA_RATE = 0.03;
/** Toleransi telat mengikuti `shift_templates.tolerance_minutes` (seed = 15 menit). */
const TOLERANCE = 15;

/** Jam kerja per kode shift: [menit mulai, menit selesai] dari tengah malam lokal. */
const SHIFT_WINDOW = {
  PAGI: [6 * 60, 14 * 60],
  SIANG: [14 * 60, 22 * 60],
  SECURITY24: [7 * 60, 31 * 60], // 07:00 → 07:00 besoknya
};
/** Jam shift sebagai 'HH:MM' (untuk kolom TIME di `division_shift_rules`). */
const shiftTime = (code, index) => minutesToTime(SHIFT_WINDOW[code][index]).slice(0, 5);

// ---------------------------------------------------------------------------
// Roster
// ---------------------------------------------------------------------------
const SEC_NAMES = [
  'Bagas Wicaksono', 'Andri Setiawan', 'Rizal Fahmi', 'Dwi Cahyono', 'Erwin Sujatmiko',
  'Gilang Ramadhan', 'Hendrik Saputra', 'Ismail Yusuf', 'Januar Efendi', 'Kurnia Sandi',
  'Lutfi Hamdani', 'Mulyadi', 'Nanang Kusworo', 'Okta Vianto', 'Prasetyo Adi',
  'Qori Ramdani', 'Rahmat Hidayat', 'Satrio Nugroho', 'Tri Wibowo', 'Ujang Solihin',
  'Very Ananta', 'Wisnu Prayoga', 'Yanto Suryana', 'Zainal Abidin', 'Arif Budiman',
];
const CS_NAMES = [
  'Endang Sulistyowati', 'Fitri Handayani', 'Yanti Suryaningsih', 'Rini Anggraini', 'Dewi Kartikasari',
  'Maya Puspita', 'Nia Rahmawati', 'Siti Nurhaliza', 'Tuti Alawiyah', 'Umi Kulsum',
  'Wiwik Sundari', 'Yusnita Sari', 'Zahra Amelia', 'Anita Suryani', 'Bunga Lestari',
  'Citra Dewanti', 'Diah Pitaloka', 'Elly Rosita', 'Farida Ariyani', 'Gita Permata',
  'Hasan Basri', 'Iwan Kurnia', 'Junaedi', 'Karsih', 'Lestari Ningsih',
];
/** Nama laki-laki di roster Cleaning Service (sisanya perempuan). */
const CS_MALE = new Set(['Hasan Basri', 'Iwan Kurnia', 'Junaedi']);

const PLACES = ['Jakarta', 'Bogor', 'Depok', 'Tangerang', 'Bekasi', 'Bandung', 'Sukabumi', 'Karawang'];
const STREETS = ['Jl. Sudirman', 'Jl. Ahmad Yani', 'Jl. Veteran Raya', 'Jl. Merdeka', 'Jl. Diponegoro', 'Jl. Pahlawan', 'Jl. Melati', 'Jl. Kenanga'];
const BANKS = ['BCA', 'BRI', 'Mandiri', 'BNI', 'CIMB Niaga'];
const MOTHERS = ['Siti Aminah', 'Sri Wahyuni', 'Endang Lestari', 'Rina Wati', 'Tuti Herawati', 'Nurhayati', 'Sumarni', 'Yuliana'];
const REGIONS = ['DKI Jakarta', 'Jawa Barat', 'Banten'];
const PROJECT_NAME = {
  'div-sec': 'Pengamanan Gedung & Area Kantor Pusat',
  'div-cs': 'Kebersihan Gedung & Area Kantor Pusat',
};

// ---------------------------------------------------------------------------
// Util
// ---------------------------------------------------------------------------
const DAY = 86400000;
const d2n = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const n2d = (n) => new Date(n).toISOString().slice(0, 10);
const addDays = (s, k) => n2d(d2n(s) + k * DAY);
const dow = (s) => new Date(d2n(s)).getUTCDay();
const pad = (n, w = 2) => String(n).padStart(w, '0');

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
/** Satu aliran acak per karyawan → mengubah roster tidak menggeser data orang lain. */
const rngFor = (key) => mulberry32(SEED ^ Number.parseInt(createHash('md5').update(String(key)).digest('hex').slice(0, 8), 16));

const minutesToTime = (mins) => {
  const m = ((mins % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}:00`;
};

/** UUID deterministik dari email — pola yang sama dengan `generate-demo-sql.mjs`. */
function demoUid(email) {
  const h = createHash('md5').update(`sbe-demo:${email}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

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

/** Unggahan REST dibatasi 1.000 baris/permintaan; 500 baris aman untuk muatan presensi. */
const CHUNK = 500;

// ---------------------------------------------------------------------------
// API REST (kunci publishable + token HRD; tidak ada kunci rahasia)
// ---------------------------------------------------------------------------
async function adminToken() {
  const res = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASS }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`login HRD gagal (${res.status}) ${JSON.stringify(body).slice(0, 200)}`);
  return body.access_token;
}

function restApi(token) {
  const headers = { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  /** Label pendek untuk pesan galat (URL bisa >2 KB karena daftar 50 uid). */
  const label = (url) => {
    const [path, query] = url.split('?');
    const short = (query ?? '').split('&').map((part) => (part.startsWith('employee_uid=in.') || part.startsWith('uid=in.') ? `${part.slice(0, part.indexOf('='))}=in.(…)` : part)).join('&');
    return `${path.replace(`${URL_BASE}/rest/v1/`, '')}?${short}`;
  };
  // Ribuan baris dikirim dalam ratusan permintaan: ulangi sekali-dua kali bila jaringan
  // atau gateway sempat gagal (5xx/429/timeout), jangan langsung menyerah di tengah jalan.
  const call = async (url, init = {}) => {
    let lastError;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
      try {
        const res = await fetch(url, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
        if (res.ok) return res;
        const body = (await res.text()).slice(0, 200);
        lastError = new Error(`${init.method ?? 'GET'} ${label(url)} -> ${res.status} ${body}`);
        if (res.status < 500 && res.status !== 429) throw lastError;
      } catch (err) {
        if (err === lastError && !/-> (5\d\d|429)/.test(err.message)) throw err;
        lastError = err;
      }
    }
    throw lastError;
  };
  return {
    async count(table, filter = '') {
      const query = `${table}?select=*&limit=1${filter ? `&${filter}` : ''}`;
      const res = await call(`${URL_BASE}/rest/v1/${query}`, {
        headers: { Prefer: 'count=exact', Range: '0-0' },
      });
      const cr = res.headers.get('content-range');
      return cr ? Number(cr.split('/')[1]) : NaN;
    },
    /** Halaman data (PostgREST membatasi 1.000 baris per permintaan). */
    async page(table, select, filter = '', order = '') {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const url = `${URL_BASE}/rest/v1/${table}?select=${select}${filter ? `&${filter}` : ''}${order ? `&order=${order}` : ''}`;
        const res = await call(url, { headers: { Range: `${from}-${from + 999}` } });
        const batch = await res.json();
        rows.push(...batch);
        if (batch.length < 1000) return rows;
      }
    },
    async del(table, filter) {
      await call(`${URL_BASE}/rest/v1/${table}?${filter}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      return true;
    },
    async insert(table, rows, onConflict) {
      const url = `${URL_BASE}/rest/v1/${table}${onConflict ? `?on_conflict=${onConflict}` : ''}`;
      await call(url, {
        method: 'POST',
        headers: {
          Prefer: onConflict ? 'resolution=merge-duplicates,return=minimal' : 'return=minimal',
        },
        body: JSON.stringify(rows),
      });
      return true;
    },
    async patch(table, filter, values) {
      await call(`${URL_BASE}/rest/v1/${table}?${filter}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(values),
      });
      return true;
    },
  };
}

// ---------------------------------------------------------------------------
// BUILD — susun dataset di memori
// ---------------------------------------------------------------------------
function ptkpOf(marital, children) {
  const n = Math.min(3, children || 0);
  return `${marital === 'Menikah' ? 'K' : 'TK'}/${n}`;
}

function ktpNumber(birthDate, gender, rnd) {
  const [y, m, d] = birthDate.split('-');
  let dd = Number(d);
  if (gender === 'Perempuan') dd += 40;
  const area = ['317101', '317102', '317103', '317104', '327301', '360301'][Math.floor(rnd() * 6)];
  return `${area}${pad(dd)}${m}${y.slice(2)}${pad(Math.floor(rnd() * 9999) + 1, 4)}`;
}

/** Susun 25 Security + 25 Cleaning Service (koordinator lebih dulu di tiap divisi). */
function buildRoster() {
  const roster = [];
  const groups = [
    {
      divisionId: 'div-sec', division: 'Security', count: SEC_COUNT, names: SEC_NAMES,
      salary: SALARY_SECURITY, target: TARGET_SECURITY, nikPrefix: 'SEC',
      position: 'Petugas Security', coordPosition: 'Koordinator Security',
      coordEmail: `spv.sec@${EMAIL_DOMAIN}`, memberEmail: (i) => `sec.${pad(i)}@${EMAIL_DOMAIN}`,
      defaultShift: 'SECURITY24', coordShift: 'SECURITY24',
    },
    {
      divisionId: 'div-cs', division: 'Cleaning Service', count: CS_COUNT, names: CS_NAMES,
      salary: SALARY_CLEANING, target: TARGET_CLEANING, nikPrefix: 'CS',
      position: 'Petugas Cleaning Service', coordPosition: 'Koordinator Cleaning Service',
      coordEmail: `spv.cs@${EMAIL_DOMAIN}`, memberEmail: (i) => `cs.${pad(i)}@${EMAIL_DOMAIN}`,
      // Ganjil = PAGI, genap = SIANG → pagi & sore terisi.
      defaultShift: null, coordShift: 'PAGI',
    },
  ];

  for (const g of groups) {
    for (let i = 0; i < g.count; i += 1) {
      const isCoord = i === 0;
      const email = isCoord ? g.coordEmail : g.memberEmail(i);
      const name = g.names[i % g.names.length];
      const joinDate = addDays('2023-01-16', i * 19);
      // PKWT dua tahun, diperpanjang sampai masa kontrak selalu di depan hari ini.
      let contractEnd = addDays(joinDate, 730);
      while (d2n(contractEnd) < d2n(addDays(TODAY, 45))) contractEnd = addDays(contractEnd, 730);
      const shiftCode = isCoord ? g.coordShift : (g.defaultShift ?? (i % 2 === 1 ? 'PAGI' : 'SIANG'));
      roster.push({
        uid: demoUid(email),
        email,
        name,
        nik: `${g.nikPrefix}${joinDate.slice(0, 7).replace('-', '')}${pad(i + 1, 4)}`,
        divisionId: g.divisionId,
        division: g.division,
        position: isCoord ? g.coordPosition : g.position,
        role: isCoord ? 'supervisor' : 'employee',
        gender: g.divisionId === 'div-sec' ? 'Laki-laki' : (CS_MALE.has(name) ? 'Laki-laki' : 'Perempuan'),
        shiftCode,
        joinDate,
        contractEnd,
        baseSalary: g.salary,
        workDaysTarget: g.target,
        index: i,
      });
    }
  }
  for (const e of roster) {
    const coord = roster.find((x) => x.divisionId === e.divisionId && x.role === 'supervisor');
    e.supervisorUid = e.role === 'supervisor' ? null : coord.uid;
  }
  return roster;
}

function buildProfile(emp, rnd) {
  const birthYear = 1971 + Math.floor(rnd() * 25); // 1971–1995
  const birthDate = `${birthYear}-${pad(Math.floor(rnd() * 12) + 1)}-${pad(Math.floor(rnd() * 28) + 1)}`;
  const marital = rnd() < 0.34 ? 'Belum Menikah' : rnd() < 0.85 ? 'Menikah' : 'Cerai Hidup';
  const children = marital === 'Belum Menikah' ? 0 : Math.floor(rnd() * 4);
  const nameUpper = emp.name.toUpperCase();
  const place = PLACES[Math.floor(rnd() * PLACES.length)];
  return {
    uid: emp.uid,
    ktp_number: ktpNumber(birthDate, emp.gender, rnd),
    kk_number: `3171${pad(Math.floor(rnd() * 12) + 1)}${pad(Math.floor(rnd() * 28) + 1)}${birthYear}${pad(Math.floor(rnd() * 9999) + 1, 4)}`.slice(0, 16),
    full_name_ktp: nameUpper,
    birth_place: place,
    birth_date: birthDate,
    ktp_address: `${STREETS[Math.floor(rnd() * STREETS.length)]} No. ${Math.floor(rnd() * 120) + 1}, ${PLACES[Math.floor(rnd() * PLACES.length)]}`,
    gender: emp.gender,
    mother_name: MOTHERS[Math.floor(rnd() * MOTHERS.length)],
    work_region: REGIONS[Math.floor(rnd() * REGIONS.length)],
    project_name: PROJECT_NAME[emp.divisionId],
    marital_status: marital,
    children_count: children,
    dependents_others: rnd() < 0.25 ? 1 : 0,
    family_verified_at: `${emp.joinDate}T03:00:00+00:00`,
    bank_name: BANKS[Math.floor(rnd() * BANKS.length)],
    bank_account_number: String(1000000000 + Math.floor(rnd() * 7999999999)),
    bank_account_name: nameUpper,
    emergency_contact_name: `${emp.name.split(' ')[0]} (Keluarga)`,
    emergency_contact_phone: `08${11 + Math.floor(rnd() * 78)}${pad(Math.floor(rnd() * 9999999) + 1000000, 8)}`.slice(0, 13),
    last_education: rnd() < 0.75 ? 'SMA/SMK' : 'D3',
    ptkp_status: ptkpOf(marital, children),
    ptkp_scheme: 'otomatis',
    tax_employment_status: 'tetap',
    npwp_number: '',
    _marital: marital,
    _children: children,
  };
}

function build() {
  if (!Number.isInteger(SEC_COUNT) || !Number.isInteger(CS_COUNT) || SEC_COUNT < 2 || CS_COUNT < 2) {
    throw new Error('SC50_SECURITY / SC50_CLEANING minimal 2 orang (satu koordinator + satu anggota)');
  }
  const roster = buildRoster();
  const employees = [];
  const profiles = [];
  const configs = [];
  const schedules = [];
  const attendance = [];
  const stats = { jadwal: 0, presensi: 0, terlambat: 0, alpa: 0, lupaOut: 0, ditolak: 0, menunggu: 0, belumMulai: 0, menitKerja: 0 };

  for (const emp of roster) {
    const rnd = rngFor(emp.email);
    const profile = buildProfile(emp, rnd);
    const { _marital, _children, ...profileRow } = profile;
    profiles.push(profileRow);
    employees.push({
      uid: emp.uid,
      nik: emp.nik,
      name: emp.name,
      email: emp.email,
      phone: `08${11 + Math.floor(rnd() * 78)}${pad(Math.floor(rnd() * 9999999) + 1000000, 8)}`.slice(0, 13),
      address: profileRow.ktp_address,
      position: emp.position,
      division_id: emp.divisionId,
      role: emp.role,
      supervisor_uid: emp.supervisorUid,
      shift_code: emp.shiftCode,
      join_date: emp.joinDate,
      contract_type: 'PKWT',
      contract_end: emp.contractEnd,
      contract_signed: true,
      contract_signed_at: `${addDays(emp.joinDate, 1)}T02:00:00+00:00`,
      base_salary: emp.baseSalary,
      leave_quota: 12,
      photo_url: '',
      is_active: true,
      attendance_exempt: false,
    });
    configs.push({
      employee_uid: emp.uid,
      work_days_target: emp.workDaysTarget,
      late_deduction_per_minute: 0,
      overtime_rate_mode: 'perJam',
      overtime_hourly_multiplier: 1.5,
      overtime_session_rate: 0,
      payout_status: 'active',
      resign_date: null,
      work_branch: profileRow.work_region,
      bos_addition: 0,
      bos_deduction: 0,
      bos_note: '',
      include_in_invoice: true,
      employer_bpjs_active: true,
      bpjs_base_mode: 'baseSalary',
      bpjs_custom_base: 0,
      bpjs_bpu_amount: 0,
      po_number: '',
    });

    // ---- jadwal + presensi harian
    let cursor = DATA_START;
    while (d2n(cursor) <= d2n(TODAY)) {
      const date = cursor;
      cursor = addDays(cursor, 1);
      const dayIndex = Math.round((d2n(date) - d2n(DATA_START)) / DAY);
      if (emp.divisionId === 'div-sec') {
        // 24 jam kerja / 24 jam libur; Sabtu–Minggu & libur nasional tetap jaga.
        if ((dayIndex + emp.index) % 2 !== 0) continue;
      } else if (dow(date) === 0 || EXCLUDE.has(date)) {
        continue; // Cleaning Service: Minggu & libur nasional libur
      }

      const shift = emp.shiftCode;
      stats.jadwal += 1;
      schedules.push({
        id: `sch-sc50-${emp.nik}-${date}`,
        employee_uid: emp.uid,
        schedule_date: date,
        shift_code: shift,
        location: LOCATION_NAME,
        notes: emp.divisionId === 'div-sec' ? `Pos jaga ${emp.index % 3 === 0 ? 'gerbang utama' : emp.index % 3 === 1 ? 'gedung A' : 'area parkir'}` : '',
        patrol_completed: emp.divisionId === 'div-sec' && d2n(date) < d2n(addDays(TODAY, -1)) && rnd() < 0.92,
        supervisor_uid: emp.supervisorUid,
        is_backup: false,
        replaced_uid: null,
      });

      if (rnd() < ALPA_RATE) { stats.alpa += 1; continue; } // alpa: jadwal ada, presensi tidak

      const [sIn, sOut] = SHIFT_WINDOW[shift] ?? SHIFT_WINDOW.PAGI;
      const late = rnd() < 0.12;
      const inMins = sIn + (late ? 6 + Math.floor(rnd() * 40) : -8 + Math.floor(rnd() * 12));
      const lateMinutes = Math.max(0, inMins - (sIn + TOLERANCE));
      // Hanya sebagian kecil lupa clock out; sisanya pulang normal (± 20 menit).
      const lupaOut = rnd() < 0.015;
      const outMins = lupaOut ? null : sOut + Math.floor(rnd() * 29) - 6;

      const midnightAbs = (d2n(date) - WIB_OFFSET_MS) / 60000;
      const inAbs = midnightAbs + inMins;
      const outAbs = outMins === null ? null : midnightAbs + outMins;
      if (inAbs > NOW_ABS) { stats.belumMulai += 1; continue; } // shift belum mulai
      // Shift yang belum lewat jam pulang (atau lupa clock out) tidak boleh punya jam pulang —
      // kalau tidak, aplikasi menampilkan orang sudah pulang padahal masih di tengah shift 24 jam.
      const finished = outMins !== null && outAbs !== null && outAbs <= NOW_ABS;
      // Semantik `status` sama dengan aplikasi: 'Terlambat' > (belum pulang ? 'Tepat Waktu' : 'Selesai').
      const status = lateMinutes > 0 ? 'Terlambat' : finished ? 'Selesai' : 'Tepat Waktu';
      const workMinutes = finished ? outMins - inMins : 0;
      const isToday = date === TODAY;
      const recent = d2n(date) > d2n(addDays(TODAY, -21));
      const validation = isToday
        ? (rnd() < 0.75 ? 'Menunggu' : 'Valid')
        : recent
          ? (rnd() < 0.45 ? 'Menunggu' : rnd() < 0.97 ? 'Valid' : 'Ditolak')
          : (rnd() < 0.985 ? 'Valid' : 'Ditolak');
      if (validation === 'Ditolak') stats.ditolak += 1;
      if (validation === 'Menunggu') stats.menunggu += 1;
      if (lateMinutes > 0) stats.terlambat += 1;
      if (lupaOut) stats.lupaOut += 1;
      stats.presensi += 1;
      stats.menitKerja += workMinutes;

      const jitter = () => ((rnd() - 0.5) * 0.0006);
      attendance.push({
        id: `att-sc50-${emp.nik}-${date}`,
        employee_uid: emp.uid,
        attendance_date: date,
        shift_code: shift,
        supervisor_uid: emp.supervisorUid,
        clock_in_time: minutesToTime(inMins),
        clock_in_photo_verified: true,
        clock_in_photo_url: '',
        clock_in_lat: LOCATION.lat + jitter(),
        clock_in_lng: LOCATION.lng + jitter(),
        clock_in_address: LOCATION_NAME,
        clock_in_distance_meters: Math.round((5 + rnd() * 90) * 100) / 100,
        late_minutes: lateMinutes,
        clock_out_time: finished ? minutesToTime(outMins) : null,
        clock_out_photo_verified: finished,
        clock_out_photo_url: '',
        clock_out_lat: finished ? LOCATION.lat + jitter() : null,
        clock_out_lng: finished ? LOCATION.lng + jitter() : null,
        clock_out_address: finished ? LOCATION_NAME : '',
        work_minutes: workMinutes,
        status,
        admin_validation_status: validation,
        admin_validation_notes: validation === 'Ditolak' ? 'Foto presensi buram, wajib absen ulang.' : '',
        validated_by: validation === 'Menunggu' ? '' : ADMIN_NAME,
        validated_at: validation === 'Menunggu' ? null : `${addDays(date, 1)}T02:00:00+00:00`,
      });
    }
  }

  // Uji kewajaran sebelum menyentuh database: jadwal & presensi harus konsisten.
  const scheduleKeys = new Set(schedules.map((s) => `${s.employee_uid}|${s.schedule_date}`));
  for (const a of attendance) {
    if (!scheduleKeys.has(`${a.employee_uid}|${a.attendance_date}`)) {
      throw new Error(`presensi tanpa jadwal: ${a.employee_uid} ${a.attendance_date}`);
    }
    if (!/^\d{2}:\d{2}:\d{2}$/.test(a.clock_in_time)) throw new Error(`jam masuk tidak valid: ${a.id}`);
    if ((a.clock_out_time === null) !== (a.work_minutes === 0)) {
      throw new Error(`jam pulang/menit kerja tidak konsisten: ${a.id}`);
    }
    if (a.clock_out_time === null && a.status === 'Selesai') throw new Error(`status Selesai tanpa jam pulang: ${a.id}`);
    if (a.clock_out_time !== null && a.status === 'Tepat Waktu') throw new Error(`status Tepat Waktu padahal sudah pulang: ${a.id}`);
    if (a.status === 'Tepat Waktu' && a.late_minutes > 0) throw new Error(`terlambat tapi status Tepat Waktu: ${a.id}`);
    if (a.work_minutes > 0 && a.work_minutes < 60) throw new Error(`durasi kerja terlalu pendek: ${a.id} -> ${a.work_minutes}`);
    if (a.attendance_date > TODAY) throw new Error(`presensi melewati hari ini: ${a.id}`);
  }

  const dataset = {
    generatedAt: new Date().toISOString(),
    today: TODAY,
    dataStart: DATA_START,
    passwords: { accounts: PASSWORD },
    targets: { security: TARGET_SECURITY, cleaning: TARGET_CLEANING },
    salary: { security: SALARY_SECURITY, cleaning: SALARY_CLEANING },
    stats,
    employees,
    employee_profiles: profiles,
    user_payroll_configs: configs,
    schedules,
    attendance_records: attendance,
  };

  // ---- ringkasan + uji kewajaran (gagal = hentikan sebelum menyentuh database)
  const divOfUid = Object.fromEntries(employees.map((e) => [e.uid, e.division_id]));
  const targetOfUid = Object.fromEntries(employees.map((e) => [e.uid, e.division_id === 'div-sec' ? TARGET_SECURITY : TARGET_CLEANING]));
  const perDivision = {};
  for (const e of employees) {
    const d = (perDivision[e.division_id] ??= { karyawan: 0, jadwal: 0, presensi: 0 });
    d.karyawan += 1;
  }
  for (const s of schedules) perDivision[divOfUid[s.employee_uid]].jadwal += 1;
  for (const a of attendance) perDivision[divOfUid[a.employee_uid]].presensi += 1;

  const perShift = {};
  for (const s of schedules) perShift[s.shift_code] = (perShift[s.shift_code] || 0) + 1;

  // Slip gaji: hari hadir per karyawan per bulan vs target (cap di target, sama seperti aplikasi).
  const perMonth = {};
  for (const a of attendance) {
    if (a.admin_validation_status === 'Ditolak') continue;
    const key = `${a.employee_uid}|${a.attendance_date.slice(0, 7)}`;
    (perMonth[key] ??= new Set()).add(a.attendance_date);
  }
  const bulanRingkas = {};
  for (const [key, dates] of Object.entries(perMonth)) {
    const [uid, month] = key.split('|');
    const target = targetOfUid[uid];
    const bucket = (bulanRingkas[`${divOfUid[uid]}|${month}`] ??= { karyawan: 0, penuh: 0, minHari: 99, maxHari: 0 });
    bucket.karyawan += 1;
    bucket.minHari = Math.min(bucket.minHari, dates.size);
    bucket.maxHari = Math.max(bucket.maxHari, dates.size);
    if (Math.min(dates.size, target) >= target) bucket.penuh += 1;
  }
  const slipPenuh = Object.values(bulanRingkas).reduce((sum, b) => sum + b.penuh, 0);
  const slipTotal = Object.values(bulanRingkas).reduce((sum, b) => sum + b.karyawan, 0);

  mkdirSync(TMP, { recursive: true });
  const json = JSON.stringify(dataset);
  writeFileSync(DATASET_FILE, json);
  console.log(`dataset tersimpan: ${DATASET_FILE} (${(json.length / 1e6).toFixed(1)} MB)`);
  console.log(JSON.stringify({
    hariIni: TODAY,
    periode: `${DATA_START} → ${TODAY}`,
    karyawan: employees.length,
    security: perDivision['div-sec'],
    cleaning: perDivision['div-cs'],
    perShift,
    slipGajiPenuh: `${slipPenuh}/${slipTotal} (${((slipPenuh / Math.max(1, slipTotal)) * 100).toFixed(1)}%)`,
    presensi: attendance.length,
    jadwal: schedules.length,
    stats: {
      terlambat: stats.terlambat,
      alpa: stats.alpa,
      lupaClockOut: stats.lupaOut,
      ditolak: stats.ditolak,
      menungguValidasi: stats.menunggu,
      shiftBelumMulai: stats.belumMulai,
      totalJamKerja: Math.round(stats.menitKerja / 60),
    },
  }, null, 1));
  return dataset;
}

function loadDataset() {
  return JSON.parse(readFileSync(DATASET_FILE, 'utf8'));
}

// ---------------------------------------------------------------------------
// MASTER — perbaiki katalog shift & aturan shift divisi
// ---------------------------------------------------------------------------
/** Satu baris `division_shift_rules`; kunci seragam karena PostgREST menuntutnya. */
const shiftRule = (id, divisionId, shiftCode, isDefault, from = null, to = null) => ({
  id,
  division_id: divisionId,
  shift_code: shiftCode,
  is_default: isDefault,
  custom_start_time: from,
  custom_end_time: to,
  late_in_minutes: from ? TOLERANCE : null,
});

const DIVISION_SHIFT_RULES = [
  shiftRule('div-sec_SECURITY24', 'div-sec', 'SECURITY24', true),
  // Cleaning Service memakai jam kerja sendiri: Pagi 06:00–14:00 & Sore 14:00–22:00
  // (bawaan aplikasi 07:00–15:00 / 15:00–23:00; jam divisi inilah yang dipakai UI).
  shiftRule('div-cs_PAGI', 'div-cs', 'PAGI', true, shiftTime('PAGI', 0), shiftTime('PAGI', 1)),
  shiftRule('div-cs_SIANG', 'div-cs', 'SIANG', false, shiftTime('SIANG', 0), shiftTime('SIANG', 1)),
];

async function pulihkanMaster(api) {
  // PAGI & SIANG dipakai Cleaning Service → munculkan lagi di katalog shift HRD.
  await api.patch('shift_templates', 'code=in.(PAGI,SIANG)', { is_hidden: false });
  // Aturan shift per divisi (validasi UI: shift karyawan harus diizinkan divisinya).
  await api.insert('division_shift_rules', DIVISION_SHIFT_RULES, 'id');
  console.log('master: shift_templates PAGI/SIANG tampil · division_shift_rules div-sec/div-cs siap');
}

// ---------------------------------------------------------------------------
// WIPE — hapus hanya data milik 50 karyawan ini
// ---------------------------------------------------------------------------
/** Tabel berisi baris milik karyawan: dihapus sebelum baris `employees`.
 *  Entri ketiga = kolom tanggal; dihapus per bulan agar tiap pernyataan kecil
 *  (Postgres di proyek demo membatalkan pernyataan yang melewati statement timeout). */
const WIPE_TABLES = [
  ['payslips', 'employee_uid', 'period_key'],
  ['employee_period_incomes', 'employee_uid', 'period_key'],
  ['payroll_payouts', 'employee_uid', 'period_key'],
  ['employee_documents', 'employee_uid', null],
  ['employee_contracts', 'employee_uid', null],
  ['leave_requests', 'employee_uid', 'start_date'],
  ['overtime_requests', 'employee_uid', 'overtime_date'],
  ['shift_swap_requests', 'employee_uid', 'swap_date'],
  ['schedules', 'employee_uid', 'schedule_date'],
  ['attendance_records', 'employee_uid', 'attendance_date'],
  ['user_payroll_configs', 'employee_uid', null],
  ['employee_profiles', 'uid', null],
  ['employees', 'uid', null],
];

/** Rentang [awal, akhir] tiap bulan pada periode data. */
function monthWindows() {
  const out = [];
  let y = +DATA_START.slice(0, 4);
  let m = +DATA_START.slice(5, 7);
  const lastY = +TODAY.slice(0, 4);
  const lastM = +TODAY.slice(5, 7);
  while (y < lastY || (y === lastY && m <= lastM)) {
    out.push([`${y}-${pad(m)}-01`, n2d(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 0))]);
    if (m === 12) { y += 1; m = 1; } else m += 1;
  }
  return out;
}

const MONTHS = monthWindows();

async function wipe(api, dataset) {
  const list = dataset.employees.map((e) => e.uid).join(',');
  for (const [table, column, dateColumn] of WIPE_TABLES) {
    let jumlah = 0;
    if (!dateColumn) {
      const filter = `${column}=in.(${list})`;
      jumlah = await api.count(table, filter);
      if (jumlah > 0) await api.del(table, filter);
    } else {
      // Kolom tanggal bisa berupa DATE (schedules/presensi) atau CHAR(7) 'YYYY-MM' (payroll).
      const chunks = dateColumn.endsWith('_key')
        ? MONTHS.map(([from]) => [from.slice(0, 7), from.slice(0, 7)])
        : MONTHS;
      let sisa = 0;
      for (const [from, to] of chunks) {
        const filter = `${column}=in.(${list})&${dateColumn}=gte.${from}&${dateColumn}=lte.${to}`;
        const n = await api.count(table, filter);
        if (n > 0) await api.del(table, filter);
        sisa += n;
      }
      // Baris di luar rentang periode (mis. dataset lama dengan tanggal lain).
      const restFilter = `${column}=in.(${list})&or=(${dateColumn}.lt.${chunks[0][0]},${dateColumn}.gt.${chunks[chunks.length - 1][1]})`;
      const rest = await api.count(table, restFilter);
      if (rest > 0) await api.del(table, restFilter);
      jumlah = sisa + rest;
    }
    console.log(`wipe ${table}: ${jumlah} baris`);
  }
}

// ---------------------------------------------------------------------------
// INSERT — masukkan dataset (bertahap, bisa diulang)
// ---------------------------------------------------------------------------
const INSERT_ORDER = [
  'employees',
  'employee_profiles',
  'user_payroll_configs',
  'schedules',
  'attendance_records',
];

function groupBy(rows, size) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

async function insert(api, dataset) {
  const total = INSERT_ORDER.reduce((sum, t) => sum + dataset[t].length, 0);
  let done = 0;
  for (const table of INSERT_ORDER) {
    const rows = dataset[table];
    for (const chunk of groupBy(rows, CHUNK)) {
      await api.insert(table, chunk);
      done += chunk.length;
      process.stdout.write(`\r  ${table}: ${done}/${total} baris…`.padEnd(60));
    }
  }
  process.stdout.write('\n');
  console.log('insert selesai');
}

// ---------------------------------------------------------------------------
// VERIFY — hitung ulang dari database
// ---------------------------------------------------------------------------
async function verify(api, dataset) {
  const employees = dataset.employees;
  const uids = employees.map((e) => e.uid);
  const list = uids.join(',');
  const divOf = Object.fromEntries(employees.map((e) => [e.uid, e.division_id]));
  const targetOf = Object.fromEntries(dataset.user_payroll_configs.map((c) => [c.employee_uid, c.work_days_target]));
  const salaryOf = Object.fromEntries(employees.map((e) => [e.uid, Number(e.base_salary)]));

  const keyColumn = { employee_profiles: 'uid', user_payroll_configs: 'employee_uid', schedules: 'employee_uid', attendance_records: 'employee_uid', employees: 'uid' };
  const ringkas = {};
  for (const [table, column] of Object.entries(keyColumn)) {
    ringkas[table] = await api.count(table, `${column}=in.(${list})`);
  }
  ringkas['employees_div-sec'] = await api.count('employees', `uid=in.(${list})&division_id=eq.div-sec`);
  ringkas['employees_div-cs'] = await api.count('employees', `uid=in.(${list})&division_id=eq.div-cs`);
  ringkas['schedules_SECURITY24'] = await api.count('schedules', `employee_uid=in.(${list})&shift_code=eq.SECURITY24`);
  ringkas['schedules_PAGI'] = await api.count('schedules', `employee_uid=in.(${list})&shift_code=eq.PAGI`);
  ringkas['schedules_SIANG'] = await api.count('schedules', `employee_uid=in.(${list})&shift_code=eq.SIANG`);
  ringkas['attendance_validated'] = await api.count('attendance_records', `employee_uid=in.(${list})&admin_validation_status=eq.Valid`);
  ringkas['attendance_terlambat'] = await api.count('attendance_records', `employee_uid=in.(${list})&status=eq.Terlambat`);
  ringkas['attendance_tanpa_pulang'] = await api.count('attendance_records', `employee_uid=in.(${list})&clock_out_time=is.null`);
  ringkas['attendance_hari_ini'] = await api.count('attendance_records', `employee_uid=in.(${list})&attendance_date=eq.${dataset.today}`);
  console.log('jumlah baris:', JSON.stringify(ringkas, null, 1));

  // Jadwal ↔ presensi: selisih = alpa + shift yang belum mulai.
  const jadwal = await api.page('schedules', 'employee_uid,schedule_date,shift_code,patrol_completed', `employee_uid=in.(${list})`, 'employee_uid,schedule_date');
  const presensi = await api.page('attendance_records', 'employee_uid,attendance_date,shift_code,status,work_minutes,admin_validation_status,clock_out_time', `employee_uid=in.(${list})`, 'employee_uid,attendance_date');
  // Paginasi tanpa urutan tetap bisa mengembalikan baris ganda/hilang — pastikan utuh.
  const harapan = {
    tanpaPulang: dataset.attendance_records.filter((a) => a.clock_out_time === null).length,
    terlambat: dataset.attendance_records.filter((a) => a.status === 'Terlambat').length,
    ditolak: dataset.attendance_records.filter((a) => a.admin_validation_status === 'Ditolak').length,
  };
  for (const [nama, terbaca, kolom] of [
    ['schedules', jadwal.length, 'schedules'],
    ['attendance_records', presensi.length, 'attendance_records'],
  ]) {
    if (terbaca !== ringkas[kolom]) throw new Error(`pembacaan ${nama} tidak utuh: ${terbaca} dari ${ringkas[kolom]}`);
  }
  for (const [nama, aktual, harapanNilai] of [
    ['tanpaPulang', presensi.filter((r) => r.clock_out_time === null).length, harapan.tanpaPulang],
    ['terlambat', presensi.filter((r) => r.status === 'Terlambat').length, harapan.terlambat],
    ['ditolak', presensi.filter((r) => r.admin_validation_status === 'Ditolak').length, harapan.ditolak],
  ]) {
    if (aktual !== harapanNilai) throw new Error(`database tidak sama dengan dataset (${nama}): ${aktual} vs ${harapanNilai}`);
  }
  const hadir = new Set(presensi.map((r) => `${r.employee_uid}|${r.attendance_date}`));
  let alpa = 0;
  let patrolSelesai = 0;
  for (const s of jadwal) {
    if (!hadir.has(`${s.employee_uid}|${s.schedule_date}`)) alpa += 1;
    if (s.patrol_completed) patrolSelesai += 1;
  }
  const menitKerja = presensi.reduce((sum, r) => sum + Number(r.work_minutes || 0), 0);
  const jam24 = presensi.filter((r) => r.shift_code === 'SECURITY24' && Number(r.work_minutes) >= 1400).length;

  // Gaji: ulangi perhitungan aplikasi (prorata haris hadir vs target, cap di target).
  const perBulan = {};
  const hariPerKaryawanBulan = {};
  for (const r of presensi) {
    if (r.admin_validation_status === 'Ditolak') continue;
    const key = `${r.employee_uid}|${r.attendance_date.slice(0, 7)}`;
    (hariPerKaryawanBulan[key] ??= new Set()).add(r.attendance_date);
  }
  for (const [key, dates] of Object.entries(hariPerKaryawanBulan)) {
    const [uid, month] = key.split('|');
    const target = targetOf[uid] || 26;
    const hari = Math.min(dates.size, target);
    const bayar = Math.round((salaryOf[uid] * hari) / target);
    const bucket = (perBulan[`${divOf[uid]}|${month}`] ??= { karyawan: 0, penuh: 0, terendah: Infinity, gajiTerendah: Infinity });
    bucket.karyawan += 1;
    if (bayar >= salaryOf[uid]) bucket.penuh += 1;
    bucket.terendah = Math.min(bucket.terendah, hari);
    bucket.gajiTerendah = Math.min(bucket.gajiTerendah, bayar);
  }

  console.log(JSON.stringify({
    selisihJadwalTanpaPresensi: alpa,
    patroliSelesai: patrolSelesai,
    jamKerjaTotal: Math.round(menitKerja / 60),
    presensi24Jam: jam24,
  }, null, 1));
  const bulanKeys = Object.keys(perBulan).sort((a, b) => a.slice(-7).localeCompare(b.slice(-7)));
  console.log('bulan divisi            karyawan  gaji-penuh  hari-terendah  gaji-terendah');
  for (const key of bulanKeys) {
    const b = perBulan[key];
    const [div, month] = key.split('|');
    console.log(
      `${month} ${div.padEnd(8)} ${String(b.karyawan).padStart(8)}  ${String(b.penuh).padStart(10)}  ${String(b.terendah).padStart(13)}  ${String(b.gajiTerendah).padStart(12)}`,
    );
  }
  const bulan = bulanKeys.length;
  const penuh = bulanKeys.reduce((sum, k) => sum + perBulan[k].penuh, 0);
  const karyawanBulan = bulanKeys.reduce((sum, k) => sum + perBulan[k].karyawan, 0);
  console.log(`slip gaji penuh: ${penuh}/${karyawanBulan} slip (${bulan} bulan-data, ${((penuh / Math.max(1, karyawanBulan)) * 100).toFixed(1)}%)`);
}

// ---------------------------------------------------------------------------
// AKUN-SQL — berkas SQL pembuat 50 akun login (auth.users + auth.identities)
// ---------------------------------------------------------------------------
function tulisAkunSql(dataset) {
  const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
  const emails = dataset.employees.map((e) => e.email);
  const emailList = emails.map(q).join(', ');
  const authRows = dataset.employees.map((e) => `  ('00000000-0000-0000-0000-000000000000', ${q(e.uid)}::uuid, 'authenticated', 'authenticated', ${q(e.email)}, crypt(${q(PASSWORD)}, gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE)`);
  const identityRows = dataset.employees.map((e) => `  (${q(e.uid)}::uuid, ${q(e.uid)}::uuid, jsonb_build_object('sub', ${q(e.uid)}, 'email', ${q(e.email)}, 'email_verified', true), 'email', ${q(e.uid)}, NOW(), NOW(), NOW())`);
  const sql = `-- =============================================================================
-- AKUN LOGIN 50 KARYAWAN — SECURITY 24 JAM & CLEANING SERVICE PAGI/SORE
-- =============================================================================
-- Dihasilkan oleh \`node scripts/seed-security-cleaning-50.mjs akun-sql\`.
-- UUID dihitung deterministik dari email (sama dengan baris \`employees\` yang
-- dimasukkan seeder), jadi berkas ini HANYA melengkapi login untuk data itu.
--
-- Kata sandi seluruh akun: ${PASSWORD}
-- Jalankan sekali di Supabase Dashboard -> SQL Editor.
-- Hapus akun ini (\`delete from auth.users where email like '%@demo.sbe.local'\`)
-- bila proyek ini nanti dipakai untuk data sungguhan.
-- Aman dijalankan dua kali (baris dihapus lebih dulu).
-- =============================================================================

BEGIN;

DELETE FROM auth.identities WHERE user_id IN (SELECT id FROM auth.users WHERE email IN (${emailList}));
DELETE FROM auth.users WHERE email IN (${emailList});

INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change, email_change_token_new, is_super_admin
) VALUES
${authRows.join(',\n')}
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.identities (
  id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
) VALUES
${identityRows.join(',\n')}
ON CONFLICT (provider_id, provider) DO NOTHING;

COMMIT;
`;
  mkdirSync(TMP, { recursive: true });
  writeFileSync(AKUN_SQL_FILE, sql);
  console.log(`SQL akun login (${dataset.employees.length} akun) tersimpan: ${AKUN_SQL_FILE}`);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
async function main() {
  const perintah = (process.argv[2] ?? 'all').toLowerCase();
  const butuhApi = ['master', 'wipe', 'insert', 'verify', 'all'].includes(perintah);
  const api = butuhApi ? restApi(await adminToken()) : null;
  const dataset = ['master', 'wipe', 'insert', 'verify', 'all'].includes(perintah) ? loadDataset() : null;

  switch (perintah) {
    case 'build': {
      build();
      break;
    }
    case 'master': {
      await pulihkanMaster(api);
      break;
    }
    case 'wipe': {
      await wipe(api, dataset);
      break;
    }
    case 'insert': {
      await pulihkanMaster(api);
      await wipe(api, dataset);
      await insert(api, dataset);
      break;
    }
    case 'verify': {
      await verify(api, dataset);
      break;
    }
    case 'akun-sql': {
      tulisAkunSql(dataset ?? build());
      break;
    }
    case 'all': {
      build();
      const data = loadDataset();
      await pulihkanMaster(api);
      await wipe(api, data);
      await insert(api, data);
      await verify(api, data);
      tulisAkunSql(data);
      break;
    }
    default:
      throw new Error(`perintah tidak dikenal: ${perintah} (build|master|wipe|insert|verify|akun-sql|all)`);
  }
}

main().catch((err) => {
  console.error(`\nGAGAL: ${err.message}`);
  process.exitCode = 1;
});
