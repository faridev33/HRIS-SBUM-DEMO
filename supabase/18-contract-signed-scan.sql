-- =============================================================================
-- 18-contract-signed-scan.sql
-- Menyimpan hasil pindaian kontrak PKO/PKWT/PKWTT yang sudah ditandatangani
-- basah dan diberi materai. Berkasnya sendiri ada di Cloudflare R2 folder
-- `documents/<uid>/`; tabel hanya menyimpan object key + waktu unggah.
--
-- Jalankan di Supabase SQL Editor SETELAH 16-contract-templates-and-signatures.sql.
-- Idempoten: aman dijalankan berulang dan tidak menghapus data kontrak lama.
-- =============================================================================

begin;

alter table public.employee_contracts
  add column if not exists signed_scan_url         text not null default '',
  add column if not exists signed_scan_uploaded_at timestamptz;

comment on column public.employee_contracts.signed_scan_url is
  'Object key Cloudflare R2 hasil pindaian kontrak bertanda tangan basah & bermaterai (kosong bila belum diunggah).';
comment on column public.employee_contracts.signed_scan_uploaded_at is
  'Waktu Admin HRD mengunggah hasil pindaian kontrak.';

notify pgrst, 'reload schema';

commit;
