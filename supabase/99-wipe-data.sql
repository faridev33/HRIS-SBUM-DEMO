-- =============================================================================
-- 99-wipe-data.sql — KOSONGKAN SEMUA DATA (tabel, view, fungsi, policy TETAP)
-- =============================================================================
-- SASARAN PROYEK DEMO saja  -> ref: wakrttffavjmdzbewhxg  (SBUM-Demo)
-- JANGAN dijalankan di produksi -> ref: iabolqijqtqnzcvcwzlt  (sbum-presensi)
--
-- Yang dihapus : SELURUH BARIS pada semua tabel aplikasi + tabel monitoring.
-- Yang tetap   : struktur tabel/kolom, RLS policy, view, fungsi, trigger, role.
-- Yang tetap   : akun Auth (auth.users). Hapus akun ada di blok OPSIONAL paling
--                bawah (buka komentarnya kalau memang ingin dibersihkan).
--
-- Cara pakai:
--   * Supabase Dashboard -> SQL Editor -> tempel seluruh berkas ini -> Run.
--   * atau lewat psql:
--       psql "postgresql://postgres.<ref>:<password>@db.<ref>.supabase.co:5432/postgres" \
--         -f supabase/99-wipe-data.sql
--
-- Pulihkan data & akun demo setelah dikosongkan:
--   jalankan supabase/04-demo-accounts.sql (membuat ulang login @demo.sbe.local).
-- =============================================================================

BEGIN;

-- Tabel aplikasi (dibuat oleh supabase/01-schema.sql). TRUNCATE satu pernyataan
-- agar urutan foreign key tidak perlu dipikirkan (CASCADE + RESTART IDENTITY).
TRUNCATE TABLE
  -- master & organisasi
  public.divisions,
  public.shift_templates,
  public.division_shift_rules,
  public.attendance_locations,
  public.employees,
  public.admin_grants,
  public.employee_profiles,
  public.employee_documents,
  public.employee_contracts,
  public.contract_templates,
  -- presensi, jadwal & pengajuan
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
  -- payroll & invoice
  public.payroll_settings,
  public.salary_acuan_templates,
  public.payslip_components,
  public.user_payroll_configs,
  public.employee_period_incomes,
  public.payroll_payouts,
  public.payroll_payout_audit,
  public.invoice_settings,
  public.payslips,
  public.payslip_line_items
RESTART IDENTITY CASCADE;

-- Tabel monitoring (dibuat oleh monitoring/sql/01_monitoring_schema_and_rls.sql).
-- Dibuat kondisional supaya berkas ini tetap jalan bila monitoring belum dipasang.
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'app_events',
    'app_metrics_daily',
    'monitoring_heartbeats',
    'monitoring_alert_state'
  ] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl
    ) THEN
      EXECUTE format('TRUNCATE TABLE public.%I RESTART IDENTITY CASCADE', tbl);
    END IF;
  END LOOP;
END $$;

COMMIT;

-- ---------------------------------------------------------------------------
-- Verifikasi: cetak jumlah baris setiap tabel di schema public. Semua harus 0
-- kecuali tabel yang sengaja Anda pertahankan.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r      record;
  jumlah bigint;
BEGIN
  FOR r IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
  LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', r.tablename) INTO jumlah;
    RAISE NOTICE '% = %', rpad(r.tablename, 32), jumlah;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- OPSIONAL — hapus SEMUA akun Auth (auth.users). Tidak bisa dibatalkan.
-- Buka komentar pada 3 baris di bawah lalu Run ulang bila perlu.
-- Relasi turunan (identities, sessions, refresh_tokens, mfa_factors) ikut
-- terhapus lewat ON DELETE CASCADE. Biasanya TIDAK perlu: cukup jalankan
-- 04-demo-accounts.sql untuk mengganti akun demo dengan yang baru.
-- ---------------------------------------------------------------------------
-- BEGIN;
--   DELETE FROM auth.users;
-- COMMIT;
