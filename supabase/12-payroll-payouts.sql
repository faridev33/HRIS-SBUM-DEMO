-- =============================================================================
-- 12-payroll-payouts.sql — bukti transfer gaji per karyawan per periode
--
-- Satu baris = gaji periode tersebut SUDAH ditransfer. Tidak ada baris = belum.
-- Nominal, rekening, tanggal, referensi, dan bukti di-snapshot saat HRD menandai
-- supaya perubahan absensi/slip setelahnya tidak menghapus bukti transfer.
--
-- RLS: HRD/admin boleh menulis; karyawan hanya boleh membaca baris miliknya.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.payroll_payouts (
  id                  VARCHAR(64) PRIMARY KEY,
  employee_uid        VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
  period_key          CHAR(7) NOT NULL, -- YYYY-MM
  amount              NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
  bank_name           VARCHAR(60) NOT NULL DEFAULT '',
  bank_account_number VARCHAR(30) NOT NULL DEFAULT '' CHECK (bank_account_number ~ '^[0-9]*$'),
  bank_account_name   VARCHAR(100) NOT NULL DEFAULT '',
  paid_date           DATE NOT NULL,
  transfer_ref        VARCHAR(80) NOT NULL DEFAULT '',
  proof_url           TEXT NOT NULL DEFAULT '',
  note                VARCHAR(300) NOT NULL DEFAULT '',
  recorded_by         VARCHAR(128) NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_payroll_payout_emp_period UNIQUE (employee_uid, period_key),
  CONSTRAINT chk_payroll_payout_period CHECK (period_key ~ '^\d{4}-(0[1-9]|1[0-2])$')
);

CREATE INDEX IF NOT EXISTS idx_payroll_payouts_period
  ON public.payroll_payouts(period_key);

ALTER TABLE public.payroll_payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payroll_payouts_admin" ON public.payroll_payouts;
CREATE POLICY "payroll_payouts_admin" ON public.payroll_payouts FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "payroll_payouts_read_own" ON public.payroll_payouts;
CREATE POLICY "payroll_payouts_read_own" ON public.payroll_payouts FOR SELECT USING (
  public.is_active_employee() AND employee_uid = auth.uid()::text
);

DROP TRIGGER IF EXISTS trg_payroll_payouts_updated_at ON public.payroll_payouts;
CREATE TRIGGER trg_payroll_payouts_updated_at
  BEFORE UPDATE ON public.payroll_payouts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'payroll_payouts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.payroll_payouts;
  END IF;
END $$;

COMMIT;
