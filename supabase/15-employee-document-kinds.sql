-- 15-employee-document-kinds.sql
--
-- Meluaskan jenis dokumen karyawan pada tabel `employee_documents`.
--
-- Sebelumnya CHECK constraint hanya mengizinkan 'ktp' dan 'kk', sehingga unggahan
-- dokumen pendukung (Ijazah, Sertifikat, Dokumen lain — boleh PDF/Word/Excel yang
-- disimpan di Cloudflare R2) ditolak dengan:
--   ERROR 23514: new row for relation "employee_documents" violates check
--   constraint "employee_documents_kind_check"
--
-- Jalankan di Supabase SQL Editor, lalu skema di-reload agar PostgREST tahu
-- nilai baru. Idempoten: aman dijalankan berulang.

begin;

alter table public.employee_documents
  drop constraint if exists employee_documents_kind_check;

alter table public.employee_documents
  add constraint employee_documents_kind_check
  check (kind in ('ktp', 'kk', 'ijazah', 'sertifikat', 'lainnya'));

comment on constraint employee_documents_kind_check on public.employee_documents is
  'Jenis dokumen karyawan: ktp/kk berupa foto terkompresi; ijazah, sertifikat, dan lainnya boleh PDF/Word/Excel (disimpan di Cloudflare R2).';

commit;

notify pgrst, 'reload schema';
