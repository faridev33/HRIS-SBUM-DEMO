#!/usr/bin/env node
/**
 * BERSIHKAN FOTO ABSENSI YATIM DI CLOUDFLARE R2 (proyek DEMO)
 * ==========================================================
 * Foto absensi hanya berguna selama dirujuk `attendance_records`. Setelah HRD
 * memvalidasi "Valid", aplikasi menghapus foto + thumbnail dari R2. Skrip ini
 * menyapu sisa objek di folder `attendance/` yang:
 *
 *   • sudah tidak dirujuk record mana pun (mis. penghapusan dulu gagal 403), atau
 *   • thumbnail `..._t.jpg` yang foto induknya sudah tidak ada (sisa record yang
 *     divalidasi sebelum purge thumbnail diperbaiki).
 *
 * Rekonsiliasi dijalankan oleh Worker R2 (`POST /attendance-purge`) karena hanya
 * Worker yang memegang binding bucket + SUPABASE_SERVICE_ROLE_KEY. Skrip ini
 * hanya login sebagai HRD dan memanggil endpoint tersebut.
 *
 * Prasyarat:
 *   • `npx wrangler deploy` di folder r2-gateway/ (endpoint /attendance-purge).
 *   • .env berisi VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_R2_GATEWAY_URL.
 *
 * Pemakaian (dari folder Demo/):
 *   node scripts/purge-r2-attendance.mjs                 # dry-run: hitung saja
 *   node scripts/purge-r2-attendance.mjs --apply         # hapus permanen
 *   node scripts/purge-r2-attendance.mjs --apply --email hrd.personalia@demo.sbe.local
 *
 * Kredensial default: akun admin demo (bootstrap admin). Kata sandi bisa
 * ditimpa lewat SBE_HRD_EMAIL / SBE_HRD_PASSWORD atau flag --email / --password.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readEnv() {
  const env = {};
  let found = false;
  for (const name of ['.env', '.env.local']) {
    let txt = '';
    try {
      txt = readFileSync(path.join(ROOT, name), 'utf8');
      found = true;
    } catch {
      continue;
    }
    for (const line of txt.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      env[key] = value;
    }
  }
  if (!found) {
    console.error('File .env / .env.local tidak ditemukan di folder proyek.');
    process.exit(1);
  }
  return env;
}

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const ENV = readEnv();
const SUPABASE_URL = (ENV.NEXT_PUBLIC_SUPABASE_URL ?? ENV.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const ANON_KEY = ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ENV.VITE_SUPABASE_ANON_KEY ?? '';
const GATEWAY_URL = (ENV.NEXT_PUBLIC_R2_GATEWAY_URL ?? ENV.VITE_R2_GATEWAY_URL ?? '').replace(/\/+$/, '');
const EMAIL = arg('email') ?? process.env.SBE_HRD_EMAIL ?? 'admin@demo.sbe.local';
const PASSWORD = arg('password') ?? process.env.SBE_HRD_PASSWORD ?? 'DemoSbe2026!';
const APPLY = process.argv.includes('--apply');

if (!SUPABASE_URL || !ANON_KEY) {
  console.error('.env/.env.local belum memuat NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY.');
  process.exit(1);
}
if (!GATEWAY_URL) {
  console.error('.env/.env.local belum memuat NEXT_PUBLIC_R2_GATEWAY_URL (Worker R2 demo).');
  process.exit(1);
}

async function signIn() {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new Error(
      `Login ${EMAIL} gagal (HTTP ${res.status}). ${body.error_description ?? body.msg ?? ''}`.trim()
    );
  }
  return body.access_token;
}

async function run() {
  console.log(`Proyek : ${SUPABASE_URL}`);
  console.log(`Gateway: ${GATEWAY_URL}`);
  console.log(`Akun   : ${EMAIL}`);
  console.log(`Mode   : ${APPLY ? 'HAPUS PERMANEN' : 'dry-run (tidak menghapus)'}\n`);

  const token = await signIn();
  const url = `${GATEWAY_URL}/attendance-purge${APPLY ? '?apply=1' : ''}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json().catch(() => ({}));

  if (res.status === 404) {
    throw new Error(
      'Endpoint /attendance-purge tidak ditemukan. Deploy Worker dulu: `cd r2-gateway && npx wrangler deploy`.'
    );
  }
  if (!res.ok) {
    throw new Error(
      `Pembersihan gagal (HTTP ${res.status}). ${body.error ?? ''} ${body.detail ?? ''}`.trim()
    );
  }

  console.log(`Objek attendance/ dipindai : ${body.scanned}`);
  console.log(`Key yang masih dirujuk DB  : ${body.referenced}`);
  console.log(`Objek yatim                : ${body.stale}`);
  console.log(`Dihapus                    : ${body.deleted}`);
  if (Array.isArray(body.sample) && body.sample.length > 0) {
    console.log('\nContoh objek yatim:');
    for (const key of body.sample) console.log(`  - ${key}`);
    if (body.stale > body.sample.length) {
      console.log(`  … dan ${body.stale - body.sample.length} objek lain.`);
    }
  }
  if (!APPLY && body.stale > 0) {
    console.log('\nJalankan ulang dengan --apply untuk menghapus objek di atas.');
  }
}

run().catch((err) => {
  console.error(`\nGAGAL: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
