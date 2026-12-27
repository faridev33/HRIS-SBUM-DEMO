import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { HttpError } from './auth.ts';

const BOOTSTRAP_ADMIN_EMAIL = 'admin@demo.sbe.local';
export const RESMI_BASE_URL = 'https://docs.resmi.id/api/ext/v1';

export interface VerifiedCaller {
  uid: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  accessToken: string;
}

export async function assertVerifiedUser(
  req: Request,
  adminClient: SupabaseClient
): Promise<VerifiedCaller> {
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new HttpError(401, 'Anda harus login terlebih dahulu.');
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const {
    data: { user },
    error: userError,
  } = await adminClient.auth.getUser(token);

  if (userError || !user) {
    throw new HttpError(401, 'Sesi login tidak valid atau sudah kedaluwarsa.');
  }
  if (!user.email_confirmed_at) {
    throw new HttpError(403, 'Verifikasi email akun Anda terlebih dahulu.');
  }

  const email = (user.email ?? '').toLowerCase();
  const isBootstrap = email === BOOTSTRAP_ADMIN_EMAIL;

  const [{ data: emp, error: empError }, { data: grant }] = await Promise.all([
    adminClient
      .from('employees')
      .select('uid, name, role, is_active, divisions(name)')
      .eq('uid', user.id)
      .maybeSingle(),
    adminClient.from('admin_grants').select('uid').eq('uid', user.id).maybeSingle(),
  ]);

  if (empError) {
    throw new HttpError(500, `Gagal memeriksa akun karyawan: ${empError.message}`);
  }

  if (!isBootstrap && (!emp || emp.is_active !== true)) {
    throw new HttpError(403, 'Akun karyawan tidak ditemukan atau sedang nonaktif.');
  }

  const divisionName =
    emp &&
    typeof emp.divisions === 'object' &&
    emp.divisions !== null &&
    'name' in emp.divisions &&
    typeof emp.divisions.name === 'string'
      ? emp.divisions.name
      : '';
  const isAdmin =
    isBootstrap ||
    (emp?.is_active === true && emp?.role === 'hrd' && divisionName === 'HRD') ||
    Boolean(grant && (!emp || (emp.is_active === true && emp.role === 'hrd')));

  return {
    uid: user.id,
    email,
    displayName:
      typeof emp?.name === 'string' && emp.name.trim()
        ? emp.name.trim()
        : email,
    isAdmin,
    accessToken: token,
  };
}

function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let hex = '';
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

export async function sha512Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(input));
  return bytesToHex(digest);
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(sig);
}

// ---------------------------------------------------------------------------
// MIDTRANS CORE API (QRIS)
// ---------------------------------------------------------------------------
export interface MidtransConfig {
  serverKey: string;
  signatureSecret: string;
  baseUrl: string;
  snapBaseUrl: string;
  isProduction: boolean;
}

export function getMidtransConfig(): MidtransConfig {
  const serverKey = (Deno.env.get('MIDTRANS_SERVER_KEY') ?? '').trim();
  if (!serverKey) {
    throw new HttpError(500, 'MIDTRANS_SERVER_KEY belum diatur di Supabase secrets.');
  }
  const signatureSecret =
    (Deno.env.get('MIDTRANS_SIGNATURE_SECRET_KEY') ?? '').trim() || serverKey;
  const isProduction = Deno.env.get('MIDTRANS_IS_PRODUCTION') === 'true';
  return {
    serverKey,
    signatureSecret,
    isProduction,
    baseUrl: isProduction ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com',
    snapBaseUrl: isProduction ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com',
  };
}

function midtransAuthHeader(serverKey: string): string {
  return `Basic ${btoa(`${serverKey}:`)}`;
}

export interface MidtransQrisChargeResult {
  txId: string | null;
  txStatus: string;
  qrisUrl: string | null;
  qrisString: string | null;
  expiresAt: string | null;
  raw: Record<string, unknown>;
}

