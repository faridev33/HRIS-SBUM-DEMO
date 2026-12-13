-- =============================================================================
-- MIGRASI: EVENT JADWAL & PENGINGAT H-1 (FASE 3)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Mas
--
-- 1. Trigger schedules (UPDATE/DELETE) -> notification_outbox.
--    - Hanya perubahan bermakna: tanggal, shift, lokasi, catatan, backup,
--      pengganti, supervisor, atau karyawan.
--    - patrol_completed / updated_at tidak memicu notifikasi.
--    - Hanya jadwal hari ini s/d 7 hari ke depan.
--    - Perubahan <= H+1 langsung (high); selebihnya dijadwalkan 19:00 WIB.
--    - Event key memakai bucket 5 menit agar edit beruntun tidak spam.
-- 2. enqueue_schedule_reminders(): pengingat H-1 untuk jadwal besok.
--    Dipanggil cron 12:00 UTC (19:00 WIB). Idempoten.
--
-- Jalankan SETELAH supabase/08-push-outbox.sql.
-- Idempoten: aman dijalankan ulang (trigger di-drop lalu dibuat).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Label tanggal bahasa Indonesia, dipakai body notifikasi.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.format_schedule_date(p_date DATE)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT (
    CASE EXTRACT(ISODOW FROM p_date)
      WHEN 1 THEN 'Senin'
      WHEN 2 THEN 'Selasa'
      WHEN 3 THEN 'Rabu'
      WHEN 4 THEN 'Kamis'
      WHEN 5 THEN 'Jumat'
      WHEN 6 THEN 'Sabtu'
      WHEN 7 THEN 'Minggu'
    END
  ) || ', ' || to_char(p_date, 'DD/MM/YYYY');
$$;

