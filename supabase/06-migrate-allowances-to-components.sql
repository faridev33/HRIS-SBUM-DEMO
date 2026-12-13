-- =============================================================================
-- MIGRASI: tunjangan tetap karyawan -> komponen gaji (payslip_components)
-- =============================================================================
-- Tunjangan Jabatan & Tunjangan Makan/Transport tidak lagi disimpan di kolom
-- employees; keduanya menjadi komponen gaji scope 'employee' sehingga dibayar
-- penuh setiap bulan (tidak diprorata kehadiran).
--
-- Idempoten: setiap langkah dijaga keberadaan kolomnya, sehingga aman
-- dijalankan ulang pada database yang sudah dimigrasi (seluruh langkah no-op).

BEGIN;

-- 1. Pindahkan nilai tunjangan lama menjadi komponen gaji per karyawan.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'employees'
      AND column_name = 'position_allowance'
  ) THEN
    INSERT INTO public.payslip_components
      (id, name, kind, basis, amount, scope, division_id, employee_uid, is_active)
    SELECT
      'comp-jabatan-' || e.uid,
      'Tunjangan Jabatan',
      'earning',
      'nominal',
      e.position_allowance,
      'employee',
      NULL,
      e.uid,
      TRUE
    FROM public.employees e
    WHERE e.position_allowance > 0
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'employees'
      AND column_name = 'meal_transport_allowance'
  ) THEN
    INSERT INTO public.payslip_components
      (id, name, kind, basis, amount, scope, division_id, employee_uid, is_active)
    SELECT
      'comp-makan-' || e.uid,
      'Tunjangan Makan & Transport',
      'earning',
      'nominal',
      e.meal_transport_allowance,
      'employee',
      NULL,
      e.uid,
      TRUE
    FROM public.employees e
    WHERE e.meal_transport_allowance > 0
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

-- 2. Snapshot slip gaji: satu kolom total tunjangan komponen.
ALTER TABLE public.payslips
  ADD COLUMN IF NOT EXISTS allowance_total NUMERIC(15, 2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payslips'
      AND column_name = 'earned_position_allowance'
  ) THEN
    EXECUTE 'UPDATE public.payslips
             SET allowance_total = COALESCE(earned_position_allowance, 0)
                                 + COALESCE(earned_meal_allowance, 0)';
  END IF;
END $$;

-- 3. Hapus kolom lama yang sudah tidak dipakai aplikasi.
ALTER TABLE public.employees DROP COLUMN IF EXISTS position_allowance;
ALTER TABLE public.employees DROP COLUMN IF EXISTS meal_transport_allowance;

ALTER TABLE public.payslips DROP COLUMN IF EXISTS position_allowance;
ALTER TABLE public.payslips DROP COLUMN IF EXISTS meal_transport_allowance;
ALTER TABLE public.payslips DROP COLUMN IF EXISTS earned_position_allowance;
ALTER TABLE public.payslips DROP COLUMN IF EXISTS earned_meal_allowance;

COMMIT;