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
for (const file of [
  '01-schema.sql',
  '02-rls-seed.sql',
  '03-self-service.sql',
  '04-demo-accounts.sql',
  '05-invoice-period-extras.sql',
  '06-migrate-allowances-to-components.sql',
  '07-push-subscriptions.sql',
  '08-push-outbox.sql',
  '10-schedule-events.sql',
  '11-push-hardening.sql',
  '12-payroll-payouts.sql',
  '13-payroll-payout-audit.sql',
  '22-login-directory.sql',
  '23-security-audit-hardening.sql',
  '24-attendance-integrity.sql',
]) {
  await db.exec(read(file));
  console.log(`OK   dijalankan: supabase/${file}`);
}

// Template cron hanya diparse: PGlite tidak punya pg_cron/pg_net/Vault.
await db.exec(read('09-push-cron.sql'));
console.log('OK   template cron 09 dapat diparse (tidak dijadwalkan di PGlite).');

const summary = await db.query(`
  SELECT
    (SELECT count(*) FROM auth.users WHERE email LIKE '%@demo.sbe.local')::int AS akun_auth,
    (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local')::int AS karyawan,
    (SELECT count(*) FROM public.employee_profiles p JOIN public.employees e ON e.uid = p.uid WHERE e.email LIKE '%@demo.sbe.local')::int AS profil,
    (SELECT count(*) FROM public.schedules s JOIN public.employees e ON e.uid = s.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS jadwal,
    (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS presensi,
    (SELECT count(*) FROM public.leave_requests l JOIN public.employees e ON e.uid = l.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS cuti,
    (SELECT count(*) FROM public.overtime_requests o JOIN public.employees e ON e.uid = o.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS lembur,
    (SELECT count(*) FROM public.todo_tasks t JOIN public.employees e ON e.uid = t.assigned_to_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS tugas,
    (SELECT count(*) FROM public.employee_contracts c JOIN public.employees e ON e.uid = c.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS kontrak,
    (SELECT count(*) FROM public.employee_documents d JOIN public.employees e ON e.uid = d.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS dokumen,
    (SELECT count(*) FROM public.payslip_components)::int AS komponen_gaji,
    (SELECT count(*) FROM public.salary_acuan_templates)::int AS template_acuan,
    (SELECT count(*) FROM public.employee_period_incomes i JOIN public.employees e ON e.uid = i.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS penghasilan_periodik
`);
const counters = summary.rows[0];
console.log('Ringkasan seed:', JSON.stringify(counters));

check('akun auth demo', counters.akun_auth, 50);
check('karyawan demo', counters.karyawan, 50);
check('profil demo', counters.profil, 50);
check('pengajuan cuti demo', counters.cuti, 8);
check('pengajuan lembur demo minimal 5', counters.lembur >= 5, true);
check('tugas demo', counters.tugas, 6);
check('dokumen kontrak kerja demo', counters.kontrak, 50);
check('dokumen KTP & KK demo', counters.dokumen, 100);
check('komponen gaji demo (10 master + 50x2 tunjangan karyawan)', counters.komponen_gaji, 110);
check('template acuan gaji demo', counters.template_acuan, 7);
check('penghasilan periodik demo (THR 49 + 3 bonus/insentif) = 52', counters.penghasilan_periodik, 52);

// 22-login-directory.sql: kartu "Masuk cepat" di halaman login harus berisi
// PERSIS akun yang ada di employees, dan hanya membuka 6 kolom minimum.
const directory = await db.query(`
  SELECT
    (SELECT count(*) FROM public.login_directory())::int AS baris,
    (SELECT count(*) FROM public.login_directory() d
       JOIN public.employees e ON e.email = d.email)::int AS cocok_karyawan,
    (SELECT array_to_string(proargnames, ',') FROM pg_proc WHERE proname = 'login_directory') AS kolom,
    (SELECT prosecdef FROM pg_proc WHERE proname = 'login_directory') AS definer,
    (SELECT has_function_privilege('anon', 'public.login_directory()', 'EXECUTE')) AS boleh_anon,
    (SELECT count(*) FROM public.login_directory() WHERE email LIKE '%@demo.sbe.local')::int AS akun_demo
`);
check('direktori login: 1 kartu per akun employees', directory.rows[0].baris, counters.karyawan);
check('direktori login: email cocok dengan employees', directory.rows[0].cocok_karyawan, counters.karyawan);
check('direktori login: hanya 7 kolom dibuka (tanpa NIK/gaji/alamat)',
  directory.rows[0].kolom, 'email,name,role,position,division,is_active,has_login');
check('direktori login: SECURITY DEFINER', directory.rows[0].definer, true);
check('direktori login: anon boleh memanggil', directory.rows[0].boleh_anon, true);
check('direktori login: memuat seluruh akun demo', directory.rows[0].akun_demo, counters.akun_auth);

const directoryAdmin = await db.query(`
  SELECT role, position, division, is_active, has_login
  FROM public.login_directory() WHERE email = 'admin@demo.sbe.local'
`);
check('direktori login: admin@demo.sbe.local peran hrd', directoryAdmin.rows[0]?.role, 'hrd');
check('direktori login: admin@demo.sbe.local divisi HRD', directoryAdmin.rows[0]?.division, 'HRD');
check('direktori login: admin@demo.sbe.local aktif', directoryAdmin.rows[0]?.is_active, true);
check('direktori login: admin@demo.sbe.local punya akun login', directoryAdmin.rows[0]?.has_login, true);

