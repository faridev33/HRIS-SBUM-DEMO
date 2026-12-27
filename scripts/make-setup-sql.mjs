#!/usr/bin/env node
/**
 * Membangun `sql-setup-project-baru.sql`: gabungan berurutan berkas skema
 * `supabase/*.sql` untuk dijalankan SEKALI di SQL Editor proyek Supabase baru.
 *
 * Yang tidak digabung (sengaja, karena bukan skema atau berbahaya bila ikut):
 *   04-demo-accounts.sql  -> 50-70 akun + data demo (dijalankan terpisah)
 *   09-push-cron.sql      -> cron send-push (butuh pg_cron, pg_net, Vault)
 *   20-bootstrap-admin.sql, 21-reset-keep-hrd-only.sql -> akun pertama & reset
 *   99-*.sql              -> hapus data
 *
 * Jalankan: npm run setup:sql
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'supabase');
const out = path.join(root, 'sql-setup-project-baru.sql');

/** Urutan wajib: 01 membuat tabel, 02 policy, 03+ fungsi lanjutan. */
const ORDER = [
  '01-schema.sql',
  '02-rls-seed.sql',
  '03-self-service.sql',
  '05-invoice-period-extras.sql',
  '06-migrate-allowances-to-components.sql',
  '07-push-subscriptions.sql',
  '08-push-outbox.sql',
  '10-schedule-events.sql',
  '11-push-hardening.sql',
  '12-payroll-payouts.sql',
  '13-payroll-payout-audit.sql',
  '14-hardening-pajak-rekening.sql',
  '15-employee-document-kinds.sql',
  '16-contract-templates-and-signatures.sql',
  '17-employee-inventory.sql',
  '18-contract-signed-scan.sql',
  '19-contract-scan-review.sql',
  '22-login-directory.sql',
  '23-security-audit-hardening.sql',
  '24-attendance-integrity.sql',
  '25-ematerai.sql',
];

const missing = ORDER.filter((file) => !fs.existsSync(path.join(dir, file)));
if (missing.length > 0) {
  console.error(`Berkas migrasi tidak ditemukan: ${missing.join(', ')}`);
  process.exit(1);
}

const header = `-- =============================================================================
-- SETUP SKEMA LENGKAP — Presensi, HRIS, Payroll & Invoice PT Sinar Bunga Mas
-- Gabungan berurutan dari supabase/01..19 + 22 (TANPA 04 akun demo & 09 cron push).
--
-- Cara pakai:
--   1. Supabase Dashboard -> SQL Editor -> New query
--   2. Tempel SELURUH isi berkas ini, tekan Run (sekali jalan)
--   3. Jalankan "NOTIFY pgrst, 'reload schema';" di query baru
--   4. Verifikasi: node scripts/check-schema.mjs --url <url> --key <key>
--
-- Berkas terpisah (sengaja TIDAK digabung):
--   supabase/04-demo-accounts.sql  -> 50-70 akun + data demo (371 KB, jalankan sendiri)
--   supabase/09-push-cron.sql      -> cron send-push (butuh pg_cron, pg_net, Vault)
--   supabase/22-login-directory.sql-> sudah ikut di bawah (kartu login = isi database)
--
-- Skema ini dibuat untuk database KOSONG. Berkas 01 memakai CREATE TABLE tanpa
-- IF NOT EXISTS, jadi jangan dijalankan dua kali di project yang sama.
--
-- Dibangkitkan oleh scripts/make-setup-sql.mjs (npm run setup:sql) — jangan
-- disunting manual.
-- =============================================================================
`;

let total = 0;
const parts = [header];
for (const file of ORDER) {
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  total += sql.length;
  parts.push(`\n\n-- #############################################################################
-- ### ${file}
-- #############################################################################\n\n`);
  parts.push(sql);
}

parts.push(`\n\n-- Selesai. Muat ulang cache skema agar PostgREST langsung mengenal tabel baru:
NOTIFY pgrst, 'reload schema';
`);

const bundle = parts.join('');
fs.writeFileSync(out, bundle);
console.log(
  `sql-setup-project-baru.sql ditulis: ${ORDER.length} berkas, ${(total / 1024).toFixed(0)} KB SQL, total ${(bundle.length / 1024).toFixed(0)} KB.`,
);