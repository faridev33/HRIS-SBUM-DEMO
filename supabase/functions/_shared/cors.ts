const DEFAULT_ALLOWED_ORIGINS = [
  'https://demo-presensi-sbe.vercel.app',
  'https://hris-sbum-demo*.vercel.app',
  'https://ptsinarbungamas.netlify.app',
  'https://appassets.androidplatform.net',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
];

function getAllowedOriginPatterns(): string[] {
  const fromEnv = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const appOrigin = (Deno.env.get('APP_ORIGIN') ?? '').trim().replace(/\/+$/, '');
  const merged = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  for (const entry of fromEnv) merged.add(entry.replace(/\/+$/, ''));
  if (appOrigin) merged.add(appOrigin);
  return [...merged];
}

function matchesOriginPattern(origin: string, pattern: string): boolean {
  if (!pattern.includes('*')) return pattern === origin;
  const rx = new RegExp(
    `^${pattern
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`
  );
  return rx.test(origin);
}

export function getCorsHeaders(req?: Request): Record<string, string> {
  const origin = (req?.headers.get('Origin') ?? '').trim();
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '3600',
    Vary: 'Origin',
  };
  if (origin && getAllowedOriginPatterns().some((pattern) => matchesOriginPattern(origin, pattern))) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

export function handleCorsPreflight(req: Request): Response {
  return new Response(null, { status: 204, headers: getCorsHeaders(req) });
}

export function jsonResponse(body: unknown, status = 200, req?: Request): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' },
  });
}
