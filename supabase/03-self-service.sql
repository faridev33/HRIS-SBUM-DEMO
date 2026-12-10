-- =============================================================================
-- MIGRASI: AKSI MANDIRI KARYAWAN (TTD KONTRAK, KONTAK, FOTO PROFIL)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Emas
--
-- Jalankan file ini di Supabase SQL Editor SETELAH supabase_setup_rls_seed.sql.
--
-- Latar belakang: tabel `employees` hanya punya policy UPDATE untuk Admin HRD
-- dan supervisor-atasan. Tanpa policy mandiri, `.update()` dari karyawan mengenai
-- 0 baris dan PostgREST tetap mengembalikan sukses, sehingga TTD kontrak, nomor HP,
-- alamat, dan foto profil hilang tanpa error. RPC SECURITY DEFINER di bawah ini
-- hanya mengizinkan user mengubah kolom miliknya sendiri dan tidak menyentuh
-- kolom sensitif (role, gaji, divisi, status aktif, dsb).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.sign_my_contract()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;
  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.';
  END IF;

  UPDATE public.employees
     SET contract_signed = TRUE,
         contract_signed_at = NOW(),
         updated_at = NOW()
   WHERE uid = v_uid
     AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun karyawan tidak ditemukan atau sudah nonaktif.';
  END IF;

  RETURN TRUE;
END;
$$;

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
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;
  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.';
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

REVOKE ALL ON FUNCTION public.sign_my_contract() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_my_contact(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sign_my_contract() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_contact(TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';