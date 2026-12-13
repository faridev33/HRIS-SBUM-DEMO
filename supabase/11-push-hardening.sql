-- =============================================================================
-- 11-push-hardening.sql — kill switch, metrik, dan pencatatan klik (Fase 4)
--
-- Objek:
--   push_settings  — satu baris global, saklar pengiriman Web Push
--   push_clicks    — klik notifikasi (hanya untuk metrik, bukan data pribadi)
--   set_push_enabled()   — ubah saklar; hanya HRD/admin
--   record_push_click()  — catat klik milik user yang login
--   push_dashboard()     — ringkasan operasional untuk panel HRD
--
-- RLS: tabel tertutup untuk klien. Semua akses lewat fungsi SECURITY DEFINER
-- yang memeriksa public.is_admin() atau auth.uid().
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.push_settings (
  id          TEXT PRIMARY KEY DEFAULT 'global',
  enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by  VARCHAR(128),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.push_settings (id, enabled)
VALUES ('global', TRUE)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.push_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.push_clicks (
  id          BIGSERIAL PRIMARY KEY,
  user_uid    VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  clicked_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS push_clicks_clicked_at_idx
  ON public.push_clicks (clicked_at DESC);

ALTER TABLE public.push_clicks ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- Saklar global. Hanya HRD/admin yang boleh mengubah.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_push_enabled(p_enabled BOOLEAN)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_enabled BOOLEAN;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya HRD/admin yang dapat mengubah pengiriman notifikasi.';
  END IF;

  UPDATE public.push_settings
     SET enabled = COALESCE(p_enabled, FALSE),
         updated_by = auth.uid()::text,
         updated_at = NOW()
   WHERE id = 'global'
  RETURNING enabled INTO v_enabled;

  IF v_enabled IS NULL THEN
    INSERT INTO public.push_settings (id, enabled, updated_by)
    VALUES ('global', COALESCE(p_enabled, FALSE), auth.uid()::text)
    ON CONFLICT (id) DO UPDATE
      SET enabled = EXCLUDED.enabled,
          updated_by = EXCLUDED.updated_by,
          updated_at = NOW()
    RETURNING enabled INTO v_enabled;
  END IF;

  RETURN v_enabled;
END;
$$;

-- -----------------------------------------------------------------------------
-- Klik notifikasi. URL wajib membawa penanda push=1 agar tidak bisa dipakai
-- mencatat klik biasa. Tidak menyimpan judul/isi notifikasi.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_push_click(p_url TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  IF COALESCE(p_url, '') !~ '[?&]push=1([&#]|$)' THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.employees e
     WHERE e.uid = auth.uid()::text
       AND e.is_active = TRUE
  ) THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.push_clicks (user_uid, url)
  VALUES (auth.uid()::text, left(p_url, 500));

  RETURN TRUE;
END;
$$;

-- -----------------------------------------------------------------------------
-- Ringkasan operasional. Angka 24 jam memakai created_at outbox, kecuali klik.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.push_dashboard()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_enabled          BOOLEAN;
  v_active_employees INTEGER;
  v_subscriptions    INTEGER;
  v_opted_in         INTEGER;
  v_pending          INTEGER;
  v_sent             INTEGER;
  v_failed           INTEGER;
  v_expired          INTEGER;
  v_clicks           INTEGER;
  v_last_sent        TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya HRD/admin yang dapat melihat metrik notifikasi.';
  END IF;

  SELECT COALESCE(
    (SELECT enabled FROM public.push_settings WHERE id = 'global'),
    FALSE
  ) INTO v_enabled;

  SELECT count(*)::int INTO v_active_employees
    FROM public.employees
   WHERE is_active = TRUE;

  SELECT count(*)::int INTO v_subscriptions
    FROM public.push_subscriptions
   WHERE revoked_at IS NULL;

  SELECT count(DISTINCT s.user_uid)::int INTO v_opted_in
    FROM public.push_subscriptions s
    JOIN public.employees e ON e.uid = s.user_uid
   WHERE s.revoked_at IS NULL
     AND e.is_active = TRUE;

  SELECT
    count(*) FILTER (WHERE status = 'pending'),
    count(*) FILTER (WHERE status = 'sent' AND sent_at >= NOW() - INTERVAL '24 hours'),
    count(*) FILTER (WHERE status = 'failed' AND created_at >= NOW() - INTERVAL '24 hours'),
    count(*) FILTER (
      WHERE status IN ('failed', 'skipped')
        AND COALESCE(last_error, '') LIKE '%410%'
        AND created_at >= NOW() - INTERVAL '24 hours'
    )
  INTO v_pending, v_sent, v_failed, v_expired
  FROM public.notification_outbox
  WHERE channel = 'push';

  SELECT count(*)::int INTO v_clicks
    FROM public.push_clicks
   WHERE clicked_at >= NOW() - INTERVAL '24 hours';

  SELECT max(sent_at) INTO v_last_sent
    FROM public.notification_outbox
   WHERE channel = 'push'
     AND status = 'sent';

  RETURN jsonb_build_object(
    'enabled', v_enabled,
    'active_employees', v_active_employees,
    'active_subscriptions', v_subscriptions,
    'opted_in_employees', v_opted_in,
    'opt_in_rate', CASE
      WHEN v_active_employees = 0 THEN 0
      ELSE round(100.0 * v_opted_in / v_active_employees, 1)
    END,
    'pending', v_pending,
    'sent_24h', v_sent,
    'failed_24h', v_failed,
    'expired_24h', v_expired,
    'clicks_24h', v_clicks,
    'last_sent_at', v_last_sent
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_push_enabled(BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_push_click(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.push_dashboard() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.set_push_enabled(BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_push_click(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.push_dashboard() TO authenticated;

GRANT SELECT ON public.push_settings TO service_role;
GRANT ALL ON public.push_clicks TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.push_clicks_id_seq TO service_role;

COMMIT;
