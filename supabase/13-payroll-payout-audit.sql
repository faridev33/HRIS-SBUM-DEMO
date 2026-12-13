-- =============================================================================
-- 13-payroll-payout-audit.sql — aktor tepercaya + riwayat audit bukti transfer
--
-- Wajib untuk database yang sudah menjalankan 12-payroll-payouts.sql.
-- Skema segar dari 01-schema.sql sudah memuat kolom dan tabel ini.
--
-- `recorded_by` tidak lagi dipercaya dari client: trigger mengisinya dari
-- auth.uid(). Setiap INSERT/UPDATE/DELETE pada payroll_payouts dicatat ke
-- payroll_payout_audit beserta aktor dan snapshot baris lama/baru.
-- =============================================================================

BEGIN;

ALTER TABLE public.payroll_payouts
  ADD COLUMN IF NOT EXISTS recorded_by_uid VARCHAR(128) NOT NULL DEFAULT '';

-- Tanpa FK: riwayat harus tetap ada setelah payout atau karyawan dihapus.
CREATE TABLE IF NOT EXISTS public.payroll_payout_audit (
  id                  BIGSERIAL PRIMARY KEY,
  payout_id           VARCHAR(64) NOT NULL,
  employee_uid        VARCHAR(128) NOT NULL,
  period_key          CHAR(7) NOT NULL,
  action              VARCHAR(8) NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  actor_uid           VARCHAR(128) NOT NULL DEFAULT '',
  actor_name          VARCHAR(128) NOT NULL DEFAULT '',
  old_row             JSONB,
  new_row             JSONB,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Unique (employee_uid, period_key) sudah memberi index; hapus duplikat lama.
DROP INDEX IF EXISTS public.idx_payroll_payouts_employee;

CREATE INDEX IF NOT EXISTS idx_payroll_payout_audit_emp
  ON public.payroll_payout_audit(employee_uid, period_key, created_at DESC);

ALTER TABLE public.payroll_payout_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payroll_payout_audit_admin" ON public.payroll_payout_audit;
CREATE POLICY "payroll_payout_audit_admin" ON public.payroll_payout_audit FOR SELECT USING (
  public.is_admin()
);

CREATE OR REPLACE FUNCTION public.set_payroll_payout_recorded_by()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::text;
  v_name TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT e.name INTO v_name FROM public.employees e WHERE e.uid = v_uid;
    NEW.recorded_by_uid := COALESCE(v_uid, '');
    NEW.recorded_by := COALESCE(v_name, '');
  ELSIF OLD.recorded_by_uid = '' THEN
    SELECT e.name INTO v_name FROM public.employees e WHERE e.uid = v_uid;
    NEW.recorded_by_uid := COALESCE(v_uid, '');
    NEW.recorded_by := COALESCE(v_name, '');
  ELSE
    NEW.recorded_by_uid := OLD.recorded_by_uid;
    NEW.recorded_by := OLD.recorded_by;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payroll_payouts_recorded_by ON public.payroll_payouts;
CREATE TRIGGER trg_payroll_payouts_recorded_by
  BEFORE INSERT OR UPDATE ON public.payroll_payouts
  FOR EACH ROW EXECUTE FUNCTION public.set_payroll_payout_recorded_by();

CREATE OR REPLACE FUNCTION public.log_payroll_payout_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::text;
  v_name TEXT;
BEGIN
  SELECT e.name INTO v_name FROM public.employees e WHERE e.uid = v_uid;
  INSERT INTO public.payroll_payout_audit (
    payout_id, employee_uid, period_key, action, actor_uid, actor_name, old_row, new_row
  ) VALUES (
    COALESCE(NEW.id, OLD.id),
    COALESCE(NEW.employee_uid, OLD.employee_uid),
    COALESCE(NEW.period_key, OLD.period_key),
    TG_OP,
    COALESCE(v_uid, ''),
    COALESCE(v_name, ''),
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_payroll_payouts_audit ON public.payroll_payouts;
CREATE TRIGGER trg_payroll_payouts_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.payroll_payouts
  FOR EACH ROW EXECUTE FUNCTION public.log_payroll_payout_audit();

COMMIT;
