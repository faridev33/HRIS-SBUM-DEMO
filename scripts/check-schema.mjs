#!/usr/bin/env node
/**
 * Cek kelengkapan skema Supabase untuk aplikasi Presensi & HRIS SBUM.
 *
 * Memakai `.env` di folder proyek (VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
 * atau publishable key). Untuk setiap tabel, skrip mengirim
 * `GET /rest/v1/<tabel>?select=uid&limit=1`:
 *   - 200/206/401  -> tabel ADA (401 = RLS menolak, tapi tabelnya dikenal)
 *   - 404 PGRST205 -> tabel BELUM dibuat (migrasi belum dijalankan)
 *   - 0/timeout    -> server tidak menjawab (masalah project, bukan skema)
 *
 * Jalankan: node scripts/check-schema.mjs [--url <url>] [--key <key>]
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

/** 34 tabel yang dibuat oleh supabase/01..19 — urut sesuai domain. */
const TABLES = [
  // Master & organisasi
  'divisions', 'shift_templates', 'division_shift_rules', 'attendance_locations',
  // Kepegawaian
  'employees', 'employee_profiles', 'admin_grants', 'user_payroll_configs',
  // Presensi & jadwal
  'schedules', 'attendance_records',
  // Pengajuan
  'leave_requests', 'overtime_requests', 'shift_swap_requests',
  'exit_clearance_requests', 'exit_clearance_items',
  // Payroll
  'payroll_settings', 'payslip_components', 'salary_acuan_templates',
  'employee_period_incomes', 'payslips', 'payslip_line_items',
  'payroll_payouts', 'payroll_payout_audit', 'invoice_settings',
  // Kontrak
  'contract_templates', 'employee_contracts',
  // Dokumen & inventaris
  'employee_documents', 'inventory_items', 'employee_inventory',
  // Tugas
  'todo_tasks',
  // Notifikasi / web push
  'push_subscriptions', 'notification_outbox', 'push_settings', 'push_clicks',
];

/** Berkas migrasi + tabel yang diharapkan muncul setelah dijalankan. */
const MIGRATIONS = [
  ['01-schema.sql', 'semua 28 tabel inti'],
  ['02-rls-seed.sql', 'RLS + seed divisi/shift/lokasi/pengaturan'],
  ['03-self-service.sql', 'policy self-service karyawan'],
  ['04-demo-accounts.sql', 'OPSIONAL: 50-70 akun + data demo'],
  ['05-invoice-period-extras.sql', 'kolom invoice per periode'],
  ['06-migrate-allowances-to-components.sql', 'komponen gaji dari kolom lama'],
  ['07-push-subscriptions.sql', 'push_subscriptions'],
  ['08-push-outbox.sql', 'notification_outbox'],
  ['10-schedule-events.sql', 'trigger pengingat jadwal'],
  ['11-push-hardening.sql', 'push_settings, push_clicks'],
  ['12-payroll-payouts.sql', 'payroll_payouts'],
  ['13-payroll-payout-audit.sql', 'payroll_payout_audit'],
  ['14-hardening-pajak-rekening.sql', 'trigger kolom sensitif'],
  ['15-employee-document-kinds.sql', 'jenis dokumen ijazah/sertifikat/lainnya'],
  ['16-contract-templates-and-signatures.sql', 'contract_templates + tanda tangan'],
  ['17-employee-inventory.sql', 'inventory_items, employee_inventory'],
  ['18-contract-signed-scan.sql', 'kolom pindaian kontrak'],
  ['19-contract-scan-review.sql', 'review pindaian kontrak'],
  ['22-login-directory.sql', 'fungsi public.login_directory() untuk kartu login'],
  ['09-push-cron.sql', 'OPSIONAL: cron send-push (butuh pg_cron + pg_net + Vault)'],
];

function readEnv() {
  const out = {};
  for (const name of ['.env', '.env.local']) {
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (!match) continue;
      out[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const env = readEnv();
const url = (argValue('--url') ?? env.NEXT_PUBLIC_SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const key = argValue('--key') ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? '';

if (!url || !key) {
  console.error('URL/kunci tidak ditemukan. Isi .env atau pakai --url dan --key.');
  process.exit(1);
}

const host = (() => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
})();

console.log(`Project : ${host}`);
console.log(`Kunci   : ${key.slice(0, 12)}… (${key.startsWith('sb_publishable') ? 'publishable' : 'anon'})`);
console.log('');

const missing = [];
const present = [];
const failed = [];

for (const table of TABLES) {
  const started = Date.now();
  try {
    const res = await fetch(`${url}/rest/v1/${table}?select=uid&limit=1`, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(15000),
    });
    const ms = Date.now() - started;
    const body = await res.text();
    if (res.status === 404 && /PGRST205|does not exist|schema cache/i.test(body)) {
      missing.push(table);
      console.log(`  ✗ ${table.padEnd(26)} BELUM ADA (404 PGRST205, ${ms} ms)`);
    } else if (res.status === 400 && /column .* does not exist|Could not find the .* column/i.test(body)) {
      // Tabelnya ada, hanya tidak punya kolom `uid` (mis. divisions.id).
      present.push(table);
      console.log(`  ✓ ${table.padEnd(26)} ada (400 kolom uid tidak ada, ${ms} ms)`);
    } else if (res.status === 200 || res.status === 206 || res.status === 401 || res.status === 403) {
      present.push(table);
      console.log(`  ✓ ${table.padEnd(26)} ada (${res.status}, ${ms} ms)`);
    } else {
      failed.push(`${table} (${res.status})`);
      console.log(`  ? ${table.padEnd(26)} status ${res.status} (${body.slice(0, 80)})`);
    }
  } catch (error) {
    failed.push(`${table} (${error.name})`);
    console.log(`  ! ${table.padEnd(26)} server tidak menjawab: ${error.name}`);
  }
}

console.log('');
console.log(`Ringkasan: ada ${present.length}/${TABLES.length} · belum ada ${missing.length} · gagal diperiksa ${failed.length}`);
if (missing.length > 0) {
  console.log('');
  console.log('Tabel yang belum ada — jalankan berkas migrasi berikut, berurutan:');
  for (const [file, note] of MIGRATIONS) {
    console.log(`  supabase/${file.padEnd(42)} ${note}`);
  }
}
if (failed.length > 0) {
  console.log('');
  console.log('Probe gagal (cek status project di dashboard, bukan masalah migrasi):');
  for (const item of failed.slice(0, 5)) console.log(`  - ${item}`);
}
process.exit(missing.length > 0 || failed.length > 0 ? 1 : 0);