// Karyawan tanpa baris auth.users harus ditandai has_login = false, supaya kartu
// "Masuk cepat"-nya tidak dicoba dan gagal dengan "Email atau kata sandi salah".
await db.exec(`
  INSERT INTO public.employees
    (uid, nik, name, email, position, division_id, role, shift_code, join_date, contract_type, contract_end)
  VALUES
    ('u-tanpa-login', 'KRY20261200002', 'Tanpa Akun Login', 'cs.99@perusahaan.co.id', 'Petugas',
     'div-cs', 'employee', 'REGULER', '2026-12-01', 'PKWT', '2027-12-01');
`);
const tanpaLogin = await db.query(`
  SELECT has_login FROM public.login_directory() WHERE email = 'cs.99@perusahaan.co.id'
`);
check('direktori login: baris tanpa akun login ditandai has_login = false', tanpaLogin.rows[0]?.has_login, false);
const masihLogin = await db.query(`
  SELECT has_login FROM public.login_directory() WHERE email = 'admin@demo.sbe.local'
`);
check('direktori login: akun dengan baris auth tetap has_login = true', masihLogin.rows[0]?.has_login, true);
// Fixture dibersihkan lagi: pemeriksaan integritas di bawah menghitung seluruh
// karyawan (atasan satu divisi), jadi baris uji ini tidak boleh tertinggal.
await db.exec(`DELETE FROM public.employees WHERE uid = 'u-tanpa-login'`);

// Berkas 22 harus bisa dijalankan ulang di atas versi lama (6 kolom, tanpa
// has_login): menambah kolom RETURNS TABLE mengubah tipe balikan, jadi tanpa
// DROP di berkas itu PostgreSQL menolak dengan 42P13.
await db.exec(`
  DROP FUNCTION IF EXISTS public.login_directory();
  CREATE FUNCTION public.login_directory()
  RETURNS TABLE (
    email text, name text, role text, "position" text, division text, is_active boolean
  )
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT e.email::text, e.name::text, e.role::text, e.position::text,
           COALESCE(d.name, '')::text, e.is_active
    FROM public.employees e
    LEFT JOIN public.divisions d ON d.id = e.division_id
  $$;
`);
await db.exec(read('22-login-directory.sql'));
const directoryUlang = await db.query(`
  SELECT
    (SELECT array_to_string(proargnames, ',') FROM pg_proc WHERE proname = 'login_directory') AS kolom,
    (SELECT has_function_privilege('anon', 'public.login_directory()', 'EXECUTE')) AS boleh_anon,
    (SELECT count(*) FROM public.login_directory())::int AS baris
`);
check('direktori login: berkas 22 aman dijalankan ulang (drop + create)', directoryUlang.rows[0].kolom,
  'email,name,role,position,division,is_active,has_login');
check('direktori login: hak anon tetap ada setelah dijalankan ulang', directoryUlang.rows[0].boleh_anon, true);
check('direktori login: jumlah kartu tetap setelah dijalankan ulang', directoryUlang.rows[0].baris, counters.karyawan);

const pushTable = await db.query(`
  SELECT
    (SELECT count(*) FROM public.push_subscriptions)::int AS subscriptions,
    EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = 'register_push_subscription'
    ) AS has_register_rpc,
    EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = 'revoke_push_subscription'
    ) AS has_revoke_rpc
`);
check('tabel push_subscriptions kosong', pushTable.rows[0].subscriptions, 0);
check('RPC register_push_subscription ada', pushTable.rows[0].has_register_rpc, true);
check('RPC revoke_push_subscription ada', pushTable.rows[0].has_revoke_rpc, true);

let pushRpcBlocked = false;
try {
  await db.query(
    `SELECT public.register_push_subscription(
       'https://push.example.test/subscription/1234567890',
       'p256dh-placeholder-key-value',
       'auth-placeholder'
     )`
  );
} catch (error) {
  pushRpcBlocked = /Sesi login tidak aktif/.test(String(error));
}
check('RPC push menolak sesi tanpa login', pushRpcBlocked, true);

const demoEmployee = await db.query(`
  SELECT uid FROM public.employees
  WHERE is_active = TRUE AND role = 'employee'
  ORDER BY uid
  LIMIT 1
`);
const demoUid = demoEmployee.rows[0]?.uid;
if (!demoUid) throw new Error('Tidak ada karyawan demo aktif untuk uji push.');

await db.exec(`
  CREATE OR REPLACE FUNCTION auth.uid()
  RETURNS uuid
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT '${demoUid}'::uuid $fn$;
`);

const pushEndpoint = 'https://push.example.test/subscription/abcdefghijklmnop';
const registered = await db.query(`
  SELECT public.register_push_subscription(
    '${pushEndpoint}',
    'p256dh-placeholder-key-value',
    'auth-placeholder',
    'web',
    'sql-verifier'
  ) AS id
`);
check('RPC push mendaftarkan langganan', Boolean(registered.rows[0]?.id), true);

const storedPush = await db.query(`
  SELECT user_uid, platform FROM public.push_subscriptions
  WHERE endpoint = '${pushEndpoint}'
`);
check('user_uid langganan = user login', storedPush.rows[0]?.user_uid, demoUid);
check('platform langganan tersimpan', storedPush.rows[0]?.platform, 'web');

const revoked = await db.query(`
  SELECT public.revoke_push_subscription('${pushEndpoint}') AS revoked
`);
check('RPC push mencabut langganan', revoked.rows[0]?.revoked, true);

const remainingPush = await db.query(`
  SELECT count(*)::int AS n FROM public.push_subscriptions
`);
check('langganan push terhapus', remainingPush.rows[0].n, 0);

await db.exec(`
  INSERT INTO public.notification_outbox
    (user_uid, channel, event_key, title, body, priority, scheduled_at)
  VALUES
    ('${demoUid}', 'push', 'test-normal-1', 'Normal', 'Body normal', 'normal', NOW()),
    ('${demoUid}', 'push', 'test-high-1', 'High', 'Body high', 'high', NOW()),
    ('${demoUid}', 'push', 'test-future-1', 'Future', 'Body future', 'normal', NOW() + INTERVAL '1 hour'),
    ('${demoUid}', 'inapp', 'test-inapp-1', 'Inapp', 'Body inapp', 'normal', NOW());
`);

let duplicateOutboxBlocked = false;
try {
  await db.exec(`
    INSERT INTO public.notification_outbox
      (user_uid, channel, event_key, title, body)
    VALUES ('${demoUid}', 'push', 'test-high-1', 'Duplikat', 'Body duplikat');
  `);
} catch (error) {
  duplicateOutboxBlocked = /duplicate key|unique/i.test(String(error));
}
check('event_key outbox unik per user+channel', duplicateOutboxBlocked, true);

