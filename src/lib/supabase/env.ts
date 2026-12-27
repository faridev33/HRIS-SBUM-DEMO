const PUBLISHABLE_KEY_RE = /sb_publishable_[A-Za-z0-9_-]+/;
const JWT_KEY_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;

export function extractSupabaseKey(raw: string): string {
  const trimmed = raw.trim();
  return PUBLISHABLE_KEY_RE.exec(trimmed)?.[0] ?? JWT_KEY_RE.exec(trimmed)?.[0] ?? trimmed;
}

export function getSupabaseEnv(): { url: string; anonKey: string; configured: boolean } {
  const rawUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const rawKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
  const anonKey = extractSupabaseKey(rawKey);
  const configured = Boolean(rawUrl && anonKey && !anonKey.startsWith('sb_secret_'));
  return { url: rawUrl, anonKey, configured };
}
