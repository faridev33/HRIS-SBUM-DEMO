import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const BOOTSTRAP_ADMIN_EMAIL = 'admin@demo.sbe.local';

export function getAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !serviceRoleKey) {
    throw new Error('SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY tidak tersedia.');
  }
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface CallerIdentity {
  uid: string;
  role: 'hrd' | 'supervisor';
  divisionId: string | null;
}

export async function assertAdminOrSupervisorCaller(
  req: Request,
  adminClient: SupabaseClient
): Promise<CallerIdentity> {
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

  if ((user.email ?? '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) {
    return { uid: user.id, role: 'hrd', divisionId: null };
  }

  const [{ data: emp }, { data: grant }] = await Promise.all([
    adminClient
      .from('employees')
      .select('uid, role, is_active, division_id, divisions(name)')
      .eq('uid', user.id)
      .maybeSingle(),
    adminClient.from('admin_grants').select('uid').eq('uid', user.id).maybeSingle(),
  ]);

  const isActive = emp?.is_active === true;
  const divisionId = typeof emp?.division_id === 'string' ? emp.division_id : null;
  const divisionName =
    emp && typeof emp.divisions === 'object' && emp.divisions !== null && 'name' in emp.divisions
      ? String((emp.divisions as { name?: string }).name ?? '')
      : '';
  const isHrdEmployee = isActive && emp?.role === 'hrd' && divisionName === 'HRD';

  if (isHrdEmployee || (grant && (!emp || (isActive && emp.role === 'hrd')))) {
    return { uid: user.id, role: 'hrd', divisionId };
  }

  if (isActive && emp?.role === 'supervisor') {
    return { uid: user.id, role: 'supervisor', divisionId };
  }

  throw new HttpError(403, 'Hanya Admin HRD atau Supervisor aktif yang diizinkan.');
}

export async function assertAdminCaller(
  req: Request,
  adminClient: SupabaseClient
): Promise<string> {
  const caller = await assertAdminOrSupervisorCaller(req, adminClient);
  if (caller.role !== 'hrd') {
    throw new HttpError(403, 'Akun ini bukan administrator HRD.');
  }
  return caller.uid;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