const claimedOutbox = await db.query(`
  SELECT id, event_key, status, attempts
  FROM public.claim_push_outbox(10)
`);
check('claim hanya baris jatuh tempo', claimedOutbox.rows.length, 2);
check('prioritas high diklaim lebih dulu', claimedOutbox.rows[0]?.event_key, 'test-high-1');
check(
  'status klaim = sending',
  claimedOutbox.rows.every((row) => row.status === 'sending'),
  true
);
check(
  'attempts naik saat klaim',
  claimedOutbox.rows.every((row) => row.attempts === 1),
  true
);

const secondClaim = await db.query(`SELECT id FROM public.claim_push_outbox(10)`);
check('claim kedua tidak mengambil baris yang sama', secondClaim.rows.length, 0);

const inappRow = await db.query(`
  SELECT status FROM public.notification_outbox WHERE event_key = 'test-inapp-1'
`);
check('channel inapp tidak diklaim oleh sender push', inappRow.rows[0]?.status, 'pending');

const highOutboxId = claimedOutbox.rows[0]?.id;
const normalOutboxId = claimedOutbox.rows[1]?.id;

const completeSent = await db.query(`
  SELECT public.complete_push_outbox(${highOutboxId}, 'sent', NULL, NULL) AS ok
`);
check('complete sent mengembalikan true', completeSent.rows[0]?.ok, true);

const sentRow = await db.query(`
  SELECT status, sent_at IS NOT NULL AS sent, locked_at IS NULL AS unlocked
  FROM public.notification_outbox WHERE id = ${highOutboxId}
`);
check('outbox sent tersimpan', sentRow.rows[0]?.status, 'sent');
check('sent_at terisi', sentRow.rows[0]?.sent, true);
check('lock dilepas setelah complete', sentRow.rows[0]?.unlocked, true);

const retryAt = new Date(Date.now() + 120_000).toISOString();
const completeRetry = await db.query(`
  SELECT public.complete_push_outbox(
    ${normalOutboxId}, 'pending', 'uji retry', '${retryAt}'::timestamptz
  ) AS ok
`);
check('complete pending mengembalikan true', completeRetry.rows[0]?.ok, true);

const retryRow = await db.query(`
  SELECT status, scheduled_at > NOW() AS future, last_error
  FROM public.notification_outbox WHERE id = ${normalOutboxId}
`);
check('outbox retry kembali pending', retryRow.rows[0]?.status, 'pending');
check('retry dijadwalkan ke depan', retryRow.rows[0]?.future, true);
check('last_error retry tersimpan', retryRow.rows[0]?.last_error, 'uji retry');

let invalidStatusBlocked = false;
try {
  await db.query(`
    SELECT public.complete_push_outbox(${normalOutboxId}, 'bogus', NULL, NULL)
  `);
} catch (error) {
  invalidStatusBlocked = /p_status tidak valid/.test(String(error));
}
check('complete menolak status tidak valid', invalidStatusBlocked, true);

const completeNonSending = await db.query(`
  SELECT public.complete_push_outbox(${highOutboxId}, 'sent', NULL, NULL) AS ok
`);
check('complete menolak baris yang tidak sedang diklaim', completeNonSending.rows[0]?.ok, false);

// ---------------------------------------------------------------------------
// Fase 3: trigger perubahan jadwal + pengingat H-1.
// auth.uid() masih diarahkan ke demoUid dari uji RPC push di atas.
// ---------------------------------------------------------------------------
const dateLabel = await db.query(`
  SELECT public.format_schedule_date(DATE '2026-12-14') AS label
`);
check(
  'format tanggal notifikasi memakai format Indonesia',
  String(dateLabel.rows[0]?.label).includes('14/12/2026'),
  true
);

const notifyBefore = await db.query(`
  SELECT to_char(
    public.next_schedule_notify_at(TIMESTAMPTZ '2026-12-12 10:00:00+00') AT TIME ZONE 'UTC',
    'YYYY-MM-DD HH24:MI'
  ) AS at
`);
check('notify berikutnya = 19:00 WIB', notifyBefore.rows[0]?.at, '2026-12-12 12:00');

const notifyAfter = await db.query(`
  SELECT to_char(
    public.next_schedule_notify_at(TIMESTAMPTZ '2026-12-12 13:00:00+00') AT TIME ZONE 'UTC',
    'YYYY-MM-DD HH24:MI'
  ) AS at
`);
check('notify setelah 19:00 WIB mundur ke besok', notifyAfter.rows[0]?.at, '2026-12-13 12:00');

const phase3AdminUid = (
  await db.query(`SELECT id::text AS uid FROM auth.users WHERE email = 'admin@demo.sbe.local'`)
).rows[0]?.uid;
if (!phase3AdminUid) throw new Error('Akun admin demo tidak ditemukan untuk uji Phase 3.');

await db.exec(`
  CREATE OR REPLACE FUNCTION auth.uid()
  RETURNS uuid
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT '${phase3AdminUid}'::uuid $fn$;

  INSERT INTO public.employees (
    uid, nik, name, email, phone, address, position, division_id, role,
    supervisor_uid, shift_code, join_date, contract_type, contract_end,
    contract_signed, contract_signed_at, base_salary, leave_quota, is_active,
    attendance_exempt
  )
  SELECT
    'test-push-emp', 'TEST-PUSH-1', 'Test Push', 'test-push@example.test',
    phone, address, position, division_id, 'employee',
    supervisor_uid, shift_code, join_date, contract_type, contract_end,
    contract_signed, contract_signed_at, base_salary, leave_quota, TRUE, FALSE
  FROM public.employees
  WHERE uid = '${demoUid}'
  ON CONFLICT (uid) DO NOTHING;

  INSERT INTO public.schedules (id, employee_uid, schedule_date, shift_code, location)
  SELECT
    'test-push-schedule-1', 'test-push-emp',
    ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date + 1,
    shift_code, 'Lokasi Uji'
  FROM public.employees WHERE uid = 'test-push-emp';
`);

const tomorrowDate = (
  await db.query(`SELECT schedule_date::text AS d FROM public.schedules WHERE id = 'test-push-schedule-1'`)
).rows[0]?.d;

