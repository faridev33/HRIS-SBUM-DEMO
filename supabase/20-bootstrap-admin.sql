-- =============================================================================
-- 20. BOOTSTRAP ADMIN — satu akun HRD supaya aplikasi bisa dipakai di project baru
-- =============================================================================
-- Jalankan SETELAH 01..03 (skema + RLS + seed). Aman dijalankan berulang: kalau
-- emailnya sudah ada, tidak terjadi apa-apa.
--
-- GANTI dua nilai di bawah sebelum menekan Run:
--   v_email    -> email login Anda
--   v_password -> kata sandi (minimal 8 karakter)
--
-- Beda dengan 04-demo-accounts.sql: berkas ini TIDAK membuat data demo, hanya
-- 1 akun HRD + baris employees/profil/hak admin yang dibutuhkan aplikasi.
-- =============================================================================

begin;

do $$
declare
  v_email    text := 'admin@demo.sbe.local';   -- <<< GANTI
  v_password text := 'DemoSbe2026!';           -- <<< GANTI
  v_nama     text := 'Admin HRD';
  v_nik      text := 'HRD' || to_char(now(), 'YYYYMM') || '00001';
  v_uid      uuid := gen_random_uuid();
  v_uid_text text;
begin
  if exists (select 1 from auth.users u where lower(u.email) = lower(v_email)) then
    raise notice 'Akun % sudah ada — dilewati (tidak ada perubahan).', v_email;
    return;
  end if;

  v_uid_text := v_uid::text;

  -- 1. Akun login (GoTrue): password di-hash bcrypt seperti yang dipakai Supabase.
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, is_super_admin
  ) values (
    '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
    v_email, crypt(v_password, gen_salt('bf')), now(),
    now(), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
    jsonb_build_object('email_verified', true),
    '', '', '', '', false
  );

  -- 2. Identitas provider email (wajib; tanpa ini login bilang "Invalid credentials").
  insert into auth.identities (
    id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
  ) values (
    v_uid, v_uid,
    jsonb_build_object('sub', v_uid_text, 'email', v_email, 'email_verified', true),
    'email', v_uid_text, now(), now(), now()
  );

  -- 3. Baris kepegawaian: role HRD + divisi HRD + bebas absen (khas admin).
  insert into public.employees (
    uid, nik, name, email, phone, address, position, division_id, role,
    supervisor_uid, shift_code, join_date, contract_type, contract_end,
    contract_signed, contract_signed_at, base_salary, leave_quota, photo_url,
    is_active, attendance_exempt
  ) values (
    v_uid_text, v_nik, v_nama, v_email, '', '', 'Manajer HRD', 'div-hrd', 'hrd',
    null, 'REGULER', current_date, 'PKWTT', (current_date + interval '5 years')::date,
    true, now(), 9800000, 12, '', true, true
  );

  -- 4. Profil personal (PII) — kolom lain punya default, cukup uid.
  insert into public.employee_profiles (uid) values (v_uid_text);

  -- 5. Hak admin (dipakai policy RLS + panel HRD).
  insert into public.admin_grants (uid, email, granted_by)
  values (v_uid_text, v_email, v_uid_text)
  on conflict (uid) do nothing;

  raise notice 'Akun HRD % dibuat (uid %). Silakan login.', v_email, v_uid_text;
end $$;

-- Verifikasi.
select
  (select count(*) from auth.users u where lower(u.email) = lower('admin@demo.sbe.local')) as akun_auth_admin_demo,
  (select count(*) from public.employees)                                                as total_karyawan,
  (select count(*) from public.admin_grants)                                             as total_admin_grant,
  (select count(*) from public.divisions)                                                as divisi,
  (select count(*) from public.shift_templates)                                          as shift;

commit;
