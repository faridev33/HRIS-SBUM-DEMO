import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseEnv } from './env';

const PUBLIC_PATHS: Record<string, true> = {
  '/login': true,
  '/reset-password': true,
  '/auth/callback': true,
  '/api/health': true,
};

function buildCspHeader(nonce: string): string {
  const isDev = process.env.NODE_ENV === 'development';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''} https://app.sandbox.midtrans.com https://app.midtrans.com`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:*",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ');
}

export async function updateSupabaseSession(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const cspHeader = buildCspHeader(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', cspHeader);

  let supabaseResponse = NextResponse.next({
    request: { headers: requestHeaders },
  });
  supabaseResponse.headers.set('Content-Security-Policy', cspHeader);

  const { url, anonKey, configured } = getSupabaseEnv();
  if (!configured) {
    return supabaseResponse;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({
          request: { headers: requestHeaders },
        });
        supabaseResponse.headers.set('Content-Security-Policy', cspHeader);
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPublic =
    Boolean(PUBLIC_PATHS[pathname]) ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/api/');

  if (!user && !isPublic) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    if (pathname !== '/') {
      loginUrl.searchParams.set('next', `${pathname}${request.nextUrl.search}`);
    }
    const redirectRes = NextResponse.redirect(loginUrl);
    redirectRes.headers.set('Content-Security-Policy', cspHeader);
    return redirectRes;
  }

  const isEmailVerified = Boolean(
    user?.email_confirmed_at || (user as { confirmed_at?: string | null } | null)?.confirmed_at
  );

  if (user && isEmailVerified && pathname === '/login') {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = '/';
    homeUrl.search = '';
    const redirectRes = NextResponse.redirect(homeUrl);
    redirectRes.headers.set('Content-Security-Policy', cspHeader);
    return redirectRes;
  }

  if (
    user &&
    isEmailVerified &&
    (pathname.startsWith('/hrd') || pathname.startsWith('/ai') || pathname.startsWith('/presensi'))
  ) {
    const { data: emp } = await supabase
      .from('employees')
      .select('role, attendance_exempt, is_active')
      .eq('uid', user.id)
      .maybeSingle();

    if (emp) {
      const role = typeof emp.role === 'string' ? emp.role : 'employee';
      const exempt = emp.attendance_exempt === true;

      if (pathname.startsWith('/ai') && role !== 'hrd') {
        const homeUrl = request.nextUrl.clone();
        homeUrl.pathname = '/';
        homeUrl.search = '';
        const redirectRes = NextResponse.redirect(homeUrl);
        redirectRes.headers.set('Content-Security-Policy', cspHeader);
        return redirectRes;
      }

      if (pathname.startsWith('/hrd') && role !== 'hrd' && role !== 'supervisor') {
        const homeUrl = request.nextUrl.clone();
        homeUrl.pathname = '/';
        homeUrl.search = '';
        const redirectRes = NextResponse.redirect(homeUrl);
        redirectRes.headers.set('Content-Security-Policy', cspHeader);
        return redirectRes;
      }

      if (pathname.startsWith('/presensi') && exempt) {
        const homeUrl = request.nextUrl.clone();
        homeUrl.pathname = '/';
        homeUrl.search = '';
        const redirectRes = NextResponse.redirect(homeUrl);
        redirectRes.headers.set('Content-Security-Policy', cspHeader);
        return redirectRes;
      }
    }
  }

  return supabaseResponse;
}
