import { createSupabaseServerClient } from '@/lib/supabase/server';
import { normalizeBaseUrl } from '@/utils/aiConfig';

export interface ServerAiConfig {
  configured: boolean;
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
}

export function getServerAiConfig(): ServerAiConfig {
  const rawBase = (process.env.AI_BASE_URL ?? '').trim();
  const baseUrl = rawBase ? normalizeBaseUrl(rawBase) : '';
  const apiKey = (process.env.AI_API_KEY ?? '').trim();
  const defaultModel = (process.env.AI_DEFAULT_MODEL ?? '').trim();
  return {
    configured: Boolean(baseUrl),
    baseUrl,
    apiKey,
    defaultModel,
  };
}

export async function assertHrdApiCaller(): Promise<
  { ok: true; uid: string } | { ok: false; status: number; error: string }
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, status: 503, error: 'Supabase belum dikonfigurasi.' };
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  if (authErr || !user) {
    return { ok: false, status: 401, error: 'Anda harus login terlebih dahulu.' };
  }

  const emailConfirmed = Boolean(
    user.email_confirmed_at || (user as { confirmed_at?: string | null }).confirmed_at
  );
  if (!emailConfirmed) {
    return { ok: false, status: 403, error: 'Verifikasi email akun Anda terlebih dahulu.' };
  }

  const bootstrapEmail = (process.env.NEXT_PUBLIC_BOOTSTRAP_ADMIN_EMAIL ?? '').trim().toLowerCase();
  if (bootstrapEmail && (user.email ?? '').toLowerCase() === bootstrapEmail && bootstrapEmail !== 'admin@demo.sbe.local') {
    // Only allow bootstrap check if row is verified or grant exists; check employees/admin_grants below
  }

  const [{ data: emp }, { data: grant }] = await Promise.all([
    supabase
      .from('employees')
      .select('uid, role, is_active, divisions(name)')
      .eq('uid', user.id)
      .maybeSingle(),
    supabase.from('admin_grants').select('uid').eq('uid', user.id).maybeSingle(),
  ]);

  const divRel = emp?.divisions as { name?: string } | { name?: string }[] | null | undefined;
  const divisionName = Array.isArray(divRel) ? (divRel[0]?.name ?? '') : (divRel?.name ?? '');

  const isHrdEmployee =
    emp?.is_active === true && emp?.role === 'hrd' && divisionName === 'HRD';
  const hasActiveGrant = Boolean(grant) && (!emp || (emp.is_active === true && emp.role === 'hrd'));

  if (!isHrdEmployee && !hasActiveGrant) {
    return { ok: false, status: 403, error: 'Hanya Admin HRD aktif yang dapat mengakses Asisten AI.' };
  }

  return { ok: true, uid: user.id };
}
