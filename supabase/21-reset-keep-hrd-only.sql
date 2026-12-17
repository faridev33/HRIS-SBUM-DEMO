-- =============================================================================
-- 21. RESET TOTAL — SISAKAN HANYA SATU AKUN HRD
-- =============================================================================
-- Menghapus SELURUH data karyawan & transaksi, lalu menyisakan:
--   • 1 akun login (auth.users) + 1 baris employees + profil + admin_grants
--   • master/config: divisions, shift_templates, division_shift_rules,
--     attendance_locations, payroll_settings, invoice_settings,
--     contract_templates, push_settings
--
-- Yang DIHAPUS: semua akun demo/karyawan lain (auth.users + identities +
--   sessions), employees/profiles/documents/contracts, jadwal, presensi,
--   cuti/lembur/tukar shift/exit clearance, payroll (payslip, komponen,
--   acuan, payout, audit), inventaris, todo, langganan & antrean push, serta
--   tabel monitoring (app_events, app_metrics_daily, monitoring_heartbeats,
--   monitoring_alert_state) bila sudah dipasang.
--
-- Tidak menghapus struktur tabel, RLS policy, view, fungsi, atau trigger.
--
-- CARA PAKAI
--   1. GANTI v_keep_email di bawah (akun yang dipertahankan, HARUS sudah ada
--      di Authentication → Users DAN punya baris employees).
--   2. Supabase Dashboard → SQL Editor → tempel seluruh berkas → Run.
--   3. Verifikasi hasil: NOTICE di akhir mencetak jumlah baris tiap tabel.
--   4. (Opsional) bersihkan media di Cloudflare R2 — lihat catatan di bawah.
--
-- Berkas ini mengasumsikan skema 01..19 sudah terpasang. Aman dijalankan
-- berulang (run kedua tidak mengubah apa pun selain memastikan master ada).
--
-- Media (R2) TIDAK dihapus oleh SQL ini. Setelah kunci media di DB hilang:
--   • Cloudflare Dashboard → R2 → bucket HRIS → hapus folder profiles/,
--     documents/, contracts/, attendance/, todos/, leaves/, payroll/.
--   • atau set SUPABASE_SERVICE_ROLE_KEY di Worker lalu
--     `node scripts/purge-r2-attendance.mjs --apply` (khusus folder attendance/).
-- =============================================================================

BEGIN;

-- 1. Pastikan master/config yang dibutuhkan aplikasi & baris HRD tetap ada.
--    (Kalau 99-wipe-data.sql pernah dijalankan, tabel ini kosong dan login HRD
--    akan gagal karena division_id/shift_code wajib menunjuk baris yang ada.)
INSERT INTO public.divisions (id, name, allow_shift_swap) VALUES
  ('div-hrd', 'HRD', FALSE),
  ('div-sec', 'Security', TRUE),
  ('div-cs', 'Cleaning Service', TRUE),
  ('div-ops', 'Operasional', TRUE),
  ('div-fin', 'Keuangan', FALSE)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.shift_templates (code, name, label, start_time, end_time) VALUES
  ('REGULER', 'Reguler', 'Reguler (08:00 - 17:00)', '08:00', '17:00'),
  ('PAGI', 'Pagi', 'Shift Pagi (06:00 - 14:00)', '06:00', '14:00'),
  ('SIANG', 'Siang', 'Shift Siang (14:00 - 22:00)', '14:00', '22:00'),
  ('MALAM', 'Malam', 'Shift Malam (22:00 - 06:00)', '22:00', '06:00'),
  ('SECURITY24', 'Security 24 Jam', 'Security 24 Jam', '07:00', '07:00')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.attendance_locations (id, name, lat, lng, radius_meters, enforce_radius, is_active)
