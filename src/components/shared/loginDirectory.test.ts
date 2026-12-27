import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEMO_CARDS,
  cardFromDirectoryRow,
  countCardsWithoutLogin,
  inactiveBadgeLabel,
  loginBadgeLabel,
  loginCardsFromDirectory,
  loginDirectoryErrorHint,
  resolveLoginCards,
} from './loginDirectory';

test('login directory: hitung kartu yang belum punya akun login', () => {
  const cards = loginCardsFromDirectory([
    { email: 'admin@demo.sbe.local', name: 'Admin', role: 'hrd', position: 'Admin', division: 'HRD', is_active: true, has_login: true },
    { email: 'cs.01@demo.sbe.local', name: 'Satu', role: 'employee', position: 'Petugas', division: 'CS', is_active: true, has_login: false },
    { email: 'cs.02@demo.sbe.local', name: 'Dua', role: 'employee', position: 'Petugas', division: 'CS', is_active: true, has_login: false },
  ]);

  assert.equal(countCardsWithoutLogin(cards), 2);
  assert.equal(countCardsWithoutLogin(DEMO_CARDS), 0);
});

test('login directory: baris employees tanpa akun login ditandai, bukan dicoba', () => {
  const card = cardFromDirectoryRow({
    email: 'cs.08@demo.sbe.local',
    name: 'Tuti Alawiyah',
    role: 'employee',
    position: 'Petugas Kebersihan',
    division: 'Cleaning Service',
    is_active: true,
    has_login: false,
  });

  assert.equal(card.hasLogin, false);
  assert.equal(loginBadgeLabel(card), 'Belum ada akun login');
});

test('login directory: RPC versi lama tanpa kolom has_login tetap bisa dicoba', () => {
  const card = cardFromDirectoryRow({
    email: 'admin@demo.sbe.local',
    name: 'Admin HRD',
    role: 'hrd',
    position: 'Admin HRD',
    division: 'HRD',
    is_active: true,
  });

  assert.equal(card.hasLogin, true);
  assert.equal(loginBadgeLabel(card), '');
});

test('login directory: badge Keluar/Nonaktif hanya untuk akun yang tidak aktif', () => {
  const nonaktif = cardFromDirectoryRow({
    email: 'cs.09@demo.sbe.local',
    name: 'Mantan Petugas',
    role: 'employee',
    position: 'Petugas Kebersihan',
    division: 'Cleaning Service',
    is_active: false,
    has_login: true,
  });

  assert.equal(loginBadgeLabel(nonaktif), 'Nonaktif');
});

test('login directory: galat schema cache menunjuk berkas SQL dan reload cache', () => {
  const hint = loginDirectoryErrorHint(
    'Could not find the function public.login_directory without parameters in the schema cache',
  );

  assert.match(hint, /22-login-directory\.sql/);
  assert.match(hint, /reload schema/);
});

test('login directory: galat jaringan menunjuk konfigurasi NEXT_PUBLIC_SUPABASE', () => {
  const hint = loginDirectoryErrorHint('Failed to fetch');

  assert.match(hint, /NEXT_PUBLIC_SUPABASE_URL/);
  assert.doesNotMatch(hint, /22-login-directory\.sql/);
});

test('login directory: RPC gagal tidak menampilkan akun demo yang tidak ada di database', () => {
  // Kasus yang dilaporkan: database tanpa karyawan keluar, tetapi halaman login
  // memunculkan badge "Keluar" dari daftar demo bawaan.
  const { cards, source } = resolveLoginCards(null, false);

  assert.equal(source, 'none');
  assert.deepEqual(cards, []);
});

test('login directory: daftar demo hanya muncul kalau diminta pengguna', () => {
  const { cards, source } = resolveLoginCards(null, true);

  assert.equal(source, 'demo');
  assert.equal(cards.length, DEMO_CARDS.length);
});

test('login directory: daftar database menang walau tombol demo pernah ditekan', () => {
  const database = loginCardsFromDirectory([
    {
      email: 'admin@perusahaan.co.id',
      name: 'Admin HRD',
      role: 'hrd',
      position: 'Admin HRD',
      division: 'HRD',
      is_active: true,
    },
  ]);
  const { cards, source } = resolveLoginCards(database, true);

  assert.equal(source, 'database');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].email, 'admin@perusahaan.co.id');
});

test('login directory: satu akun di database menghasilkan tepat satu kartu', () => {
  const cards = loginCardsFromDirectory([
    {
      email: 'admin@perusahaan.co.id',
      name: 'Admin HRD',
      role: 'hrd',
      position: 'Admin HRD',
      division: 'HRD',
      is_active: true,
    },
  ]);

  assert.equal(cards.length, 1);
  assert.deepEqual(cards[0], {
    email: 'admin@perusahaan.co.id',
    name: 'Admin HRD',
    role: 'hrd',
    division: 'HRD',
    position: 'Admin HRD',
    nik: '',
    active: true,
    resignDate: null,
    demoPassword: false,
    hasLogin: true,
  });
});

test('login directory: database kosong menghasilkan nol kartu', () => {
  assert.deepEqual(loginCardsFromDirectory([]), []);
});

test('login directory: balasan RPC yang bukan larik dianggap kosong', () => {
  assert.deepEqual(loginCardsFromDirectory(null), []);
  assert.deepEqual(loginCardsFromDirectory(undefined), []);
  assert.deepEqual(loginCardsFromDirectory({ message: 'PGRST202' }), []);
});

test('login directory: jumlah kartu mengikuti jumlah baris database', () => {
  const rows = Array.from({ length: 7 }, (_, index) => ({
    email: `usr.${index + 1}@perusahaan.co.id`,
    name: `Karyawan ${index + 1}`,
    role: 'employee',
    position: 'Staff',
    division: 'Operasional',
    is_active: true,
  }));

  assert.equal(loginCardsFromDirectory(rows).length, 7);
});

test('login directory: akun domain demo tetap bisa masuk sekali klik', () => {
  const demo = cardFromDirectoryRow({
    email: 'Admin@Demo.SBE.local',
    name: 'Admin HRD',
    role: 'hrd',
    position: 'Admin HRD',
    division: null,
    is_active: true,
  });

  assert.equal(demo.email, 'admin@demo.sbe.local');
  assert.equal(demo.demoPassword, true);
  assert.equal(demo.division, '');
});

test('login directory: peran tak dikenal dan akun nonaktif tetap tampil aman', () => {
  const card = cardFromDirectoryRow({
    email: 'mantan@perusahaan.co.id',
    name: 'Mantan Karyawan',
    role: 'owner',
    position: 'Staff',
    division: 'Operasional',
    is_active: false,
  });

  assert.equal(card.role, 'employee');
  assert.equal(card.active, false);
  assert.equal(inactiveBadgeLabel(card), 'Nonaktif');
});

test('login directory: badge Keluar hanya untuk akun demo yang punya tanggal keluar', () => {
  const resign = DEMO_CARDS.find((card) => card.resignDate !== null);
  assert.ok(resign, 'daftar demo harus memuat akun yang sudah keluar');
  assert.equal(inactiveBadgeLabel(resign), 'Keluar');
});

test('login directory: daftar demo bawaan tetap lengkap 70 kartu', () => {
  assert.equal(DEMO_CARDS.length, 70);
  assert.equal(new Set(DEMO_CARDS.map((card) => card.email)).size, 70);
});
