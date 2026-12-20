-- =============================================================================
-- 22. DIREKTORI LOGIN — kartu "Masuk cepat" mengikuti isi database
-- =============================================================================
-- Halaman login menampilkan kartu akun yang bisa diklik. Sebelum berkas ini,
-- daftar kartu ditulis mati di frontend (70 akun demo). Akibatnya project yang
-- hanya berisi 1 akun HRD (mis. hasil `20-bootstrap-admin.sql` atau
-- `21-reset-keep-hrd-only.sql`) tetap menampilkan 70 kartu yang tidak ada di
-- database — semuanya gagal login.
--
-- Fungsi `public.login_directory()` membuat kartu mengikuti isi tabel
-- `employees`: 1 akun di database = 1 kartu, 50 akun = 50 kartu, 0 akun = tidak
-- ada kartu (formulir email + kata sandi tetap bisa dipakai).
--
-- Kenapa perlu fungsi SECURITY DEFINER: sebelum login aplikasi hanya memegang
-- anon key, sedangkan policy RLS `employees` menolak anon. Fungsi ini pemiliknya
-- postgres sehingga membaca tabel tanpa RLS, dan hanya membuka kolom di bawah.
--
-- Kolom yang dibuka sengaja MINIMAL: nama, email, peran, jabatan, divisi, status
-- aktif, dan `has_login` (apakah emailnya punya akun di auth.users). NIK, gaji,
-- alamat, tanggal lahir, dan foto TIDAK ikut — halaman login tidak
-- membutuhkannya, dan anon key ikut terkirim ke setiap browser.
--
-- `has_login` mencegah kebingungan yang nyata: seeder (mis. `demo:seed50` /
-- `seed-demo-2years`) mengisi tabel `employees` lebih dulu, sedangkan akun
-- login-nya dibuat belakangan dengan menempelkan SQL akun. Selama akun login itu
-- belum ada, satu klik pada kartunya selalu gagal dengan pesan "Email atau kata
-- sandi salah" (Supabase tidak membedakan akun tak ada vs sandi salah). Dengan
-- kolom ini kartunya ditandai "Belum ada akun login" alih-alih dicoba.
--
-- Mematikan fitur ini (daftar kartu kembali ke akun demo bawaan aplikasi):
--   revoke execute on function public.login_directory() from anon;
--
-- Aman dijalankan berulang. Jalankan di SQL Editor setelah 01..03; tidak wajib
-- untuk database yang sudah berjalan, tetapi tanpa berkas ini kartu login memakai
-- daftar demo bawaan.
-- =============================================================================

BEGIN;

-- Fungsi versi lama (6 kolom, tanpa has_login) HARUS dibuang dulu: menambah kolom
-- pada RETURNS TABLE mengubah tipe balikan, dan CREATE OR REPLACE menolaknya
-- dengan "ERROR: 42P13 cannot change return type of existing function". GRANT di
-- bawah mengembalikan hak akses anon yang ikut hilang bersama fungsi lama.
DROP FUNCTION IF EXISTS public.login_directory();

-- "position" WAJIB dikutip: tanpa kutip, PostgreSQL membacanya sebagai awal
-- sintaks POSITION(...) dan berkas gagal dengan syntax error at or near "position".
CREATE OR REPLACE FUNCTION public.login_directory()
RETURNS TABLE (
    email      TEXT,
    name       TEXT,
    role       TEXT,
    "position" TEXT,
    division   TEXT,
    is_active  BOOLEAN,
    has_login  BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.email::TEXT,
    e.name::TEXT,
    e.role::TEXT,
    e.position::TEXT,
    COALESCE(d.name, '')::TEXT,
    e.is_active,
    EXISTS (
      SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(e.email)
    ) AS has_login
  FROM public.employees e
  LEFT JOIN public.divisions d ON d.id = e.division_id
  WHERE e.email <> ''
  ORDER BY e.is_active DESC, e.name ASC;
$$;

REVOKE ALL ON FUNCTION public.login_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_directory() TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Verifikasi cepat (opsional, jalankan terpisah):
--   SELECT count(*) FROM public.login_directory();
--   SELECT * FROM public.login_directory() ORDER BY name;
--   -- baris kepegawaian yang belum punya akun login (kartunya akan ditandai):
--   SELECT email, name FROM public.login_directory() WHERE NOT has_login;
