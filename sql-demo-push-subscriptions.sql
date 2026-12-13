-- =============================================================================
-- PERBAIKAN PUSH NOTIFICATION — proyek SBUM-Demo (wakrttffavjmdzbewhxg)
-- Tempel SELURUH berkas ini di Supabase SQL Editor, lalu Run.
--
-- Kenapa perlu: hasil probe 13 Des 2026 12:14 WIB menunjukkan
--   notification_outbox  : ADA (migrasi 08 jalan)
--   push_settings/clicks : ADA (migrasi 11 jalan)
--   push_subscriptions   : TIDAK ADA  -> PGRST205  (migrasi 07 BELUM jalan)
--   rpc register_push_subscription -> 404
-- Akibatnya tombol "Aktifkan" di Pengaturan -> Notifikasi Jadwal selalu gagal
-- dan kode otomatis unsubscribe() lagi.
--
-- Isi berkas:
--   Bagian 1 = salinan supabase/07-push-subscriptions.sql (tabel + 2 RPC + RLS)
--   Bagian 2 = pengerasan grant: anon/authenticated tidak boleh memanggil
--              claim_push_outbox / complete_push_outbox. Terbukti di DB live:
--              POST /rest/v1/rpc/claim_push_outbox dengan kunci anon membalas
--              20 baris outbox lengkap (uid karyawan + jadwal). Bawaan Supabase
--              memberi EXECUTE ke anon untuk setiap fungsi baru, dan REVOKE ...
--              FROM PUBLIC di 08 tidak menghapus grant itu.
-- Idempoten: aman dijalankan ulang.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_uid     VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
  endpoint     TEXT NOT NULL,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  platform     TEXT,
  user_agent   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at   TIMESTAMPTZ,
  CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint),
  CONSTRAINT push_subscriptions_endpoint_len CHECK (char_length(endpoint) BETWEEN 16 AND 2048),
  CONSTRAINT push_subscriptions_p256dh_len CHECK (char_length(p256dh) BETWEEN 16 AND 512),
  CONSTRAINT push_subscriptions_auth_len CHECK (char_length(auth) BETWEEN 8 AND 128)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON public.push_subscriptions(user_uid);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Klien hanya boleh membaca/menghapus langganan miliknya sendiri.
-- Pendaftaran (termasuk perpindahan perangkat antar-akun) lewat RPC di bawah.
DROP POLICY IF EXISTS "push_subscriptions_select_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_select_own" ON public.push_subscriptions
  FOR SELECT USING (
    public.is_verified_user() AND user_uid = auth.uid()::text
  );

DROP POLICY IF EXISTS "push_subscriptions_delete_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_delete_own" ON public.push_subscriptions
  FOR DELETE USING (
    public.is_verified_user() AND user_uid = auth.uid()::text
  );

-- -----------------------------------------------------------------------------
-- RPC: daftarkan/perbarui langganan push perangkat ini.
-- SECURITY DEFINER agar dapat memindahkan endpoint dari akun lama ke akun baru.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_push_subscription(
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT,
  p_platform TEXT DEFAULT NULL,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid TEXT := auth.uid()::TEXT;
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;
  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.';
  END IF;
  IF p_endpoint IS NULL OR char_length(p_endpoint) < 16 OR char_length(p_endpoint) > 2048 THEN
    RAISE EXCEPTION 'Endpoint push tidak valid.';
  END IF;
  IF p_p256dh IS NULL OR char_length(p_p256dh) < 16 OR char_length(p_p256dh) > 512 THEN
    RAISE EXCEPTION 'Kunci p256dh tidak valid.';
  END IF;
  IF p_auth IS NULL OR char_length(p_auth) < 8 OR char_length(p_auth) > 128 THEN
    RAISE EXCEPTION 'Kunci auth tidak valid.';
  END IF;

  -- Satu perangkat = satu akun. Lepas endpoint dari pemilik lama agar
  -- notifikasi jadwal tidak bocor ke pengguna sebelumnya.
  DELETE FROM public.push_subscriptions
   WHERE endpoint = p_endpoint
     AND user_uid <> v_uid;

  INSERT INTO public.push_subscriptions
    (user_uid, endpoint, p256dh, auth, platform, user_agent, last_seen_at, revoked_at)
  VALUES
    (
      v_uid,
      p_endpoint,
      p_p256dh,
      p_auth,
      left(p_platform, 40),
      left(p_user_agent, 300),
      NOW(),
      NULL
    )
  ON CONFLICT (endpoint) DO UPDATE
    SET user_uid     = EXCLUDED.user_uid,
        p256dh       = EXCLUDED.p256dh,
        auth         = EXCLUDED.auth,
        platform     = EXCLUDED.platform,
        user_agent   = EXCLUDED.user_agent,
        last_seen_at = NOW(),
        revoked_at   = NULL
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC: cabut langganan perangkat ini (logout atau toggle dimatikan).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_push_subscription(p_endpoint TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid TEXT := auth.uid()::TEXT;
  v_deleted BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;

  DELETE FROM public.push_subscriptions
   WHERE user_uid = v_uid
     AND endpoint = p_endpoint;

  v_deleted := FOUND;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.register_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_push_subscription(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_push_subscription(TEXT) TO authenticated;

GRANT SELECT ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;
-- -----------------------------------------------------------------------------
-- BAGIAN 2: pengerasan grant (anon/authenticated tidak boleh menyentuh outbox)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public.claim_push_outbox(integer)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.claim_push_outbox(INTEGER) FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON FUNCTION public.claim_push_outbox(INTEGER) FROM anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.claim_push_outbox(INTEGER) TO service_role';
  END IF;

  IF to_regprocedure('public.complete_push_outbox(bigint,text,text,timestamptz)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.complete_push_outbox(BIGINT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON FUNCTION public.complete_push_outbox(BIGINT, TEXT, TEXT, TIMESTAMPTZ) FROM anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.complete_push_outbox(BIGINT, TEXT, TEXT, TIMESTAMPTZ) TO service_role';
  END IF;
END
$$;

REVOKE ALL ON FUNCTION public.register_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.revoke_push_subscription(TEXT) FROM anon;
REVOKE ALL ON public.push_subscriptions FROM anon;
GRANT SELECT ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