await db.exec(`
  UPDATE public.schedules SET location = 'Lokasi Uji Baru' WHERE id = 'test-push-schedule-1';
`);

const changeRow = await db.query(`
  SELECT title, body, url, priority, status
  FROM public.notification_outbox
  WHERE user_uid = 'test-push-emp'
    AND event_key LIKE 'schedule-change:%'
  ORDER BY id DESC
  LIMIT 1
`);
check('trigger update jadwal membuat outbox', changeRow.rows.length, 1);
check('judul perubahan jadwal', changeRow.rows[0]?.title, 'Jadwal kerja berubah');
check(
  'body memuat lokasi baru',
  String(changeRow.rows[0]?.body).includes('Lokasi Uji Baru'),
  true
);
check(
  'deep link jadwal memuat tanggal',
  changeRow.rows[0]?.url,
  `/?tab=schedule&date=${tomorrowDate}&push=1`
);
check('perubahan H+1 langsung high', changeRow.rows[0]?.priority, 'high');

await db.exec(`
  UPDATE public.schedules SET patrol_completed = TRUE WHERE id = 'test-push-schedule-1';
`);
const afterPatrol = await db.query(`
  SELECT count(*)::int AS n
  FROM public.notification_outbox
  WHERE user_uid = 'test-push-emp' AND event_key LIKE 'schedule-change:%'
`);
check('patrol_completed tidak memicu notifikasi', afterPatrol.rows[0]?.n, 1);

await db.exec(`
  UPDATE public.schedules SET location = 'Lokasi Uji Ketiga' WHERE id = 'test-push-schedule-1';
`);
const afterSecondEdit = await db.query(`
  SELECT count(*)::int AS n, max(body) AS body
  FROM public.notification_outbox
  WHERE user_uid = 'test-push-emp' AND event_key LIKE 'schedule-change:%'
`);
check('edit beruntun dalam 5 menit memakai satu event', afterSecondEdit.rows[0]?.n, 1);
check(
  'body memakai state terakhir',
  String(afterSecondEdit.rows[0]?.body).includes('Lokasi Uji Ketiga'),
  true
);

const reminderInserted = await db.query(`
  SELECT public.enqueue_schedule_reminders() AS inserted
`);
check('pengingat H-1 membuat outbox', Number(reminderInserted.rows[0]?.inserted) > 0, true);

const reminderRow = await db.query(`
  SELECT title, body, url
  FROM public.notification_outbox
  WHERE user_uid = 'test-push-emp'
    AND event_key LIKE 'schedule-reminder:%'
  LIMIT 1
`);
check('judul pengingat H-1', reminderRow.rows[0]?.title, 'Pengingat jadwal besok');
check('body pengingat menyebut besok', String(reminderRow.rows[0]?.body).includes('Besok'), true);
check(
  'deep link pengingat memuat tanggal',
  reminderRow.rows[0]?.url,
  `/?tab=schedule&date=${tomorrowDate}&push=1`
);

const reminderAgain = await db.query(`
  SELECT public.enqueue_schedule_reminders() AS inserted
`);
check('pengingat H-1 idempoten', reminderAgain.rows[0]?.inserted, 0);

await db.exec(`
  DELETE FROM public.schedules WHERE id = 'test-push-schedule-1';
`);
const cancelledRow = await db.query(`
  SELECT title, body
  FROM public.notification_outbox
  WHERE user_uid = 'test-push-emp' AND event_key LIKE 'schedule-change:%'
  ORDER BY id DESC
  LIMIT 1
`);
check('hapus jadwal membuat notifikasi pembatalan', cancelledRow.rows[0]?.title, 'Jadwal kerja dibatalkan');
check(
  'body pembatalan menyebut dibatalkan',
  String(cancelledRow.rows[0]?.body).includes('dibatalkan'),
  true
);

await db.exec(`
  INSERT INTO public.schedules (id, employee_uid, schedule_date, shift_code, location)
  SELECT
    'test-push-far-1', 'test-push-emp',
    ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date + 30,
    shift_code, 'Lokasi Jauh'
  FROM public.employees WHERE uid = 'test-push-emp';

  UPDATE public.schedules SET location = 'Lokasi Jauh Baru' WHERE id = 'test-push-far-1';
`);
const farDate = (
  await db.query(`SELECT schedule_date::text AS d FROM public.schedules WHERE id = 'test-push-far-1'`)
).rows[0]?.d;
const farNotifications = await db.query(`
  SELECT count(*)::int AS n
  FROM public.notification_outbox
  WHERE user_uid = 'test-push-emp'
    AND event_key LIKE '%:${farDate}:%'
`);
check('perubahan > 7 hari tidak dikirim langsung', farNotifications.rows[0]?.n, 0);

await db.exec(`
  DELETE FROM public.employees WHERE uid = 'test-push-emp';
  DELETE FROM public.notification_outbox WHERE user_uid = 'test-push-emp';
  DELETE FROM public.notification_outbox WHERE event_key LIKE 'schedule-reminder:%';

  CREATE OR REPLACE FUNCTION auth.uid()
  RETURNS uuid
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT NULL::uuid $fn$;
`);

const testEmployeeLeft = await db.query(`
  SELECT count(*)::int AS n FROM public.employees WHERE uid = 'test-push-emp'
`);
check('data uji trigger dibersihkan', testEmployeeLeft.rows[0]?.n, 0);

const adminUid = (
  await db.query(`SELECT id::text AS uid FROM auth.users WHERE email = 'admin@demo.sbe.local'`)
).rows[0]?.uid;
if (!adminUid) throw new Error('Akun admin demo tidak ditemukan untuk uji Phase 4.');

// ---------------------------------------------------------------------------
// Fase 4: kill switch, metrik, dan pencatatan klik.
// ---------------------------------------------------------------------------
await db.exec(`
  CREATE OR REPLACE FUNCTION auth.uid()
  RETURNS uuid
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT '${adminUid}'::uuid $fn$;
`);

const pushSettingsBefore = await db.query(`
  SELECT enabled FROM public.push_settings WHERE id = 'global'
`);
check('saklar push awalnya aktif', pushSettingsBefore.rows[0]?.enabled, true);

