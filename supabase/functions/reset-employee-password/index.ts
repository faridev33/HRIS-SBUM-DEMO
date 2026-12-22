import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { assertAdminCaller, getAdminClient, HttpError } from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveResetBaseOrigin(redirectTo?: string): string {
  const defaultOrigin = (
    Deno.env.get('APP_ORIGIN') ?? 'https://fix-pt-sinar-bunga-mas.vercel.app'
  ).replace(/\/+$/, '');
  const extraAllowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowed = new Set<string>([defaultOrigin, ...extraAllowed]);

  if (redirectTo) {
    try {
      const parsed = new URL(redirectTo);
      const isLocal =
        parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (
        (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocal)) &&
        (allowed.has(parsed.origin) || isLocal)
      ) {
        return parsed.origin;
      }
    } catch {
      // fall through ke origin bawaan yang terpercaya
    }
  }
  return defaultOrigin;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflight(req);
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method tidak diizinkan.' }, 405, req);
  }

  try {
    const adminClient = getAdminClient();
    await assertAdminCaller(req, adminClient);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const uid = typeof body.uid === 'string' ? body.uid.trim() : '';
    const redirectToRaw = typeof body.redirectTo === 'string' ? body.redirectTo.trim() : '';

    if (!UUID_PATTERN.test(uid)) {
      return jsonResponse({ error: 'uid karyawan tidak valid.' }, 400, req);
    }

    const { data: userData, error: userErr } = await adminClient.auth.admin.getUserById(uid);
    if (userErr || !userData?.user?.email) {
      return jsonResponse({ error: 'Akun autentikasi atau email karyawan tidak ditemukan.' }, 404, req);
    }

    const { data: targetEmp } = await adminClient
      .from('employees')
      .select('role')
      .eq('uid', uid)
      .maybeSingle();

    const email = userData.user.email.trim().toLowerCase();
    const baseOrigin = resolveResetBaseOrigin(redirectToRaw);
    const resetPageUrl = `${baseOrigin}/reset-password`;

    // 1. Coba kirim email reset resmi melalui Supabase Auth.
    let emailSent = false;
    let emailError = '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    if (supabaseUrl && anonKey) {
      try {
        const publicClient = createClient(supabaseUrl, anonKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const { error: recoverErr } = await publicClient.auth.resetPasswordForEmail(email, {
          redirectTo: resetPageUrl,
        });
        if (!recoverErr) {
          emailSent = true;
        } else {
          emailError = recoverErr.message;
        }
      } catch (err) {
        emailError = err instanceof Error ? err.message : 'Gagal mengirim email reset.';
      }
    }

    // 2. Buat tautan recovery 1x pakai hanya untuk akun non-HRD (akun HRD wajib via email resmi).
    let recoveryLink = '';
    if (targetEmp?.role !== 'hrd') {
      const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
        type: 'recovery',
        email,
        options: { redirectTo: resetPageUrl },
      });

      if (!linkErr && linkData?.properties?.hashed_token) {
        const tokenHash = encodeURIComponent(linkData.properties.hashed_token);
        recoveryLink = `${resetPageUrl}?token_hash=${tokenHash}&type=recovery`;
      } else if (!emailSent) {
        return jsonResponse(
          { error: linkErr?.message || emailError || 'Gagal membuat tautan reset kata sandi.' },
          400,
          req
        );
      }
    } else if (!emailSent) {
      return jsonResponse(
        {
          error:
            emailError ||
            'Reset kata sandi akun HRD hanya dikirim melalui email resmi. Periksa pengaturan SMTP Supabase.',
        },
        400,
        req
      );
    }

    return jsonResponse(
      {
        uid,
        email,
        emailSent,
        emailError: emailError || undefined,
        recoveryLink: recoveryLink || undefined,
      },
      200,
      req
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    console.error('reset-employee-password error:', err);
    return jsonResponse({ error: 'Terjadi kesalahan internal server.' }, 500, req);
  }
});