-- -----------------------------------------------------------------------------
-- Waktu kirim berikutnya: 19:00 WIB (UTC+7). Jika sudah lewat, besok.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.next_schedule_notify_at(
  p_from TIMESTAMPTZ DEFAULT NOW()
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_wib_now TIMESTAMP := (p_from AT TIME ZONE 'UTC') + INTERVAL '7 hours';
  v_target TIMESTAMP;
BEGIN
  v_target := date_trunc('day', v_wib_now) + TIME '19:00';
  IF v_target <= v_wib_now THEN
    v_target := v_target + INTERVAL '1 day';
  END IF;
  -- Kembalikan sebagai timestamptz UTC.
  RETURN (v_target - INTERVAL '7 hours') AT TIME ZONE 'UTC';
END;
$$;

-- -----------------------------------------------------------------------------
-- Trigger perubahan jadwal.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_schedule_change_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid VARCHAR(128);
  v_date DATE;
  v_today DATE := ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date;
  v_send_at TIMESTAMPTZ;
  v_priority TEXT;
  v_old_desc TEXT;
  v_new_desc TEXT;
  v_event_key TEXT;
  v_title TEXT;
  v_body TEXT;
  v_url TEXT;
  v_tag TEXT;
BEGIN
  -- Seed/migrasi di SQL Editor berjalan tanpa auth.uid(); jangan kirim notifikasi.
  IF auth.uid() IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_uid := OLD.employee_uid;
    v_date := OLD.schedule_date;

    IF v_date < v_today OR v_date > v_today + 7 THEN
      RETURN OLD;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.employees e WHERE e.uid = v_uid AND e.is_active
    ) THEN
      RETURN OLD;
    END IF;

    SELECT format(
      '%s (%s–%s)',
      st.label,
      to_char(st.start_time, 'HH24:MI'),
      to_char(st.end_time, 'HH24:MI')
    )
      INTO v_old_desc
      FROM public.shift_templates st
     WHERE st.code = OLD.shift_code;

    IF v_date <= v_today + 1 THEN
      v_priority := 'high';
      v_send_at := NOW();
    ELSE
      v_priority := 'normal';
      v_send_at := public.next_schedule_notify_at();
    END IF;

    v_event_key := format(
      'schedule-change:%s:%s:%s',
      v_uid,
      v_date,
      floor(extract(epoch FROM clock_timestamp()) / 300)::bigint
    );
    v_title := 'Jadwal kerja dibatalkan';
    v_body := format(
      'Jadwal kerja Anda pada %s dibatalkan.%sShift: %s',
      public.format_schedule_date(OLD.schedule_date),
      E'\n',
      COALESCE(v_old_desc, OLD.shift_code)
    );
    v_url := format('/?tab=schedule&date=%s&push=1', to_char(v_date, 'YYYY-MM-DD'));
    v_tag := format('schedule-%s', to_char(v_date, 'YYYY-MM-DD'));

    INSERT INTO public.notification_outbox
      (user_uid, channel, event_key, title, body, url, tag, priority, scheduled_at)
    VALUES
      (v_uid, 'push', v_event_key, v_title, v_body, v_url, v_tag, v_priority, v_send_at)
    ON CONFLICT (user_uid, channel, event_key) DO UPDATE
      SET title = EXCLUDED.title,
          body = EXCLUDED.body,
          url = EXCLUDED.url,
          tag = EXCLUDED.tag,
          priority = EXCLUDED.priority,
          scheduled_at = EXCLUDED.scheduled_at,
          status = CASE
            WHEN public.notification_outbox.status = 'sending' THEN 'sending'
            ELSE 'pending'
          END,
          attempts = CASE
            WHEN public.notification_outbox.status = 'sending'
              THEN public.notification_outbox.attempts
            ELSE 0
          END,
          last_error = CASE
            WHEN public.notification_outbox.status = 'sending'
              THEN public.notification_outbox.last_error
            ELSE NULL
          END,
          locked_at = CASE
            WHEN public.notification_outbox.status = 'sending'
              THEN public.notification_outbox.locked_at
            ELSE NULL
          END,
          sent_at = CASE
            WHEN public.notification_outbox.status = 'sending'
              THEN public.notification_outbox.sent_at
            ELSE NULL
          END;

    RETURN OLD;
  END IF;

  -- UPDATE: abaikan perubahan yang tidak berdampak ke karyawan.
  IF NEW.employee_uid IS NOT DISTINCT FROM OLD.employee_uid
     AND NEW.schedule_date IS NOT DISTINCT FROM OLD.schedule_date
     AND NEW.shift_code IS NOT DISTINCT FROM OLD.shift_code
     AND NEW.location IS NOT DISTINCT FROM OLD.location
     AND NEW.notes IS NOT DISTINCT FROM OLD.notes
     AND NEW.is_backup IS NOT DISTINCT FROM OLD.is_backup
     AND NEW.replaced_uid IS NOT DISTINCT FROM OLD.replaced_uid
     AND NEW.supervisor_uid IS NOT DISTINCT FROM OLD.supervisor_uid
  THEN
    RETURN NEW;
  END IF;

  v_uid := NEW.employee_uid;
  v_date := NEW.schedule_date;

  IF v_date < v_today THEN
    RETURN NEW;
  END IF;

  -- Jadwal jauh (>7 hari) tidak dikirimi perubahan; pengingat H-1 tetap jalan.
  IF v_date > v_today + 7 AND OLD.schedule_date > v_today + 7 THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.employees e WHERE e.uid = v_uid AND e.is_active
  ) THEN
    RETURN NEW;
  END IF;

  SELECT format(
    '%s (%s–%s)',
    st.label,
    to_char(st.start_time, 'HH24:MI'),
    to_char(st.end_time, 'HH24:MI')
  )
    INTO v_old_desc
    FROM public.shift_templates st
   WHERE st.code = OLD.shift_code;

  SELECT format(
    '%s (%s–%s)',
    st.label,
    to_char(st.start_time, 'HH24:MI'),
    to_char(st.end_time, 'HH24:MI')
  )
    INTO v_new_desc
    FROM public.shift_templates st
   WHERE st.code = NEW.shift_code;

  IF v_date <= v_today + 1 OR OLD.schedule_date <= v_today + 1 THEN
    v_priority := 'high';
    v_send_at := NOW();
  ELSE
    v_priority := 'normal';
    v_send_at := public.next_schedule_notify_at();
  END IF;

  v_event_key := format(
    'schedule-change:%s:%s:%s',
    v_uid,
    v_date,
    floor(extract(epoch FROM clock_timestamp()) / 300)::bigint
  );
  v_title := 'Jadwal kerja berubah';
  v_body :=
    'Jadwal kerja Anda berubah.' || E'\n' ||
    'Semula: ' || public.format_schedule_date(OLD.schedule_date) || ' · ' ||
      COALESCE(v_old_desc, OLD.shift_code) || E'\n' ||
    'Menjadi: ' || public.format_schedule_date(NEW.schedule_date) || ' · ' ||
      COALESCE(v_new_desc, NEW.shift_code) || E'\n' ||
    'Lokasi: ' || NEW.location ||
    CASE WHEN NEW.notes <> '' THEN E'\nCatatan: ' || NEW.notes ELSE '' END ||
    CASE WHEN NEW.is_backup THEN E'\nStatus: Petugas backup' ELSE '' END ||
    CASE WHEN NEW.replaced_uid IS NOT NULL THEN
      E'\nMenggantikan: ' || COALESCE(
        (SELECT name FROM public.employees WHERE uid = NEW.replaced_uid),
        'Rekan'
      )
    ELSE '' END;
  v_url := format('/?tab=schedule&date=%s&push=1', to_char(v_date, 'YYYY-MM-DD'));
  v_tag := format('schedule-%s', to_char(v_date, 'YYYY-MM-DD'));

  INSERT INTO public.notification_outbox
    (user_uid, channel, event_key, title, body, url, tag, priority, scheduled_at)
  VALUES
    (v_uid, 'push', v_event_key, v_title, v_body, v_url, v_tag, v_priority, v_send_at)
  ON CONFLICT (user_uid, channel, event_key) DO UPDATE
    SET title = EXCLUDED.title,
        body = EXCLUDED.body,
        url = EXCLUDED.url,
        tag = EXCLUDED.tag,
        priority = EXCLUDED.priority,
        scheduled_at = EXCLUDED.scheduled_at,
        status = CASE
          WHEN public.notification_outbox.status = 'sending' THEN 'sending'
          ELSE 'pending'
        END,
        attempts = CASE
          WHEN public.notification_outbox.status = 'sending'
            THEN public.notification_outbox.attempts
          ELSE 0
        END,
        last_error = CASE
          WHEN public.notification_outbox.status = 'sending'
            THEN public.notification_outbox.last_error
          ELSE NULL
        END,
        locked_at = CASE
          WHEN public.notification_outbox.status = 'sending'
            THEN public.notification_outbox.locked_at
          ELSE NULL
        END,
        sent_at = CASE
          WHEN public.notification_outbox.status = 'sending'
            THEN public.notification_outbox.sent_at
          ELSE NULL
        END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_schedules_push_notification ON public.schedules;