VALUES ('loc-default', 'Kantor Pusat PT Sinar Bunga Emas', -6.2000000, 106.8166667, 100, TRUE, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.payroll_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.invoice_settings (id, vendor_name)
VALUES (1, 'PT Sinar Bunga Emas')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.push_settings (id, enabled) VALUES ('global', TRUE)
ON CONFLICT (id) DO NOTHING;

-- 2. Snapshot HRD yang dipertahankan → kosongkan semua tabel data → pulihkan.
DO $$
DECLARE
  -- ==== SATU-SATUNYA NILAI YANG PERLU DIUBAH ==============================
  v_keep_email    text := 'admin@demo.sbe.local';
  -- Opsional: ganti kata sandi akun HRD. NULL = tidak diubah.
  v_new_password  text := NULL;
  -- ========================================================================
  v_uid           uuid;
  v_uid_text      text;
  v_email         text;
  v_identities    boolean;
  v_sessions      boolean;
  v_keep_employee boolean;
  r               record;
  jumlah          bigint;
BEGIN
  SELECT u.id, u.email
    INTO v_uid, v_email
    FROM auth.users u
   WHERE lower(u.email) = lower(v_keep_email)
   ORDER BY u.created_at
   LIMIT 1;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Reset dibatalkan: akun % tidak ada di auth.users. Periksa ejaan, atau buat akun HRD dulu dengan supabase/20-bootstrap-admin.sql.', v_keep_email;
  END IF;

  v_uid_text := v_uid::text;

  IF NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.uid = v_uid_text) THEN
    RAISE EXCEPTION 'Reset dibatalkan: akun % ada di auth.users tetapi tidak punya baris public.employees (login akan kosong). Jalankan supabase/20-bootstrap-admin.sql atau buat barisnya dulu.', v_keep_email;
  END IF;

  IF v_new_password IS NOT NULL AND length(v_new_password) < 8 THEN
    RAISE EXCEPTION 'Reset dibatalkan: v_new_password minimal 8 karakter.';
  END IF;

  -- Snapshot baris yang dipertahankan (struktur tidak berubah, jadi SELECT * aman).
  CREATE TEMP TABLE _keep_emp ON COMMIT DROP AS
    SELECT * FROM public.employees WHERE uid = v_uid_text;
  CREATE TEMP TABLE _keep_profile ON COMMIT DROP AS
    SELECT * FROM public.employee_profiles WHERE uid = v_uid_text;

  -- Netralkan sisa data pribadi/kontrak pada baris HRD: tanpa referensi media,
  -- tanpa supervisor (tabelnya dihapus), tanpa nilai gaji demo.
  UPDATE _keep_emp SET
    role             = 'hrd',
    division_id      = 'div-hrd',
    shift_code       = 'REGULER',
    supervisor_uid   = NULL,
    is_active        = TRUE,
    attendance_exempt = TRUE,
    photo_url        = '',
    contract_signed  = FALSE,
    contract_signed_at = NULL,
    base_salary      = 0,
    updated_at       = now()
  WHERE uid = v_uid_text;

  UPDATE _keep_profile SET
    ktp_number = '', kk_number = '', full_name_ktp = '',
    birth_place = '', birth_date = NULL, ktp_address = '',
    mother_name = '', work_region = '', project_name = '',
    bank_name = '', bank_account_number = '', bank_account_name = '',
    emergency_contact_name = '', emergency_contact_phone = ''
  WHERE uid = v_uid_text;

  -- Kosongkan seluruh tabel data. CASCADE menangani urutan foreign key;
  -- RESTART IDENTITY mereset sequence (payroll_payout_audit.id).
  TRUNCATE TABLE
    public.admin_grants,
    public.employee_profiles,
    public.employee_documents,
    public.employee_contracts,
    public.schedules,
    public.attendance_records,
    public.leave_requests,
    public.overtime_requests,
    public.shift_swap_requests,
    public.exit_clearance_requests,
    public.exit_clearance_items,
    public.employee_inventory,
    public.inventory_items,
    public.todo_tasks,
    public.salary_acuan_templates,
    public.payslip_components,
    public.user_payroll_configs,
    public.employee_period_incomes,
    public.payroll_payouts,
    public.payroll_payout_audit,
    public.payslips,
    public.payslip_line_items,
    public.push_subscriptions,
    public.notification_outbox,
    public.push_clicks,
    public.employees
  RESTART IDENTITY CASCADE;

  INSERT INTO public.employees SELECT * FROM _keep_emp;
  INSERT INTO public.employee_profiles SELECT * FROM _keep_profile;

  -- Profil wajib ada supaya form self-service tidak kosong.
  INSERT INTO public.employee_profiles (uid) VALUES (v_uid_text)
  ON CONFLICT (uid) DO NOTHING;

  INSERT INTO public.admin_grants (uid, email, granted_by)
  VALUES (v_uid_text, v_email, v_uid_text)
  ON CONFLICT (uid) DO UPDATE SET email = EXCLUDED.email, granted_by = EXCLUDED.granted_by;

  -- Tabel monitoring hanya ada bila monitoring/sql/01 sudah dipasang.
  FOR r IN
    SELECT tablename FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename IN ('app_events', 'app_metrics_daily', 'monitoring_heartbeats', 'monitoring_alert_state')
  LOOP
    EXECUTE format('TRUNCATE TABLE public.%I RESTART IDENTITY CASCADE', r.tablename);
  END LOOP;

  -- 3. Hapus akun Auth lain. Identities/sessions/refresh_tokens ikut cascade;
  --    penghapusan eksplisit di bawah hanya jaring aman untuk versi GoTrue lama.
  IF v_new_password IS NOT NULL THEN
    UPDATE auth.users
       SET encrypted_password = crypt(v_new_password, gen_salt('bf')),
           email_confirmed_at = COALESCE(email_confirmed_at, now()),
           updated_at         = now()
     WHERE id = v_uid;
  END IF;

  SELECT to_regclass('auth.identities') IS NOT NULL INTO v_identities;
  SELECT to_regclass('auth.sessions') IS NOT NULL INTO v_sessions;

  IF v_identities THEN
    DELETE FROM auth.identities WHERE user_id <> v_uid;
  END IF;
  IF v_sessions THEN
    EXECUTE 'DELETE FROM auth.sessions WHERE user_id <> $1' USING v_uid;
  END IF;

  -- Supabase Storage memblokir DELETE langsung pada storage.objects (trigger
  -- storage.protect_delete, error 42501). Objek media di project ini disimpan
  -- di Cloudflare R2, jadi tidak ada yang perlu dihapus di storage Supabase.
  -- Kalau suatu saat ada bucket Supabase Storage, kosongkan lewat Dashboard →
  -- Storage (atau Storage API), bukan SQL.

  DELETE FROM auth.users WHERE id <> v_uid;

  RAISE NOTICE 'Selesai. HRD dipertahankan: % (uid %)', v_email, v_uid_text;
END $$;

COMMIT;

-- 4. Verifikasi: semua tabel data harus 0, master/config sesuai.
DO $$
DECLARE
  r      record;
  jumlah bigint;
BEGIN
  FOR r IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
  LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', r.tablename) INTO jumlah;
    RAISE NOTICE '% = %', rpad(r.tablename, 30), jumlah;
  END LOOP;
END $$;
