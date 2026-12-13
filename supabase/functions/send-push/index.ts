/**
 * Supabase Edge Function: `send-push` (Fase 2)
 *
 * Mengirim baris `notification_outbox` bertipe channel='push' ke seluruh
 * subscription Web Push milik karyawan. Dipanggil oleh cron (atau manual)
 * dengan header `x-push-secret`, bukan JWT user.
 *
 * Secret yang dibutuhkan:
 *   VAPID_PUBLIC_KEY   — base64url, nilai sama dengan VITE_VAPID_PUBLIC_KEY
 *   VAPID_PRIVATE_KEY  — base64url, JANGAN pernah dikirim ke browser
 *   VAPID_SUBJECT      — mailto:... atau https:...
 *   PUSH_CRON_SECRET   — random panjang, dipakai cron
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — otomatis tersedia
 *
 * Deploy:
 *   npx supabase functions deploy send-push
 *   npx supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... \
 *     VAPID_SUBJECT=mailto:hrd@sinarbungamas.co.id PUSH_CRON_SECRET=...
 */
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import * as webpush from 'jsr:@negrel/webpush@0.5.0';
import {
  buildPushPayload,
  buildPushTopic,
  classifyPushFailure,
  createApplicationServer,
  isOutboxExpired,
  safeEqual,
} from '../_shared/webpush.ts';

const MAX_BATCH = 20;
const MAX_ATTEMPTS = 3;

interface OutboxRow {
  id: number;
  user_uid: string;
  title: string;
  body: string;
  url: string | null;
  tag: string | null;
  priority: 'low' | 'normal' | 'high';
  attempts: number;
  created_at: string;
}

interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface InvocationCounts {
  claimed: number;
  sent: number;
  skipped: number;
  failed: number;
  retried: number;
  removedSubscriptions: number;
  errors: number;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let applicationServerPromise: Promise<webpush.ApplicationServer> | null = null;

function getApplicationServer(): Promise<webpush.ApplicationServer> {
  if (!applicationServerPromise) {
    applicationServerPromise = createApplicationServer(
      Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
      Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
      Deno.env.get('VAPID_SUBJECT') ?? 'mailto:hrd@sinarbungamas.co.id'
    );
  }
  return applicationServerPromise;
}

async function completeOutbox(
  supabase: SupabaseClient,
  id: number,
  status: 'sent' | 'failed' | 'skipped' | 'pending',
  error: string | null,
  retryAt: string | null
): Promise<boolean> {
  const { data, error: rpcError } = await supabase.rpc('complete_push_outbox', {
    p_id: id,
    p_status: status,
    p_error: error,
    p_retry_at: retryAt,
  });
  if (rpcError) {
    console.error(`complete_push_outbox(${id}) gagal:`, rpcError.message);
    return false;
  }
  return data === true;
}

async function processRow(
  supabase: SupabaseClient,
  row: OutboxRow,
  counts: InvocationCounts
): Promise<void> {
  if (isOutboxExpired(row.created_at)) {
    counts.skipped += 1;
    await completeOutbox(supabase, row.id, 'skipped', 'Notifikasi kedaluwarsa (>24 jam).', null);
    return;
  }

  const payload = buildPushPayload(row);
  if (payload.tooLarge) {
    counts.failed += 1;
    await completeOutbox(supabase, row.id, 'failed', 'Payload melebihi batas aman Web Push.', null);
    return;
  }

  const { data: subscriptionData, error: subscriptionError } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_uid', row.user_uid)
    .is('revoked_at', null)
    .order('last_seen_at', { ascending: false })
    .limit(10);

  if (subscriptionError) {
    counts.errors += 1;
    const retryAt = new Date(Date.now() + 60_000).toISOString();
    await completeOutbox(supabase, row.id, 'pending', subscriptionError.message, retryAt);
    return;
  }

  const subscriptions = (subscriptionData ?? []) as SubscriptionRow[];
  if (subscriptions.length === 0) {
    counts.skipped += 1;
    await completeOutbox(supabase, row.id, 'skipped', 'Tidak ada langganan push aktif.', null);
    return;
  }

  const applicationServer = await getApplicationServer();
  const goneSubscriptionIds: string[] = [];
  const urgency = row.priority === 'high' ? webpush.Urgency.High : webpush.Urgency.Normal;
  const ttl = row.priority === 'high' ? 3600 : 86400;
  const topic = buildPushTopic(row);

  let delivered = 0;
  let transientFailure = false;
  let terminalFailure = false;
  let lastError = '';

  for (const subscription of subscriptions) {
    try {
      const subscriber = applicationServer.subscribe({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      });
      await subscriber.pushTextMessage(payload.text, { urgency, ttl, topic });
      delivered += 1;
    } catch (error) {
      if (error instanceof webpush.PushMessageError) {
        const status = error.response.status;
        lastError = `${status} ${error.response.statusText}`.trim();
        const failureKind = classifyPushFailure(status);
        if (failureKind === 'gone') {
          goneSubscriptionIds.push(subscription.id);
        } else if (failureKind === 'transient') {
          transientFailure = true;
        } else {
          terminalFailure = true;
        }
      } else {
        transientFailure = true;
        lastError = error instanceof Error ? error.message : String(error);
      }
    }
  }

  if (goneSubscriptionIds.length > 0) {
    const { error: deleteError } = await supabase
      .from('push_subscriptions')
      .delete()
      .in('id', goneSubscriptionIds);
    if (deleteError) {
      console.error('Gagal menghapus subscription kedaluwarsa:', deleteError.message);
    } else {
      counts.removedSubscriptions += goneSubscriptionIds.length;
    }
  }

  if (delivered > 0) {
    counts.sent += 1;
    await completeOutbox(supabase, row.id, 'sent', null, null);
    return;
  }

  if (goneSubscriptionIds.length === subscriptions.length) {
    counts.skipped += 1;
    await completeOutbox(supabase, row.id, 'skipped', 'Semua langganan push kedaluwarsa.', null);
    return;
  }

  if (terminalFailure && !transientFailure) {
    counts.failed += 1;
    await completeOutbox(
      supabase,
      row.id,
      'failed',
      lastError || 'Push service menolak permintaan.',
      null
    );
    return;
  }

  if (row.attempts >= MAX_ATTEMPTS) {
    counts.failed += 1;
    await completeOutbox(
      supabase,
      row.id,
      'failed',
      `Gagal setelah ${row.attempts} percobaan: ${lastError}`,
      null
    );
    return;
  }

  const backoffSeconds = Math.min(900, 60 * 2 ** Math.max(0, row.attempts - 1));
  const retryAt = new Date(Date.now() + backoffSeconds * 1000).toISOString();
  counts.retried += 1;
  await completeOutbox(
    supabase,
    row.id,
    'pending',
    lastError || 'Push service sedang tidak tersedia.',
    retryAt
  );
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method tidak diizinkan.' }, 405);
  }

  const expectedSecret = Deno.env.get('PUSH_CRON_SECRET') ?? '';
  const providedSecret = req.headers.get('x-push-secret') ?? '';
  if (!safeEqual(providedSecret, expectedSecret)) {
    return jsonResponse({ error: 'Tidak diizinkan.' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Konfigurasi Supabase tidak lengkap.' }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const body = (await req.json().catch(() => ({}))) as { limit?: unknown };
  const requestedLimit = Number(body.limit);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(MAX_BATCH, Math.max(1, Math.floor(requestedLimit)))
    : MAX_BATCH;

  // Saklar global HRD. Jika tabel belum ada atau baris gagal dibaca, jangan
  // mengirim apa pun (fail closed) daripada mengirim saat sedang dijeda.
  const { data: pushSettings, error: pushSettingsError } = await supabase
    .from('push_settings')
    .select('enabled')
    .eq('id', 'global')
    .maybeSingle();

  if (pushSettingsError) {
    console.error('send-push settings error:', pushSettingsError.message);
    return jsonResponse({ error: 'Konfigurasi saklar notifikasi tidak tersedia.' }, 500);
  }
  if (!pushSettings?.enabled) {
    return jsonResponse({ paused: true, reason: 'Web Push dijeda oleh HRD.' }, 200);
  }

  // Validasi VAPID sebelum mengklaim outbox. Jika konfigurasi rusak, jangan
  // bakar attempts baris yang belum sempat dikirim.
  try {
    await getApplicationServer();
  } catch (error) {
    console.error('send-push VAPID error:', error);
    return jsonResponse({ error: 'Konfigurasi VAPID tidak valid.' }, 500);
  }

  const counts: InvocationCounts = {
    claimed: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    retried: 0,
    removedSubscriptions: 0,
    errors: 0,
  };

  try {
    const { data: claimedRows, error: claimError } = await supabase.rpc('claim_push_outbox', {
      p_limit: limit,
    });
    if (claimError) {
      throw new Error(`claim_push_outbox: ${claimError.message}`);
    }

    const rows = (claimedRows ?? []) as OutboxRow[];
    counts.claimed = rows.length;

    for (const row of rows) {
      try {
        await processRow(supabase, row, counts);
      } catch (error) {
        counts.errors += 1;
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Outbox ${row.id} gagal diproses:`, message);
        if (row.attempts >= MAX_ATTEMPTS) {
          await completeOutbox(supabase, row.id, 'failed', message, null);
        } else {
          const retryAt = new Date(Date.now() + 60_000).toISOString();
          await completeOutbox(supabase, row.id, 'pending', message, retryAt);
        }
      }
    }

    return jsonResponse(counts, counts.errors > 0 ? 500 : 200);
  } catch (error) {
    console.error('send-push error:', error);
    return jsonResponse(
      { error: 'Gagal memproses outbox push.', ...counts },
      500
    );
  }
});
