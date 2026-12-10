-- =============================================================================
-- 04. AKUN & DATA DEMO (50 akun) — DOKUMEN HASIL GENERATE, JANGAN DIUBAH MANUAL
-- =============================================================================
-- Berkas ini dihasilkan oleh `npm run demo:sql` dari src/demo/demoAccounts.ts.
-- Jalankan SETELAH 01-schema.sql, 02-rls-seed.sql, dan 03-self-service.sql.
--
-- Kata sandi seluruh akun demo: DemoSbe2026!
-- Semua akun memakai domain email @demo.sbe.local dan WAJIB dihapus bila
-- proyek Supabase ini nanti dipakai untuk data sungguhan.
--
-- Isi: akun auth, karyawan, profil, jadwal, riwayat presensi (3 bulan kalender
-- terakhir + bulan berjalan, ~100 hari), pengajuan cuti/lembur, dan tugas bawahan.
-- =============================================================================

BEGIN;

-- 0. Bersihkan data demo lama

-- Bersihkan seed demo sebelumnya supaya berkas ini aman dijalankan berulang.
DELETE FROM public.payslip_line_items WHERE payslip_id IN (SELECT p.id FROM public.payslips p JOIN public.employees e ON e.uid = p.employee_uid WHERE e.email LIKE '%@demo.sbe.local');
DELETE FROM public.payslips WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.employee_period_incomes WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.user_payroll_configs WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.payslip_components WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.exit_clearance_items WHERE exit_request_id IN (SELECT id FROM public.exit_clearance_requests WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local'));
DELETE FROM public.exit_clearance_requests WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.todo_tasks WHERE assigned_to_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local') OR assigned_by_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.shift_swap_requests WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local') OR target_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.overtime_requests WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.leave_requests WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local') OR backup_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.attendance_records WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.schedules WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.employee_documents WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.employee_contracts WHERE employee_uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.employee_profiles WHERE uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.admin_grants WHERE uid IN (SELECT uid FROM public.employees WHERE email LIKE '%@demo.sbe.local');
DELETE FROM public.employees WHERE email LIKE '%@demo.sbe.local';
DELETE FROM auth.identities WHERE user_id IN (SELECT id FROM auth.users WHERE email LIKE '%@demo.sbe.local');
DELETE FROM auth.users WHERE email LIKE '%@demo.sbe.local';

-- 1. Akun Supabase Auth (login email + kata sandi demo)

INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change, email_change_token_new, is_super_admin
) VALUES
  ('00000000-0000-0000-0000-000000000000', '5f50ceea-5351-4799-8d05-857a4a5bbd5c'::uuid, 'authenticated', 'authenticated', 'admin@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '5436dc56-a211-4bf8-8ced-f781679f9463'::uuid, 'authenticated', 'authenticated', 'hrd.payroll@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '7abb35f0-3b40-43f0-8e5e-907c68b7c12a'::uuid, 'authenticated', 'authenticated', 'hrd.rekrutmen@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '3af0b0ad-a9fd-4061-876e-a43b5c640862'::uuid, 'authenticated', 'authenticated', 'hrd.umum@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '8bc8a501-13e3-469d-8fd4-d45f92614a6b'::uuid, 'authenticated', 'authenticated', 'spv.security1@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '474268f3-6b60-477f-8d5d-c928a0f6fcb1'::uuid, 'authenticated', 'authenticated', 'spv.security2@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423'::uuid, 'authenticated', 'authenticated', 'spv.cs1@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'c4847ac3-664b-441e-8405-32c97f8c6e35'::uuid, 'authenticated', 'authenticated', 'spv.ops1@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'd0670849-eef7-471e-838f-79b2c5f1f54b'::uuid, 'authenticated', 'authenticated', 'spv.ops2@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '188d66d2-e29e-46de-889b-0d91b6dd0db3'::uuid, 'authenticated', 'authenticated', 'spv.fin1@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '48357d55-2111-4f1d-870a-cb6a88342f8e'::uuid, 'authenticated', 'authenticated', 'kry.101@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'da819ed5-9cd7-4941-88f4-dbd359209bcb'::uuid, 'authenticated', 'authenticated', 'kry.102@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'd96d8264-ded7-4742-8146-cb94e35db1c2'::uuid, 'authenticated', 'authenticated', 'kry.103@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'bd42d99c-e6bf-4aee-8525-1e5c3581fb7d'::uuid, 'authenticated', 'authenticated', 'kry.104@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '5c0bae3e-7250-4a2e-851c-8c9471d25071'::uuid, 'authenticated', 'authenticated', 'kry.105@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'd1a761ae-a91e-465c-8b5c-97587ac0dd86'::uuid, 'authenticated', 'authenticated', 'kry.106@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '8b1d8327-432d-4969-83d4-7d13d4090cda'::uuid, 'authenticated', 'authenticated', 'kry.107@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '24401b78-4a62-40e2-89da-0e94d437b072'::uuid, 'authenticated', 'authenticated', 'kry.108@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '7419716d-e25c-45cf-8548-a01120fb166b'::uuid, 'authenticated', 'authenticated', 'kry.109@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'b3d2e915-f8a4-4e61-8a25-4fd52dcd04aa'::uuid, 'authenticated', 'authenticated', 'kry.110@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'bb4f3f67-83d8-4d66-8817-835b98ddfb36'::uuid, 'authenticated', 'authenticated', 'kry.111@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '3a73a4c3-128f-4d47-8a0f-5a2303fe1c3a'::uuid, 'authenticated', 'authenticated', 'kry.112@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'cc399873-61fd-41f1-8d8a-0101e5924960'::uuid, 'authenticated', 'authenticated', 'kry.113@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '320ebefe-5715-418f-8ee0-72d9a10b1a11'::uuid, 'authenticated', 'authenticated', 'kry.114@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'a8095936-88e6-4618-8f30-a423003cdf93'::uuid, 'authenticated', 'authenticated', 'kry.115@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '89bc58e6-c00b-42f2-8f54-22136fdccf44'::uuid, 'authenticated', 'authenticated', 'kry.116@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '5ffe8ae1-fae3-4aa6-8807-510897667372'::uuid, 'authenticated', 'authenticated', 'kry.117@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '8ac2721a-432f-48b4-88bf-2247a96d1895'::uuid, 'authenticated', 'authenticated', 'kry.118@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '95939ba3-83a0-44ae-8153-0215de1be4d8'::uuid, 'authenticated', 'authenticated', 'kry.119@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '539e0929-832a-4adc-8538-3d6eb52c56fd'::uuid, 'authenticated', 'authenticated', 'kry.120@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '982def2e-c98b-4e6b-8307-803fd4e70042'::uuid, 'authenticated', 'authenticated', 'kry.121@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '030b2683-3061-43d1-863d-586745f1141a'::uuid, 'authenticated', 'authenticated', 'kry.122@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '7107603e-0a9f-4207-8f6c-41ef7bc87fa0'::uuid, 'authenticated', 'authenticated', 'kry.123@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'd301d410-6d13-48f8-8ce9-d40b2633d060'::uuid, 'authenticated', 'authenticated', 'kry.124@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '719ba25f-1481-4346-8001-4b2e8cf8b72e'::uuid, 'authenticated', 'authenticated', 'kry.125@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'b9a39739-5b72-4f87-8d46-161ebc951342'::uuid, 'authenticated', 'authenticated', 'kry.126@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'b32f7315-5c1e-44c1-8772-26016ce63de9'::uuid, 'authenticated', 'authenticated', 'kry.127@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '7d1a07aa-b229-4616-8b4a-4122e69ddaa2'::uuid, 'authenticated', 'authenticated', 'kry.128@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '9f2a88f5-3799-4a92-8691-2ad4c7a6e74d'::uuid, 'authenticated', 'authenticated', 'kry.129@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'c141e34f-d6e5-448c-8ed5-9839deded2ea'::uuid, 'authenticated', 'authenticated', 'kry.130@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '09c7646a-8657-499a-807b-dae3cf2c9a3a'::uuid, 'authenticated', 'authenticated', 'kry.131@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'fc6366d2-cd7d-4f28-81cf-d99ded180846'::uuid, 'authenticated', 'authenticated', 'kry.132@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '60c5da6b-6c01-4389-809d-cbd67a069038'::uuid, 'authenticated', 'authenticated', 'kry.133@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'a167b16f-9845-4de4-8c10-928aa259a748'::uuid, 'authenticated', 'authenticated', 'kry.134@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'd16a80b4-ada3-42a2-8080-537fd22618a0'::uuid, 'authenticated', 'authenticated', 'kry.135@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '7ea7bef0-009c-4ddc-8def-f61ea7ff35f4'::uuid, 'authenticated', 'authenticated', 'kry.136@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'a6d8233a-5cba-425e-8899-ef99ff5ecc48'::uuid, 'authenticated', 'authenticated', 'kry.137@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '1dc3a149-2e73-4a9f-8ff3-04bede98dc93'::uuid, 'authenticated', 'authenticated', 'kry.138@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', '4a7f5d09-5bbe-4fcc-8bb7-f252518a7d6a'::uuid, 'authenticated', 'authenticated', 'kry.139@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE),
  ('00000000-0000-0000-0000-000000000000', 'c180bc38-5097-4424-8c86-4c0fb4c14f07'::uuid, 'authenticated', 'authenticated', 'kry.140@demo.sbe.local', crypt('DemoSbe2026!', gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}', '', '', '', '', FALSE)
ON CONFLICT DO NOTHING;

-- 1b. Identitas provider email (wajib agar signInWithPassword menemukan pengguna)

INSERT INTO auth.identities (
  id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
) VALUES
  ('5f50ceea-5351-4799-8d05-857a4a5bbd5c'::uuid, '5f50ceea-5351-4799-8d05-857a4a5bbd5c'::uuid, jsonb_build_object('sub', '5f50ceea-5351-4799-8d05-857a4a5bbd5c', 'email', 'admin@demo.sbe.local', 'email_verified', true), 'email', '5f50ceea-5351-4799-8d05-857a4a5bbd5c', NOW(), NOW(), NOW()),
  ('5436dc56-a211-4bf8-8ced-f781679f9463'::uuid, '5436dc56-a211-4bf8-8ced-f781679f9463'::uuid, jsonb_build_object('sub', '5436dc56-a211-4bf8-8ced-f781679f9463', 'email', 'hrd.payroll@demo.sbe.local', 'email_verified', true), 'email', '5436dc56-a211-4bf8-8ced-f781679f9463', NOW(), NOW(), NOW()),
  ('7abb35f0-3b40-43f0-8e5e-907c68b7c12a'::uuid, '7abb35f0-3b40-43f0-8e5e-907c68b7c12a'::uuid, jsonb_build_object('sub', '7abb35f0-3b40-43f0-8e5e-907c68b7c12a', 'email', 'hrd.rekrutmen@demo.sbe.local', 'email_verified', true), 'email', '7abb35f0-3b40-43f0-8e5e-907c68b7c12a', NOW(), NOW(), NOW()),
  ('3af0b0ad-a9fd-4061-876e-a43b5c640862'::uuid, '3af0b0ad-a9fd-4061-876e-a43b5c640862'::uuid, jsonb_build_object('sub', '3af0b0ad-a9fd-4061-876e-a43b5c640862', 'email', 'hrd.umum@demo.sbe.local', 'email_verified', true), 'email', '3af0b0ad-a9fd-4061-876e-a43b5c640862', NOW(), NOW(), NOW()),
  ('8bc8a501-13e3-469d-8fd4-d45f92614a6b'::uuid, '8bc8a501-13e3-469d-8fd4-d45f92614a6b'::uuid, jsonb_build_object('sub', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'email', 'spv.security1@demo.sbe.local', 'email_verified', true), 'email', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', NOW(), NOW(), NOW()),
  ('474268f3-6b60-477f-8d5d-c928a0f6fcb1'::uuid, '474268f3-6b60-477f-8d5d-c928a0f6fcb1'::uuid, jsonb_build_object('sub', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', 'email', 'spv.security2@demo.sbe.local', 'email_verified', true), 'email', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', NOW(), NOW(), NOW()),
  ('fbf96503-f0fc-41eb-8144-1d8d06b8b423'::uuid, 'fbf96503-f0fc-41eb-8144-1d8d06b8b423'::uuid, jsonb_build_object('sub', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'email', 'spv.cs1@demo.sbe.local', 'email_verified', true), 'email', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', NOW(), NOW(), NOW()),
  ('c4847ac3-664b-441e-8405-32c97f8c6e35'::uuid, 'c4847ac3-664b-441e-8405-32c97f8c6e35'::uuid, jsonb_build_object('sub', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'email', 'spv.ops1@demo.sbe.local', 'email_verified', true), 'email', 'c4847ac3-664b-441e-8405-32c97f8c6e35', NOW(), NOW(), NOW()),
  ('d0670849-eef7-471e-838f-79b2c5f1f54b'::uuid, 'd0670849-eef7-471e-838f-79b2c5f1f54b'::uuid, jsonb_build_object('sub', 'd0670849-eef7-471e-838f-79b2c5f1f54b', 'email', 'spv.ops2@demo.sbe.local', 'email_verified', true), 'email', 'd0670849-eef7-471e-838f-79b2c5f1f54b', NOW(), NOW(), NOW()),
  ('188d66d2-e29e-46de-889b-0d91b6dd0db3'::uuid, '188d66d2-e29e-46de-889b-0d91b6dd0db3'::uuid, jsonb_build_object('sub', '188d66d2-e29e-46de-889b-0d91b6dd0db3', 'email', 'spv.fin1@demo.sbe.local', 'email_verified', true), 'email', '188d66d2-e29e-46de-889b-0d91b6dd0db3', NOW(), NOW(), NOW()),
  ('48357d55-2111-4f1d-870a-cb6a88342f8e'::uuid, '48357d55-2111-4f1d-870a-cb6a88342f8e'::uuid, jsonb_build_object('sub', '48357d55-2111-4f1d-870a-cb6a88342f8e', 'email', 'kry.101@demo.sbe.local', 'email_verified', true), 'email', '48357d55-2111-4f1d-870a-cb6a88342f8e', NOW(), NOW(), NOW()),
  ('da819ed5-9cd7-4941-88f4-dbd359209bcb'::uuid, 'da819ed5-9cd7-4941-88f4-dbd359209bcb'::uuid, jsonb_build_object('sub', 'da819ed5-9cd7-4941-88f4-dbd359209bcb', 'email', 'kry.102@demo.sbe.local', 'email_verified', true), 'email', 'da819ed5-9cd7-4941-88f4-dbd359209bcb', NOW(), NOW(), NOW()),
  ('d96d8264-ded7-4742-8146-cb94e35db1c2'::uuid, 'd96d8264-ded7-4742-8146-cb94e35db1c2'::uuid, jsonb_build_object('sub', 'd96d8264-ded7-4742-8146-cb94e35db1c2', 'email', 'kry.103@demo.sbe.local', 'email_verified', true), 'email', 'd96d8264-ded7-4742-8146-cb94e35db1c2', NOW(), NOW(), NOW()),
  ('bd42d99c-e6bf-4aee-8525-1e5c3581fb7d'::uuid, 'bd42d99c-e6bf-4aee-8525-1e5c3581fb7d'::uuid, jsonb_build_object('sub', 'bd42d99c-e6bf-4aee-8525-1e5c3581fb7d', 'email', 'kry.104@demo.sbe.local', 'email_verified', true), 'email', 'bd42d99c-e6bf-4aee-8525-1e5c3581fb7d', NOW(), NOW(), NOW()),
  ('5c0bae3e-7250-4a2e-851c-8c9471d25071'::uuid, '5c0bae3e-7250-4a2e-851c-8c9471d25071'::uuid, jsonb_build_object('sub', '5c0bae3e-7250-4a2e-851c-8c9471d25071', 'email', 'kry.105@demo.sbe.local', 'email_verified', true), 'email', '5c0bae3e-7250-4a2e-851c-8c9471d25071', NOW(), NOW(), NOW()),
  ('d1a761ae-a91e-465c-8b5c-97587ac0dd86'::uuid, 'd1a761ae-a91e-465c-8b5c-97587ac0dd86'::uuid, jsonb_build_object('sub', 'd1a761ae-a91e-465c-8b5c-97587ac0dd86', 'email', 'kry.106@demo.sbe.local', 'email_verified', true), 'email', 'd1a761ae-a91e-465c-8b5c-97587ac0dd86', NOW(), NOW(), NOW()),
  ('8b1d8327-432d-4969-83d4-7d13d4090cda'::uuid, '8b1d8327-432d-4969-83d4-7d13d4090cda'::uuid, jsonb_build_object('sub', '8b1d8327-432d-4969-83d4-7d13d4090cda', 'email', 'kry.107@demo.sbe.local', 'email_verified', true), 'email', '8b1d8327-432d-4969-83d4-7d13d4090cda', NOW(), NOW(), NOW()),
  ('24401b78-4a62-40e2-89da-0e94d437b072'::uuid, '24401b78-4a62-40e2-89da-0e94d437b072'::uuid, jsonb_build_object('sub', '24401b78-4a62-40e2-89da-0e94d437b072', 'email', 'kry.108@demo.sbe.local', 'email_verified', true), 'email', '24401b78-4a62-40e2-89da-0e94d437b072', NOW(), NOW(), NOW()),
  ('7419716d-e25c-45cf-8548-a01120fb166b'::uuid, '7419716d-e25c-45cf-8548-a01120fb166b'::uuid, jsonb_build_object('sub', '7419716d-e25c-45cf-8548-a01120fb166b', 'email', 'kry.109@demo.sbe.local', 'email_verified', true), 'email', '7419716d-e25c-45cf-8548-a01120fb166b', NOW(), NOW(), NOW()),
  ('b3d2e915-f8a4-4e61-8a25-4fd52dcd04aa'::uuid, 'b3d2e915-f8a4-4e61-8a25-4fd52dcd04aa'::uuid, jsonb_build_object('sub', 'b3d2e915-f8a4-4e61-8a25-4fd52dcd04aa', 'email', 'kry.110@demo.sbe.local', 'email_verified', true), 'email', 'b3d2e915-f8a4-4e61-8a25-4fd52dcd04aa', NOW(), NOW(), NOW()),
  ('bb4f3f67-83d8-4d66-8817-835b98ddfb36'::uuid, 'bb4f3f67-83d8-4d66-8817-835b98ddfb36'::uuid, jsonb_build_object('sub', 'bb4f3f67-83d8-4d66-8817-835b98ddfb36', 'email', 'kry.111@demo.sbe.local', 'email_verified', true), 'email', 'bb4f3f67-83d8-4d66-8817-835b98ddfb36', NOW(), NOW(), NOW()),
  ('3a73a4c3-128f-4d47-8a0f-5a2303fe1c3a'::uuid, '3a73a4c3-128f-4d47-8a0f-5a2303fe1c3a'::uuid, jsonb_build_object('sub', '3a73a4c3-128f-4d47-8a0f-5a2303fe1c3a', 'email', 'kry.112@demo.sbe.local', 'email_verified', true), 'email', '3a73a4c3-128f-4d47-8a0f-5a2303fe1c3a', NOW(), NOW(), NOW()),
  ('cc399873-61fd-41f1-8d8a-0101e5924960'::uuid, 'cc399873-61fd-41f1-8d8a-0101e5924960'::uuid, jsonb_build_object('sub', 'cc399873-61fd-41f1-8d8a-0101e5924960', 'email', 'kry.113@demo.sbe.local', 'email_verified', true), 'email', 'cc399873-61fd-41f1-8d8a-0101e5924960', NOW(), NOW(), NOW()),
  ('320ebefe-5715-418f-8ee0-72d9a10b1a11'::uuid, '320ebefe-5715-418f-8ee0-72d9a10b1a11'::uuid, jsonb_build_object('sub', '320ebefe-5715-418f-8ee0-72d9a10b1a11', 'email', 'kry.114@demo.sbe.local', 'email_verified', true), 'email', '320ebefe-5715-418f-8ee0-72d9a10b1a11', NOW(), NOW(), NOW()),
  ('a8095936-88e6-4618-8f30-a423003cdf93'::uuid, 'a8095936-88e6-4618-8f30-a423003cdf93'::uuid, jsonb_build_object('sub', 'a8095936-88e6-4618-8f30-a423003cdf93', 'email', 'kry.115@demo.sbe.local', 'email_verified', true), 'email', 'a8095936-88e6-4618-8f30-a423003cdf93', NOW(), NOW(), NOW()),
  ('89bc58e6-c00b-42f2-8f54-22136fdccf44'::uuid, '89bc58e6-c00b-42f2-8f54-22136fdccf44'::uuid, jsonb_build_object('sub', '89bc58e6-c00b-42f2-8f54-22136fdccf44', 'email', 'kry.116@demo.sbe.local', 'email_verified', true), 'email', '89bc58e6-c00b-42f2-8f54-22136fdccf44', NOW(), NOW(), NOW()),
  ('5ffe8ae1-fae3-4aa6-8807-510897667372'::uuid, '5ffe8ae1-fae3-4aa6-8807-510897667372'::uuid, jsonb_build_object('sub', '5ffe8ae1-fae3-4aa6-8807-510897667372', 'email', 'kry.117@demo.sbe.local', 'email_verified', true), 'email', '5ffe8ae1-fae3-4aa6-8807-510897667372', NOW(), NOW(), NOW()),
  ('8ac2721a-432f-48b4-88bf-2247a96d1895'::uuid, '8ac2721a-432f-48b4-88bf-2247a96d1895'::uuid, jsonb_build_object('sub', '8ac2721a-432f-48b4-88bf-2247a96d1895', 'email', 'kry.118@demo.sbe.local', 'email_verified', true), 'email', '8ac2721a-432f-48b4-88bf-2247a96d1895', NOW(), NOW(), NOW()),
  ('95939ba3-83a0-44ae-8153-0215de1be4d8'::uuid, '95939ba3-83a0-44ae-8153-0215de1be4d8'::uuid, jsonb_build_object('sub', '95939ba3-83a0-44ae-8153-0215de1be4d8', 'email', 'kry.119@demo.sbe.local', 'email_verified', true), 'email', '95939ba3-83a0-44ae-8153-0215de1be4d8', NOW(), NOW(), NOW()),
  ('539e0929-832a-4adc-8538-3d6eb52c56fd'::uuid, '539e0929-832a-4adc-8538-3d6eb52c56fd'::uuid, jsonb_build_object('sub', '539e0929-832a-4adc-8538-3d6eb52c56fd', 'email', 'kry.120@demo.sbe.local', 'email_verified', true), 'email', '539e0929-832a-4adc-8538-3d6eb52c56fd', NOW(), NOW(), NOW()),
  ('982def2e-c98b-4e6b-8307-803fd4e70042'::uuid, '982def2e-c98b-4e6b-8307-803fd4e70042'::uuid, jsonb_build_object('sub', '982def2e-c98b-4e6b-8307-803fd4e70042', 'email', 'kry.121@demo.sbe.local', 'email_verified', true), 'email', '982def2e-c98b-4e6b-8307-803fd4e70042', NOW(), NOW(), NOW()),
  ('030b2683-3061-43d1-863d-586745f1141a'::uuid, '030b2683-3061-43d1-863d-586745f1141a'::uuid, jsonb_build_object('sub', '030b2683-3061-43d1-863d-586745f1141a', 'email', 'kry.122@demo.sbe.local', 'email_verified', true), 'email', '030b2683-3061-43d1-863d-586745f1141a', NOW(), NOW(), NOW()),
  ('7107603e-0a9f-4207-8f6c-41ef7bc87fa0'::uuid, '7107603e-0a9f-4207-8f6c-41ef7bc87fa0'::uuid, jsonb_build_object('sub', '7107603e-0a9f-4207-8f6c-41ef7bc87fa0', 'email', 'kry.123@demo.sbe.local', 'email_verified', true), 'email', '7107603e-0a9f-4207-8f6c-41ef7bc87fa0', NOW(), NOW(), NOW()),
  ('d301d410-6d13-48f8-8ce9-d40b2633d060'::uuid, 'd301d410-6d13-48f8-8ce9-d40b2633d060'::uuid, jsonb_build_object('sub', 'd301d410-6d13-48f8-8ce9-d40b2633d060', 'email', 'kry.124@demo.sbe.local', 'email_verified', true), 'email', 'd301d410-6d13-48f8-8ce9-d40b2633d060', NOW(), NOW(), NOW()),
  ('719ba25f-1481-4346-8001-4b2e8cf8b72e'::uuid, '719ba25f-1481-4346-8001-4b2e8cf8b72e'::uuid, jsonb_build_object('sub', '719ba25f-1481-4346-8001-4b2e8cf8b72e', 'email', 'kry.125@demo.sbe.local', 'email_verified', true), 'email', '719ba25f-1481-4346-8001-4b2e8cf8b72e', NOW(), NOW(), NOW()),
  ('b9a39739-5b72-4f87-8d46-161ebc951342'::uuid, 'b9a39739-5b72-4f87-8d46-161ebc951342'::uuid, jsonb_build_object('sub', 'b9a39739-5b72-4f87-8d46-161ebc951342', 'email', 'kry.126@demo.sbe.local', 'email_verified', true), 'email', 'b9a39739-5b72-4f87-8d46-161ebc951342', NOW(), NOW(), NOW()),
  ('b32f7315-5c1e-44c1-8772-26016ce63de9'::uuid, 'b32f7315-5c1e-44c1-8772-26016ce63de9'::uuid, jsonb_build_object('sub', 'b32f7315-5c1e-44c1-8772-26016ce63de9', 'email', 'kry.127@demo.sbe.local', 'email_verified', true), 'email', 'b32f7315-5c1e-44c1-8772-26016ce63de9', NOW(), NOW(), NOW()),
  ('7d1a07aa-b229-4616-8b4a-4122e69ddaa2'::uuid, '7d1a07aa-b229-4616-8b4a-4122e69ddaa2'::uuid, jsonb_build_object('sub', '7d1a07aa-b229-4616-8b4a-4122e69ddaa2', 'email', 'kry.128@demo.sbe.local', 'email_verified', true), 'email', '7d1a07aa-b229-4616-8b4a-4122e69ddaa2', NOW(), NOW(), NOW()),
  ('9f2a88f5-3799-4a92-8691-2ad4c7a6e74d'::uuid, '9f2a88f5-3799-4a92-8691-2ad4c7a6e74d'::uuid, jsonb_build_object('sub', '9f2a88f5-3799-4a92-8691-2ad4c7a6e74d', 'email', 'kry.129@demo.sbe.local', 'email_verified', true), 'email', '9f2a88f5-3799-4a92-8691-2ad4c7a6e74d', NOW(), NOW(), NOW()),
  ('c141e34f-d6e5-448c-8ed5-9839deded2ea'::uuid, 'c141e34f-d6e5-448c-8ed5-9839deded2ea'::uuid, jsonb_build_object('sub', 'c141e34f-d6e5-448c-8ed5-9839deded2ea', 'email', 'kry.130@demo.sbe.local', 'email_verified', true), 'email', 'c141e34f-d6e5-448c-8ed5-9839deded2ea', NOW(), NOW(), NOW()),
  ('09c7646a-8657-499a-807b-dae3cf2c9a3a'::uuid, '09c7646a-8657-499a-807b-dae3cf2c9a3a'::uuid, jsonb_build_object('sub', '09c7646a-8657-499a-807b-dae3cf2c9a3a', 'email', 'kry.131@demo.sbe.local', 'email_verified', true), 'email', '09c7646a-8657-499a-807b-dae3cf2c9a3a', NOW(), NOW(), NOW()),
  ('fc6366d2-cd7d-4f28-81cf-d99ded180846'::uuid, 'fc6366d2-cd7d-4f28-81cf-d99ded180846'::uuid, jsonb_build_object('sub', 'fc6366d2-cd7d-4f28-81cf-d99ded180846', 'email', 'kry.132@demo.sbe.local', 'email_verified', true), 'email', 'fc6366d2-cd7d-4f28-81cf-d99ded180846', NOW(), NOW(), NOW()),
  ('60c5da6b-6c01-4389-809d-cbd67a069038'::uuid, '60c5da6b-6c01-4389-809d-cbd67a069038'::uuid, jsonb_build_object('sub', '60c5da6b-6c01-4389-809d-cbd67a069038', 'email', 'kry.133@demo.sbe.local', 'email_verified', true), 'email', '60c5da6b-6c01-4389-809d-cbd67a069038', NOW(), NOW(), NOW()),
  ('a167b16f-9845-4de4-8c10-928aa259a748'::uuid, 'a167b16f-9845-4de4-8c10-928aa259a748'::uuid, jsonb_build_object('sub', 'a167b16f-9845-4de4-8c10-928aa259a748', 'email', 'kry.134@demo.sbe.local', 'email_verified', true), 'email', 'a167b16f-9845-4de4-8c10-928aa259a748', NOW(), NOW(), NOW()),
  ('d16a80b4-ada3-42a2-8080-537fd22618a0'::uuid, 'd16a80b4-ada3-42a2-8080-537fd22618a0'::uuid, jsonb_build_object('sub', 'd16a80b4-ada3-42a2-8080-537fd22618a0', 'email', 'kry.135@demo.sbe.local', 'email_verified', true), 'email', 'd16a80b4-ada3-42a2-8080-537fd22618a0', NOW(), NOW(), NOW()),
  ('7ea7bef0-009c-4ddc-8def-f61ea7ff35f4'::uuid, '7ea7bef0-009c-4ddc-8def-f61ea7ff35f4'::uuid, jsonb_build_object('sub', '7ea7bef0-009c-4ddc-8def-f61ea7ff35f4', 'email', 'kry.136@demo.sbe.local', 'email_verified', true), 'email', '7ea7bef0-009c-4ddc-8def-f61ea7ff35f4', NOW(), NOW(), NOW()),
  ('a6d8233a-5cba-425e-8899-ef99ff5ecc48'::uuid, 'a6d8233a-5cba-425e-8899-ef99ff5ecc48'::uuid, jsonb_build_object('sub', 'a6d8233a-5cba-425e-8899-ef99ff5ecc48', 'email', 'kry.137@demo.sbe.local', 'email_verified', true), 'email', 'a6d8233a-5cba-425e-8899-ef99ff5ecc48', NOW(), NOW(), NOW()),
  ('1dc3a149-2e73-4a9f-8ff3-04bede98dc93'::uuid, '1dc3a149-2e73-4a9f-8ff3-04bede98dc93'::uuid, jsonb_build_object('sub', '1dc3a149-2e73-4a9f-8ff3-04bede98dc93', 'email', 'kry.138@demo.sbe.local', 'email_verified', true), 'email', '1dc3a149-2e73-4a9f-8ff3-04bede98dc93', NOW(), NOW(), NOW()),
  ('4a7f5d09-5bbe-4fcc-8bb7-f252518a7d6a'::uuid, '4a7f5d09-5bbe-4fcc-8bb7-f252518a7d6a'::uuid, jsonb_build_object('sub', '4a7f5d09-5bbe-4fcc-8bb7-f252518a7d6a', 'email', 'kry.139@demo.sbe.local', 'email_verified', true), 'email', '4a7f5d09-5bbe-4fcc-8bb7-f252518a7d6a', NOW(), NOW(), NOW()),
  ('c180bc38-5097-4424-8c86-4c0fb4c14f07'::uuid, 'c180bc38-5097-4424-8c86-4c0fb4c14f07'::uuid, jsonb_build_object('sub', 'c180bc38-5097-4424-8c86-4c0fb4c14f07', 'email', 'kry.140@demo.sbe.local', 'email_verified', true), 'email', 'c180bc38-5097-4424-8c86-4c0fb4c14f07', NOW(), NOW(), NOW())
ON CONFLICT DO NOTHING;

-- 2. Karyawan (supervisor lebih dulu karena atasan dirujuk oleh bawahannya)

INSERT INTO public.employees (
  uid, nik, name, email, phone, address, position, division_id, role, supervisor_uid, shift_code, join_date, contract_type, contract_end, contract_signed, contract_signed_at, base_salary, position_allowance, meal_transport_allowance, leave_quota, photo_url, is_active, attendance_exempt
) VALUES
  ('5f50ceea-5351-4799-8d05-857a4a5bbd5c', 'HRD-0001', 'Fikri Ramadhan', 'admin@demo.sbe.local', '081234567890', 'Jl. Merdeka No. 1, Jakarta Pusat', 'Manajer HRD', 'div-hrd', 'hrd', NULL, 'REGULER', '2021-02-01', 'PKWTT', '2026-02-01', TRUE, '2021-02-01T08:00:00+07:00', 9500000, 2500000, 750000, 12, '', TRUE, TRUE),
  ('5436dc56-a211-4bf8-8ced-f781679f9463', 'HRD-0002', 'Dewi Anggraini', 'hrd.payroll@demo.sbe.local', '081234568027', 'Jl. Merdeka No. 2, Jakarta Pusat', 'Staf Payroll', 'div-hrd', 'hrd', NULL, 'REGULER', '2022-03-14', 'PKWTT', '2027-03-14', TRUE, '2022-03-14T08:00:00+07:00', 6500000, 500000, 750000, 12, '', TRUE, TRUE),
  ('7abb35f0-3b40-43f0-8e5e-907c68b7c12a', 'HRD-0003', 'Rizky Pratama', 'hrd.rekrutmen@demo.sbe.local', '081234568164', 'Jl. Merdeka No. 3, Jakarta Pusat', 'Staf Rekrutmen', 'div-hrd', 'hrd', NULL, 'REGULER', '2023-07-03', 'PKWT', '2025-07-03', TRUE, '2023-07-03T08:00:00+07:00', 6000000, 500000, 750000, 12, '', TRUE, TRUE),
  ('3af0b0ad-a9fd-4061-876e-a43b5c640862', 'HRD-0004', 'Sari Wulandari', 'hrd.umum@demo.sbe.local', '081234568301', 'Jl. Merdeka No. 4, Jakarta Pusat', 'Staf Umum & GA', 'div-hrd', 'hrd', NULL, 'REGULER', '2023-01-09', 'PKWT', '2025-01-09', TRUE, '2023-01-09T08:00:00+07:00', 5800000, 500000, 750000, 12, '', TRUE, TRUE),
  ('8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'SEC-0001', 'Bambang Sutrisno', 'spv.security1@demo.sbe.local', '081234568438', 'Jl. Merdeka No. 5, Jakarta Pusat', 'Koordinator Security', 'div-sec', 'supervisor', NULL, 'SECURITY24', '2020-06-15', 'PKWTT', '2025-06-15', TRUE, '2020-06-15T08:00:00+07:00', 5800000, 1200000, 700000, 12, '', TRUE, FALSE),
  ('474268f3-6b60-477f-8d5d-c928a0f6fcb1', 'SEC-0002', 'Agus Salim', 'spv.security2@demo.sbe.local', '081234568575', 'Jl. Merdeka No. 6, Jakarta Pusat', 'Koordinator Security', 'div-sec', 'supervisor', NULL, 'SECURITY24', '2022-02-01', 'PKWT', '2024-02-01', TRUE, '2022-02-01T08:00:00+07:00', 5500000, 1200000, 700000, 12, '', TRUE, FALSE),
  ('fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'CLN-0001', 'Nurhayati', 'spv.cs1@demo.sbe.local', '081234568712', 'Jl. Merdeka No. 7, Jakarta Pusat', 'Koordinator Cleaning Service', 'div-cs', 'supervisor', NULL, 'PAGI', '2021-05-10', 'PKWTT', '2026-05-10', TRUE, '2021-05-10T08:00:00+07:00', 5200000, 1200000, 700000, 12, '', TRUE, FALSE),
  ('c4847ac3-664b-441e-8405-32c97f8c6e35', 'OPS-0001', 'Hendra Gunawan', 'spv.ops1@demo.sbe.local', '081234568849', 'Jl. Merdeka No. 8, Jakarta Pusat', 'Koordinator Operasional', 'div-ops', 'supervisor', NULL, 'REGULER', '2020-01-06', 'PKWTT', '2025-01-06', TRUE, '2020-01-06T08:00:00+07:00', 6000000, 1200000, 700000, 12, '', TRUE, FALSE),
  ('d0670849-eef7-471e-838f-79b2c5f1f54b', 'OPS-0002', 'Yusuf Maulana', 'spv.ops2@demo.sbe.local', '081234568986', 'Jl. Merdeka No. 9, Jakarta Pusat', 'Koordinator Operasional', 'div-ops', 'supervisor', NULL, 'REGULER', '2022-08-01', 'PKWT', '2024-08-01', TRUE, '2022-08-01T08:00:00+07:00', 5700000, 1200000, 700000, 12, '', TRUE, FALSE),
  ('188d66d2-e29e-46de-889b-0d91b6dd0db3', 'FIN-0001', 'Ratna Sari Dewi', 'spv.fin1@demo.sbe.local', '081234569123', 'Jl. Merdeka No. 10, Jakarta Pusat', 'Koordinator Keuangan', 'div-fin', 'supervisor', NULL, 'REGULER', '2021-09-01', 'PKWTT', '2026-09-01', TRUE, '2021-09-01T08:00:00+07:00', 6200000, 1200000, 700000, 12, '', TRUE, FALSE),
  ('48357d55-2111-4f1d-870a-cb6a88342f8e', 'SEC-0003', 'Slamet Riyadi', 'kry.101@demo.sbe.local', '081234569260', 'Jl. Merdeka No. 11, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'SECURITY24', '2022-04-01', 'PKWT', '2024-04-01', TRUE, '2022-04-01T08:00:00+07:00', 4400000, 350000, 650000, 12, '', TRUE, FALSE),
  ('da819ed5-9cd7-4941-88f4-dbd359209bcb', 'SEC-0004', 'Joko Susilo', 'kry.102@demo.sbe.local', '081234569397', 'Jl. Merdeka No. 12, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', 'PAGI', '2022-06-13', 'PKWT', '2024-06-13', TRUE, '2022-06-13T08:00:00+07:00', 4400000, 350000, 650000, 12, '', TRUE, FALSE),
  ('d96d8264-ded7-4742-8146-cb94e35db1c2', 'SEC-0005', 'Ahmad Fauzi', 'kry.103@demo.sbe.local', '081234569534', 'Jl. Merdeka No. 13, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'SIANG', '2023-01-16', 'PKWT', '2025-01-16', TRUE, '2023-01-16T08:00:00+07:00', 4400000, 350000, 650000, 12, '', TRUE, FALSE),
  ('bd42d99c-e6bf-4aee-8525-1e5c3581fb7d', 'SEC-0006', 'Budi Santoso', 'kry.104@demo.sbe.local', '081234569671', 'Jl. Merdeka No. 14, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', 'MALAM', '2023-03-06', 'PKWT', '2025-03-06', TRUE, '2023-03-06T08:00:00+07:00', 4400000, 350000, 650000, 12, '', TRUE, FALSE),
  ('5c0bae3e-7250-4a2e-851c-8c9471d25071', 'SEC-0007', 'Dedi Kurniawan', 'kry.105@demo.sbe.local', '081234569808', 'Jl. Merdeka No. 15, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'SECURITY24', '2023-08-01', 'PKO', '2024-08-01', TRUE, '2023-08-01T08:00:00+07:00', 4300000, 350000, 650000, 12, '', TRUE, FALSE),
  ('d1a761ae-a91e-465c-8b5c-97587ac0dd86', 'SEC-0008', 'Eko Prasetyo', 'kry.106@demo.sbe.local', '081234569945', 'Jl. Merdeka No. 16, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', 'SECURITY24', '2024-02-05', 'PKWT', '2026-02-05', TRUE, '2024-02-05T08:00:00+07:00', 4400000, 350000, 650000, 12, '', TRUE, FALSE),
  ('8b1d8327-432d-4969-83d4-7d13d4090cda', 'SEC-0009', 'Farid Maulana', 'kry.107@demo.sbe.local', '081234570082', 'Jl. Merdeka No. 17, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'SECURITY24', '2024-05-02', 'PKWT', '2026-05-02', TRUE, '2024-05-02T08:00:00+07:00', 4400000, 350000, 650000, 12, '', TRUE, FALSE),
  ('24401b78-4a62-40e2-89da-0e94d437b072', 'SEC-0010', 'Gunawan Wibisono', 'kry.108@demo.sbe.local', '081234570219', 'Jl. Merdeka No. 18, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', 'PAGI', '2024-09-02', 'PKWT', '2026-09-02', TRUE, '2024-09-02T08:00:00+07:00', 4400000, 350000, 650000, 12, '', TRUE, FALSE),
  ('7419716d-e25c-45cf-8548-a01120fb166b', 'SEC-0011', 'Heri Setiawan', 'kry.109@demo.sbe.local', '081234570356', 'Jl. Merdeka No. 19, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'SIANG', '2025-01-06', 'PKWT', '2027-01-06', TRUE, '2025-01-06T08:00:00+07:00', 4500000, 350000, 650000, 12, '', TRUE, FALSE),
  ('b3d2e915-f8a4-4e61-8a25-4fd52dcd04aa', 'SEC-0012', 'Irfan Hidayat', 'kry.110@demo.sbe.local', '081234570493', 'Jl. Merdeka No. 20, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', 'MALAM', '2025-03-03', 'PKWT', '2027-03-03', TRUE, '2025-03-03T08:00:00+07:00', 4500000, 350000, 650000, 12, '', TRUE, FALSE),
  ('bb4f3f67-83d8-4d66-8817-835b98ddfb36', 'SEC-0013', 'Jaka Permana', 'kry.111@demo.sbe.local', '081234570630', 'Jl. Merdeka No. 21, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'SECURITY24', '2025-07-07', 'PKWT', '2027-07-07', TRUE, '2025-07-07T08:00:00+07:00', 4500000, 350000, 650000, 12, '', TRUE, FALSE),
  ('3a73a4c3-128f-4d47-8a0f-5a2303fe1c3a', 'SEC-0014', 'Kurnia Sandi', 'kry.112@demo.sbe.local', '081234570767', 'Jl. Merdeka No. 22, Jakarta Pusat', 'Anggota Security', 'div-sec', 'employee', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', 'SECURITY24', '2025-10-06', 'PKWT', '2027-10-06', TRUE, '2025-10-06T08:00:00+07:00', 4500000, 350000, 650000, 12, '', TRUE, FALSE),
  ('cc399873-61fd-41f1-8d8a-0101e5924960', 'CLN-0002', 'Lestari Ningsih', 'kry.113@demo.sbe.local', '081234570904', 'Jl. Merdeka No. 23, Jakarta Pusat', 'Petugas Cleaning Service', 'div-cs', 'employee', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'PAGI', '2022-05-09', 'PKWT', '2024-05-09', TRUE, '2022-05-09T08:00:00+07:00', 4200000, 350000, 650000, 12, '', TRUE, FALSE),
  ('320ebefe-5715-418f-8ee0-72d9a10b1a11', 'CLN-0003', 'Murni Astuti', 'kry.114@demo.sbe.local', '081234571041', 'Jl. Merdeka No. 24, Jakarta Pusat', 'Petugas Cleaning Service', 'div-cs', 'employee', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'REGULER', '2022-11-01', 'PKWT', '2024-11-01', TRUE, '2022-11-01T08:00:00+07:00', 4200000, 350000, 650000, 12, '', TRUE, FALSE),
  ('a8095936-88e6-4618-8f30-a423003cdf93', 'CLN-0004', 'Novi Rahmawati', 'kry.115@demo.sbe.local', '081234571178', 'Jl. Merdeka No. 25, Jakarta Pusat', 'Petugas Cleaning Service', 'div-cs', 'employee', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'PAGI', '2023-04-03', 'PKWT', '2025-04-03', TRUE, '2023-04-03T08:00:00+07:00', 4200000, 350000, 650000, 12, '', TRUE, FALSE),
  ('89bc58e6-c00b-42f2-8f54-22136fdccf44', 'CLN-0005', 'Padmi Suryani', 'kry.116@demo.sbe.local', '081234571315', 'Jl. Merdeka No. 26, Jakarta Pusat', 'Petugas Cleaning Service', 'div-cs', 'employee', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'PAGI', '2023-09-04', 'PKWT', '2025-09-04', TRUE, '2023-09-04T08:00:00+07:00', 4200000, 350000, 650000, 12, '', TRUE, FALSE),
  ('5ffe8ae1-fae3-4aa6-8807-510897667372', 'CLN-0006', 'Qori Amelia', 'kry.117@demo.sbe.local', '081234571452', 'Jl. Merdeka No. 27, Jakarta Pusat', 'Petugas Cleaning Service', 'div-cs', 'employee', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'REGULER', '2024-01-08', 'PKO', '2025-01-08', TRUE, '2024-01-08T08:00:00+07:00', 4100000, 350000, 650000, 12, '', TRUE, FALSE),
  ('8ac2721a-432f-48b4-88bf-2247a96d1895', 'CLN-0007', 'Rina Marlina', 'kry.118@demo.sbe.local', '081234571589', 'Jl. Merdeka No. 28, Jakarta Pusat', 'Petugas Cleaning Service', 'div-cs', 'employee', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'PAGI', '2024-06-03', 'PKWT', '2026-06-03', TRUE, '2024-06-03T08:00:00+07:00', 4300000, 350000, 650000, 12, '', TRUE, FALSE),
  ('95939ba3-83a0-44ae-8153-0215de1be4d8', 'CLN-0008', 'Siti Aminah', 'kry.119@demo.sbe.local', '081234571726', 'Jl. Merdeka No. 29, Jakarta Pusat', 'Petugas Cleaning Service', 'div-cs', 'employee', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'PAGI', '2024-11-04', 'PKWT', '2026-11-04', TRUE, '2024-11-04T08:00:00+07:00', 4300000, 350000, 650000, 12, '', TRUE, FALSE),
  ('539e0929-832a-4adc-8538-3d6eb52c56fd', 'CLN-0009', 'Tuti Herawati', 'kry.120@demo.sbe.local', '081234571863', 'Jl. Merdeka No. 30, Jakarta Pusat', 'Petugas Cleaning Service', 'div-cs', 'employee', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'REGULER', '2025-04-07', 'PKWT', '2027-04-07', TRUE, '2025-04-07T08:00:00+07:00', 4300000, 350000, 650000, 12, '', TRUE, FALSE),
  ('982def2e-c98b-4e6b-8307-803fd4e70042', 'CLN-0010', 'Umi Kalsum', 'kry.121@demo.sbe.local', '081234572000', 'Jl. Merdeka No. 31, Jakarta Pusat', 'Petugas Cleaning Service', 'div-cs', 'employee', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'PAGI', '2025-08-04', 'PKWT', '2027-08-04', TRUE, '2025-08-04T08:00:00+07:00', 4300000, 350000, 650000, 12, '', TRUE, FALSE),
  ('030b2683-3061-43d1-863d-586745f1141a', 'OPS-0003', 'Vina Oktaviani', 'kry.122@demo.sbe.local', '081234572137', 'Jl. Merdeka No. 32, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'REGULER', '2022-03-07', 'PKWT', '2024-03-07', TRUE, '2022-03-07T08:00:00+07:00', 4600000, 350000, 650000, 12, '', TRUE, FALSE),
  ('7107603e-0a9f-4207-8f6c-41ef7bc87fa0', 'OPS-0004', 'Wahyu Setiadi', 'kry.123@demo.sbe.local', '081234572274', 'Jl. Merdeka No. 33, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'd0670849-eef7-471e-838f-79b2c5f1f54b', 'SIANG', '2022-09-05', 'PKWT', '2024-09-05', TRUE, '2022-09-05T08:00:00+07:00', 4600000, 350000, 650000, 12, '', TRUE, FALSE),
  ('d301d410-6d13-48f8-8ce9-d40b2633d060', 'OPS-0005', 'Xaverius Sitorus', 'kry.124@demo.sbe.local', '081234572411', 'Jl. Merdeka No. 34, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'REGULER', '2023-02-06', 'PKWT', '2025-02-06', TRUE, '2023-02-06T08:00:00+07:00', 4600000, 350000, 650000, 12, '', TRUE, FALSE),
  ('719ba25f-1481-4346-8001-4b2e8cf8b72e', 'OPS-0006', 'Yudi Hartono', 'kry.125@demo.sbe.local', '081234572548', 'Jl. Merdeka No. 35, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'd0670849-eef7-471e-838f-79b2c5f1f54b', 'REGULER', '2023-06-05', 'PKWT', '2025-06-05', TRUE, '2023-06-05T08:00:00+07:00', 4600000, 350000, 650000, 12, '', TRUE, FALSE),
  ('b9a39739-5b72-4f87-8d46-161ebc951342', 'OPS-0007', 'Zainal Abidin', 'kry.126@demo.sbe.local', '081234572685', 'Jl. Merdeka No. 36, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'REGULER', '2023-10-02', 'PKWT', '2025-10-02', TRUE, '2023-10-02T08:00:00+07:00', 4600000, 350000, 650000, 12, '', TRUE, FALSE),
  ('b32f7315-5c1e-44c1-8772-26016ce63de9', 'OPS-0008', 'Ade Saputra', 'kry.127@demo.sbe.local', '081234572822', 'Jl. Merdeka No. 37, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'd0670849-eef7-471e-838f-79b2c5f1f54b', 'SIANG', '2024-02-05', 'PKWT', '2026-02-05', TRUE, '2024-02-05T08:00:00+07:00', 4700000, 350000, 650000, 12, '', TRUE, FALSE),
  ('7d1a07aa-b229-4616-8b4a-4122e69ddaa2', 'OPS-0009', 'Bayu Nugroho', 'kry.128@demo.sbe.local', '081234572959', 'Jl. Merdeka No. 38, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'REGULER', '2024-05-06', 'PKWT', '2026-05-06', TRUE, '2024-05-06T08:00:00+07:00', 4700000, 350000, 650000, 12, '', TRUE, FALSE),
  ('9f2a88f5-3799-4a92-8691-2ad4c7a6e74d', 'OPS-0010', 'Citra Ayu Lestari', 'kry.129@demo.sbe.local', '081234573096', 'Jl. Merdeka No. 39, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'd0670849-eef7-471e-838f-79b2c5f1f54b', 'REGULER', '2024-08-05', 'PKWT', '2026-08-05', TRUE, '2024-08-05T08:00:00+07:00', 4700000, 350000, 650000, 12, '', TRUE, FALSE),
  ('c141e34f-d6e5-448c-8ed5-9839deded2ea', 'OPS-0011', 'Dwi Handoko', 'kry.130@demo.sbe.local', '081234573233', 'Jl. Merdeka No. 40, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'REGULER', '2024-12-02', 'PKO', '2025-12-02', TRUE, '2024-12-02T08:00:00+07:00', 4500000, 350000, 650000, 12, '', TRUE, FALSE),
  ('09c7646a-8657-499a-807b-dae3cf2c9a3a', 'OPS-0012', 'Erna Susanti', 'kry.131@demo.sbe.local', '081234573370', 'Jl. Merdeka No. 41, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'd0670849-eef7-471e-838f-79b2c5f1f54b', 'SIANG', '2025-02-03', 'PKWT', '2027-02-03', TRUE, '2025-02-03T08:00:00+07:00', 4700000, 350000, 650000, 12, '', TRUE, FALSE),
  ('fc6366d2-cd7d-4f28-81cf-d99ded180846', 'OPS-0013', 'Fajar Ramadhan', 'kry.132@demo.sbe.local', '081234573507', 'Jl. Merdeka No. 42, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'REGULER', '2025-06-02', 'PKWT', '2027-06-02', TRUE, '2025-06-02T08:00:00+07:00', 4700000, 350000, 650000, 12, '', TRUE, FALSE),
  ('60c5da6b-6c01-4389-809d-cbd67a069038', 'OPS-0014', 'Gilang Saputra', 'kry.133@demo.sbe.local', '081234573644', 'Jl. Merdeka No. 43, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'd0670849-eef7-471e-838f-79b2c5f1f54b', 'REGULER', '2025-09-01', 'PKWT', '2027-09-01', TRUE, '2025-09-01T08:00:00+07:00', 4700000, 350000, 650000, 12, '', TRUE, FALSE),
  ('a167b16f-9845-4de4-8c10-928aa259a748', 'OPS-0015', 'Hana Pertiwi', 'kry.134@demo.sbe.local', '081234573781', 'Jl. Merdeka No. 44, Jakarta Pusat', 'Staf Operasional', 'div-ops', 'employee', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'REGULER', '2025-11-03', 'PKWT', '2027-11-03', TRUE, '2025-11-03T08:00:00+07:00', 4700000, 350000, 650000, 12, '', TRUE, FALSE),
  ('d16a80b4-ada3-42a2-8080-537fd22618a0', 'FIN-0002', 'Indah Permata Sari', 'kry.135@demo.sbe.local', '081234573918', 'Jl. Merdeka No. 45, Jakarta Pusat', 'Staf Keuangan', 'div-fin', 'employee', '188d66d2-e29e-46de-889b-0d91b6dd0db3', 'REGULER', '2022-07-04', 'PKWT', '2024-07-04', TRUE, '2022-07-04T08:00:00+07:00', 5000000, 350000, 650000, 12, '', TRUE, FALSE),
  ('7ea7bef0-009c-4ddc-8def-f61ea7ff35f4', 'FIN-0003', 'Joni Iskandar', 'kry.136@demo.sbe.local', '081234574055', 'Jl. Merdeka No. 46, Jakarta Pusat', 'Staf Keuangan', 'div-fin', 'employee', '188d66d2-e29e-46de-889b-0d91b6dd0db3', 'REGULER', '2023-03-06', 'PKWT', '2025-03-06', TRUE, '2023-03-06T08:00:00+07:00', 5000000, 350000, 650000, 12, '', TRUE, FALSE),
  ('a6d8233a-5cba-425e-8899-ef99ff5ecc48', 'FIN-0004', 'Kartika Dewi', 'kry.137@demo.sbe.local', '081234574192', 'Jl. Merdeka No. 47, Jakarta Pusat', 'Staf Keuangan', 'div-fin', 'employee', '188d66d2-e29e-46de-889b-0d91b6dd0db3', 'REGULER', '2023-11-06', 'PKWT', '2025-11-06', TRUE, '2023-11-06T08:00:00+07:00', 5000000, 350000, 650000, 12, '', TRUE, FALSE),
  ('1dc3a149-2e73-4a9f-8ff3-04bede98dc93', 'FIN-0005', 'Lukman Hakim', 'kry.138@demo.sbe.local', '081234574329', 'Jl. Merdeka No. 48, Jakarta Pusat', 'Staf Keuangan', 'div-fin', 'employee', '188d66d2-e29e-46de-889b-0d91b6dd0db3', 'REGULER', '2024-04-01', 'PKWT', '2026-04-01', TRUE, '2024-04-01T08:00:00+07:00', 5100000, 350000, 650000, 12, '', TRUE, FALSE),
  ('4a7f5d09-5bbe-4fcc-8bb7-f252518a7d6a', 'FIN-0006', 'Mega Wulandari', 'kry.139@demo.sbe.local', '081234574466', 'Jl. Merdeka No. 49, Jakarta Pusat', 'Staf Keuangan', 'div-fin', 'employee', '188d66d2-e29e-46de-889b-0d91b6dd0db3', 'REGULER', '2025-05-05', 'PKWT', '2027-05-05', TRUE, '2025-05-05T08:00:00+07:00', 5100000, 350000, 650000, 12, '', TRUE, FALSE),
  ('c180bc38-5097-4424-8c86-4c0fb4c14f07', 'FIN-0007', 'Nanda Pratama', 'kry.140@demo.sbe.local', '081234574603', 'Jl. Merdeka No. 50, Jakarta Pusat', 'Staf Keuangan', 'div-fin', 'employee', '188d66d2-e29e-46de-889b-0d91b6dd0db3', 'REGULER', '2025-12-01', 'PKWT', '2027-12-01', TRUE, '2025-12-01T08:00:00+07:00', 5100000, 350000, 650000, 12, '', TRUE, FALSE)
ON CONFLICT DO NOTHING;

-- 3. Profil kepegawaian (KTP/KK, keluarga, rekening)

INSERT INTO public.employee_profiles (
  uid, ktp_number, kk_number, full_name_ktp, birth_place, birth_date, ktp_address, gender, mother_name, work_region, project_name, marital_status, children_count, dependents_others, family_verified_at, bank_name, bank_account_number, bank_account_name, emergency_contact_name, emergency_contact_phone, last_education, ptkp_status, npwp_number
) VALUES
  ('5f50ceea-5351-4799-8d05-857a4a5bbd5c', '3174000400000000', '3174000500000000', 'FIKRI RAMADHAN', 'Jakarta', '1975-01-01', 'Jl. Merdeka No. 1, Jakarta Pusat', 'Laki-laki', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 0, NOW(), 'BCA', '1000000000', 'FIKRI RAMADHAN', 'Fikri (keluarga)', '081234567890', 'SMA/SMK', 'K/0', ''),
  ('5436dc56-a211-4bf8-8ced-f781679f9463', '3174000401234567', '3174000507654321', 'DEWI ANGGRAINI', 'Bogor', '1976-02-02', 'Jl. Merdeka No. 2, Jakarta Pusat', 'Perempuan', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'Mandiri', '1001234567', 'DEWI ANGGRAINI', 'Dewi (keluarga)', '081234568027', 'D3', 'TK/0', '091234567890254'),
  ('7abb35f0-3b40-43f0-8e5e-907c68b7c12a', '3174000402469134', '3174000515308642', 'RIZKY PRATAMA', 'Bekasi', '1977-03-03', 'Jl. Merdeka No. 3, Jakarta Pusat', 'Laki-laki', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BRI', '1002469134', 'RIZKY PRATAMA', 'Rizky (keluarga)', '081234568164', 'S1', 'TK/0', ''),
  ('3af0b0ad-a9fd-4061-876e-a43b5c640862', '3174000403703701', '3174000522962963', 'SARI WULANDARI', 'Depok', '1978-04-04', 'Jl. Merdeka No. 4, Jakarta Pusat', 'Perempuan', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 1, NOW(), 'BNI', '1003703701', 'SARI WULANDARI', 'Sari (keluarga)', '081234568301', 'SMA/SMK', 'K/0', '091234567890516'),
  ('8bc8a501-13e3-469d-8fd4-d45f92614a6b', '3174000404938268', '3174000530617284', 'BAMBANG SUTRISNO', 'Tangerang', '1979-05-05', 'Jl. Merdeka No. 5, Jakarta Pusat', 'Laki-laki', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BCA', '1004938268', 'BAMBANG SUTRISNO', 'Bambang (keluarga)', '081234568438', 'D3', 'TK/0', ''),
  ('474268f3-6b60-477f-8d5d-c928a0f6fcb1', '3174000406172835', '3174000538271605', 'AGUS SALIM', 'Jakarta', '1980-06-06', 'Jl. Merdeka No. 6, Jakarta Pusat', 'Laki-laki', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'Mandiri', '1006172835', 'AGUS SALIM', 'Agus (keluarga)', '081234568575', 'S1', 'TK/0', '091234567890778'),
  ('fbf96503-f0fc-41eb-8144-1d8d06b8b423', '3174000407407402', '3174000545925926', 'NURHAYATI', 'Bogor', '1981-07-07', 'Jl. Merdeka No. 7, Jakarta Pusat', 'Perempuan', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 0, NOW(), 'BRI', '1007407402', 'NURHAYATI', 'Nurhayati (keluarga)', '081234568712', 'SMA/SMK', 'K/0', ''),
  ('c4847ac3-664b-441e-8405-32c97f8c6e35', '3174000408641969', '3174000553580247', 'HENDRA GUNAWAN', 'Bekasi', '1982-08-08', 'Jl. Merdeka No. 8, Jakarta Pusat', 'Laki-laki', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'BNI', '1008641969', 'HENDRA GUNAWAN', 'Hendra (keluarga)', '081234568849', 'D3', 'TK/0', '091234567891040'),
  ('d0670849-eef7-471e-838f-79b2c5f1f54b', '3174000409876536', '3174000561234568', 'YUSUF MAULANA', 'Depok', '1983-09-09', 'Jl. Merdeka No. 9, Jakarta Pusat', 'Laki-laki', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BCA', '1009876536', 'YUSUF MAULANA', 'Yusuf (keluarga)', '081234568986', 'S1', 'TK/0', ''),
  ('188d66d2-e29e-46de-889b-0d91b6dd0db3', '3174000411111103', '3174000568888889', 'RATNA SARI DEWI', 'Tangerang', '1984-10-10', 'Jl. Merdeka No. 10, Jakarta Pusat', 'Perempuan', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 1, NOW(), 'Mandiri', '1011111103', 'RATNA SARI DEWI', 'Ratna (keluarga)', '081234569123', 'SMA/SMK', 'K/0', '091234567891302'),
  ('48357d55-2111-4f1d-870a-cb6a88342f8e', '3174000412345670', '3174000576543210', 'SLAMET RIYADI', 'Jakarta', '1985-11-11', 'Jl. Merdeka No. 11, Jakarta Pusat', 'Laki-laki', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BRI', '1012345670', 'SLAMET RIYADI', 'Slamet (keluarga)', '081234569260', 'D3', 'TK/0', ''),
  ('da819ed5-9cd7-4941-88f4-dbd359209bcb', '3174000413580237', '3174000584197531', 'JOKO SUSILO', 'Bogor', '1986-12-12', 'Jl. Merdeka No. 12, Jakarta Pusat', 'Laki-laki', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'BNI', '1013580237', 'JOKO SUSILO', 'Joko (keluarga)', '081234569397', 'S1', 'TK/0', '091234567891564'),
  ('d96d8264-ded7-4742-8146-cb94e35db1c2', '3174000414814804', '3174000591851852', 'AHMAD FAUZI', 'Bekasi', '1987-01-13', 'Jl. Merdeka No. 13, Jakarta Pusat', 'Laki-laki', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 0, NOW(), 'BCA', '1014814804', 'AHMAD FAUZI', 'Ahmad (keluarga)', '081234569534', 'SMA/SMK', 'K/0', ''),
  ('bd42d99c-e6bf-4aee-8525-1e5c3581fb7d', '3174000416049371', '3174000599506173', 'BUDI SANTOSO', 'Depok', '1988-02-14', 'Jl. Merdeka No. 14, Jakarta Pusat', 'Laki-laki', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'Mandiri', '1016049371', 'BUDI SANTOSO', 'Budi (keluarga)', '081234569671', 'D3', 'TK/0', '091234567891826'),
  ('5c0bae3e-7250-4a2e-851c-8c9471d25071', '3174000417283938', '3174000607160494', 'DEDI KURNIAWAN', 'Tangerang', '1989-03-15', 'Jl. Merdeka No. 15, Jakarta Pusat', 'Laki-laki', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BRI', '1017283938', 'DEDI KURNIAWAN', 'Dedi (keluarga)', '081234569808', 'S1', 'TK/0', ''),
  ('d1a761ae-a91e-465c-8b5c-97587ac0dd86', '3174000418518505', '3174000614814815', 'EKO PRASETYO', 'Jakarta', '1990-04-16', 'Jl. Merdeka No. 16, Jakarta Pusat', 'Laki-laki', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 1, NOW(), 'BNI', '1018518505', 'EKO PRASETYO', 'Eko (keluarga)', '081234569945', 'SMA/SMK', 'K/0', '091234567892088'),
  ('8b1d8327-432d-4969-83d4-7d13d4090cda', '3174000419753072', '3174000622469136', 'FARID MAULANA', 'Bogor', '1991-05-17', 'Jl. Merdeka No. 17, Jakarta Pusat', 'Laki-laki', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BCA', '1019753072', 'FARID MAULANA', 'Farid (keluarga)', '081234570082', 'D3', 'TK/0', ''),
  ('24401b78-4a62-40e2-89da-0e94d437b072', '3174000420987639', '3174000630123457', 'GUNAWAN WIBISONO', 'Bekasi', '1992-06-18', 'Jl. Merdeka No. 18, Jakarta Pusat', 'Laki-laki', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'Mandiri', '1020987639', 'GUNAWAN WIBISONO', 'Gunawan (keluarga)', '081234570219', 'S1', 'TK/0', '091234567892350'),
  ('7419716d-e25c-45cf-8548-a01120fb166b', '3174000422222206', '3174000637777778', 'HERI SETIAWAN', 'Depok', '1993-07-19', 'Jl. Merdeka No. 19, Jakarta Pusat', 'Laki-laki', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 0, NOW(), 'BRI', '1022222206', 'HERI SETIAWAN', 'Heri (keluarga)', '081234570356', 'SMA/SMK', 'K/0', ''),
  ('b3d2e915-f8a4-4e61-8a25-4fd52dcd04aa', '3174000423456773', '3174000645432099', 'IRFAN HIDAYAT', 'Tangerang', '1994-08-20', 'Jl. Merdeka No. 20, Jakarta Pusat', 'Laki-laki', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'BNI', '1023456773', 'IRFAN HIDAYAT', 'Irfan (keluarga)', '081234570493', 'D3', 'TK/0', '091234567892612'),
  ('bb4f3f67-83d8-4d66-8817-835b98ddfb36', '3174000424691340', '3174000653086420', 'JAKA PERMANA', 'Jakarta', '1995-09-21', 'Jl. Merdeka No. 21, Jakarta Pusat', 'Laki-laki', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BCA', '1024691340', 'JAKA PERMANA', 'Jaka (keluarga)', '081234570630', 'S1', 'TK/0', ''),
  ('3a73a4c3-128f-4d47-8a0f-5a2303fe1c3a', '3174000425925907', '3174000660740741', 'KURNIA SANDI', 'Bogor', '1996-10-22', 'Jl. Merdeka No. 22, Jakarta Pusat', 'Laki-laki', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 1, NOW(), 'Mandiri', '1025925907', 'KURNIA SANDI', 'Kurnia (keluarga)', '081234570767', 'SMA/SMK', 'K/0', '091234567892874'),
  ('cc399873-61fd-41f1-8d8a-0101e5924960', '3174000427160474', '3174000668395062', 'LESTARI NINGSIH', 'Bekasi', '1997-11-23', 'Jl. Merdeka No. 23, Jakarta Pusat', 'Perempuan', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BRI', '1027160474', 'LESTARI NINGSIH', 'Lestari (keluarga)', '081234570904', 'D3', 'TK/0', ''),
  ('320ebefe-5715-418f-8ee0-72d9a10b1a11', '3174000428395041', '3174000676049383', 'MURNI ASTUTI', 'Depok', '1998-12-24', 'Jl. Merdeka No. 24, Jakarta Pusat', 'Perempuan', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'BNI', '1028395041', 'MURNI ASTUTI', 'Murni (keluarga)', '081234571041', 'S1', 'TK/0', '091234567893136'),
  ('a8095936-88e6-4618-8f30-a423003cdf93', '3174000429629608', '3174000683703704', 'NOVI RAHMAWATI', 'Tangerang', '1999-01-25', 'Jl. Merdeka No. 25, Jakarta Pusat', 'Perempuan', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 0, NOW(), 'BCA', '1029629608', 'NOVI RAHMAWATI', 'Novi (keluarga)', '081234571178', 'SMA/SMK', 'K/0', ''),
  ('89bc58e6-c00b-42f2-8f54-22136fdccf44', '3174000430864175', '3174000691358025', 'PADMI SURYANI', 'Jakarta', '1975-02-26', 'Jl. Merdeka No. 26, Jakarta Pusat', 'Perempuan', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'Mandiri', '1030864175', 'PADMI SURYANI', 'Padmi (keluarga)', '081234571315', 'D3', 'TK/0', '091234567893398'),
  ('5ffe8ae1-fae3-4aa6-8807-510897667372', '3174000432098742', '3174000699012346', 'QORI AMELIA', 'Bogor', '1976-03-27', 'Jl. Merdeka No. 27, Jakarta Pusat', 'Perempuan', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BRI', '1032098742', 'QORI AMELIA', 'Qori (keluarga)', '081234571452', 'S1', 'TK/0', ''),
  ('8ac2721a-432f-48b4-88bf-2247a96d1895', '3174000433333309', '3174000706666667', 'RINA MARLINA', 'Bekasi', '1977-04-01', 'Jl. Merdeka No. 28, Jakarta Pusat', 'Perempuan', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 1, NOW(), 'BNI', '1033333309', 'RINA MARLINA', 'Rina (keluarga)', '081234571589', 'SMA/SMK', 'K/0', '091234567893660'),
  ('95939ba3-83a0-44ae-8153-0215de1be4d8', '3174000434567876', '3174000714320988', 'SITI AMINAH', 'Depok', '1978-05-02', 'Jl. Merdeka No. 29, Jakarta Pusat', 'Perempuan', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BCA', '1034567876', 'SITI AMINAH', 'Siti (keluarga)', '081234571726', 'D3', 'TK/0', ''),
  ('539e0929-832a-4adc-8538-3d6eb52c56fd', '3174000435802443', '3174000721975309', 'TUTI HERAWATI', 'Tangerang', '1979-06-03', 'Jl. Merdeka No. 30, Jakarta Pusat', 'Perempuan', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'Mandiri', '1035802443', 'TUTI HERAWATI', 'Tuti (keluarga)', '081234571863', 'S1', 'TK/0', '091234567893922'),
  ('982def2e-c98b-4e6b-8307-803fd4e70042', '3174000437037010', '3174000729629630', 'UMI KALSUM', 'Jakarta', '1980-07-04', 'Jl. Merdeka No. 31, Jakarta Pusat', 'Perempuan', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 0, NOW(), 'BRI', '1037037010', 'UMI KALSUM', 'Umi (keluarga)', '081234572000', 'SMA/SMK', 'K/0', ''),
  ('030b2683-3061-43d1-863d-586745f1141a', '3174000438271577', '3174000737283951', 'VINA OKTAVIANI', 'Bogor', '1981-08-05', 'Jl. Merdeka No. 32, Jakarta Pusat', 'Perempuan', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'BNI', '1038271577', 'VINA OKTAVIANI', 'Vina (keluarga)', '081234572137', 'D3', 'TK/0', '091234567894184'),
  ('7107603e-0a9f-4207-8f6c-41ef7bc87fa0', '3174000439506144', '3174000744938272', 'WAHYU SETIADI', 'Bekasi', '1982-09-06', 'Jl. Merdeka No. 33, Jakarta Pusat', 'Laki-laki', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BCA', '1039506144', 'WAHYU SETIADI', 'Wahyu (keluarga)', '081234572274', 'S1', 'TK/0', ''),
  ('d301d410-6d13-48f8-8ce9-d40b2633d060', '3174000440740711', '3174000752592593', 'XAVERIUS SITORUS', 'Depok', '1983-10-07', 'Jl. Merdeka No. 34, Jakarta Pusat', 'Laki-laki', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 1, NOW(), 'Mandiri', '1040740711', 'XAVERIUS SITORUS', 'Xaverius (keluarga)', '081234572411', 'SMA/SMK', 'K/0', '091234567894446'),
  ('719ba25f-1481-4346-8001-4b2e8cf8b72e', '3174000441975278', '3174000760246914', 'YUDI HARTONO', 'Tangerang', '1984-11-08', 'Jl. Merdeka No. 35, Jakarta Pusat', 'Laki-laki', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BRI', '1041975278', 'YUDI HARTONO', 'Yudi (keluarga)', '081234572548', 'D3', 'TK/0', ''),
  ('b9a39739-5b72-4f87-8d46-161ebc951342', '3174000443209845', '3174000767901235', 'ZAINAL ABIDIN', 'Jakarta', '1985-12-09', 'Jl. Merdeka No. 36, Jakarta Pusat', 'Laki-laki', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'BNI', '1043209845', 'ZAINAL ABIDIN', 'Zainal (keluarga)', '081234572685', 'S1', 'TK/0', '091234567894708'),
  ('b32f7315-5c1e-44c1-8772-26016ce63de9', '3174000444444412', '3174000775555556', 'ADE SAPUTRA', 'Bogor', '1986-01-10', 'Jl. Merdeka No. 37, Jakarta Pusat', 'Laki-laki', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 0, NOW(), 'BCA', '1044444412', 'ADE SAPUTRA', 'Ade (keluarga)', '081234572822', 'SMA/SMK', 'K/0', ''),
  ('7d1a07aa-b229-4616-8b4a-4122e69ddaa2', '3174000445678979', '3174000783209877', 'BAYU NUGROHO', 'Bekasi', '1987-02-11', 'Jl. Merdeka No. 38, Jakarta Pusat', 'Laki-laki', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'Mandiri', '1045678979', 'BAYU NUGROHO', 'Bayu (keluarga)', '081234572959', 'D3', 'TK/0', '091234567894970'),
  ('9f2a88f5-3799-4a92-8691-2ad4c7a6e74d', '3174000446913546', '3174000790864198', 'CITRA AYU LESTARI', 'Depok', '1988-03-12', 'Jl. Merdeka No. 39, Jakarta Pusat', 'Perempuan', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BRI', '1046913546', 'CITRA AYU LESTARI', 'Citra (keluarga)', '081234573096', 'S1', 'TK/0', ''),
  ('c141e34f-d6e5-448c-8ed5-9839deded2ea', '3174000448148113', '3174000798518519', 'DWI HANDOKO', 'Tangerang', '1989-04-13', 'Jl. Merdeka No. 40, Jakarta Pusat', 'Laki-laki', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 1, NOW(), 'BNI', '1048148113', 'DWI HANDOKO', 'Dwi (keluarga)', '081234573233', 'SMA/SMK', 'K/0', '091234567895232'),
  ('09c7646a-8657-499a-807b-dae3cf2c9a3a', '3174000449382680', '3174000806172840', 'ERNA SUSANTI', 'Jakarta', '1990-05-14', 'Jl. Merdeka No. 41, Jakarta Pusat', 'Perempuan', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BCA', '1049382680', 'ERNA SUSANTI', 'Erna (keluarga)', '081234573370', 'D3', 'TK/0', ''),
  ('fc6366d2-cd7d-4f28-81cf-d99ded180846', '3174000450617247', '3174000813827161', 'FAJAR RAMADHAN', 'Bogor', '1991-06-15', 'Jl. Merdeka No. 42, Jakarta Pusat', 'Laki-laki', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'Mandiri', '1050617247', 'FAJAR RAMADHAN', 'Fajar (keluarga)', '081234573507', 'S1', 'TK/0', '091234567895494'),
  ('60c5da6b-6c01-4389-809d-cbd67a069038', '3174000451851814', '3174000821481482', 'GILANG SAPUTRA', 'Bekasi', '1992-07-16', 'Jl. Merdeka No. 43, Jakarta Pusat', 'Laki-laki', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 0, NOW(), 'BRI', '1051851814', 'GILANG SAPUTRA', 'Gilang (keluarga)', '081234573644', 'SMA/SMK', 'K/0', ''),
  ('a167b16f-9845-4de4-8c10-928aa259a748', '3174000453086381', '3174000829135803', 'HANA PERTIWI', 'Depok', '1993-08-17', 'Jl. Merdeka No. 44, Jakarta Pusat', 'Perempuan', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'BNI', '1053086381', 'HANA PERTIWI', 'Hana (keluarga)', '081234573781', 'D3', 'TK/0', '091234567895756'),
  ('d16a80b4-ada3-42a2-8080-537fd22618a0', '3174000454320948', '3174000836790124', 'INDAH PERMATA SARI', 'Tangerang', '1994-09-18', 'Jl. Merdeka No. 45, Jakarta Pusat', 'Perempuan', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BCA', '1054320948', 'INDAH PERMATA SARI', 'Indah (keluarga)', '081234573918', 'S1', 'TK/0', ''),
  ('7ea7bef0-009c-4ddc-8def-f61ea7ff35f4', '3174000455555515', '3174000844444445', 'JONI ISKANDAR', 'Jakarta', '1995-10-19', 'Jl. Merdeka No. 46, Jakarta Pusat', 'Laki-laki', 'Siti Rahayu', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 1, NOW(), 'Mandiri', '1055555515', 'JONI ISKANDAR', 'Joni (keluarga)', '081234574055', 'SMA/SMK', 'K/0', '091234567896018'),
  ('a6d8233a-5cba-425e-8899-ef99ff5ecc48', '3174000456790082', '3174000852098766', 'KARTIKA DEWI', 'Bogor', '1996-11-20', 'Jl. Merdeka No. 47, Jakarta Pusat', 'Perempuan', 'Sri Lestari', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 0, NOW(), 'BRI', '1056790082', 'KARTIKA DEWI', 'Kartika (keluarga)', '081234574192', 'D3', 'TK/0', ''),
  ('1dc3a149-2e73-4a9f-8ff3-04bede98dc93', '3174000458024649', '3174000859753087', 'LUKMAN HAKIM', 'Bekasi', '1997-12-21', 'Jl. Merdeka No. 48, Jakarta Pusat', 'Laki-laki', 'Yuliana', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'BNI', '1058024649', 'LUKMAN HAKIM', 'Lukman (keluarga)', '081234574329', 'S1', 'TK/0', '091234567896280'),
  ('4a7f5d09-5bbe-4fcc-8bb7-f252518a7d6a', '3174000459259216', '3174000867407408', 'MEGA WULANDARI', 'Depok', '1998-01-22', 'Jl. Merdeka No. 49, Jakarta Pusat', 'Perempuan', 'Kartini', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Menikah', 0, 0, NOW(), 'BCA', '1059259216', 'MEGA WULANDARI', 'Mega (keluarga)', '081234574466', 'SMA/SMK', 'K/0', ''),
  ('c180bc38-5097-4424-8c86-4c0fb4c14f07', '3174000460493783', '3174000875061729', 'NANDA PRATAMA', 'Tangerang', '1999-02-23', 'Jl. Merdeka No. 50, Jakarta Pusat', 'Laki-laki', 'Sulastri', 'DKI Jakarta', 'Kantor Pusat PT Sinar Bunga Emas', 'Belum Menikah', 0, 1, NOW(), 'Mandiri', '1060493783', 'NANDA PRATAMA', 'Nanda (keluarga)', '081234574603', 'D3', 'TK/0', '091234567896542')
ON CONFLICT DO NOTHING;

-- 4. Jadwal kerja

-- Jadwal 3 bulan kalender terakhir s/d H+7 (Minggu libur) untuk semua akun yang wajib presensi.
INSERT INTO public.schedules (id, employee_uid, schedule_date, shift_code, location, supervisor_uid)
SELECT
  'demo-sch-' || e.nik || '-' || to_char(d, 'YYYY-MM-DD'),
  e.uid,
  d::date,
  e.shift_code,
  'Kantor Pusat PT Sinar Bunga Emas',
  e.supervisor_uid
FROM public.employees e
CROSS JOIN generate_series((date_trunc('month', CURRENT_DATE) - interval '3 months')::date, CURRENT_DATE + 7, interval '1 day') AS d
WHERE e.email LIKE '%@demo.sbe.local'
  AND e.attendance_exempt = FALSE
  AND EXTRACT(ISODOW FROM d) <> 7
ON CONFLICT DO NOTHING;

-- 5. Riwayat presensi

-- Riwayat presensi 3 bulan kalender terakhir + bulan berjalan (H-1 s/d awal bulan ke-3;
-- hari ini sengaja kosong agar bisa dicoba absen).
-- work_minutes dihitung mengikuti calculateWorkMinutes() di src/utils/hrisLogic.ts,
-- termasuk penggeseran 24 jam untuk shift Security 24 Jam.
WITH src AS (
  SELECT
    e.uid,
    e.nik,
    e.supervisor_uid,
    d::date AS attendance_date,
    e.shift_code,
    st.start_time,
    st.end_time,
    st.tolerance_minutes,
    CASE WHEN (EXTRACT(DAY FROM d)::int + length(e.nik)) % 5 = 0
         THEN 6 + (EXTRACT(DAY FROM d)::int % 18)
         ELSE EXTRACT(DAY FROM d)::int % 4
    END AS late_minutes
  FROM public.employees e
  JOIN public.shift_templates st ON st.code = e.shift_code
CROSS JOIN generate_series((date_trunc('month', CURRENT_DATE) - interval '3 months')::date, CURRENT_DATE - 1, interval '1 day') AS d
  WHERE e.email LIKE '%@demo.sbe.local'
    AND e.attendance_exempt = FALSE
    AND EXTRACT(ISODOW FROM d) <> 7
),
calc AS (
  SELECT
    uid,
    nik,
    attendance_date,
    shift_code,
    supervisor_uid,
    tolerance_minutes,
    late_minutes,
    (start_time + (late_minutes || ' minutes')::interval)::time AS clock_in_time,
    (CASE WHEN end_time > start_time THEN end_time ELSE end_time + interval '24 hours' END
      + ((EXTRACT(DAY FROM attendance_date)::int % 7) || ' minutes')::interval)::time AS clock_out_time,
    (start_time = end_time) AS is_24_hour
  FROM src
),
tally AS (
  SELECT
    *,
    EXTRACT(EPOCH FROM (clock_out_time - clock_in_time))::int / 60
      + CASE WHEN clock_out_time < clock_in_time THEN 1440 ELSE 0 END AS raw_minutes
  FROM calc
)
INSERT INTO public.attendance_records (
  id, employee_uid, attendance_date, shift_code, supervisor_uid, clock_in_time,
  clock_in_photo_verified, clock_in_photo_url, clock_in_lat, clock_in_lng, clock_in_address,
  clock_in_distance_meters, late_minutes, clock_out_time, clock_out_lat, clock_out_lng,
  clock_out_address, work_minutes, status, admin_validation_status, validated_by, validated_at
)
SELECT
  'demo-att-' || nik || '-' || to_char(attendance_date, 'YYYY-MM-DD'),
  uid,
  attendance_date,
  shift_code,
  supervisor_uid,
  clock_in_time,
  FALSE,
  '',
  -6.2000000 + (EXTRACT(DAY FROM attendance_date)::int % 4) * 0.00001,
  106.8166667 + (EXTRACT(DAY FROM attendance_date)::int % 3) * 0.00001,
  'Kantor Pusat PT Sinar Bunga Emas',
  12.5 + (EXTRACT(DAY FROM attendance_date)::int % 5),
  late_minutes,
  clock_out_time,
  -6.2000000 + (EXTRACT(DAY FROM attendance_date)::int % 4) * 0.00001,
  106.8166667 + (EXTRACT(DAY FROM attendance_date)::int % 3) * 0.00001,
  'Kantor Pusat PT Sinar Bunga Emas',
  LEAST(1440, GREATEST(0,
    CASE WHEN is_24_hour AND raw_minutes <= 180 THEN raw_minutes + 1440 ELSE raw_minutes END
  )),
  CASE WHEN late_minutes > tolerance_minutes THEN 'Terlambat' ELSE 'Selesai' END,
  CASE WHEN attendance_date <= CURRENT_DATE - 3 THEN 'Valid' ELSE 'Menunggu' END,
  CASE WHEN attendance_date <= CURRENT_DATE - 3 THEN 'Fikri Ramadhan' ELSE '' END,
  CASE WHEN attendance_date <= CURRENT_DATE - 3
       THEN (attendance_date + 1)::timestamptz + interval '9 hours'
       ELSE NULL
  END
FROM tally
ON CONFLICT DO NOTHING;

-- 6. Pengajuan cuti

INSERT INTO public.leave_requests (
  id, employee_uid, supervisor_uid, type, start_date, end_date, days, reason, status, supervisor_status, supervisor_reviewed_by, supervisor_reviewed_at, hrd_status, hrd_reviewed_by, hrd_reviewed_at
) VALUES
  ('demo-leave-1', 'd96d8264-ded7-4742-8146-cb94e35db1c2', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'Cuti Tahunan', (CURRENT_DATE + 3), (CURRENT_DATE + 5), 3, 'Acara keluarga di luar kota.', 'Menunggu', 'Menunggu', '', NULL, '', '', NULL),
  ('demo-leave-2', '8b1d8327-432d-4969-83d4-7d13d4090cda', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', 'Izin Sakit', (CURRENT_DATE - 2), (CURRENT_DATE - 1), 2, 'Demam, ada surat keterangan dokter.', 'Menunggu', 'Disetujui', 'Bambang Sutrisno', NOW() - interval '2 days', 'Menunggu', '', NULL),
  ('demo-leave-3', 'a8095936-88e6-4618-8f30-a423003cdf93', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'Izin Pribadi', (CURRENT_DATE + 7), (CURRENT_DATE + 7), 1, 'Mengurus dokumen kependudukan.', 'Menunggu', 'Menunggu', '', NULL, '', '', NULL),
  ('demo-leave-4', '982def2e-c98b-4e6b-8307-803fd4e70042', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', 'Cuti Tahunan', (CURRENT_DATE + 10), (CURRENT_DATE + 12), 3, 'Liburan keluarga.', 'Disetujui', 'Disetujui', 'Nurhayati', NOW() - interval '2 days', 'Disetujui', 'Fikri Ramadhan', NOW() - interval '2 days'),
  ('demo-leave-5', '7d1a07aa-b229-4616-8b4a-4122e69ddaa2', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'Izin Khusus', (CURRENT_DATE + 2), (CURRENT_DATE + 2), 1, 'Menghadiri wisuda adik.', 'Menunggu', 'Menunggu', '', NULL, '', '', NULL),
  ('demo-leave-6', 'fc6366d2-cd7d-4f28-81cf-d99ded180846', 'c4847ac3-664b-441e-8405-32c97f8c6e35', 'Izin Sakit', (CURRENT_DATE - 5), (CURRENT_DATE - 4), 2, 'Rawat jalan, ada surat dokter.', 'Disetujui', 'Disetujui', 'Hendra Gunawan', NOW() - interval '2 days', 'Disetujui', 'Fikri Ramadhan', NOW() - interval '2 days'),
  ('demo-leave-7', 'a6d8233a-5cba-425e-8899-ef99ff5ecc48', '188d66d2-e29e-46de-889b-0d91b6dd0db3', 'Cuti Tahunan', (CURRENT_DATE + 14), (CURRENT_DATE + 16), 3, 'Keperluan keluarga di Surabaya.', 'Menunggu', 'Menunggu', '', NULL, '', '', NULL),
  ('demo-leave-8', 'b3d2e915-f8a4-4e61-8a25-4fd52dcd04aa', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', 'Izin Pribadi', (CURRENT_DATE + 1), (CURRENT_DATE + 1), 1, 'Urusan pribadi mendesak.', 'Ditolak', 'Ditolak', 'Agus Salim', NOW() - interval '2 days', '', '', NULL)
ON CONFLICT DO NOTHING;

-- 7. Pengajuan lembur

INSERT INTO public.overtime_requests (
  id, employee_uid, supervisor_uid, overtime_date, start_time, end_time, hours, estimated_pay, reason, status, supervisor_status, supervisor_reviewed_by, supervisor_reviewed_at, hrd_status, hrd_reviewed_by, hrd_reviewed_at
) VALUES
  ('demo-ot-1', 'bd42d99c-e6bf-4aee-8525-1e5c3581fb7d', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', (CURRENT_DATE - 2), '14:00', '16:00', 2, 100000, 'Mengawal pengiriman barang masuk.', 'Menunggu', 'Disetujui', 'Agus Salim', NOW() - interval '2 days', 'Menunggu', '', NULL),
  ('demo-ot-2', '7419716d-e25c-45cf-8548-a01120fb166b', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', (CURRENT_DATE - 1), '19:00', '22:00', 3, 165000, 'Penggantian rekan yang izin.', 'Menunggu', 'Menunggu', '', NULL, '', '', NULL),
  ('demo-ot-3', 'd301d410-6d13-48f8-8ce9-d40b2633d060', 'c4847ac3-664b-441e-8405-32c97f8c6e35', (CURRENT_DATE - 4), '17:00', '19:00', 2, 120000, 'Penyelesaian laporan bulanan.', 'Disetujui', 'Disetujui', 'Hendra Gunawan', NOW() - interval '2 days', 'Disetujui', 'Fikri Ramadhan', NOW() - interval '2 days'),
  ('demo-ot-4', '9f2a88f5-3799-4a92-8691-2ad4c7a6e74d', 'd0670849-eef7-471e-838f-79b2c5f1f54b', (CURRENT_DATE + 1), '17:00', '19:00', 2, 120000, 'Persiapan audit stok gudang.', 'Menunggu', 'Menunggu', '', NULL, '', '', NULL),
  ('demo-ot-5', '7ea7bef0-009c-4ddc-8def-f61ea7ff35f4', '188d66d2-e29e-46de-889b-0d91b6dd0db3', (CURRENT_DATE - 6), '17:00', '20:00', 3, 165000, 'Rekonsiliasi tagihan vendor.', 'Ditolak', 'Ditolak', 'Ratna Sari Dewi', NOW() - interval '2 days', '', '', NULL)
ON CONFLICT DO NOTHING;

-- 7b. Lembur historis 3 bulan terakhir (agar slip gaji tiap periode berisi lembur)

INSERT INTO public.overtime_requests (
  id, employee_uid, supervisor_uid, overtime_date, start_time, end_time, hours,
  estimated_pay, reason, status, supervisor_status, supervisor_reviewed_by,
  supervisor_reviewed_at, hrd_status, hrd_reviewed_by, hrd_reviewed_at
)
SELECT
  'demo-ot-hist-' || e.nik || '-' || to_char(h.tanggal, 'YYYY-MM-DD'),
  e.uid,
  e.supervisor_uid,
  h.tanggal,
  '17:00'::time,
  '19:00'::time,
  2,
  120000,
  'Pekerjaan tambahan akhir bulan (data contoh 3 bulan terakhir).',
  'Disetujui',
  'Disetujui',
  COALESCE(s.name, 'Fikri Ramadhan'),
  (h.tanggal + 1)::timestamptz + interval '9 hours',
  'Disetujui',
  'Fikri Ramadhan',
  (h.tanggal + 1)::timestamptz + interval '10 hours'
FROM public.employees e
LEFT JOIN public.employees s ON s.uid = e.supervisor_uid
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN EXTRACT(ISODOW FROM (date_trunc('month', CURRENT_DATE) - (m || ' month')::interval + interval '22 days')::date) = 7
      THEN (date_trunc('month', CURRENT_DATE) - (m || ' month')::interval + interval '21 days')::date
    ELSE (date_trunc('month', CURRENT_DATE) - (m || ' month')::interval + interval '22 days')::date
  END AS tanggal
  FROM generate_series(1, 3) AS m
) AS h
WHERE e.email LIKE '%@demo.sbe.local'
  AND e.attendance_exempt = FALSE
ON CONFLICT DO NOTHING;

-- 7c. Pengaturan payroll demo: target hari kerja mengikuti pola 6 hari kerja

UPDATE public.payroll_settings
SET work_days_target_mode = 'sixDaySchedule',
    holidays_count = 0,
    updated_at = NOW()
WHERE id = 1;

-- 8. Tugas dari supervisor ke bawahan

INSERT INTO public.todo_tasks (
  id, title, description, assigned_to_uid, assigned_to_division, assigned_by_uid, due_date, status
) VALUES
  ('demo-todo-1', 'Patroli malam gedung A', 'Patroli tiap 2 jam, unggah foto pos jaga.', '48357d55-2111-4f1d-870a-cb6a88342f8e', 'div-sec', '8bc8a501-13e3-469d-8fd4-d45f92614a6b', (CURRENT_DATE + 7), 'Sedang Dikerjakan'),
  ('demo-todo-2', 'Pembersihan lobby dan area parkir', 'Selesai sebelum pukul 09.00.', '320ebefe-5715-418f-8ee0-72d9a10b1a11', 'div-cs', 'fbf96503-f0fc-41eb-8144-1d8d06b8b423', (CURRENT_DATE + 7), 'Belum Dikerjakan'),
  ('demo-todo-3', 'Pengecekan stok ATK gudang', 'Laporkan sisa stok dalam bentuk foto dan pesan.', '7107603e-0a9f-4207-8f6c-41ef7bc87fa0', 'div-ops', 'd0670849-eef7-471e-838f-79b2c5f1f54b', (CURRENT_DATE + 7), 'Menunggu Review'),
  ('demo-todo-4', 'Rekap tagihan vendor bulan ini', 'Kirim rekap dalam bentuk dokumen.', 'd16a80b4-ada3-42a2-8080-537fd22618a0', 'div-fin', '188d66d2-e29e-46de-889b-0d91b6dd0db3', (CURRENT_DATE + 7), 'Belum Dikerjakan'),
  ('demo-todo-5', 'Laporan pemantauan CCTV minggu ini', 'Catat kejadian penting pada log.', 'da819ed5-9cd7-4941-88f4-dbd359209bcb', 'div-sec', '474268f3-6b60-477f-8d5d-c928a0f6fcb1', (CURRENT_DATE + 7), 'Selesai'),
  ('demo-todo-6', 'Perawatan rutin AC ruang server', 'Koordinasikan dengan teknisi vendor.', 'b32f7315-5c1e-44c1-8772-26016ce63de9', 'div-ops', 'd0670849-eef7-471e-838f-79b2c5f1f54b', (CURRENT_DATE + 7), 'Belum Dikerjakan')
ON CONFLICT DO NOTHING;

COMMIT;

-- Ringkasan baris demo setelah seed (harus terisi semua).
SELECT
  (SELECT count(*) FROM auth.users WHERE email LIKE '%@demo.sbe.local') AS akun_auth,
  (SELECT count(*) FROM public.employees WHERE email LIKE '%@demo.sbe.local') AS karyawan,
  (SELECT count(*) FROM public.employee_profiles p JOIN public.employees e ON e.uid = p.uid WHERE e.email LIKE '%@demo.sbe.local') AS profil,
  (SELECT count(*) FROM public.schedules s JOIN public.employees e ON e.uid = s.employee_uid WHERE e.email LIKE '%@demo.sbe.local') AS jadwal,
  (SELECT count(*) FROM public.attendance_records a JOIN public.employees e ON e.uid = a.employee_uid WHERE e.email LIKE '%@demo.sbe.local') AS presensi,
  (SELECT count(*) FROM public.leave_requests l JOIN public.employees e ON e.uid = l.employee_uid WHERE e.email LIKE '%@demo.sbe.local') AS cuti,
  (SELECT count(*) FROM public.overtime_requests o JOIN public.employees e ON e.uid = o.employee_uid WHERE e.email LIKE '%@demo.sbe.local') AS lembur,
  (SELECT count(*) FROM public.todo_tasks t JOIN public.employees e ON e.uid = t.assigned_to_uid WHERE e.email LIKE '%@demo.sbe.local') AS tugas;

-- Cakupan riwayat presensi per periode gaji (3 periode penuh + bulan berjalan).
SELECT to_char(a.attendance_date, 'YYYY-MM') AS periode,
  count(*) AS baris_presensi,
  count(DISTINCT a.employee_uid) AS karyawan,
  min(a.attendance_date) AS tanggal_awal,
  max(a.attendance_date) AS tanggal_akhir
FROM public.attendance_records a
JOIN public.employees e ON e.uid = a.employee_uid
WHERE e.email LIKE '%@demo.sbe.local'
GROUP BY 1 ORDER BY 1;

-- Daftar akun demo (kolom email dipakai tombol login di aplikasi).
SELECT e.nik, e.name, e.role, d.name AS divisi, e.email, e.attendance_exempt
FROM public.employees e
JOIN public.divisions d ON d.id = e.division_id
WHERE e.email LIKE '%@demo.sbe.local'
ORDER BY e.role, e.nik;
