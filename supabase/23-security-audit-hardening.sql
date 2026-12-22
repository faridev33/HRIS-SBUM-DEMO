-- =============================================================================
-- MIGRASI 23 — PENGUATAN KEAMANAN AUDIT PENUH (RLS, TRIGGER & RPC)
-- =============================================================================
-- Memperbaiki temuan audit keamanan tanpa memutus alur sah HRD/Supervisor/Karyawan:
-- 1. `is_verified_user()` tidak lagi mempercayai `user_metadata.email_verified`
--    yang dapat diubah sendiri oleh user lewat `auth.updateUser()`.
-- 2. `is_admin()` memastikan pemilik `admin_grants` yang masih punya baris
--    `employees` tetap wajib berstatus aktif & berperan `'hrd'`, serta trigger
--    otomatis mencabut `admin_grants` ketika peran turun dari `'hrd'`.
-- 3. Trigger `guard_sensitive_profile_columns` dan `guard_employee_salary`
--    berlaku untuk `BEFORE INSERT OR UPDATE` (tidak bisa dilewati lewat INSERT).
-- 4. Guard kolom sisi server (`BEFORE INSERT OR UPDATE`) pada `attendance_records`,
--    `leave_requests`, `overtime_requests`, `shift_swap_requests`, `todo_tasks`,
--    dan `employee_documents` agar karyawan tidak dapat menyetujui/memvalidasi
--    atau memanipulasi angka lembur/presensi miliknya sendiri lewat REST API.
-- 5. Validasi skema URL aman pada `update_my_contact` dan segmen key R2 di
--    `submit_my_contract_scan`.
--
-- Aman dijalankan berulang (idempoten). Jalankan di Supabase SQL Editor.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. is_verified_user(): hanya klaim root JWT / auth.users.email_confirmed_at
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_verified_user()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL
    AND (
      COALESCE((auth.jwt() ->> 'email_verified')::boolean, FALSE) IS TRUE
      OR EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE u.id = auth.uid()
          AND u.email_confirmed_at IS NOT NULL
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- 2. is_admin() + sinkronisasi otomatis admin_grants saat demosi/nonaktif
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_bootstrap_admin()
    OR (
      public.is_verified_user() AND (
        EXISTS (
          SELECT 1
          FROM public.employees e
          JOIN public.divisions d ON d.id = e.division_id
          WHERE e.uid = auth.uid()::text
            AND e.is_active = TRUE
            AND e.role = 'hrd'
            AND d.name = 'HRD'
        )
        OR EXISTS (
          SELECT 1
          FROM public.admin_grants g
          LEFT JOIN public.employees e ON e.uid = g.uid
          WHERE g.uid = auth.uid()::text
            AND (e.uid IS NULL OR (e.is_active = TRUE AND e.role = 'hrd'))
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sync_admin_grants_on_employee_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role <> 'hrd' OR NEW.is_active = FALSE THEN
    DELETE FROM public.admin_grants WHERE uid = NEW.uid;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sync_admin_grants_on_employee_change ON public.employees;
CREATE TRIGGER trg_sync_admin_grants_on_employee_change
  AFTER UPDATE OF role, is_active ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.sync_admin_grants_on_employee_change();

-- Bersihkan grant yatim jika sebelumnya sudah ada user yang didemosikan/nonaktif.
DELETE FROM public.admin_grants g
USING public.employees e
WHERE e.uid = g.uid
  AND (e.role <> 'hrd' OR e.is_active = FALSE);

-- ---------------------------------------------------------------------------
-- 3. Perluas guard pajak/rekening & gaji agar melindungi INSERT juga
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_sensitive_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.ptkp_status, '') <> ''
       OR COALESCE(NEW.ptkp_scheme, 'otomatis') <> 'otomatis'
       OR COALESCE(NEW.tax_employment_status, 'tetap') <> 'tetap'
       OR NEW.family_verified_at IS NOT NULL
       OR COALESCE(NEW.marital_status, '') <> ''
       OR NEW.children_count IS NOT NULL
       OR COALESCE(NEW.dependents_others, 0) <> 0
       OR COALESCE(NEW.npwp_number, '') <> ''
       OR COALESCE(NEW.bank_name, '') <> ''
       OR COALESCE(NEW.bank_account_number, '') <> ''
       OR COALESCE(NEW.bank_account_name, '') <> ''
    THEN
      RAISE EXCEPTION 'Kolom pajak (PTKP/status/NPWP), data keluarga, dan rekening hanya boleh diisi Admin HRD.'
        USING ERRCODE = '42501';
    END IF;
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
  BEFORE INSERT OR UPDATE ON public.employee_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_sensitive_profile_columns();

CREATE OR REPLACE FUNCTION public.guard_employee_salary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.base_salary, 0) <> 0 OR NEW.attendance_exempt IS TRUE THEN
      RAISE EXCEPTION 'Gaji pokok dan bebas presensi hanya boleh ditetapkan Admin HRD.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.base_salary IS DISTINCT FROM OLD.base_salary
     OR NEW.attendance_exempt IS DISTINCT FROM OLD.attendance_exempt
     OR NEW.role IS DISTINCT FROM OLD.role
  THEN
    RAISE EXCEPTION 'Gaji pokok, peran, dan status bebas presensi hanya boleh diubah Admin HRD.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_employee_salary ON public.employees;
CREATE TRIGGER trg_guard_employee_salary
  BEFORE INSERT OR UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.guard_employee_salary();

-- ---------------------------------------------------------------------------
-- 4. Guard kolom workflow pada presensi, dokumen, cuti, lembur, tukar shift, tugas
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_attendance_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.admin_validation_status <> 'Menunggu'
       OR COALESCE(NEW.admin_validation_notes, '') <> ''
       OR COALESCE(NEW.validated_by, '') <> ''
       OR NEW.validated_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'Status validasi presensi hanya boleh ditetapkan Admin/Supervisor.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF NEW.employee_uid IS DISTINCT FROM OLD.employee_uid
     OR NEW.attendance_date IS DISTINCT FROM OLD.attendance_date
     OR NEW.shift_code IS DISTINCT FROM OLD.shift_code
     OR NEW.clock_in_time IS DISTINCT FROM OLD.clock_in_time
     OR NEW.late_minutes IS DISTINCT FROM OLD.late_minutes
     OR NEW.admin_validation_status IS DISTINCT FROM OLD.admin_validation_status
     OR NEW.admin_validation_notes IS DISTINCT FROM OLD.admin_validation_notes
     OR NEW.validated_by IS DISTINCT FROM OLD.validated_by
     OR NEW.validated_at IS DISTINCT FROM OLD.validated_at
  THEN
    RAISE EXCEPTION 'Karyawan tidak diizinkan mengubah jam masuk, keterlambatan, atau hasil validasi presensi.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_attendance_columns ON public.attendance_records;
CREATE TRIGGER trg_guard_attendance_columns
  BEFORE INSERT OR UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.guard_attendance_columns();

CREATE OR REPLACE FUNCTION public.guard_employee_document_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.validation_status <> 'Menunggu'
       OR COALESCE(NEW.validation_notes, '') <> ''
       OR COALESCE(NEW.validated_by, '') <> ''
       OR NEW.validated_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'Status validasi KTP/KK hanya boleh ditetapkan Admin/Supervisor.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF NEW.validation_status <> 'Menunggu'
     OR COALESCE(NEW.validation_notes, '') <> ''
     OR COALESCE(NEW.validated_by, '') <> ''
     OR NEW.validated_at IS NOT NULL
  THEN
    RAISE EXCEPTION 'Karyawan tidak diizinkan menyetujui dokumen KTP/KK miliknya sendiri.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_employee_document_columns ON public.employee_documents;
CREATE TRIGGER trg_guard_employee_document_columns
  BEFORE INSERT OR UPDATE ON public.employee_documents
  FOR EACH ROW EXECUTE FUNCTION public.guard_employee_document_columns();

CREATE OR REPLACE FUNCTION public.guard_leave_and_overtime_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() OR public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'Menunggu'
       OR COALESCE(NEW.hrd_status, '') <> ''
       OR COALESCE(NEW.supervisor_status, '') NOT IN ('', 'Menunggu')
       OR COALESCE(NEW.reviewed_by, '') <> ''
       OR COALESCE(NEW.hrd_reviewed_by, '') <> ''
       OR NEW.hrd_reviewed_at IS NOT NULL
       OR COALESCE(NEW.supervisor_reviewed_by, '') <> ''
       OR NEW.supervisor_reviewed_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'Pengajuan baru harus berstatus Menunggu.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.hrd_status IS DISTINCT FROM OLD.hrd_status
     OR NEW.supervisor_status IS DISTINCT FROM OLD.supervisor_status
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.hrd_reviewed_by IS DISTINCT FROM OLD.hrd_reviewed_by
     OR NEW.hrd_reviewed_at IS DISTINCT FROM OLD.hrd_reviewed_at
     OR NEW.supervisor_reviewed_by IS DISTINCT FROM OLD.supervisor_reviewed_by
     OR NEW.supervisor_reviewed_at IS DISTINCT FROM OLD.supervisor_reviewed_at
  THEN
    RAISE EXCEPTION 'Status persetujuan hanya boleh diubah oleh Supervisor atau Admin HRD.'
      USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'overtime_requests' AND (
     NEW.hours IS DISTINCT FROM OLD.hours
     OR NEW.estimated_pay IS DISTINCT FROM OLD.estimated_pay
  ) THEN
    RAISE EXCEPTION 'Jam dan estimasi upah lembur tidak boleh diubah sepihak.'
      USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'leave_requests' AND (
     NEW.days IS DISTINCT FROM OLD.days
     OR NEW.backup_activated IS DISTINCT FROM OLD.backup_activated
  ) THEN
    RAISE EXCEPTION 'Jumlah hari atau aktivasi pengganti cuti hanya boleh diubah pengelola.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_leave_columns ON public.leave_requests;
CREATE TRIGGER trg_guard_leave_columns
  BEFORE INSERT OR UPDATE ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_leave_and_overtime_columns();

DROP TRIGGER IF EXISTS trg_guard_overtime_columns ON public.overtime_requests;
CREATE TRIGGER trg_guard_overtime_columns
  BEFORE INSERT OR UPDATE ON public.overtime_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_leave_and_overtime_columns();

CREATE OR REPLACE FUNCTION public.guard_shift_swap_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() OR public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'Menunggu'
       OR COALESCE(NEW.hrd_status, '') <> ''
       OR COALESCE(NEW.supervisor_status, '') NOT IN ('', 'Menunggu')
       OR COALESCE(NEW.peer_status, 'Menunggu') <> 'Menunggu'
       OR COALESCE(NEW.reviewed_by, '') <> ''
    THEN
      RAISE EXCEPTION 'Pengajuan tukar shift baru harus berstatus Menunggu.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'Menunggu' THEN
    RAISE EXCEPTION 'Pengajuan tukar shift yang sudah diputuskan tidak dapat diubah.'
      USING ERRCODE = '42501';
  END IF;

  -- Karyawan pengaju tidak boleh menyetujui respon rekan (peer_status) miliknya sendiri.
  IF auth.uid()::text = OLD.employee_uid AND NEW.peer_status IS DISTINCT FROM OLD.peer_status THEN
    RAISE EXCEPTION 'Persetujuan rekan hanya boleh diisi oleh rekan tujuan tukar shift.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.hrd_status IS DISTINCT FROM OLD.hrd_status
     OR NEW.supervisor_status IS DISTINCT FROM OLD.supervisor_status
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.employee_uid IS DISTINCT FROM OLD.employee_uid
     OR NEW.target_uid IS DISTINCT FROM OLD.target_uid
     OR NEW.swap_date IS DISTINCT FROM OLD.swap_date
     OR NEW.from_shift IS DISTINCT FROM OLD.from_shift
     OR NEW.to_shift IS DISTINCT FROM OLD.to_shift
     OR NEW.target_shift_code IS DISTINCT FROM OLD.target_shift_code
  THEN
    RAISE EXCEPTION 'Keputusan akhir dan detail jadwal tukar shift hanya boleh diubah Supervisor/HRD.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_shift_swap_columns ON public.shift_swap_requests;
CREATE TRIGGER trg_guard_shift_swap_columns
  BEFORE INSERT OR UPDATE ON public.shift_swap_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_shift_swap_columns();

CREATE OR REPLACE FUNCTION public.guard_todo_task_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() OR public.is_supervisor_of(NEW.assigned_to_uid) THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'Selesai'
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.review_notes IS DISTINCT FROM OLD.review_notes
     OR NEW.assigned_to_uid IS DISTINCT FROM OLD.assigned_to_uid
     OR NEW.assigned_by_uid IS DISTINCT FROM OLD.assigned_by_uid
  THEN
    RAISE EXCEPTION 'Penilaian akhir tugas hanya boleh dilakukan oleh Supervisor atau Admin HRD.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_todo_task_columns ON public.todo_tasks;
CREATE TRIGGER trg_guard_todo_task_columns
  BEFORE UPDATE ON public.todo_tasks
  FOR EACH ROW EXECUTE FUNCTION public.guard_todo_task_columns();

-- ---------------------------------------------------------------------------
-- 5. Validasi skema photo_url di update_my_contact() + kontrak key R2
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_my_contact(
  p_phone TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_photo_url TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::TEXT;
  v_photo TEXT := btrim(p_photo_url);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;
  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.';
  END IF;

  IF p_photo_url IS NOT NULL AND v_photo <> '' THEN
    IF NOT (
      v_photo ~ '^(profiles|documents|contracts|attendance|todos)/[A-Za-z0-9_-]{1,128}/[A-Za-z0-9._-]{1,160}$'
      OR v_photo ~* '^https://'
      OR v_photo ~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$'
    ) THEN
      RAISE EXCEPTION 'Format foto profil tidak diizinkan.' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.employees
     SET phone = CASE
                   WHEN p_phone IS NULL THEN phone
                   ELSE LEFT(COALESCE(p_phone, ''), 30)
                 END,
         address = CASE
                     WHEN p_address IS NULL THEN address
                     ELSE LEFT(COALESCE(p_address, ''), 240)
                   END,
         photo_url = CASE
                       WHEN p_photo_url IS NULL THEN photo_url
                       ELSE COALESCE(p_photo_url, '')
                     END,
         updated_at = NOW()
   WHERE uid = v_uid
     AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun karyawan tidak ditemukan atau sudah nonaktif.';
  END IF;

  RETURN TRUE;
END;
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';
