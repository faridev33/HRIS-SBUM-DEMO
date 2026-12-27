import { getAdminClient } from '../_shared/auth.ts';
import {
  finalizeResmiJob,
  isPlainObject,
  parseResmiJob,
  verifyResmiSignature,
} from '../_shared/ematerai.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const rawBody = await req.text();
    const signatureHeader = req.headers.get('X-Resmi-Signature') ?? '';
    const valid = await verifyResmiSignature(rawBody, signatureHeader);
    if (!valid) {
      return new Response(JSON.stringify({ error: 'Invalid signature' }), { status: 401 });
    }

    const parsed = JSON.parse(rawBody);
    const payload = isPlainObject(parsed) ? parsed : {};
    const event = typeof payload.event === 'string' ? payload.event : '';

    if (event !== 'emeterai.stamped' && event !== 'emeterai.failed') {
      return new Response(JSON.stringify({ ok: true, ignored: true, event }), { status: 200 });
    }

    const job = parseResmiJob(payload.data);
    if (!job) {
      return new Response(JSON.stringify({ error: 'Invalid job payload' }), { status: 400 });
    }

    const adminClient = getAdminClient();
    const result = await finalizeResmiJob(adminClient, job);

    return new Response(JSON.stringify({ ok: true, event, found: Boolean(result) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
