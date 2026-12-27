/**
 * Aturan daftar akun di halaman login.
 *
 * Kartu "Masuk cepat" harus berisi PERSIS akun yang ada di database, jadi
 * jumlahnya sama dengan baris tabel `employees`: satu akun HRD di database =
 * satu kartu, 50 akun = 50 kartu. Daftar akun demo bawaan berkas frontend hanya
 * dipakai sebagai cadangan ketika RPC `public.login_directory()`
 * (supabase/22-login-directory.sql) belum dipasang atau gagal dibaca.
 *
 * Berkas ini bebas React supaya aturannya bisa diuji tanpa merender halaman
 * (lihat `loginDirectory.test.ts`).
 */
import { DEMO_ACCOUNTS, DEMO_EMAIL_DOMAIN, DEMO_ROLE_ORDER, type DemoRole } from '@/demo/demoAccounts';
import { DEMO_SEEDED_ACCOUNTS } from '@/demo/demoSeededAccounts';

export interface LoginCard {
  email: string;
  name: string;
  role: DemoRole;
  division: string;
  position: string;
  /** Kosong untuk akun dari database: NIK tidak dibuka ke halaman login. */
  nik: string;
  active: boolean;
  resignDate: string | null;
  /** true = kata sandinya kata sandi demo bersama, jadi kartu bisa sekali klik masuk. */
  demoPassword: boolean;
  /**
   * false = barisnya ada di tabel employees tetapi belum punya akun di
   * `auth.users` (mis. data seeder yang akun login-nya belum ditempel), jadi
   * kartunya tidak boleh dicoba — login pasti ditolak "Email atau kata sandi salah".
   */
  hasLogin: boolean;
}

/** Baris hasil RPC `public.login_directory()` — tanpa NIK, gaji, alamat, dan foto. */
export interface LoginDirectoryRow {
  email: string;
  name: string;
  role: string;
  position: string;
  division: string | null;
  is_active: boolean;
  /** Kolom tambahan supabase/22-login-directory.sql; RPC versi lama tidak punya. */
  has_login?: boolean;
}

/** Daftar akun demo bawaan (50 akun awal + 20 hasil seeder skenario 2 tahun). */
export const DEMO_CARDS: LoginCard[] = [...DEMO_ACCOUNTS, ...DEMO_SEEDED_ACCOUNTS].map((account) => ({
  email: account.email,
  name: account.name,
  role: account.role,
  division: account.division,
  position: account.position,
  nik: account.nik,
  active: account.active,
  resignDate: account.resignDate,
  demoPassword: true,
  hasLogin: true,
}));

/**
 * Satu baris database menjadi satu kartu. Akun berdomain demo memakai kata sandi
 * demo bersama (bisa sekali klik); akun lain mengisi email lalu meminta kata
 * sandi karena sandinya tidak diketahui halaman login.
 */
export function cardFromDirectoryRow(row: LoginDirectoryRow): LoginCard {
  const email = (row?.email ?? '').trim().toLowerCase();
  const role = row?.role ?? '';
  return {
    email,
    name: row?.name || email,
    role: (DEMO_ROLE_ORDER as string[]).includes(role) ? (role as DemoRole) : 'employee',
    division: row?.division ?? '',
    position: row?.position ?? '',
    nik: '',
    active: row?.is_active !== false,
    resignDate: null,
    demoPassword: email.endsWith(`@${DEMO_EMAIL_DOMAIN}`),
    // RPC versi lama belum mengirim has_login: anggap punya akun login supaya
    // kartu lama tetap bisa dicoba seperti sebelumnya.
    hasLogin: row?.has_login !== false,
  };
}

/**
 * Label keadaan kartu. Daftar akun yang belum punya akun login didahulukan
 * supaya pengguna tidak mengira satu klik gagal karena sandinya salah.
 */
export function loginBadgeLabel(card: LoginCard): string {
  if (!card.hasLogin) {
    return 'Belum ada akun login';
  }
  return card.active ? '' : inactiveBadgeLabel(card);
}

/** Jumlah kartu yang barisnya ada di employees tetapi belum punya akun auth.users. */
export function countCardsWithoutLogin(cards: LoginCard[]): number {
  return cards.filter((card) => !card.hasLogin).length;
}

/** Muat balasan RPC apa pun menjadi daftar kartu; balasan tak terduga = daftar kosong. */
export function loginCardsFromDirectory(data: unknown): LoginCard[] {
  if (!Array.isArray(data)) {
    return [];
  }
  return data.map((row) => cardFromDirectoryRow(row as LoginDirectoryRow));
}

/** Label kartu yang tidak aktif: demo tahu tanggal keluarnya, database tidak. */
export function inactiveBadgeLabel(card: LoginCard): string {
  return card.resignDate ? 'Keluar' : 'Nonaktif';
}

/**
 * Panduan untuk pesan galat RPC. PostgREST membalas PGRST202 "in the schema
 * cache" baik saat fungsinya belum dibuat maupun saat cache-nya belum dimuat
 * ulang, jadi pesan itu yang diberi arahan paling spesifik.
 */
export function loginDirectoryErrorHint(message: string): string {
  const lower = (message ?? '').toLowerCase();
  const missingFunction =
    lower.includes('schema cache') ||
    lower.includes('pgrst202') ||
    lower.includes('could not find the function');
  if (missingFunction) {
    return "Fungsi public.login_directory belum dikenal project ini. Jalankan supabase/22-login-directory.sql di SQL Editor project yang sama dengan NEXT_PUBLIC_SUPABASE_URL, lalu tekan tombol muat ulang. Sudah dijalankan tetapi pesannya sama? Jalankan notify pgrst, 'reload schema'; atau tunggu sekitar 10 detik.";
  }
  return 'Periksa koneksi dan nilai NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY, lalu tekan tombol muat ulang.';
}

export type LoginCardSource = 'database' | 'demo' | 'none';

/**
 * Kartu mana yang boleh tampil. Daftar demo TIDAK PERNAH menggantikan database
 * secara diam-diam: kalau RPC gagal, kartu kosong dan pengguna harus menekan
 * "Tampilkan daftar akun demo". Tanpa ini, halaman login menampilkan akun demo
 * yang tidak ada di database — termasuk badge "Keluar" untuk orang yang tidak
 * pernah bekerja di sana.
 */
export function resolveLoginCards(
  directory: LoginCard[] | null,
  showDemoFallback: boolean,
): { cards: LoginCard[]; source: LoginCardSource } {
  if (directory !== null) {
    return { cards: directory, source: 'database' };
  }
  return showDemoFallback ? { cards: DEMO_CARDS, source: 'demo' } : { cards: [], source: 'none' };
}