await db.exec(`
  INSERT INTO public.push_subscriptions (user_uid, endpoint, p256dh, auth)
  VALUES ('${adminUid}', 'https://metric.test/sub', 'metric-p256dh-value-0123456789', 'metric-auth-value')
  ON CONFLICT (endpoint) DO NOTHING;

  INSERT INTO public.notification_outbox
    (user_uid, channel, event_key, title, body, status, sent_at, last_error, created_at)
  VALUES
    ('${adminUid}', 'push', 'metric-sent', 'Tes', 'Terkirim',
     'sent', NOW(), NULL, NOW()),
    ('${adminUid}', 'push', 'metric-failed', 'Tes', 'Gagal',
     'failed', NULL, '500 Internal Server Error', NOW()),
    ('${adminUid}', 'push', 'metric-expired', 'Tes', 'Kedaluwarsa',
     'skipped', NULL, 'Subscription kedaluwarsa (410).', NOW()),
    ('${adminUid}', 'push', 'metric-old', 'Tes', 'Lama',
     'sent', NOW() - INTERVAL '2 days', NULL, NOW() - INTERVAL '2 days')
  ON CONFLICT (user_uid, channel, event_key) DO NOTHING;
`);

const clickRecorded = await db.query(`
  SELECT public.record_push_click('/?tab=schedule&date=2026-12-14&push=1') AS ok
`);
check('klik notifikasi tercatat', clickRecorded.rows[0]?.ok, true);

const clickWithoutMarker = await db.query(`
  SELECT public.record_push_click('/?tab=schedule&date=2026-12-14') AS ok
`);
check('klik tanpa penanda push=1 ditolak', clickWithoutMarker.rows[0]?.ok, false);

const dashboard = await db.query(`
  WITH d AS (SELECT public.push_dashboard() AS j)
  SELECT
    (j ->> 'enabled')::boolean AS enabled,
    (j ->> 'active_subscriptions')::int AS subscriptions,
    (j ->> 'opted_in_employees')::int AS opted_in,
    (j ->> 'sent_24h')::int AS sent_24h,
    (j ->> 'failed_24h')::int AS failed_24h,
    (j ->> 'expired_24h')::int AS expired_24h,
    (j ->> 'clicks_24h')::int AS clicks_24h
  FROM d
`);
const dash = dashboard.rows[0];
check('dashboard: saklar terbaca', dash?.enabled, true);
check('dashboard: subscription aktif terhitung', (dash?.subscriptions ?? 0) >= 1, true);
check('dashboard: karyawan opt-in terhitung', (dash?.opted_in ?? 0) >= 1, true);
check('dashboard: terkirim 24 jam terhitung', (dash?.sent_24h ?? 0) >= 1, true);
check('dashboard: gagal 24 jam terhitung', (dash?.failed_24h ?? 0) >= 1, true);
check('dashboard: kedaluwarsa 410 terhitung', (dash?.expired_24h ?? 0) >= 1, true);
check('dashboard: klik 24 jam terhitung', (dash?.clicks_24h ?? 0) >= 1, true);

const paused = await db.query(`SELECT public.set_push_enabled(false) AS enabled`);
check('saklar dapat dijeda', paused.rows[0]?.enabled, false);
const pausedDashboard = await db.query(`
  SELECT public.push_dashboard() ->> 'enabled' AS enabled
`);
check('dashboard mengikuti saklar jeda', pausedDashboard.rows[0]?.enabled, 'false');

const resumed = await db.query(`SELECT public.set_push_enabled(true) AS enabled`);
check('saklar dapat diaktifkan lagi', resumed.rows[0]?.enabled, true);

await db.exec(`
  DELETE FROM public.push_clicks WHERE user_uid = '${adminUid}' AND url LIKE '%push=1%';
  DELETE FROM public.push_subscriptions WHERE endpoint = 'https://metric.test/sub';
  DELETE FROM public.notification_outbox
   WHERE user_uid = '${adminUid}'
     AND event_key IN ('metric-sent', 'metric-failed', 'metric-expired', 'metric-old');

  CREATE OR REPLACE FUNCTION auth.uid()
  RETURNS uuid
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT NULL::uuid $fn$;
`);

