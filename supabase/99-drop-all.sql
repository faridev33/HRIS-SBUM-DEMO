-- =============================================================================
-- 99-drop-all.sql — HAPUS TOTAL seluruh objek di schema `public`
-- =============================================================================
-- SASARAN PROYEK DEMO saja  -> ref: wakrttffavjmdzbewhxg  (SBUM-Demo)
-- JANGAN dijalankan di produksi -> ref: iabolqijqtqnzcvcwzlt  (sbum-presensi)
--
-- Yang dihapus : SEMUA tabel, data, view, fungsi, trigger, dan RLS policy di
--                schema `public` (termasuk tabel monitoring). Akun Auth
--                (schema `auth`) TIDAK ikut terhapus.
-- Setelah ini schema `public` kosong. Bangun ulang dengan menjalankan berurutan:
--     supabase/01-schema.sql
--     supabase/02-rls-seed.sql
--     supabase/03-self-service.sql
--     supabase/04-demo-accounts.sql
--   (opsional, bila monitoring dipakai)
--     monitoring/sql/01_monitoring_schema_and_rls.sql
--     monitoring/sql/02_monitoring_hr_metrics.sql
--     monitoring/sql/03_grafana_readonly_role.sql
--
-- Cara pakai:
--   * Supabase Dashboard -> SQL Editor -> tempel seluruh berkas ini -> Run.
--   * atau lewat psql:
--       psql "postgresql://postgres.<ref>:<password>@db.<ref>.supabase.co:5432/postgres" \
--         -f supabase/99-drop-all.sql
--
-- Peringatan: `DROP SCHEMA ... CASCADE` TIDAK BISA dibatalkan. Pastikan `.env`
-- (VITE_SUPABASE_URL) menunjuk proyek DEMO sebelum menjalankan.
-- =============================================================================

BEGIN;

-- 1. Hapus schema public beserta seluruh isinya (CASCADE).
DROP SCHEMA IF EXISTS public CASCADE;

-- 2. Buat ulang schema public yang kosong + kembalikan hak akses standar
--    Supabase (resep resmi "reset public schema"). Tanpa grant ini, anon/
--    authenticated/service_role tidak bisa mengakses tabel yang dibuat nanti.
CREATE SCHEMA public;

GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL   ON ALL TABLES    IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL   ON ALL FUNCTIONS IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL   ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES    TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON FUNCTIONS TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO postgres, anon, authenticated, service_role;

-- Pastikan ekstensi yang dipakai skema tetap tersedia. Di Supabase, pgcrypto
-- umumnya terpasang di schema `extensions` (di luar public) sehingga tidak ikut
-- terhapus. Blok ini hanya bertindak bila pgcrypto ternyata terpasang di public
-- dan ikut hilang bersama schema tadi.
DO $$
BEGIN
  IF to_regprocedure('gen_salt(text)') IS NULL THEN
    DROP EXTENSION IF EXISTS pgcrypto;
    CREATE EXTENSION pgcrypto;
  END IF;
END $$;

COMMIT;

-- 3. Hapus role khusus monitoring (idempoten). Grants-nya sudah hilang bersama
--    schema public. Dilewati otomatis bila role belum pernah dibuat.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grafana_ro') THEN
    -- Lepas kepemilikan objek yang mungkin masih dipegang role ini.
    REASSIGN OWNED BY grafana_ro TO postgres;
    DROP OWNED BY grafana_ro;
    DROP ROLE grafana_ro;
  END IF;
END $$;

-- Verifikasi: schema public harus ada dan kosong.
SELECT
  (SELECT count(*) FROM pg_tables    WHERE schemaname = 'public') AS tabel_sisa,
  (SELECT count(*) FROM pg_views     WHERE schemaname = 'public') AS view_sisa,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public')                                   AS fungsi_sisa;
