/**
 * Helper Web Push yang dipakai Edge Function `send-push` dan skrip verifikasi.
 * Sengaja bebas dari akses database agar bisa diuji tanpa Supabase.
 */
import * as webpush from 'jsr:@negrel/webpush@0.5.0';

// Batas Web Push 4096 byte mencakup header enkripsi; sisakan margin aman.
const MAX_PAYLOAD_BYTES = 3800;
const encoder = new TextEncoder();

export interface PushMessageRow {
  id: number;
  title: string;
  body: string;
  url: string | null;
  tag: string | null;
  priority: 'low' | 'normal' | 'high';
}

export function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes;
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function safeEqual(left: string, right: string): boolean {
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}

export function buildPushPayload(row: PushMessageRow): { text: string; tooLarge: boolean } {
  const text = JSON.stringify({
    title: row.title,
    body: row.body,
    url: row.url ?? '/',
    tag: row.tag ?? `sbm-${row.id}`,
    priority: row.priority,
    renotify: row.priority === 'high',
  });
  return { text, tooLarge: encoder.encode(text).byteLength > MAX_PAYLOAD_BYTES };
}

export const OUTBOX_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function isOutboxExpired(createdAt: string, now = Date.now()): boolean {
  const created = Date.parse(createdAt);
  return Number.isFinite(created) && now - created > OUTBOX_MAX_AGE_MS;
}

export type PushFailureKind = 'gone' | 'transient' | 'terminal';

export function classifyPushFailure(status: number): PushFailureKind {
  if (status === 404 || status === 410) return 'gone';
  if (status === 429 || status >= 500) return 'transient';
  return 'terminal';
}

export function buildPushTopic(row: PushMessageRow): string | undefined {
  const topic = (row.tag ?? `sbm-${row.id}`)
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 32);
  return topic || undefined;
}

export async function createApplicationServer(
  publicKey: string,
  privateKey: string,
  subject: string
): Promise<webpush.ApplicationServer> {
  if (!publicKey || !privateKey) {
    throw new Error('VAPID_PUBLIC_KEY atau VAPID_PRIVATE_KEY belum diatur.');
  }

  const publicBytes = decodeBase64Url(publicKey);
  if (publicBytes.length !== 65 || publicBytes[0] !== 0x04) {
    throw new Error('VAPID_PUBLIC_KEY tidak valid (harus 65 byte uncompressed P-256).');
  }

  const x = encodeBase64Url(publicBytes.slice(1, 33));
  const y = encodeBase64Url(publicBytes.slice(33, 65));
  const publicJwk: JsonWebKey = { kty: 'EC', crv: 'P-256', x, y, ext: true };
  const privateJwk: JsonWebKey = { ...publicJwk, d: privateKey };

  const vapidKeys = await webpush.importVapidKeys(
    { publicKey: publicJwk, privateKey: privateJwk },
    { extractable: false }
  );

  return webpush.ApplicationServer.new({
    contactInformation: subject,
    vapidKeys,
  });
}