export async function chargeMidtransQris(input: {
  orderCode: string;
  grossAmountRp: number;
  qty: number;
  unitPriceRp: number;
  serviceFeeRp: number;
  customerName: string;
  customerEmail: string;
}): Promise<MidtransQrisChargeResult> {
  const cfg = getMidtransConfig();
  const items: Array<{ id: string; price: number; quantity: number; name: string }> = [
    {
      id: 'EMETERAI-10000',
      price: input.unitPriceRp,
      quantity: input.qty,
      name: 'e-Meterai Elektronik',
    },
  ];
  if (input.serviceFeeRp > 0) {
    items.push({
      id: 'EMETERAI-FEE',
      price: input.serviceFeeRp,
      quantity: 1,
      name: 'Biaya Layanan',
    });
  }

  const res = await fetch(`${cfg.baseUrl}/v2/charge`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: midtransAuthHeader(cfg.serverKey),
    },
    body: JSON.stringify({
      payment_type: 'qris',
      transaction_details: {
        order_id: input.orderCode,
        gross_amount: input.grossAmountRp,
      },
      item_details: items,
      customer_details: {
        first_name: input.customerName.slice(0, 50),
        email: input.customerEmail.slice(0, 80),
      },
      qris: { acquirer: 'gopay' },
      custom_expiry: {
        expiry_duration: 30,
        unit: 'minute',
      },
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const statusCode = String(data.status_code ?? res.status);
  if (!res.ok || (statusCode !== '200' && statusCode !== '201')) {
    // Beberapa akun Midtrans Sandbox/Production belum mengaktifkan Core API /v2/charge
    // (balasan 403 Access denied), padahal Snap API aktif. Gunakan Snap khusus QRIS.
    if (res.status === 403) {
      const snapRes = await fetch(`${cfg.snapBaseUrl}/snap/v1/transactions`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: midtransAuthHeader(cfg.serverKey),
        },
        body: JSON.stringify({
          transaction_details: {
            order_id: input.orderCode,
            gross_amount: input.grossAmountRp,
          },
          item_details: items,
          customer_details: {
            first_name: input.customerName.slice(0, 50),
            email: input.customerEmail.slice(0, 80),
          },
          enabled_payments: ['other_qris'],
          page_expiry: {
            duration: 30,
            unit: 'minutes',
          },
        }),
      });
      const snapData = (await snapRes.json().catch(() => ({}))) as Record<string, unknown>;
      const redirectUrl = typeof snapData.redirect_url === 'string' ? snapData.redirect_url : null;
      const snapToken = typeof snapData.token === 'string' ? snapData.token : null;
      if (snapRes.ok && redirectUrl) {
        return {
          txId: snapToken,
          txStatus: 'pending',
          qrisUrl: redirectUrl,
          qrisString: null,
          expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
          raw: snapData,
        };
      }
      const snapErr =
        Array.isArray(snapData.error_messages) && typeof snapData.error_messages[0] === 'string'
          ? snapData.error_messages[0]
          : typeof snapData.status_message === 'string'
            ? snapData.status_message
            : `Midtrans Snap QRIS gagal (HTTP ${snapRes.status}).`;
      throw new HttpError(502, snapErr);
    }

    const msg =
      typeof data.status_message === 'string' && data.status_message.trim()
        ? data.status_message
        : `Midtrans QRIS gagal (HTTP ${res.status}).`;
    throw new HttpError(502, msg);
  }

  const actions = Array.isArray(data.actions)
    ? (data.actions as Array<{ name?: string; url?: string }>)
    : [];
  const qrAction = actions.find((a) => a.name === 'generate-qr-code');
  const expiryTimeRaw = typeof data.expiry_time === 'string' ? data.expiry_time : null;
  // Format Midtrans: "2026-12-24 14:30:00" (WIB / Asia/Jakarta)
  let expiresAt: string | null = null;
  if (expiryTimeRaw) {
    const isoCandidate = expiryTimeRaw.includes('T')
      ? expiryTimeRaw
      : `${expiryTimeRaw.replace(' ', 'T')}+07:00`;
    const parsed = new Date(isoCandidate);
    if (!Number.isNaN(parsed.getTime())) expiresAt = parsed.toISOString();
  }

  return {
    txId: typeof data.transaction_id === 'string' ? data.transaction_id : null,
    txStatus: typeof data.transaction_status === 'string' ? data.transaction_status : 'pending',
    qrisUrl: typeof qrAction?.url === 'string' ? qrAction.url : null,
    qrisString: typeof data.qr_string === 'string' ? data.qr_string : null,
    expiresAt,
    raw: data,
  };
}

export async function getMidtransStatus(orderCode: string): Promise<Record<string, unknown> | null> {
  const cfg = getMidtransConfig();
  const res = await fetch(`${cfg.baseUrl}/v2/${encodeURIComponent(orderCode)}/status`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: midtransAuthHeader(cfg.serverKey),
    },
  });
  if (res.status === 404 || res.status === 403 || !res.ok) return null;
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!data || typeof data.transaction_status !== 'string') return null;
  return data;
}

export async function verifyMidtransSignature(input: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureKey: string;
}): Promise<boolean> {
  const cfg = getMidtransConfig();
  const expected = await sha512Hex(
    `${input.orderId}${input.statusCode}${input.grossAmount}${cfg.signatureSecret}`
  );
  return constantTimeEqual(expected, (input.signatureKey ?? '').toLowerCase());
}