CREATE TRIGGER trg_schedules_push_notification
AFTER UPDATE OR DELETE ON public.schedules
FOR EACH ROW
EXECUTE FUNCTION public.enqueue_schedule_change_notification();

-- -----------------------------------------------------------------------------
-- Pengingat H-1: satu baris outbox per karyawan untuk jadwal besok.
-- Idempoten lewat unique (user_uid, channel, event_key).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_schedule_reminders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date;
  v_count INTEGER;
BEGIN
  INSERT INTO public.notification_outbox
    (user_uid, channel, event_key, title, body, url, tag, priority, scheduled_at)
  SELECT
    s.employee_uid,
    'push',
    format('schedule-reminder:%s:%s', s.employee_uid, s.schedule_date),
    'Pengingat jadwal besok',
    'Besok, ' || public.format_schedule_date(s.schedule_date) ||
      ' Anda dijadwalkan.' || E'\n' ||
      st.label || ' (' || to_char(st.start_time, 'HH24:MI') || '–' ||
      to_char(st.end_time, 'HH24:MI') || ')' || E'\n' ||
      'Lokasi: ' || s.location ||
      CASE WHEN s.notes <> '' THEN E'\nCatatan: ' || s.notes ELSE '' END,
    '/?tab=schedule&date=' || to_char(s.schedule_date, 'YYYY-MM-DD') || '&push=1',
    'schedule-' || to_char(s.schedule_date, 'YYYY-MM-DD'),
    'normal',
    NOW()
  FROM public.schedules s
  JOIN public.shift_templates st ON st.code = s.shift_code
  JOIN public.employees e ON e.uid = s.employee_uid
  WHERE s.schedule_date = v_today + 1
    AND e.is_active = TRUE
  ON CONFLICT (user_uid, channel, event_key) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.format_schedule_date(DATE) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.next_schedule_notify_at(TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enqueue_schedule_change_notification() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enqueue_schedule_reminders() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.next_schedule_notify_at(TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_schedule_reminders() TO service_role;

COMMIT;
