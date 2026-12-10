/**
 * DAFTAR AKUN DEMO (50 akun) — aplikasi DEMO PT Sinar Bunga Mas.
 *
 * Berkas ini adalah SATU-SATUNYA sumber kebenaran daftar akun demo:
 *   1. UI login (src/shared/LoginView.tsx) menampilkan tombolnya.
 *   2. `scripts/generate-demo-sql.mjs` men-generate `supabase/04-demo-accounts.sql`
 *      dari daftar ini, sehingga tombol login dan baris database selalu sinkron.
 *
 * Semua akun memakai SATU kata sandi demo (lihat DEMO_PASSWORD). Nilai turunan
 * (NIK, kartu identitas, rekening, tunjangan, shift) dihitung deterministik dari
 * urutan seed supaya berkas ini tetap ringkas dan tidak pernah berubah acak.
 *
 * PENTING: berkas ini HARUS bebas dari impor lain (dipakai oleh skrip Node).
 */

export type DemoRole = 'hrd' | 'supervisor' | 'employee';
export type DemoDivision = 'HRD' | 'Security' | 'Cleaning Service' | 'Operasional' | 'Keuangan';
export type DemoGender = 'Laki-laki' | 'Perempuan';
export type DemoMaritalStatus = 'Belum Menikah' | 'Menikah';
export type DemoContractType = 'PKWT' | 'PKO' | 'PKWTT';
export type DemoEducation = 'SMA/SMK' | 'D3' | 'S1';

export const DEMO_EMAIL_DOMAIN = 'demo.sbe.local';
export const DEMO_PASSWORD = 'DemoSbe2026!';
/** Akun yang dipromosikan sebagai administrator utama (padanan bootstrap admin). */
export const DEMO_BOOTSTRAP_ADMIN_EMAIL = `admin@${DEMO_EMAIL_DOMAIN}`;

export interface DemoAccount {
  email: string;
  /** Bagian sebelum "@" — dipakai sebagai label pendek di tombol login. */
  local: string;
  name: string;
  role: DemoRole;
  division: DemoDivision;
  position: string;
  shiftCode: string;
  nik: string;
  supervisorEmail: string | null;
  attendanceExempt: boolean;
  joinDate: string;
  contractType: DemoContractType;
  contractEnd: string;
  baseSalary: number;
  positionAllowance: number;
  mealTransportAllowance: number;
  leaveQuota: number;
  gender: DemoGender;
  maritalStatus: DemoMaritalStatus;
  childrenCount: number;
  dependentsOthers: number;
  education: DemoEducation;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  ktpNumber: string;
  kkNumber: string;
  npwpNumber: string;
  phone: string;
  address: string;
  birthPlace: string;
  birthDate: string;
  motherName: string;
}

/** Bibit ringkas; sisanya diturunkan oleh buildAccounts(). */
interface DemoSeedRow {
  email: string;
  name: string;
  position: string;
  role: DemoRole;
  division: DemoDivision;
  gender: DemoGender;
  joinDate: string;
  contractType: DemoContractType;
  baseSalary: number;
}

