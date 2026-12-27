import { NextResponse } from 'next/server';
import { getSupabaseEnv } from '@/lib/supabase/env';

export async function GET() {
  const { configured } = getSupabaseEnv();
  const r2Configured = Boolean((process.env.NEXT_PUBLIC_R2_GATEWAY_URL ?? '').trim());
  return NextResponse.json({
    ok: true,
    app: 'sbum-hris-demo',
    supabaseConfigured: configured,
    r2Configured,
    timestamp: new Date().toISOString(),
  });
}
