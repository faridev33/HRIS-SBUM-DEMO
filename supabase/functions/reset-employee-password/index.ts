import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { assertAdminCaller, getAdminClient, HttpError } from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveResetBaseOrigin(redirectTo?: string): string {
  if (redirectTo) {
    try {
      const parsed = new URL(redirectTo);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  // Tanpa redirectTo, pakai origin aplikasi yang sedang berjalan (diisi lewat secret
  // APP_ORIGIN) agar tidak pernah menunjuk ke domain lama.
  return (Deno.env.get('APP_ORIGIN') ?? 'https://fix-pt-sinar-bunga-mas.vercel.app').replace(
    /\/+$/,
    ''
  );
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method tidak diizinkan.' }, 405);
  }

  try {
    const adminClient = getAdminClient();
    await assertAdminCaller(req, adminClient);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const uid = typeof body.uid === 'string' ? body.uid.trim() : '';
    const redirectToRaw = typeof body.redirectTo === 'string' ? body.redirectTo.trim() : '';

    if (!UUID_PATTERN.test(uid)) {
      return jsonResponse({ error: 'uid karyawan tidak valid.' }, 400);
    }

    const { data: userData, error: userErr } = await adminClient.auth.admin.getUserById(uid);
    if (userErr || !userData?.user?.email) {
      return jsonResponse({ error: 'Akun autentikasi atau email karyawan tidak ditemukan.' }, 404);
    }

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

    // 2. Buat tautan recovery 1x pakai berbasis token_hash sebagai cadangan lintas perangkat/browser.
    let recoveryLink = '';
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
        400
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
      200
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    console.error('reset-employee-password error:', err);
    return jsonResponse({ error: 'Terjadi kesalahan internal server.' }, 500);
  }
});
