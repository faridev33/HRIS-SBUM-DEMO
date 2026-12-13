-- =============================================================================
-- MIGRASI: OUTBOX NOTIFIKASI PUSH (FASE 2)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Mas
--
-- Outbox memisahkan pembuatan event (jadwal berubah, pengingat H-1) dari
-- pengiriman. Edge Function `send-push` mengklaim baris secara atomik lewat RPC
-- di bawah, sehingga cron yang berjalan bersamaan tidak mengirim dobel.
--
-- Jalankan SETELAH supabase/07-push-subscriptions.sql.
-- Idempoten: aman dijalankan ulang.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.notification_outbox (
  id           BIGSERIAL PRIMARY KEY,
  user_uid     VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
  channel      TEXT NOT NULL DEFAULT 'push',
  event_key    TEXT NOT NULL,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  url          TEXT,
  tag          TEXT,
  priority     TEXT NOT NULL DEFAULT 'normal',
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status       TEXT NOT NULL DEFAULT 'pending',
  attempts     INTEGER NOT NULL DEFAULT 0,
  last_error   TEXT,
  locked_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at      TIMESTAMPTZ,
  CONSTRAINT notification_outbox_channel_check CHECK (channel IN ('push', 'inapp')),
  CONSTRAINT notification_outbox_priority_check CHECK (priority IN ('low', 'normal', 'high')),
  CONSTRAINT notification_outbox_status_check CHECK (
    status IN ('pending', 'sending', 'sent', 'failed', 'skipped')
  ),
  CONSTRAINT notification_outbox_attempts_check CHECK (attempts >= 0),
  CONSTRAINT notification_outbox_title_len CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT notification_outbox_body_len CHECK (char_length(body) BETWEEN 1 AND 2000),
  CONSTRAINT notification_outbox_event_key_len CHECK (char_length(event_key) BETWEEN 1 AND 200),
  CONSTRAINT notification_outbox_event_key_unique UNIQUE (user_uid, channel, event_key)
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_due
  ON public.notification_outbox(status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_user
  ON public.notification_outbox(user_uid, created_at DESC);

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;

-- Hanya service role (Edge Function/cron) yang boleh menyentuh outbox.
-- Tidak ada policy: anon/authenticated tidak punya akses.
REVOKE ALL ON public.notification_outbox FROM anon, authenticated;
GRANT ALL ON public.notification_outbox TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.notification_outbox_id_seq TO service_role;

-- -----------------------------------------------------------------------------
-- RPC: klaim baris yang siap dikirim. attempts dinaikkan saat klaim, bukan saat
-- selesai, agar percobaan yang crash tetap terhitung.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_push_outbox(p_limit INTEGER DEFAULT 20)
RETURNS SETOF public.notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'p_limit harus antara 1 dan 100.';
  END IF;

  -- Kembalikan baris yang tertinggal oleh invocation yang mati.
  UPDATE public.notification_outbox
     SET status = 'pending',
         locked_at = NULL
   WHERE status = 'sending'
     AND locked_at IS NOT NULL
     AND locked_at < NOW() - INTERVAL '10 minutes';

  RETURN QUERY
  UPDATE public.notification_outbox AS o
     SET status = 'sending',
         attempts = o.attempts + 1,
         locked_at = NOW()
    FROM (
      SELECT id
        FROM public.notification_outbox
       WHERE status = 'pending'
         AND channel = 'push'
         AND scheduled_at <= NOW()
       ORDER BY (priority = 'high') DESC, scheduled_at ASC, id ASC
       LIMIT p_limit
       FOR UPDATE SKIP LOCKED
    ) AS claimed
   WHERE o.id = claimed.id
  RETURNING o.*;
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC: selesaikan klaim. Status `pending` berarti retry pada p_retry_at.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_push_outbox(
  p_id BIGINT,
  p_status TEXT,
  p_error TEXT DEFAULT NULL,
  p_retry_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated INTEGER;
BEGIN
  IF p_status NOT IN ('sent', 'failed', 'skipped', 'pending') THEN
    RAISE EXCEPTION 'p_status tidak valid: %', p_status;
  END IF;

  UPDATE public.notification_outbox
     SET status = p_status,
         last_error = CASE
           WHEN p_status = 'sent' THEN NULL
           ELSE left(COALESCE(p_error, ''), 500)
         END,
         sent_at = CASE
           WHEN p_status = 'sent' THEN NOW()
           ELSE sent_at
         END,
         scheduled_at = CASE
           WHEN p_status = 'pending' THEN
             COALESCE(p_retry_at, NOW() + INTERVAL '1 minute')
           ELSE scheduled_at
         END,
         locked_at = NULL
   WHERE id = p_id
     AND status = 'sending';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_push_outbox(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_push_outbox(BIGINT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_push_outbox(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_push_outbox(BIGINT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;

COMMIT;
