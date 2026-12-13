/// <reference lib="deno.ns" />

/**
 * Verifikasi Fase 2 tanpa mengirim push sungguhan:
 * 1. Konversi VAPID base64url -> JWK -> ApplicationServer.
 * 2. Enkripsi payload dan header VAPID (mock fetch, tidak menyentuh FCM).
 * 3. Payload/topic/safeEqual.
 *
 * Jalankan: npm run push:check
 */
import * as webpush from 'jsr:@negrel/webpush@0.5.0';
import {
  buildPushPayload,
  buildPushTopic,
  classifyPushFailure,
  createApplicationServer,
  encodeBase64Url,
  isOutboxExpired,
  safeEqual,
} from '../supabase/functions/_shared/webpush.ts';

let failures = 0;

function check(name: string, condition: boolean, detail = ''): void {
  if (condition) {
    console.log(`OK   ${name}${detail ? ` = ${detail}` : ''}`);
    return;
  }
  failures += 1;
  console.error(`FAIL ${name}${detail ? ` = ${detail}` : ''}`);
}

const vapidKeys = await webpush.generateVapidKeys({ extractable: true });
const exportedVapid = await webpush.exportVapidKeys(vapidKeys);
const vapidPublicKey = await webpush.exportApplicationServerKey(vapidKeys);
const vapidPrivateKey = exportedVapid.privateKey.d;
if (!vapidPrivateKey) throw new Error('Kunci privat VAPID tidak terbentuk.');

const applicationServer = await createApplicationServer(
  vapidPublicKey,
  vapidPrivateKey,
  'mailto:test@sinarbungamas.co.id'
);
check('ApplicationServer terbentuk dari VAPID base64url', Boolean(applicationServer));

const userAgentKeys = await crypto.subtle.generateKey(
  { name: 'ECDH', namedCurve: 'P-256' },
  true,
  ['deriveKey']
);
const p256dh = encodeBase64Url(
  new Uint8Array(await crypto.subtle.exportKey('raw', userAgentKeys.publicKey))
);
const auth = encodeBase64Url(crypto.getRandomValues(new Uint8Array(16)));

const endpoint = 'https://push.example.test/subscription/abc123';
const subscriber = applicationServer.subscribe({ endpoint, keys: { p256dh, auth } });

const row = {
  id: 42,
  title: 'Jadwal kerja berubah',
  body: 'Sabtu, 13 Des 2026 · PAGI 07:00–15:00 · Kantor Pusat',
  url: '/?tab=jadwal&date=2026-12-13',
  tag: 'jadwal-2026-12-13',
  priority: 'high' as const,
};

const payload = buildPushPayload(row);
check('payload tidak melebihi 4 KB', !payload.tooLarge);
check('payload berisi judul jadwal', payload.text.includes('Jadwal kerja berubah'));

const originalFetch = globalThis.fetch;
let captured: { url: string; headers: Headers; body: Uint8Array } | null = null;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init);
  captured = {
    url: request.url,
    headers: request.headers,
    body: new Uint8Array(await request.arrayBuffer()),
  };
  return new Response(null, { status: 201 });
}) as typeof fetch;

try {
  await subscriber.pushTextMessage(payload.text, {
    urgency: webpush.Urgency.High,
    ttl: 3600,
    topic: buildPushTopic(row),
  });
} finally {
  globalThis.fetch = originalFetch;
}

const sent = captured as { url: string; headers: Headers; body: Uint8Array } | null;
check('push dikirim ke endpoint subscription', sent?.url === endpoint, sent?.url ?? 'null');
check(
  'header Authorization memakai VAPID',
  Boolean(sent?.headers.get('Authorization')?.startsWith('vapid t='))
);
check('Content-Encoding aes128gcm', sent?.headers.get('Content-Encoding') === 'aes128gcm', sent?.headers.get('Content-Encoding') ?? '');
check('TTL high = 3600', sent?.headers.get('TTL') === '3600', sent?.headers.get('TTL') ?? '');
check('Urgency high', sent?.headers.get('Urgency') === 'high', sent?.headers.get('Urgency') ?? '');
check('Topic jadwal valid', sent?.headers.get('Topic') === 'jadwal-2026-12-13', sent?.headers.get('Topic') ?? '');
check('body terenkripsi tidak kosong', Boolean(sent && sent.body.byteLength > 0), String(sent?.body.byteLength ?? 0));

const tooLarge = buildPushPayload({ ...row, body: 'x'.repeat(5000) });
check('payload > 4 KB terdeteksi', tooLarge.tooLarge);

const topic = buildPushTopic({ ...row, tag: 'Jadwal 13/12/2026 ' + 'x'.repeat(40) });
check('topic hanya karakter URL-safe dan <= 32', Boolean(topic && topic.length <= 32 && /^[A-Za-z0-9_-]+$/.test(topic)), topic ?? 'undefined');

check('safeEqual menerima nilai sama', safeEqual('secret-123', 'secret-123'));
check('safeEqual menolak nilai beda', !safeEqual('secret-123', 'secret-124'));
check('safeEqual menolak panjang beda', !safeEqual('short', 'longer'));
check('404 diklasifikasikan gone', classifyPushFailure(404) === 'gone');
check('410 diklasifikasikan gone', classifyPushFailure(410) === 'gone');
check('429 diklasifikasikan transient', classifyPushFailure(429) === 'transient');
check('500 diklasifikasikan transient', classifyPushFailure(500) === 'transient');
check('400 diklasifikasikan terminal', classifyPushFailure(400) === 'terminal');

const expiryNow = Date.now();
check('outbox 25 jam kedaluwarsa', isOutboxExpired(new Date(expiryNow - 25 * 60 * 60 * 1000).toISOString(), expiryNow));
check('outbox baru belum kedaluwarsa', !isOutboxExpired(new Date(expiryNow - 60_000).toISOString(), expiryNow));
check('tanggal invalid tidak dianggap kedaluwarsa', !isOutboxExpired('bukan-tanggal', expiryNow));

if (failures > 0) {
  console.error(`\n${failures} pemeriksaan gagal.`);
  Deno.exit(1);
}

console.log('\nSemua pemeriksaan send-push lolos.');
