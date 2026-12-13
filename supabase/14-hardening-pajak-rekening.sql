-- =============================================================================
-- MIGRASI 14 — PENGAMANAN KOLOM GAJI, PAJAK, DAN REKENING
-- =============================================================================
-- Kenapa perlu:
--   * RLS hanya membatasi BARIS, bukan KOLOM. Policy `employee_profiles_update_own`
--     dan `is_supervisor_of()` membuat karyawan bisa mengubah PTKP/status pegawai/
--     rekeningnya sendiri, dan supervisor bisa mengubah gaji/PTKP bawahannya
--     lewat REST API (sudah diuji: HTTP 200, 1 baris berubah).
--   * Aplikasi kini mengunci field itu di UI + context, tetapi lapisan database
--     tetap harus menolak agar tidak bisa dilewati dengan memanggil REST langsung.
--
-- Aman dijalankan berulang (idempoten). Jalankan di Supabase SQL Editor.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Lindungi kolom pajak & rekening pada employee_profiles
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_sensitive_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.ptkp_status          IS DISTINCT FROM OLD.ptkp_status
     OR NEW.ptkp_scheme        IS DISTINCT FROM OLD.ptkp_scheme
     OR NEW.tax_employment_status IS DISTINCT FROM OLD.tax_employment_status
     OR NEW.family_verified_at IS DISTINCT FROM OLD.family_verified_at
     OR NEW.marital_status     IS DISTINCT FROM OLD.marital_status
     OR NEW.children_count     IS DISTINCT FROM OLD.children_count
     OR NEW.dependents_others  IS DISTINCT FROM OLD.dependents_others
     OR NEW.npwp_number        IS DISTINCT FROM OLD.npwp_number
     OR NEW.bank_name          IS DISTINCT FROM OLD.bank_name
     OR NEW.bank_account_number IS DISTINCT FROM OLD.bank_account_number
     OR NEW.bank_account_name  IS DISTINCT FROM OLD.bank_account_name
  THEN
    RAISE EXCEPTION 'Kolom pajak (PTKP/status/NPWP), data keluarga, dan rekening hanya boleh diubah Admin HRD.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_sensitive_profile_columns ON public.employee_profiles;
CREATE TRIGGER trg_guard_sensitive_profile_columns
  BEFORE UPDATE ON public.employee_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_sensitive_profile_columns();

-- ---------------------------------------------------------------------------
-- 2. Lindungi gaji pokok pada employees
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_employee_salary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.base_salary IS DISTINCT FROM OLD.base_salary THEN
    RAISE EXCEPTION 'Gaji pokok hanya boleh diubah Admin HRD.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_employee_salary ON public.employees;
CREATE TRIGGER trg_guard_employee_salary
  BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.guard_employee_salary();

-- ---------------------------------------------------------------------------
-- 3. Penghasilan periodik (THR/bonus) tidak boleh dobel per karyawan+periode+jenis
--    Duplikat lama (bila ada) dipertahankan yang paling awal, sisanya dihapus.
-- ---------------------------------------------------------------------------
DELETE FROM public.employee_period_incomes a
USING public.employee_period_incomes b
WHERE a.employee_uid = b.employee_uid
  AND a.period_key   = b.period_key
  AND a.kind         = b.kind
  AND (a.created_at, a.id) < (b.created_at, b.id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_period_incomes_unique_kind'
  ) THEN
    ALTER TABLE public.employee_period_incomes
      ADD CONSTRAINT employee_period_incomes_unique_kind
      UNIQUE (employee_uid, period_key, kind);
  END IF;
END $$;

COMMIT;

-- Wajib: beri tahu PostgREST agar schema cache dimuat ulang.
NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- VERIFIKASI (jalankan setelah migrasi):
--   1. Login sebagai karyawan, coba ubah PTKP sendiri -> harus 403/42501.
--   2. Login sebagai supervisor, coba ubah base_salary bawahan -> harus 403/42501.
--   3. Tambah THR dua kali untuk karyawan+periode yang sama -> baris tetap satu
--      (aplikasi meng-upsert, constraint mencegah duplikat dari luar aplikasi).
-- =============================================================================
