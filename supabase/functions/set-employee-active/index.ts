import { assertAdminCaller, getAdminClient, HttpError } from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflight(req);
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method tidak diizinkan.' }, 405, req);
  }

  try {
    const adminClient = getAdminClient();
    const callerUid = await assertAdminCaller(req, adminClient);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const uid = typeof body.uid === 'string' ? body.uid.trim() : '';
    const active = body.active === true;

    if (!UUID_PATTERN.test(uid)) {
      return jsonResponse({ error: 'uid karyawan tidak valid.' }, 400, req);
    }
    if (uid === callerUid) {
      return jsonResponse({ error: 'Akun Anda sendiri tidak bisa dinonaktifkan.' }, 400, req);
    }

    const { error: authErr } = await adminClient.auth.admin.updateUserById(uid, {
      ban_duration: active ? 'none' : '876000h',
    });
    if (authErr) {
      return jsonResponse({ error: authErr.message }, 400, req);
    }

    const { error: dbErr } = await adminClient
      .from('employees')
      .update({ is_active: active })
      .eq('uid', uid);
    if (dbErr) {
      return jsonResponse({ error: dbErr.message }, 500, req);
    }

    return jsonResponse({ uid, active }, 200, req);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    console.error('set-employee-active error:', err);
    return jsonResponse({ error: 'Terjadi kesalahan internal server.' }, 500, req);
  }
});
