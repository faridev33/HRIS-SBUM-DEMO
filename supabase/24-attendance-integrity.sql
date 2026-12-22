-- =============================================================================
-- MIGRASI 24 — INTEGRITAS PRESENSI SISI SERVER (GPS, WAKTU & FOTO)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Emas (DEMO)
--
-- Memastikan server PostgreSQL memvalidasi dan menghitung nilai presensi mandiri
-- karyawan (tanggal WIB, jadwal aktif, bebas cuti/izin, jarak geofence Haversine,
-- clock_in_time/clock_out_time server, late_minutes, work_minutes, serta foto)
-- sehingga payload REST API yang dimodifikasi klien tidak dapat memalsukan absensi.
--
-- Aman dijalankan berulang (idempoten).
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.guard_attendance_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now_wib         timestamp;
  v_today_wib       date;
  v_now_time        time;
  v_emp_active      boolean;
  v_emp_exempt      boolean;
  v_emp_division_id varchar(36);
  v_sched_shift     varchar(16);
  v_loc             record;
  v_dist_m          double precision;
  v_tpl_start       time;
  v_tpl_end         time;
  v_tpl_tol         integer;
  v_rule_start      time;
  v_rule_late_in    integer;
  v_eff_start       time;
  v_late_tol        integer;
  v_in_min          integer;
  v_start_min       integer;
  v_out_min         integer;
  v_delta_min       integer;
  v_work_min        integer;
  v_photo           text;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.employee_uid IS DISTINCT FROM OLD.employee_uid THEN
    RAISE EXCEPTION 'Kepemilikan data presensi tidak boleh dipindahkan.'
      USING ERRCODE = '42501';
  END IF;
  IF public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.employee_uid IS DISTINCT FROM auth.uid()::text THEN
    RAISE EXCEPTION 'Anda hanya dapat mencatat presensi untuk akun sendiri.'
      USING ERRCODE = '42501';
  END IF;

  SELECT is_active, attendance_exempt, division_id
    INTO v_emp_active, v_emp_exempt, v_emp_division_id
    FROM public.employees
   WHERE uid = NEW.employee_uid;

  IF NOT FOUND OR v_emp_active IS NOT TRUE THEN
    RAISE EXCEPTION 'Akun karyawan tidak ditemukan atau sedang nonaktif.'
      USING ERRCODE = '42501';
  END IF;
  IF v_emp_exempt IS TRUE THEN
    RAISE EXCEPTION 'Akun berstatus bebas presensi tidak memerlukan absensi.'
      USING ERRCODE = '42501';
  END IF;

  v_now_wib := (now() AT TIME ZONE 'UTC') + INTERVAL '7 hours';
  v_today_wib := v_now_wib::date;
  v_now_time := date_trunc('second', v_now_wib)::time;

  IF TG_OP = 'INSERT' THEN
    IF NEW.attendance_date IS DISTINCT FROM v_today_wib THEN
      RAISE EXCEPTION 'Tanggal presensi harus tanggal hari ini (WIB).'
        USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
      SELECT 1
        FROM public.leave_requests l
       WHERE l.employee_uid = NEW.employee_uid
         AND l.status = 'Disetujui'
         AND v_today_wib BETWEEN l.start_date AND l.end_date
    ) THEN
      RAISE EXCEPTION 'Anda sedang menjalani izin/cuti disetujui pada tanggal ini.'
        USING ERRCODE = '42501';
    END IF;

    SELECT s.shift_code
      INTO v_sched_shift
      FROM public.schedules s
     WHERE s.employee_uid = NEW.employee_uid
       AND s.schedule_date = v_today_wib
     LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Anda belum memiliki jadwal masuk kerja hari ini.'
        USING ERRCODE = '42501';
    END IF;
    NEW.shift_code := v_sched_shift;

    v_photo := btrim(COALESCE(NEW.clock_in_photo_url, ''));
    IF v_photo <> '' AND NOT (
      (
        split_part(v_photo, '/', 1) = 'attendance'
        AND split_part(v_photo, '/', 2) = NEW.employee_uid
        AND split_part(v_photo, '/', 3) ~ '^[A-Za-z0-9._-]{1,160}$'
        AND split_part(v_photo, '/', 4) = ''
      )
      OR v_photo ~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$'
    ) THEN
      RAISE EXCEPTION 'Format foto presensi tidak diizinkan.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.clock_in_lat IS NULL OR NEW.clock_in_lng IS NULL
       OR NEW.clock_in_lat < -90 OR NEW.clock_in_lat > 90
       OR NEW.clock_in_lng < -180 OR NEW.clock_in_lng > 180
    THEN
      RAISE EXCEPTION 'Koordinat GPS absen masuk tidak valid.'
        USING ERRCODE = '22023';
    END IF;

    SELECT l.lat, l.lng, l.radius_meters, l.enforce_radius
      INTO v_loc
      FROM public.attendance_locations l
     WHERE l.is_active = TRUE
     ORDER BY l.updated_at DESC, l.id ASC
     LIMIT 1;

    IF FOUND THEN
      v_dist_m := 6371000.0 * 2.0 * asin(least(1.0::double precision, sqrt(
        power(sin(radians((NEW.clock_in_lat::double precision - v_loc.lat::double precision) / 2.0)), 2)
        + cos(radians(v_loc.lat::double precision))
        * cos(radians(NEW.clock_in_lat::double precision))
        * power(sin(radians((NEW.clock_in_lng::double precision - v_loc.lng::double precision) / 2.0)), 2)
      )));
      IF v_loc.enforce_radius IS TRUE THEN
        IF (NEW.clock_in_lat = 0 AND NEW.clock_in_lng = 0)
           OR round(v_dist_m) > v_loc.radius_meters
        THEN
          RAISE EXCEPTION 'Lokasi absen masuk berada di luar radius (% m > maks % m).',
            round(v_dist_m)::int, v_loc.radius_meters
            USING ERRCODE = '42501';
        END IF;
      END IF;
      NEW.clock_in_distance_meters := round(v_dist_m)::numeric(10, 2);
    ELSE
      NEW.clock_in_distance_meters := 0;
    END IF;

    NEW.clock_in_time := v_now_time;

    SELECT st.start_time, st.end_time, st.tolerance_minutes
      INTO v_tpl_start, v_tpl_end, v_tpl_tol
      FROM public.shift_templates st
     WHERE st.code = NEW.shift_code;

    SELECT r.custom_start_time, r.late_in_minutes
      INTO v_rule_start, v_rule_late_in
      FROM public.division_shift_rules r
     WHERE r.division_id = v_emp_division_id
       AND r.shift_code = NEW.shift_code
     LIMIT 1;

    v_eff_start := COALESCE(v_rule_start, v_tpl_start, TIME '08:00');
    v_late_tol := greatest(0, COALESCE(v_rule_late_in, v_tpl_tol, 15));

    v_in_min := floor(extract(epoch FROM NEW.clock_in_time) / 60)::int;
    v_start_min := floor(extract(epoch FROM v_eff_start) / 60)::int;
    v_delta_min := v_in_min - v_start_min;
    WHILE v_delta_min > 720 LOOP v_delta_min := v_delta_min - 1440; END LOOP;
    WHILE v_delta_min < -720 LOOP v_delta_min := v_delta_min + 1440; END LOOP;

    NEW.late_minutes := CASE WHEN v_delta_min <= v_late_tol THEN 0 ELSE v_delta_min END;
    NEW.status := CASE WHEN NEW.late_minutes > 0 THEN 'Terlambat' ELSE 'Tepat Waktu' END;
    NEW.clock_out_time := NULL;
    NEW.clock_out_photo_verified := FALSE;
    NEW.clock_out_photo_url := '';
    NEW.clock_out_lat := NULL;
    NEW.clock_out_lng := NULL;
    NEW.clock_out_address := '';
    NEW.work_minutes := 0;
    NEW.admin_validation_status := 'Menunggu';
    NEW.admin_validation_notes := '';
    NEW.validated_by := '';
    NEW.validated_at := NULL;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.employee_uid IS DISTINCT FROM OLD.employee_uid
     OR NEW.attendance_date IS DISTINCT FROM OLD.attendance_date
     OR NEW.shift_code IS DISTINCT FROM OLD.shift_code
     OR NEW.supervisor_uid IS DISTINCT FROM OLD.supervisor_uid
     OR NEW.clock_in_time IS DISTINCT FROM OLD.clock_in_time
     OR NEW.clock_in_photo_verified IS DISTINCT FROM OLD.clock_in_photo_verified
     OR NEW.clock_in_photo_url IS DISTINCT FROM OLD.clock_in_photo_url
     OR NEW.clock_in_lat IS DISTINCT FROM OLD.clock_in_lat
     OR NEW.clock_in_lng IS DISTINCT FROM OLD.clock_in_lng
     OR NEW.clock_in_address IS DISTINCT FROM OLD.clock_in_address
     OR NEW.clock_in_distance_meters IS DISTINCT FROM OLD.clock_in_distance_meters
     OR NEW.late_minutes IS DISTINCT FROM OLD.late_minutes
     OR NEW.admin_validation_status IS DISTINCT FROM OLD.admin_validation_status
     OR NEW.admin_validation_notes IS DISTINCT FROM OLD.admin_validation_notes
     OR NEW.validated_by IS DISTINCT FROM OLD.validated_by
     OR NEW.validated_at IS DISTINCT FROM OLD.validated_at
  THEN
    RAISE EXCEPTION 'Karyawan tidak diizinkan mengubah jam masuk, foto masuk, keterlambatan, atau hasil validasi presensi.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.clock_out_time IS NOT NULL THEN
    RAISE EXCEPTION 'Absen pulang sudah tercatat dan tidak dapat diubah lagi.'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.clock_out_time IS NULL THEN
    RAISE EXCEPTION 'Pembaruan presensi hanya diperbolehkan untuk mencatat absen pulang.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.leave_requests l
     WHERE l.employee_uid = OLD.employee_uid
       AND l.status = 'Disetujui'
       AND OLD.attendance_date BETWEEN l.start_date AND l.end_date
  ) THEN
    RAISE EXCEPTION 'Anda sedang menjalani izin/cuti disetujui pada tanggal sesi ini.'
      USING ERRCODE = '42501';
  END IF;

  v_photo := btrim(COALESCE(NEW.clock_out_photo_url, ''));
  IF v_photo <> '' AND NOT (
    (
      split_part(v_photo, '/', 1) = 'attendance'
      AND split_part(v_photo, '/', 2) = OLD.employee_uid
      AND split_part(v_photo, '/', 3) ~ '^[A-Za-z0-9._-]{1,160}$'
      AND split_part(v_photo, '/', 4) = ''
    )
    OR v_photo ~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$'
  ) THEN
    RAISE EXCEPTION 'Format foto absen pulang tidak diizinkan.'
      USING ERRCODE = '22023';
  END IF;

  SELECT l.lat, l.lng, l.radius_meters, l.enforce_radius
    INTO v_loc
    FROM public.attendance_locations l
   WHERE l.is_active = TRUE
   ORDER BY l.updated_at DESC, l.id ASC
   LIMIT 1;

  IF FOUND AND v_loc.enforce_radius IS TRUE THEN
    IF NEW.clock_out_lat IS NULL OR NEW.clock_out_lng IS NULL
       OR NEW.clock_out_lat < -90 OR NEW.clock_out_lat > 90
       OR NEW.clock_out_lng < -180 OR NEW.clock_out_lng > 180
       OR (NEW.clock_out_lat = 0 AND NEW.clock_out_lng = 0)
    THEN
      RAISE EXCEPTION 'Koordinat GPS absen pulang tidak valid.'
        USING ERRCODE = '22023';
    END IF;
    v_dist_m := 6371000.0 * 2.0 * asin(least(1.0::double precision, sqrt(
      power(sin(radians((NEW.clock_out_lat::double precision - v_loc.lat::double precision) / 2.0)), 2)
      + cos(radians(v_loc.lat::double precision))
      * cos(radians(NEW.clock_out_lat::double precision))
      * power(sin(radians((NEW.clock_out_lng::double precision - v_loc.lng::double precision) / 2.0)), 2)
    )));
    IF round(v_dist_m) > v_loc.radius_meters THEN
      RAISE EXCEPTION 'Lokasi absen pulang berada di luar radius (% m > maks % m).',
        round(v_dist_m)::int, v_loc.radius_meters
        USING ERRCODE = '42501';
    END IF;
  END IF;

  NEW.clock_out_time := v_now_time;

  SELECT st.start_time, st.end_time
    INTO v_tpl_start, v_tpl_end
    FROM public.shift_templates st
   WHERE st.code = OLD.shift_code;

  v_in_min := floor(extract(epoch FROM OLD.clock_in_time) / 60)::int;
  v_out_min := floor(extract(epoch FROM NEW.clock_out_time) / 60)::int;
  IF v_out_min < v_in_min THEN
    v_out_min := v_out_min + 1440;
  END IF;
  v_work_min := v_out_min - v_in_min;
  IF (upper(OLD.shift_code) = 'SECURITY24' OR (v_tpl_start IS NOT NULL AND v_tpl_start = v_tpl_end))
     AND v_work_min <= 180
  THEN
    v_work_min := v_work_min + 1440;
  END IF;

  NEW.work_minutes := least(1440, greatest(0, v_work_min));
  NEW.status := CASE WHEN OLD.late_minutes > 0 THEN 'Terlambat' ELSE 'Selesai' END;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_attendance_columns ON public.attendance_records;
CREATE TRIGGER trg_guard_attendance_columns
  BEFORE INSERT OR UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.guard_attendance_columns();

COMMIT;

NOTIFY pgrst, 'reload schema';
