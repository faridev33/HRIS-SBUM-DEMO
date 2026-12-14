-- =============================================================================
-- 16-contract-templates-and-signatures.sql
-- Template PKO/PKWT/PKWTT, distribusi per karyawan, tombol "Saya Sudah
-- Membaca dan Setuju", serta coretan tanda tangan (PNG Data URL).
--
-- Jalankan di Supabase SQL Editor SETELAH 02-rls-seed.sql (dan 16 aman
-- dijalankan berulang). Idempoten: hanya menambah tabel/kolom/fungsi yang
-- belum ada, tidak menghapus data kontrak lama.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Tabel template buatan HRD
-- -----------------------------------------------------------------------------
create table if not exists public.contract_templates (
  id              varchar(128) primary key,
  title           varchar(160) not null,
  contract_type   varchar(10) not null check (contract_type in ('PKWT', 'PKO', 'PKWTT')),
  contract_number varchar(80) not null,
  intro_text      text not null,
  clauses         jsonb not null default '[]'::jsonb,
  notes           varchar(500) not null default '',
  created_by      varchar(120) not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

grant select, insert, update, delete on public.contract_templates to authenticated;

alter table public.contract_templates enable row level security;
drop policy if exists "contract_templates_select" on public.contract_templates;
create policy "contract_templates_select" on public.contract_templates
  for select using (public.is_admin());
drop policy if exists "contract_templates_admin_write" on public.contract_templates;
create policy "contract_templates_admin_write" on public.contract_templates
  for all using (public.is_admin()) with check (public.is_admin());

-- -----------------------------------------------------------------------------
-- 2. Kolom distribusi + persetujuan + tanda tangan pada kontrak per karyawan
-- -----------------------------------------------------------------------------
alter table public.employee_contracts
  add column if not exists template_id        varchar(128),
  add column if not exists template_title     varchar(160) not null default '',
  add column if not exists contract_type      varchar(10) not null default 'PKWT',
  add column if not exists assigned_at        timestamptz,
  add column if not exists assigned_by        varchar(120) not null default '',
  add column if not exists signature_data_url text not null default '',
  add column if not exists consent_at         timestamptz,
  add column if not exists signed_at          timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.employee_contracts'::regclass
       and conname = 'chk_contract_signature_size'
  ) then
    alter table public.employee_contracts
      add constraint chk_contract_signature_size
      check (char_length(signature_data_url) <= 700000);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.employee_contracts'::regclass
       and conname = 'employee_contracts_contract_type_check'
  ) then
    alter table public.employee_contracts
      add constraint employee_contracts_contract_type_check
      check (contract_type in ('PKWT', 'PKO', 'PKWTT'));
  end if;
end $$;

-- Komentar skema untuk dokumentasi PostgREST / dashboard.
comment on column public.employee_contracts.signature_data_url is
  'Coretan tanda tangan karyawan (PNG Data URL, maksimal 700.000 karakter).';
comment on column public.employee_contracts.consent_at is
  'Waktu karyawan menekan "Saya Sudah Membaca dan Setuju" saat menandatangani.';
comment on column public.employee_contracts.signed_at is
  'Waktu tanda tangan coretan disimpan.';

-- -----------------------------------------------------------------------------
-- 3. RPC tanda tangan mandiri: hanya boleh mengubah kontrak milik sendiri.
--    Dilindungi SECURITY DEFINER, karena karyawan tidak punya hak UPDATE
--    langsung pada tabel employee_contracts / employees.
-- -----------------------------------------------------------------------------
create or replace function public.submit_my_contract_signature(
  p_signature_data text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid text := auth.uid()::text;
  v_sig text := coalesce(p_signature_data, '');
begin
  if v_uid is null then
    raise exception 'Sesi login tidak aktif.';
  end if;
  if not public.is_verified_user() then
    raise exception 'Verifikasi email akun Anda terlebih dahulu.';
  end if;
  if v_sig not like 'data:image/png;base64,%' then
    raise exception 'Tanda tangan tidak valid.';
  end if;
  if char_length(v_sig) > 700000 then
    raise exception 'Ukuran tanda tangan terlalu besar.';
  end if;

  update public.employee_contracts
     set signature_data_url = v_sig,
         consent_at = now(),
         signed_at = now(),
         updated_at = now()
   where employee_uid = v_uid;

  if not found then
    raise exception 'Dokumen kontrak belum ditetapkan HRD.';
  end if;

  update public.employees
     set contract_signed = true,
         contract_signed_at = now(),
         updated_at = now()
   where uid = v_uid
     and is_active = true;

  if not found then
    raise exception 'Akun karyawan tidak ditemukan atau sudah nonaktif.';
  end if;

  return true;
end;
$$;

revoke all on function public.submit_my_contract_signature(text) from public;
grant execute on function public.submit_my_contract_signature(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Realtime + reload PostgREST
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'contract_templates'
  ) then
    alter publication supabase_realtime add table public.contract_templates;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