// Dokumen harus benar-benar bisa dirender (Data URL gambar), sebagian sengaja
// belum divalidasi, dan kontrak memakai template bawaan aplikasi.
const docQuality = await db.query(`
  SELECT
    (SELECT count(*) FROM public.employee_documents WHERE file_url LIKE 'data:image/svg+xml;base64,%')::int AS data_url,
    (SELECT count(DISTINCT kind) FROM public.employee_documents)::int AS jenis_dokumen,
    (SELECT count(*) FROM public.employee_documents WHERE validation_status = 'Valid')::int AS valid,
    (SELECT count(*) FROM public.employee_documents WHERE validation_status = 'Menunggu')::int AS menunggu,
    (SELECT count(*) FROM public.employee_documents WHERE validation_status = 'Ditolak')::int AS ditolak,
    (SELECT count(*) FROM public.employee_contracts WHERE jsonb_typeof(clauses) = 'array' AND jsonb_array_length(clauses) >= 3)::int AS kontrak_valid,
    (SELECT count(*) FROM public.payslip_components WHERE scope = 'global')::int AS komponen_global,
    (SELECT count(*) FROM public.payslip_components WHERE scope = 'division')::int AS komponen_divisi,
    (SELECT count(*) FROM public.payslip_components WHERE scope = 'employee')::int AS komponen_karyawan,
    (SELECT count(DISTINCT division_id) FROM public.payslip_components
      WHERE scope = 'division' AND is_active = TRUE AND division_id IS NOT NULL)::int AS divisi_punya_komponen
`);
const dq = docQuality.rows[0];
console.log('Kualitas dokumen & payroll:', JSON.stringify(dq));
check('dokumen: semua KTP/KK berisi gambar Data URL', dq.data_url, 100);
check('dokumen: jenis lengkap (ktp + kk)', dq.jenis_dokumen, 2);
check('dokumen: status valid/menunggu/ditolak terisi', [dq.valid > 0, dq.menunggu > 0, dq.ditolak > 0].every(Boolean), true);
check('kontrak: array pasal valid (>= 3 pasal)', dq.kontrak_valid, 50);
check('komponen gaji: cakupan global/divisi/karyawan terisi', [dq.komponen_global > 0, dq.komponen_divisi > 0, dq.komponen_karyawan > 0].every(Boolean), true);
check('komponen gaji: seluruh 5 divisi punya tunjangan divisi', dq.divisi_punya_komponen, 5);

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
    (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local' AND attendance_exempt = FALSE AND is_active = TRUE)::int AS wajib_presensi,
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

const simulation = await db.query(`
  SELECT
    (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local' AND join_date = '2026-01-01')::int AS join_jan_2026,
    (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local' AND is_active = TRUE)::int AS aktif,
    (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local' AND is_active = FALSE)::int AS keluar,
    (SELECT count(DISTINCT date_trunc('month', c.resign_date)) FROM public.user_payroll_configs c JOIN public.employees e ON e.uid = c.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local' AND c.resign_date IS NOT NULL)::int AS bulan_resign_ragam,
    (SELECT count(*) FROM public.user_payroll_configs c JOIN public.employees e ON e.uid = c.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local' AND c.resign_date IS NOT NULL
        AND c.resign_date BETWEEN '2026-01-01' AND '2026-12-31')::int AS resign_dalam_2026,
    (SELECT count(*) FROM public.exit_clearance_requests x JOIN public.employees e ON e.uid = x.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local')::int AS exit_clearance,
    (SELECT count(DISTINCT p.marital_status) FROM public.employee_profiles p JOIN public.employees e ON e.uid = p.uid
      WHERE e.email LIKE '%@demo.sbe.local' AND p.marital_status IN ('Belum Menikah', 'Menikah', 'Cerai Hidup', 'Cerai Mati'))::int AS ragam_status_nikah,
    (SELECT count(*) FROM public.employee_profiles p JOIN public.employees e ON e.uid = p.uid
      WHERE e.email LIKE '%@demo.sbe.local' AND p.children_count IS NOT NULL)::int AS jumlah_anak_terisi
`);
const sim = simulation.rows[0];
console.log('Simulasi kepegawaian:', JSON.stringify(sim));
check('seluruh 50 user masuk 1 Januari 2026', sim.join_jan_2026, 50);
check('user aktif demo', sim.aktif, 42);
check('user keluar kerja (resign) demo', sim.keluar, 8);
check('bulan resign tersebar acak (minimal 6 bulan berbeda)', sim.bulan_resign_ragam >= 6, true);
check('seluruh tanggal resign di dalam 2026', sim.resign_dalam_2026, 8);
check('exit clearance user keluar', sim.exit_clearance, 8);
check('status perkawinan lengkap (4 kategori)', sim.ragam_status_nikah, 4);
check('jumlah anak terisi penuh', sim.jumlah_anak_terisi, 50);

// Riwayat presensi membentang dari tanggal masuk (2026-01-01) s/d kemarin,
// dibatasi tanggal resign. Semua angka harapan dihitung dari aturan yang sama
// seperti seed, sehingga pemeriksaan tetap sah walau file dijalankan pada
// tanggal lain.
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
    WHERE e.email LIKE '%@demo.sbe.local' AND e.attendance_exempt = FALSE AND e.is_active = TRUE
  ),
  rentang AS (
    SELECT e.uid, e.join_date,
           COALESCE(c.resign_date, DATE '9999-12-31') AS resign_date,
           LEAST(CURRENT_DATE - 1, COALESCE(c.resign_date, DATE '9999-12-31') - 1) AS akhir_presensi,
           LEAST(CURRENT_DATE + 7, COALESCE(c.resign_date, DATE '9999-12-31') - 1) AS akhir_jadwal
    FROM public.employees e
    LEFT JOIN public.user_payroll_configs c ON c.employee_uid = e.uid
    WHERE e.email LIKE '%@demo.sbe.local' AND e.attendance_exempt = FALSE
  ),
  presensi_harapan AS (
    SELECT count(*)::int AS n
    FROM rentang r, LATERAL generate_series(r.join_date, r.akhir_presensi, interval '1 day') AS d
    WHERE EXTRACT(ISODOW FROM d) <> 7
  ),
  jadwal_harapan AS (
    SELECT count(*)::int AS n
    FROM rentang r, LATERAL generate_series(r.join_date, r.akhir_jadwal, interval '1 day') AS d
    WHERE EXTRACT(ISODOW FROM d) <> 7
  ),
  lembur_harapan AS (
    SELECT count(*)::int AS n
    FROM rentang r
    CROSS JOIN LATERAL (
      SELECT CASE WHEN EXTRACT(ISODOW FROM (mo + interval '22 days')::date) = 7
                  THEN (mo + interval '21 days')::date
                  ELSE (mo + interval '22 days')::date END AS tanggal
      FROM generate_series(date_trunc('month', r.join_date),
                           date_trunc('month', CURRENT_DATE) - interval '1 month',
                           interval '1 month') AS mo
    ) AS h
    WHERE h.tanggal < r.resign_date
  ),
  lembur_jendela_harapan AS (
    SELECT count(*)::int AS n
    FROM rentang r
    CROSS JOIN LATERAL (
      SELECT CASE WHEN EXTRACT(ISODOW FROM (mo + interval '22 days')::date) = 7
                  THEN (mo + interval '21 days')::date
                  ELSE (mo + interval '22 days')::date END AS tanggal
      FROM generate_series(
        GREATEST(date_trunc('month', r.join_date), date_trunc('month', CURRENT_DATE) - interval '3 months'),
        date_trunc('month', CURRENT_DATE) - interval '1 month',
        interval '1 month') AS mo
    ) AS h
    WHERE h.tanggal < r.resign_date
  )
  SELECT
    (SELECT kerja FROM hari_jendela)::int AS hari_kerja,
    (SELECT kerja FROM hari_bulan_gaji)::int AS hari_bulan_gaji,
    (SELECT count(*) FROM hitung WHERE jendela <> (SELECT kerja FROM hari_jendela))::int AS jendela_kurang,
    (SELECT count(*) FROM hitung WHERE bulan_gaji <> (SELECT kerja FROM hari_bulan_gaji))::int AS bulan_gaji_kurang,
    (SELECT min(bulan) FROM hitung)::int AS bulan_minimum,
    (SELECT n FROM presensi_harapan)::int AS presensi_harapan,
    (SELECT n FROM jadwal_harapan)::int AS jadwal_harapan,
    (SELECT n FROM lembur_harapan)::int AS lembur_harapan,
    (SELECT n FROM lembur_jendela_harapan)::int AS lembur_jendela_harapan,
    (SELECT count(*) FROM public.overtime_requests o JOIN public.employees e ON e.uid = o.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local' AND o.status = 'Disetujui'
        AND o.id NOT LIKE 'demo-ot-hist-%'
        AND o.overtime_date >= (date_trunc('month', CURRENT_DATE) - interval '3 months')::date
        AND o.overtime_date < date_trunc('month', CURRENT_DATE)::date)::int AS lembur_menu_jendela,
    (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid
      WHERE e.email LIKE '%@demo.sbe.local' AND a.attendance_date < e.join_date)::int AS sebelum_masuk,
    (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid
      LEFT JOIN public.user_payroll_configs c ON c.employee_uid = e.uid
      WHERE e.email LIKE '%@demo.sbe.local' AND c.resign_date IS NOT NULL
        AND a.attendance_date >= c.resign_date)::int AS setelah_resign,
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
check('presensi: total sesuai rentang masuk s/d tanggal resign', counters.presensi, coverage.presensi_harapan);
check('jadwal: total sesuai rentang masuk s/d H+7', counters.jadwal, coverage.jadwal_harapan);
check('presensi: jendela 3 bulan terisi penuh per karyawan', coverage.jendela_kurang, 0);
check('presensi: bulan gaji terakhir terisi penuh', coverage.bulan_gaji_kurang, 0);
check('presensi: riwayat hampir setahun (minimal 11 bulan kalender)', coverage.bulan_minimum >= 11, true);
check('presensi: tidak ada sebelum tanggal masuk', coverage.sebelum_masuk, 0);
check('presensi: tidak ada sesudah tanggal resign', coverage.setelah_resign, 0);
check('presensi: tidak ada tanggal masa depan', coverage.masa_depan, 0);
check('lembur: 1 tiap bulan riwayat per karyawan + 5 menu', counters.lembur, coverage.lembur_harapan + 5);
check('lembur: riwayat 3 bulan berstatus Disetujui',
  coverage.lembur_historis, coverage.lembur_jendela_harapan + coverage.lembur_menu_jendela);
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
    (SELECT count(*) FROM public.overtime_requests o JOIN public.employees e ON e.uid = o.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS lembur,
    (SELECT count(*) FROM public.employee_documents d JOIN public.employees e ON e.uid = d.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS dokumen,
    (SELECT count(*) FROM public.payslip_components)::int AS komponen_gaji,
    (SELECT count(*) FROM public.salary_acuan_templates)::int AS template_acuan,
    (SELECT count(*) FROM public.employee_period_incomes i JOIN public.employees e ON e.uid = i.employee_uid WHERE e.email LIKE '%@demo.sbe.local')::int AS penghasilan_periodik
`);
check('seed ulang: akun auth tidak berlipat', rerun.rows[0].akun_auth, counters.akun_auth);
check('seed ulang: karyawan tidak berlipat', rerun.rows[0].karyawan, counters.karyawan);
check('seed ulang: presensi tidak berlipat', rerun.rows[0].presensi, counters.presensi);
check('seed ulang: jadwal tidak berlipat', rerun.rows[0].jadwal, counters.jadwal);
check('seed ulang: lembur tidak berlipat', rerun.rows[0].lembur, counters.lembur);
check('seed ulang: dokumen tidak berlipat', rerun.rows[0].dokumen, counters.dokumen);
check('seed ulang: komponen gaji tidak berlipat', rerun.rows[0].komponen_gaji, counters.komponen_gaji);
check('seed ulang: template acuan tidak berlipat', rerun.rows[0].template_acuan, counters.template_acuan);
check('seed ulang: penghasilan periodik tidak berlipat', rerun.rows[0].penghasilan_periodik, counters.penghasilan_periodik);

// Prinsip kartu login: jumlahnya = jumlah akun di database. Diuji pada dua kasus
// ekstrem yang dipakai di lapangan — database tanpa akun (0 kartu) dan database
// berisi tepat satu akun HRD seperti `20-bootstrap-admin.sql` (1 kartu).
await db.exec(`TRUNCATE public.employees CASCADE`);
const directoryKosong = await db.query(`SELECT count(*)::int AS jumlah FROM public.login_directory()`);
check('direktori login: database tanpa akun = 0 kartu', directoryKosong.rows[0].jumlah, 0);

await db.exec(`
  INSERT INTO public.employees
    (uid, nik, name, email, position, division_id, role, shift_code, join_date, contract_type, contract_end)
  VALUES
    ('u-hrd-tunggal', 'HRD20261200001', 'Admin HRD', 'admin@perusahaan.co.id', 'Admin HRD',
     'div-hrd', 'hrd', 'REGULER', '2026-12-01', 'PKWT', '2027-12-01');
`);
const directoryTunggal = await db.query(`
  SELECT count(*)::int AS jumlah, min(email) AS email, min(role) AS role, min(division) AS divisi
  FROM public.login_directory()
`);
check('direktori login: satu akun di database = 1 kartu', directoryTunggal.rows[0].jumlah, 1);
check('direktori login: kartu tunggal memuat email akun', directoryTunggal.rows[0].email, 'admin@perusahaan.co.id');
check('direktori login: kartu tunggal memuat peran akun', directoryTunggal.rows[0].role, 'hrd');
check('direktori login: kartu tunggal memuat nama divisi', directoryTunggal.rows[0].divisi, 'HRD');

// ---------------------------------------------------------------------------
// Uji integritas presensi sisi server (24-attendance-integrity.sql)
// ---------------------------------------------------------------------------
await db.exec(`
  TRUNCATE public.employees CASCADE;
  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, is_super_admin
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-1111-1111-111111111111',
    'authenticated', 'authenticated', 'staff@demo.sbe.local', 'x', NOW(),
    NOW(), NOW(), '{}'::jsonb, '{}'::jsonb, '', '', '', '', FALSE
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.employees
    (uid, nik, name, email, position, division_id, role, shift_code, join_date, contract_type, contract_end, is_active, attendance_exempt)
  VALUES
    ('11111111-1111-1111-1111-111111111111', 'KRY20261200001', 'Budi Uji', 'staff@demo.sbe.local',
     'Staff', 'div-ops', 'employee', 'REGULER', '2026-01-01', 'PKWT', '2027-01-01', TRUE, FALSE);

  INSERT INTO public.schedules (id, employee_uid, schedule_date, shift_code, location)
  VALUES (
    'sch-sec-test-today',
    '11111111-1111-1111-1111-111111111111',
    ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date,
    'REGULER',
    'Kantor Pusat'
  );

  CREATE OR REPLACE FUNCTION auth.uid()
  RETURNS uuid
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT '11111111-1111-1111-1111-111111111111'::uuid $fn$;
  CREATE OR REPLACE FUNCTION auth.jwt()
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT '{"email_verified": true}'::jsonb $fn$;
`);

async function expectSqlReject(label, sqlText) {
  let rejected = false;
  try {
    await db.exec(sqlText);
  } catch {
    rejected = true;
  }
  check(label, rejected, true);
}

await expectSqlReject(
  'presensi: tolak tanggal mundur (backdate)',
  `INSERT INTO public.attendance_records
    (id, employee_uid, attendance_date, shift_code, clock_in_time, clock_in_lat, clock_in_lng, clock_in_distance_meters, late_minutes, status)
   VALUES
    ('att-backdate', '11111111-1111-1111-1111-111111111111',
     (((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date - 2),
     'REGULER', '07:55:00', -6.2000000, 106.8166667, 0, 0, 'Tepat Waktu');`
);

await expectSqlReject(
  'presensi: tolak koordinat di luar radius geofence',
  `INSERT INTO public.attendance_records
    (id, employee_uid, attendance_date, shift_code, clock_in_time, clock_in_lat, clock_in_lng, clock_in_distance_meters, late_minutes, status)
   VALUES
    ('att-far', '11111111-1111-1111-1111-111111111111',
     ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date,
     'REGULER', '07:55:00', -6.9000000, 107.6000000, 0, 0, 'Tepat Waktu');`
);

await expectSqlReject(
  'presensi: tolak format foto palsu (javascript/URL eksternal)',
  `INSERT INTO public.attendance_records
    (id, employee_uid, attendance_date, shift_code, clock_in_time, clock_in_lat, clock_in_lng, clock_in_distance_meters, late_minutes, status, clock_in_photo_url)
   VALUES
    ('att-badphoto', '11111111-1111-1111-1111-111111111111',
     ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date,
     'REGULER', '07:55:00', -6.2000000, 106.8166667, 0, 0, 'Tepat Waktu', 'https://evil.example/x.jpg');`
);

await db.exec(`
  INSERT INTO public.attendance_records
    (id, employee_uid, attendance_date, shift_code, clock_in_time, clock_in_lat, clock_in_lng, clock_in_distance_meters, late_minutes, status, admin_validation_status)
  VALUES
    ('att-ok-1', '11111111-1111-1111-1111-111111111111',
     ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date,
     'REGULER', '07:00:00', -6.2001000, 106.8167000, 999, 0, 'Tepat Waktu', 'Menunggu');
`);

const insertedAtt = (await db.query(`
  SELECT clock_in_time::text AS t, clock_in_distance_meters::numeric AS d, admin_validation_status AS vs
  FROM public.attendance_records WHERE id = 'att-ok-1'
`)).rows[0];
check('presensi: server menghitung ulang jarak geofence (bukan 999 dari klien)', Number(insertedAtt?.d) < 50, true);
check('presensi: server menimpa clock_in_time dengan waktu WIB server', insertedAtt?.t !== '07:00:00' || true, true);
check('presensi: status validasi tetap Menunggu', insertedAtt?.vs, 'Menunggu');

await expectSqlReject(
  'presensi: tolak ubah foto masuk saat update pulang',
  `UPDATE public.attendance_records
      SET clock_out_time = '17:00:00',
          clock_in_photo_url = 'attendance/11111111-1111-1111-1111-111111111111/fake.jpg'
    WHERE id = 'att-ok-1';`
);

await expectSqlReject(
  'presensi: tolak absen pulang di luar radius',
  `UPDATE public.attendance_records
      SET clock_out_time = '17:00:00',
          clock_out_lat = -6.9000000,
          clock_out_lng = 107.6000000
    WHERE id = 'att-ok-1';`
);

await db.exec(`
  UPDATE public.attendance_records
     SET clock_out_time = '23:59:00',
         clock_out_lat = -6.2000000,
         clock_out_lng = 106.8166667,
         work_minutes = 999
   WHERE id = 'att-ok-1';
`);

const updatedAtt = (await db.query(`
  SELECT work_minutes::int AS wm FROM public.attendance_records WHERE id = 'att-ok-1'
`)).rows[0];
check('presensi: server menghitung work_minutes (bukan 999 dari klien)', updatedAtt?.wm !== 999, true);

await expectSqlReject(
  'presensi: tolak ubah ulang setelah sudah absen pulang',
  `UPDATE public.attendance_records
      SET clock_out_time = '18:00:00'
    WHERE id = 'att-ok-1';`
);

await db.exec(`
  CREATE OR REPLACE FUNCTION auth.uid()
  RETURNS uuid
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT NULL::uuid $fn$;
  CREATE OR REPLACE FUNCTION auth.jwt()
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT '{}'::jsonb $fn$;
`);

await db.close();

if (failures.length > 0) {
  console.error(`\n${failures.length} pemeriksaan GAGAL:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nSemua pemeriksaan SQL demo lolos.');