export type MappedOrderStatus = 'pending' | 'paid' | 'failed' | 'expired' | 'refunded' | 'challenge';

export function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string
): MappedOrderStatus {
  if (transactionStatus === 'capture') {
    return fraudStatus === 'accept' ? 'paid' : 'challenge';
  }
  if (transactionStatus === 'settlement') return 'paid';
  if (transactionStatus === 'refund' || transactionStatus === 'partial_refund') return 'refunded';
  if (transactionStatus === 'expire') return 'expired';
  if (transactionStatus === 'cancel' || transactionStatus === 'deny' || transactionStatus === 'failure') {
    return 'failed';
  }
  return 'pending';
}

// ---------------------------------------------------------------------------
// RESMI.ID API & R2 BRIDGE
// ---------------------------------------------------------------------------
export function getResmiApiKey(): string {
  const key = (Deno.env.get('RESMI_API_KEY') ?? '').trim();
  if (!key) {
    throw new HttpError(500, 'RESMI_API_KEY belum diatur di Supabase secrets.');
  }
  return key;
}

export function getResmiKeyMode(apiKey: string): 'test' | 'live' {
  return apiKey.startsWith('dk_live_') ? 'live' : 'test';
}

export async function verifyResmiSignature(
  rawBody: string,
  signatureHeader: string
): Promise<boolean> {
  const secret = (Deno.env.get('RESMI_WEBHOOK_SECRET') ?? '').trim();
  if (!secret || !signatureHeader) return false;
  const parts = Object.fromEntries(
    signatureHeader
      .split(',')
      .map((pair) => pair.trim().split('='))
      .filter(([k, v]) => k && v)
  );
  const t = parts.t ?? '';
  const v1 = (parts.v1 ?? '').toLowerCase();
  if (!/^\d+$/.test(t) || !v1) return false;
  const driftSec = Math.abs(Date.now() / 1000 - Number(t));
  if (driftSec > 300) return false;
  const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`);
  return constantTimeEqual(expected, v1);
}

function getR2Config(): { gatewayUrl: string; internalSecret: string } {
  const gatewayUrl = (Deno.env.get('R2_GATEWAY_URL') ?? '').trim().replace(/\/+$/, '');
  const internalSecret = (Deno.env.get('INTERNAL_R2_SECRET') ?? '').trim();
  if (!gatewayUrl) {
    throw new HttpError(500, 'R2_GATEWAY_URL belum diatur di Supabase secrets.');
  }
  return { gatewayUrl, internalSecret };
}

export async function fetchEmateraiPdfFromR2(
  key: string,
  userAccessToken?: string
): Promise<Uint8Array> {
  const { gatewayUrl, internalSecret } = getR2Config();
  const headers: Record<string, string> = {};
  if (internalSecret) {
    headers['X-Internal-Secret'] = internalSecret;
  } else if (userAccessToken) {
    headers.Authorization = `Bearer ${userAccessToken}`;
  } else {
    throw new HttpError(500, 'INTERNAL_R2_SECRET belum diatur di Supabase secrets.');
  }
  const res = await fetch(`${gatewayUrl}/file?key=${encodeURIComponent(key)}`, { headers });
  if (!res.ok) {
    throw new HttpError(res.status === 404 ? 404 : 502, 'Gagal mengambil PDF asli dari R2.');
  }
  return new Uint8Array(await res.arrayBuffer());
}

export async function uploadEmateraiPdfToR2(
  key: string,
  pdfBytes: Uint8Array
): Promise<string> {
  const { gatewayUrl, internalSecret } = getR2Config();
  if (!internalSecret) {
    throw new HttpError(500, 'INTERNAL_R2_SECRET belum diatur di Supabase secrets.');
  }
  const form = new FormData();
  const safeBytes = new Uint8Array(pdfBytes.byteLength);
  safeBytes.set(pdfBytes);
  form.append('file', new Blob([safeBytes], { type: 'application/pdf' }), 'stamped.pdf');
  form.append('key', key);

  const res = await fetch(`${gatewayUrl}/upload`, {
    method: 'POST',
    headers: { 'X-Internal-Secret': internalSecret },
    body: form,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new HttpError(502, errText || 'Gagal menyimpan PDF bermeterai ke R2.');
  }
  return key;
}

export interface ResmiJobPayload {
  id: string;
  status: 'queued' | 'processing' | 'stamped' | 'failed';
  mode?: 'test' | 'live';
  serial_number?: string | null;
  price_idr?: number | null;
  refunded?: boolean;
  external_ref?: string | null;
  error?: { code?: string; message?: string } | null;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseResmiJob(value: unknown): ResmiJobPayload | null {
  if (!isPlainObject(value) || typeof value.id !== 'string' || !value.id.trim()) return null;
  const status = value.status;
  if (
    status !== 'queued' &&
    status !== 'processing' &&
    status !== 'stamped' &&
    status !== 'failed'
  ) {
    return null;
  }
  const errObj = isPlainObject(value.error) ? value.error : null;
  return {
    id: value.id,
    status,
    mode: value.mode === 'live' ? 'live' : 'test',
    serial_number: typeof value.serial_number === 'string' ? value.serial_number : null,
    price_idr: typeof value.price_idr === 'number' ? value.price_idr : null,
    refunded: value.refunded === true,
    external_ref: typeof value.external_ref === 'string' ? value.external_ref : null,
    error: errObj
      ? {
          code: typeof errObj.code === 'string' ? errObj.code : undefined,
          message: typeof errObj.message === 'string' ? errObj.message : undefined,
        }
      : null,
  };
}

/**
 * Sinkronisasi idempoten antara objek job Resmi.ID dan baris `ematerai_stamps`.
 * Dipakai bersama oleh webhook `ematerai-resmi-webhook` dan polling `ematerai-stamp-status`.
 */
export async function finalizeResmiJob(
  adminClient: SupabaseClient,
  job: ResmiJobPayload
): Promise<Record<string, unknown> | null> {
  if (!job?.id) return null;

  const { data: byJob } = await adminClient
    .from('ematerai_stamps')
    .select('*')
    .eq('resmi_job_id', job.id)
    .maybeSingle();
  let stamp = byJob;
  if (!stamp && job.external_ref) {
    const { data: byId } = await adminClient
      .from('ematerai_stamps')
      .select('*')
      .eq('id', job.external_ref)
      .maybeSingle();
    stamp = byId;
  }
  if (!stamp) return null;

  if (stamp.status === 'stamped' && stamp.stamped_r2_key) {
    return stamp;
  }

  if (job.status === 'stamped') {
    const apiKey = getResmiApiKey();
    const pdfRes = await fetch(`${RESMI_BASE_URL}/emeterai/${encodeURIComponent(job.id)}/file`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!pdfRes.ok) {
      throw new HttpError(502, `Gagal mengunduh PDF bermeterai dari Resmi.ID (HTTP ${pdfRes.status}).`);
    }
    const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
    const stampedKey = `ematerai/${stamp.owner_uid}/stamped_${stamp.id}.pdf`;
    await uploadEmateraiPdfToR2(stampedKey, pdfBytes);

    const { data: updated } = await adminClient
      .from('ematerai_stamps')
      .update({
        resmi_job_id: job.id,
        mode: job.mode === 'live' ? 'live' : stamp.mode,
        status: 'stamped',
        stamped_r2_key: stampedKey,
        serial_number: job.serial_number ?? stamp.serial_number,
        provider_price_idr:
          typeof job.price_idr === 'number' ? job.price_idr : stamp.provider_price_idr,
        error_code: null,
        error_message: null,
        completed_at: new Date().toISOString(),
      })
      .eq('id', stamp.id)
      .select('*')
      .single();
    return updated ?? stamp;
  }

  if (job.status === 'failed') {
    const hasSerial = Boolean(job.serial_number || stamp.serial_number);
    const shouldRefundWallet = Boolean(job.refunded) || !hasSerial;
    if (shouldRefundWallet) {
      const { data: refunded } = await adminClient.rpc('ematerai_refund_stamp', {
        p_stamp_id: stamp.id,
        p_error_code: job.error?.code ?? 'provider_failed',
        p_error_message: job.error?.message ?? 'Pembubuhan gagal di provider e-Meterai.',
        p_provider_refunded: Boolean(job.refunded),
      });
      return (refunded as Record<string, unknown>) ?? stamp;
    }

    // Serial sudah terbit: jangan refund wallet; catat agar ditindaklanjuti/dibubuhkan ulang.
    const { data: updated } = await adminClient
      .from('ematerai_stamps')
      .update({
        resmi_job_id: job.id,
        status: 'failed',
        serial_number: job.serial_number ?? stamp.serial_number,
        provider_refunded: false,
        error_code: job.error?.code ?? 'failed_after_serial',
        error_message:
          job.error?.message ??
          'Pembubuhan gagal setelah nomor seri terbit. Jangan kirim ulang dokumen baru; hubungi HRD.',
      })
      .eq('id', stamp.id)
      .select('*')
      .single();
    return updated ?? stamp;
  }

  // Status masih queued / processing
  const { data: updated } = await adminClient
    .from('ematerai_stamps')
    .update({
      resmi_job_id: job.id,
      status: job.status === 'processing' ? 'processing' : 'queued',
    })
    .eq('id', stamp.id)
    .select('*')
    .single();
  return updated ?? stamp;
}
