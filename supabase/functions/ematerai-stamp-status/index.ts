import { getAdminClient, HttpError } from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  RESMI_BASE_URL,
  assertVerifiedUser,
  finalizeResmiJob,
  getResmiApiKey,
  getResmiKeyMode,
  isPlainObject,
  parseResmiJob,
} from '../_shared/ematerai.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleCorsPreflight(req);
  if (req.method !== 'POST') return jsonResponse({ error: 'Method tidak diizinkan.' }, 405, req);

  try {
    const adminClient = getAdminClient();
    const caller = await assertVerifiedUser(req, adminClient);
    const bodyRaw = await req.json().catch(() => ({}));
    const body = isPlainObject(bodyRaw) ? bodyRaw : {};
    const action = typeof body.action === 'string' ? body.action.trim() : 'status';

    const apiKey = getResmiApiKey();

    if (action === 'document-types') {
      const res = await fetch(`${RESMI_BASE_URL}/emeterai/document-types`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const jsonRaw = await res.json().catch(() => ({}));
      if (!res.ok) {
        return jsonResponse({ error: 'Gagal memuat daftar jenis dokumen Peruri.' }, 502, req);
      }
      const data = isPlainObject(jsonRaw) && Array.isArray(jsonRaw.data) ? jsonRaw.data : [];
      return jsonResponse({ ok: true, documentTypes: data }, 200, req);
    }

    if (action === 'info') {
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Hanya Admin HRD yang boleh melihat info provider.' }, 403, req);
      }
      const res = await fetch(`${RESMI_BASE_URL}/emeterai/info`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const jsonRaw = await res.json().catch(() => ({}));
      if (!res.ok) {
        return jsonResponse({ error: 'Gagal membaca info akun Resmi.ID.' }, 502, req);
      }
      const data = isPlainObject(jsonRaw) && isPlainObject(jsonRaw.data) ? jsonRaw.data : jsonRaw;
      return jsonResponse({ ok: true, info: data, keyMode: getResmiKeyMode(apiKey) }, 200, req);
    }

    // Default: polling status 1 job pembubuhan
    const stampId = typeof body.stampId === 'string' ? body.stampId.trim() : '';
    if (!stampId) {
      return jsonResponse({ error: 'stampId wajib diisi.' }, 400, req);
    }

    const { data: stamp, error: fetchErr } = await adminClient
      .from('ematerai_stamps')
      .select('*')
      .eq('id', stampId)
      .maybeSingle();

    if (fetchErr || !stamp) {
      return jsonResponse({ error: 'Data pembubuhan tidak ditemukan.' }, 404, req);
    }
    if (!caller.isAdmin && stamp.owner_uid !== caller.uid) {
      return jsonResponse({ error: 'Anda tidak berhak melihat dokumen ini.' }, 403, req);
    }

    if (stamp.status === 'stamped' || stamp.status === 'failed' || !stamp.resmi_job_id) {
      return jsonResponse({ ok: true, stamp }, 200, req);
    }

    const res = await fetch(
      `${RESMI_BASE_URL}/emeterai/${encodeURIComponent(stamp.resmi_job_id)}`,
      { headers: { Authorization: `Bearer ${apiKey}` } }
    );
    if (!res.ok) {
      return jsonResponse({ ok: true, stamp }, 200, req);
    }

    const jsonRaw = await res.json().catch(() => ({}));
    const job = isPlainObject(jsonRaw) ? parseResmiJob(jsonRaw.data) : null;
    if (!job) {
      return jsonResponse({ ok: true, stamp }, 200, req);
    }

    const updated = await finalizeResmiJob(adminClient, job);
    return jsonResponse({ ok: true, stamp: updated ?? stamp }, 200, req);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Gagal memeriksa status pembubuhan.' },
      500,
      req
    );
  }
});