const SEED: DemoSeedRow[] = [
  // ---------------------------------------------------------------- HRD (4)
  // Staf kantor: `attendance_exempt = true` (tidak wajib presensi).
  { email: 'admin', name: 'Fikri Ramadhan', position: 'Manajer HRD', role: 'hrd', division: 'HRD', gender: 'Laki-laki', joinDate: '2021-02-01', contractType: 'PKWTT', baseSalary: 9500000 },
  { email: 'hrd.payroll', name: 'Dewi Anggraini', position: 'Staf Payroll', role: 'hrd', division: 'HRD', gender: 'Perempuan', joinDate: '2022-03-14', contractType: 'PKWTT', baseSalary: 6500000 },
  { email: 'hrd.rekrutmen', name: 'Rizky Pratama', position: 'Staf Rekrutmen', role: 'hrd', division: 'HRD', gender: 'Laki-laki', joinDate: '2023-07-03', contractType: 'PKWT', baseSalary: 6000000 },
  { email: 'hrd.umum', name: 'Sari Wulandari', position: 'Staf Umum & GA', role: 'hrd', division: 'HRD', gender: 'Perempuan', joinDate: '2023-01-09', contractType: 'PKWT', baseSalary: 5800000 },
  // ------------------------------------------------------- Supervisor (6)
  { email: 'spv.security1', name: 'Bambang Sutrisno', position: 'Koordinator Security', role: 'supervisor', division: 'Security', gender: 'Laki-laki', joinDate: '2020-06-15', contractType: 'PKWTT', baseSalary: 5800000 },
  { email: 'spv.security2', name: 'Agus Salim', position: 'Koordinator Security', role: 'supervisor', division: 'Security', gender: 'Laki-laki', joinDate: '2022-02-01', contractType: 'PKWT', baseSalary: 5500000 },
  { email: 'spv.cs1', name: 'Nurhayati', position: 'Koordinator Cleaning Service', role: 'supervisor', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2021-05-10', contractType: 'PKWTT', baseSalary: 5200000 },
  { email: 'spv.ops1', name: 'Hendra Gunawan', position: 'Koordinator Operasional', role: 'supervisor', division: 'Operasional', gender: 'Laki-laki', joinDate: '2020-01-06', contractType: 'PKWTT', baseSalary: 6000000 },
  { email: 'spv.ops2', name: 'Yusuf Maulana', position: 'Koordinator Operasional', role: 'supervisor', division: 'Operasional', gender: 'Laki-laki', joinDate: '2022-08-01', contractType: 'PKWT', baseSalary: 5700000 },
  { email: 'spv.fin1', name: 'Ratna Sari Dewi', position: 'Koordinator Keuangan', role: 'supervisor', division: 'Keuangan', gender: 'Perempuan', joinDate: '2021-09-01', contractType: 'PKWTT', baseSalary: 6200000 },
  // -------------------------------------------- Karyawan — Security (12)
  { email: 'kry.101', name: 'Slamet Riyadi', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2022-04-01', contractType: 'PKWT', baseSalary: 4400000 },
  { email: 'kry.102', name: 'Joko Susilo', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2022-06-13', contractType: 'PKWT', baseSalary: 4400000 },
  { email: 'kry.103', name: 'Ahmad Fauzi', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2023-01-16', contractType: 'PKWT', baseSalary: 4400000 },
  { email: 'kry.104', name: 'Budi Santoso', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2023-03-06', contractType: 'PKWT', baseSalary: 4400000 },
  { email: 'kry.105', name: 'Dedi Kurniawan', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2023-08-01', contractType: 'PKO', baseSalary: 4300000 },
  { email: 'kry.106', name: 'Eko Prasetyo', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2024-02-05', contractType: 'PKWT', baseSalary: 4400000 },
  { email: 'kry.107', name: 'Farid Maulana', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2024-05-02', contractType: 'PKWT', baseSalary: 4400000 },
  { email: 'kry.108', name: 'Gunawan Wibisono', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2024-09-02', contractType: 'PKWT', baseSalary: 4400000 },
  { email: 'kry.109', name: 'Heri Setiawan', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2025-01-06', contractType: 'PKWT', baseSalary: 4500000 },
  { email: 'kry.110', name: 'Irfan Hidayat', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2025-03-03', contractType: 'PKWT', baseSalary: 4500000 },
  { email: 'kry.111', name: 'Jaka Permana', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2025-07-07', contractType: 'PKWT', baseSalary: 4500000 },
  { email: 'kry.112', name: 'Kurnia Sandi', position: 'Anggota Security', role: 'employee', division: 'Security', gender: 'Laki-laki', joinDate: '2025-10-06', contractType: 'PKWT', baseSalary: 4500000 },
  // ------------------------------------ Karyawan — Cleaning Service (9)
  { email: 'kry.113', name: 'Lestari Ningsih', position: 'Petugas Cleaning Service', role: 'employee', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2022-05-09', contractType: 'PKWT', baseSalary: 4200000 },
  { email: 'kry.114', name: 'Murni Astuti', position: 'Petugas Cleaning Service', role: 'employee', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2022-11-01', contractType: 'PKWT', baseSalary: 4200000 },
  { email: 'kry.115', name: 'Novi Rahmawati', position: 'Petugas Cleaning Service', role: 'employee', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2023-04-03', contractType: 'PKWT', baseSalary: 4200000 },
  { email: 'kry.116', name: 'Padmi Suryani', position: 'Petugas Cleaning Service', role: 'employee', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2023-09-04', contractType: 'PKWT', baseSalary: 4200000 },
  { email: 'kry.117', name: 'Qori Amelia', position: 'Petugas Cleaning Service', role: 'employee', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2024-01-08', contractType: 'PKO', baseSalary: 4100000 },
  { email: 'kry.118', name: 'Rina Marlina', position: 'Petugas Cleaning Service', role: 'employee', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2024-06-03', contractType: 'PKWT', baseSalary: 4300000 },
  { email: 'kry.119', name: 'Siti Aminah', position: 'Petugas Cleaning Service', role: 'employee', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2024-11-04', contractType: 'PKWT', baseSalary: 4300000 },
  { email: 'kry.120', name: 'Tuti Herawati', position: 'Petugas Cleaning Service', role: 'employee', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2025-04-07', contractType: 'PKWT', baseSalary: 4300000 },
  { email: 'kry.121', name: 'Umi Kalsum', position: 'Petugas Cleaning Service', role: 'employee', division: 'Cleaning Service', gender: 'Perempuan', joinDate: '2025-08-04', contractType: 'PKWT', baseSalary: 4300000 },
  // -------------------------------------- Karyawan — Operasional (13)
  { email: 'kry.122', name: 'Vina Oktaviani', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Perempuan', joinDate: '2022-03-07', contractType: 'PKWT', baseSalary: 4600000 },
  { email: 'kry.123', name: 'Wahyu Setiadi', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Laki-laki', joinDate: '2022-09-05', contractType: 'PKWT', baseSalary: 4600000 },
  { email: 'kry.124', name: 'Xaverius Sitorus', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Laki-laki', joinDate: '2023-02-06', contractType: 'PKWT', baseSalary: 4600000 },
  { email: 'kry.125', name: 'Yudi Hartono', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Laki-laki', joinDate: '2023-06-05', contractType: 'PKWT', baseSalary: 4600000 },
  { email: 'kry.126', name: 'Zainal Abidin', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Laki-laki', joinDate: '2023-10-02', contractType: 'PKWT', baseSalary: 4600000 },
  { email: 'kry.127', name: 'Ade Saputra', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Laki-laki', joinDate: '2024-02-05', contractType: 'PKWT', baseSalary: 4700000 },
  { email: 'kry.128', name: 'Bayu Nugroho', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Laki-laki', joinDate: '2024-05-06', contractType: 'PKWT', baseSalary: 4700000 },
  { email: 'kry.129', name: 'Citra Ayu Lestari', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Perempuan', joinDate: '2024-08-05', contractType: 'PKWT', baseSalary: 4700000 },
  { email: 'kry.130', name: 'Dwi Handoko', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Laki-laki', joinDate: '2024-12-02', contractType: 'PKO', baseSalary: 4500000 },
  { email: 'kry.131', name: 'Erna Susanti', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Perempuan', joinDate: '2025-02-03', contractType: 'PKWT', baseSalary: 4700000 },
  { email: 'kry.132', name: 'Fajar Ramadhan', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Laki-laki', joinDate: '2025-06-02', contractType: 'PKWT', baseSalary: 4700000 },
  { email: 'kry.133', name: 'Gilang Saputra', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Laki-laki', joinDate: '2025-09-01', contractType: 'PKWT', baseSalary: 4700000 },
  { email: 'kry.134', name: 'Hana Pertiwi', position: 'Staf Operasional', role: 'employee', division: 'Operasional', gender: 'Perempuan', joinDate: '2025-11-03', contractType: 'PKWT', baseSalary: 4700000 },
  // ---------------------------------------- Karyawan — Keuangan (6)
  { email: 'kry.135', name: 'Indah Permata Sari', position: 'Staf Keuangan', role: 'employee', division: 'Keuangan', gender: 'Perempuan', joinDate: '2022-07-04', contractType: 'PKWT', baseSalary: 5000000 },
  { email: 'kry.136', name: 'Joni Iskandar', position: 'Staf Keuangan', role: 'employee', division: 'Keuangan', gender: 'Laki-laki', joinDate: '2023-03-06', contractType: 'PKWT', baseSalary: 5000000 },
  { email: 'kry.137', name: 'Kartika Dewi', position: 'Staf Keuangan', role: 'employee', division: 'Keuangan', gender: 'Perempuan', joinDate: '2023-11-06', contractType: 'PKWT', baseSalary: 5000000 },
  { email: 'kry.138', name: 'Lukman Hakim', position: 'Staf Keuangan', role: 'employee', division: 'Keuangan', gender: 'Laki-laki', joinDate: '2024-04-01', contractType: 'PKWT', baseSalary: 5100000 },
  { email: 'kry.139', name: 'Mega Wulandari', position: 'Staf Keuangan', role: 'employee', division: 'Keuangan', gender: 'Perempuan', joinDate: '2025-05-05', contractType: 'PKWT', baseSalary: 5100000 },
  { email: 'kry.140', name: 'Nanda Pratama', position: 'Staf Keuangan', role: 'employee', division: 'Keuangan', gender: 'Laki-laki', joinDate: '2025-12-01', contractType: 'PKWT', baseSalary: 5100000 },
];

const DIVISION_PREFIX: Record<DemoDivision, string> = {
  HRD: 'HRD',
  Security: 'SEC',
  'Cleaning Service': 'CLN',
  Operasional: 'OPS',
  Keuangan: 'FIN',
};

/** Shift default per divisi (divariasikan ringan agar demo presensi terasa hidup). */
const SHIFT_BY_DIVISION: Record<DemoDivision, (indexInDivision: number) => string> = {
  HRD: () => 'REGULER',
  Security: (i) => (i % 6 === 3 ? 'PAGI' : i % 6 === 4 ? 'SIANG' : i % 6 === 5 ? 'MALAM' : 'SECURITY24'),
  'Cleaning Service': (i) => (i % 3 === 2 ? 'REGULER' : 'PAGI'),
  Operasional: (i) => (i % 4 === 3 ? 'SIANG' : 'REGULER'),
  Keuangan: () => 'REGULER',
};

const DEMO_BANKS = ['BCA', 'Mandiri', 'BRI', 'BNI'];
const DEMO_BIRTH_PLACES = ['Jakarta', 'Bogor', 'Bekasi', 'Depok', 'Tangerang'];
const DEMO_MOTHERS = ['Siti Rahayu', 'Sri Lestari', 'Yuliana', 'Kartini', 'Sulastri'];
const DEMO_EDUCATION: DemoEducation[] = ['SMA/SMK', 'D3', 'S1'];

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

function addYears(isoDate: string, years: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.toISOString().slice(0, 10);
}

/** Menurunkan 50 akun lengkap dari seed ringkas (deterministik). */
function buildAccounts(): DemoAccount[] {
  const supervisorsByDivision = new Map<DemoDivision, string[]>();
  for (const row of SEED) {
    if (row.role !== 'supervisor') continue;
    const list = supervisorsByDivision.get(row.division) ?? [];
    list.push(row.email);
    supervisorsByDivision.set(row.division, list);
  }

  const usedByDivision = new Map<DemoDivision, number>();

  return SEED.map((row, index) => {
    const indexInDivision = usedByDivision.get(row.division) ?? 0;
    usedByDivision.set(row.division, indexInDivision + 1);

    const supervisors = supervisorsByDivision.get(row.division) ?? [];
    const married = index % 3 === 0;
    const childrenCount = married ? index % 3 : 0;
    const role = row.role;

    return {
      email: `${row.email}@${DEMO_EMAIL_DOMAIN}`,
      local: row.email,
      name: row.name,
      role,
      division: row.division,
      position: row.position,
      shiftCode: SHIFT_BY_DIVISION[row.division](indexInDivision),
      nik: `${DIVISION_PREFIX[row.division]}-${pad(indexInDivision + 1, 4)}`,
      supervisorEmail:
        role === 'employee' && supervisors.length > 0
          ? `${supervisors[indexInDivision % supervisors.length]}@${DEMO_EMAIL_DOMAIN}`
          : null,
      attendanceExempt: role === 'hrd',
      joinDate: row.joinDate,
      contractType: row.contractType,
      contractEnd: addYears(row.joinDate, row.contractType === 'PKWTT' ? 5 : row.contractType === 'PKWT' ? 2 : 1),
      baseSalary: row.baseSalary,
      positionAllowance:
        role === 'hrd' ? (row.position.startsWith('Manajer') ? 2500000 : 500000) : role === 'supervisor' ? 1200000 : 350000,
      mealTransportAllowance: role === 'hrd' ? 750000 : role === 'supervisor' ? 700000 : 650000,
      leaveQuota: 12,
      gender: row.gender,
      maritalStatus: married ? 'Menikah' : 'Belum Menikah',
      childrenCount,
      dependentsOthers: index % 2,
      education: DEMO_EDUCATION[index % DEMO_EDUCATION.length],
      bankName: DEMO_BANKS[index % DEMO_BANKS.length],
      bankAccountName: row.name.toUpperCase(),
      bankAccountNumber: String(1000000000 + index * 1234567),
      ktpNumber: `3174${pad(400000000 + index * 1234567, 12)}`,
      kkNumber: `3174${pad(500000000 + index * 7654321, 12)}`,
      npwpNumber: index % 2 === 0 ? '' : `09${pad(1234567890123 + index * 131, 13)}`,
      phone: `0812${pad(34567890 + index * 137, 8)}`,
      address: `Jl. Merdeka No. ${index + 1}, Jakarta Pusat`,
      birthPlace: DEMO_BIRTH_PLACES[index % DEMO_BIRTH_PLACES.length],
      birthDate: `${1975 + (index % 25)}-${pad(1 + (index % 12), 2)}-${pad(1 + (index % 27), 2)}`,
      motherName: DEMO_MOTHERS[index % DEMO_MOTHERS.length],
    };
  });
}

export const DEMO_ACCOUNTS: DemoAccount[] = buildAccounts();

export const DEMO_ROLE_ORDER: DemoRole[] = ['hrd', 'supervisor', 'employee'];

export const DEMO_ROLE_LABELS: Record<DemoRole, string> = {
  hrd: 'HRD / Admin',
  supervisor: 'Supervisor',
  employee: 'Karyawan',
};


