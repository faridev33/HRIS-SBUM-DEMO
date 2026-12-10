#!/usr/bin/env node
/**
 * Verifikasi berkas SQL demo (`supabase/*.sql`) dapat dijalankan berurutan di
 * PostgreSQL bersih. Memakai PGlite (Postgres WASM) + tiruan minimal skema
 * `auth` milik Supabase, sehingga salah tulis/constraint yang dilanggar langsung
 * terlihat sebelum berkas dijalankan manual di Supabase SQL Editor.
 *
 * Jalankan: npm run demo:check
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(path.join(root, 'supabase', name), 'utf8');

const bootstrapSql = `
CREATE SCHEMA auth;
CREATE ROLE authenticated;
CREATE ROLE anon;
CREATE ROLE service_role;
CREATE PUBLICATION supabase_realtime;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE auth.users (
  instance_id uuid, id uuid PRIMARY KEY, aud text, role text, email text,
  encrypted_password text, email_confirmed_at timestamptz, created_at timestamptz,
  updated_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
  -- Supabase asli membiarkan kolom ini NULL (tanpa DEFAULT) walau GoTrue
  -- membutuhkannya terisi; tiruan ini disamakan + diperiksa di bawah.
  confirmation_token text, recovery_token text, email_change text,
  email_change_token_new text, is_super_admin boolean
);
CREATE TABLE auth.identities (
  id uuid PRIMARY KEY, user_id uuid, identity_data jsonb, provider text,
  provider_id text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz
);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $fn$ SELECT NULL::uuid $fn$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fn$ SELECT '{}'::jsonb $fn$;
`;

const failures = [];
function check(label, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures.push(`${label}: ${actual} != ${expected}`);
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label} = ${actual}`);
}

const db = new PGlite({ extensions: { pgcrypto } });

await db.exec(bootstrapSql);
for (const file of ['01-schema.sql', '02-rls-seed.sql', '03-self-service.sql', '04-demo-accounts.sql']) {
  await db.exec(read(file));
  console.log(`OK   dijalankan: supabase/${file}`);
}

const summary = await db.query(`
  SELECT
    (SELECT count(*) FROM auth.users WHERE email LIKE '%@demo.sbe.local')::int AS akun_auth,
    (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local')::int AS karyawan,
    (SELECT count(*) FROM public.employee_profiles p JOIN public.employees e ON e.uid = p.uid WHERE e.email LIKE '%@demo.sbe.local')::int AS profil,
    (SELECT count(*) FROM public.schedules s JOIN public.employees e ON e.uid = s.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS jadwal,
    (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS presensi,
    (SELECT count(*) FROM public.leave_requests l JOIN public.employees e ON e.uid = l.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS cuti,
    (SELECT count(*) FROM public.overtime_requests o JOIN public.employees e ON e.uid = o.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS lembur,
    (SELECT count(*) FROM public.todo_tasks t JOIN public.employees e ON e.uid = t.assigned_to_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS tugas
`);
const counters = summary.rows[0];
console.log('Ringkasan seed:', JSON.stringify(counters));

check('akun auth demo', counters.akun_auth, 50);
check('karyawan demo', counters.karyawan, 50);
check('profil demo', counters.profil, 50);
check('pengajuan cuti demo', counters.cuti, 8);
check('pengajuan lembur demo minimal 5', counters.lembur >= 5, true);
check('tugas demo', counters.tugas, 6);

const roles = await db.query(`
  SELECT role, count(*)::int AS jumlah FROM public.employees
  WHERE email LIKE '%@demo.sbe.local' GROUP BY role ORDER BY role
`);
check('peran hrd', roles.rows.find((row) => row.role === 'hrd')?.jumlah, 4);
check('peran supervisor', roles.rows.find((row) => row.role === 'supervisor')?.jumlah, 6);
check('peran employee', roles.rows.find((row) => row.role === 'employee')?.jumlah, 40);

const integrity = await db.query(`
  SELECT
    (SELECT count(*) FROM public.employees e JOIN auth.users u ON u.id::text = e.uid WHERE e.email LIKE '%@demo.sbe.local')::int AS uid_cocok,
    (SELECT count(*) FROM public.employees e LEFT JOIN public.employees s ON s.uid = e.supervisor_uid
      WHERE e.role = 'employee' AND (s.uid IS NULL OR s.division_id <> e.division_id))::int AS atasan_salah,
    (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local' AND contract_signed = FALSE)::int AS kontrak_belum_ttd,
    (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local' AND a.attendance_date = CURRENT_DATE)::int AS presensi_hari_ini,
    (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local' AND attendance_exempt = FALSE)::int AS wajib_presensi,
    (SELECT count(*) FROM auth.users WHERE email LIKE '%@demo.sbe.local' AND email_confirmed_at IS NOT NULL)::int AS email_terkonfirmasi,
    (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local' AND a.admin_validation_status = 'Menunggu')::int AS presensi_menunggu_validasi,
    (SELECT count(*) FROM public.schedules s JOIN public.employees e ON e.uid = s.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local' AND s.schedule_date = CURRENT_DATE)::int AS jadwal_hari_ini
`);
const facts = integrity.rows[0];
console.log('Pemeriksaan integritas:', JSON.stringify(facts));

check('uid auth == uid karyawan', facts.uid_cocok, 50);
check('karyawan dengan atasan beda divisi', facts.atasan_salah, 0);
check('kontrak belum ditandatangani', facts.kontrak_belum_ttd, 0);
check('akun demo sudah terverifikasi email (login tidak diblokir verifikasi)', facts.email_terkonfirmasi, 50);
check('presensi untuk hari ini (harus kosong agar bisa dicoba)', facts.presensi_hari_ini, 0);
check('presensi menunggu validasi HRD', facts.presensi_menunggu_validasi > 0, true);
check('jadwal hari ini terisi (bila bukan Minggu)', facts.jadwal_hari_ini > 0, true);

// Riwayat 3 bulan kalender terakhir + bulan berjalan: sumber menu Gaji (Payroll).
// Semua angka harapan dihitung dari jendela tanggal yang sama seperti seed,
// sehingga pemeriksaan tetap sah walau file dijalankan pada tanggal lain.
const history = await db.query(`
  WITH jendela AS (
    SELECT (date_trunc('month', CURRENT_DATE) - interval '3 months')::date AS awal,
           CURRENT_DATE - 1 AS akhir
  ),
  bulan_gaji AS (
    SELECT (date_trunc('month', CURRENT_DATE) - interval '1 month')::date AS awal,
           (date_trunc('month', CURRENT_DATE) - interval '1 day')::date AS akhir
  ),
  hari_jendela AS (
    SELECT count(*) FILTER (WHERE EXTRACT(ISODOW FROM d) <> 7)::int AS kerja
    FROM generate_series((SELECT awal FROM jendela), (SELECT akhir FROM jendela), interval '1 day') AS d
  ),
  hari_bulan_gaji AS (
    SELECT count(*) FILTER (WHERE EXTRACT(ISODOW FROM d) <> 7)::int AS kerja
    FROM generate_series((SELECT awal FROM bulan_gaji), (SELECT akhir FROM bulan_gaji), interval '1 day') AS d
  ),
  hitung AS (
    SELECT e.uid,
      (SELECT count(*) FROM public.attendance_records a WHERE a.employee_uid = e.uid
         AND a.attendance_date BETWEEN (SELECT awal FROM jendela) AND (SELECT akhir FROM jendela))::int AS jendela,
      (SELECT count(*) FROM public.attendance_records a WHERE a.employee_uid = e.uid
         AND a.attendance_date BETWEEN (SELECT awal FROM bulan_gaji) AND (SELECT akhir FROM bulan_gaji))::int AS bulan_gaji,
      (SELECT count(DISTINCT date_trunc('month', a.attendance_date)) FROM public.attendance_records a
         WHERE a.employee_uid = e.uid)::int AS bulan
    FROM public.employees e
    WHERE e.email LIKE '%@demo.sbe.local' AND e.attendance_exempt = FALSE
  )
  SELECT
    (SELECT kerja FROM hari_jendela)::int AS hari_kerja,
    (SELECT kerja FROM hari_bulan_gaji)::int AS hari_bulan_gaji,
    (SELECT count(*) FROM hitung WHERE jendela <> (SELECT kerja FROM hari_jendela))::int AS jendela_kurang,
    (SELECT count(*) FROM hitung WHERE bulan_gaji <> (SELECT kerja FROM hari_bulan_gaji))::int AS bulan_gaji_kurang,
    (SELECT min(bulan) FROM hitung)::int AS bulan_minimum,
    (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local' AND a.attendance_date > CURRENT_DATE)::int AS masa_depan,
    (SELECT count(*) FROM public.overtime_requests o JOIN public.employees e ON e.uid = o.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local' AND o.status = 'Disetujui'
        AND o.overtime_date >= (date_trunc('month', CURRENT_DATE) - interval '3 months')::date
        AND o.overtime_date < date_trunc('month', CURRENT_DATE)::date)::int AS lembur_historis,
    (SELECT work_days_target_mode FROM public.payroll_settings WHERE id = 1) AS mode_hari_kerja
`);
const coverage = history.rows[0];
console.log('Cakupan riwayat presensi:', JSON.stringify(coverage));

const wajibPresensi = facts.wajib_presensi;
check('presensi: total = karyawan wajib × hari kerja jendela', counters.presensi, wajibPresensi * coverage.hari_kerja);
check('presensi: jendela 3 bulan terisi penuh per karyawan', coverage.jendela_kurang, 0);
check('presensi: bulan gaji terakhir terisi penuh', coverage.bulan_gaji_kurang, 0);
check('presensi: minimal 3 bulan kalender terisi', coverage.bulan_minimum >= 3, true);
check('presensi: tidak ada tanggal masa depan', coverage.masa_depan, 0);
check('lembur: 5 menu + 1 tiap bulan riwayat per karyawan', counters.lembur, wajibPresensi * 3 + 5);
check('lembur: riwayat 3 bulan berstatus Disetujui', coverage.lembur_historis, wajibPresensi * 3);
check('pengaturan payroll demo: mode 6 hari kerja', coverage.mode_hari_kerja, 'sixDaySchedule');

const password = await db.query(`
  SELECT crypt('DemoSbe2026!', encrypted_password) = encrypted_password AS cocok
  FROM auth.users WHERE email = 'admin@demo.sbe.local'
`);
check('kata sandi demo dapat diverifikasi bcrypt', password.rows[0].cocok, true);

// GoTrue (login Supabase) memecah token grant dengan 500 unexpected_failure
// bila kolom ini NULL, jadi seed harus selalu mengisinya.
const authNulls = await db.query(`
  SELECT count(*)::int AS jumlah FROM auth.users
  WHERE email LIKE '%@demo.sbe.local'
    AND (confirmation_token IS NULL OR recovery_token IS NULL OR email_change IS NULL
         OR email_change_token_new IS NULL OR is_super_admin IS NULL)
`);
check('kolom token/flags auth.users terisi (bukan NULL)', authNulls.rows[0].jumlah, 0);

await db.exec(read('04-demo-accounts.sql'));
const rerun = await db.query(`
  SELECT
    (SELECT count(*) FROM auth.users WHERE email LIKE '%@demo.sbe.local')::int AS akun_auth,
    (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local')::int AS karyawan,
    (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS presensi,
    (SELECT count(*) FROM public.schedules s JOIN public.employees e ON e.uid = s.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS jadwal,
    (SELECT count(*) FROM public.overtime_requests o JOIN public.employees e ON e.uid = o.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS lembur
`);
check('seed ulang: akun auth tidak berlipat', rerun.rows[0].akun_auth, counters.akun_auth);
check('seed ulang: karyawan tidak berlipat', rerun.rows[0].karyawan, counters.karyawan);
check('seed ulang: presensi tidak berlipat', rerun.rows[0].presensi, counters.presensi);
check('seed ulang: jadwal tidak berlipat', rerun.rows[0].jadwal, counters.jadwal);
check('seed ulang: lembur tidak berlipat', rerun.rows[0].lembur, counters.lembur);

await db.close();

if (failures.length > 0) {
  console.error(`\n${failures.length} pemeriksaan GAGAL:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nSemua pemeriksaan SQL demo lolos.');
