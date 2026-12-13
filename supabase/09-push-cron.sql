-- =============================================================================
-- CRON: PANGGIL EDGE FUNCTION send-push SETIAP MENIT (FASE 2)
--
-- Ini TEMPLATE operasional, bukan bagian seed. Jalankan sekali setelah:
--   1. supabase/08-push-outbox.sql, 10-schedule-events.sql, dan 11-push-hardening.sql diterapkan
--   2. Edge Function send-push sudah di-deploy
--   3. extension pg_cron dan pg_net aktif (Supabase Dashboard → Database →
--      Extensions)
--
-- Buat dua secret di Vault (SQL Editor, ganti nilainya):
--   SELECT vault.create_secret(
--     'https://<project-ref>.supabase.co/functions/v1/send-push',
--     'push_function_url'
--   );
--   SELECT vault.create_secret('<random-panjang>', 'push_cron_secret');
--
-- Nilai `push_cron_secret` harus SAMA dengan Supabase secret PUSH_CRON_SECRET.
-- Command cron membaca Vault saat eksekusi, jadi secret tidak tersimpan di
-- cron.job.command.
-- =============================================================================

DO $$
BEGIN
  IF to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE NOTICE 'Vault tidak tersedia; buat secret lewat Dashboard.';
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'Aktifkan extension pg_cron dan pg_net terlebih dahulu.';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets WHERE name = 'push_function_url'
  ) OR NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets WHERE name = 'push_cron_secret'
  ) THEN
    RAISE NOTICE 'Buat vault secret push_function_url dan push_cron_secret terlebih dahulu.';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'send-push-every-minute') THEN
    PERFORM cron.unschedule('send-push-every-minute');
  END IF;

  PERFORM cron.schedule(
    'send-push-every-minute',
    '* * * * *',
    $job$
    SELECT net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'push_function_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-push-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'push_cron_secret')
      ),
      body := '{}'::jsonb
    );
    $job$
  );

  -- Pengingat H-1: 12:00 UTC = 19:00 WIB. Fungsi dibuat oleh
  -- supabase/10-schedule-events.sql; jalankan ulang 09 setelah 10.
  IF to_regprocedure('public.enqueue_schedule_reminders()') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'schedule-reminders-daily') THEN
      PERFORM cron.unschedule('schedule-reminders-daily');
    END IF;

    PERFORM cron.schedule(
      'schedule-reminders-daily',
      '0 12 * * *',
      $job$SELECT public.enqueue_schedule_reminders();$job$
    );
  ELSE
    RAISE NOTICE 'Fungsi enqueue_schedule_reminders belum ada; jalankan 10-schedule-events.sql lalu ulangi 09.';
  END IF;
END;
$$;
