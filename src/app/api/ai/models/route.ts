import { NextResponse } from 'next/server';
import { assertHrdApiCaller, getServerAiConfig } from '@/lib/ai/serverProxy';
import { AI_PROBE_TIMEOUT_MS, describeAiHttpError, parseModelList } from '@/utils/aiConfig';

export async function GET() {
  const caller = await assertHrdApiCaller();
  if (!caller.ok) {
    return NextResponse.json({ error: caller.error }, { status: caller.status });
  }

  const serverCfg = getServerAiConfig();
  if (!serverCfg.configured) {
    return NextResponse.json({ configured: false });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_PROBE_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (serverCfg.apiKey) {
      headers.Authorization = `Bearer ${serverCfg.apiKey}`;
    }

    const res = await fetch(`${serverCfg.baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: controller.signal,
      cache: 'no-store',
    });

    const latencyMs = Date.now() - startedAt;
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return NextResponse.json({
        configured: true,
        ok: false,
        latencyMs,
        models: [],
        defaultModel: serverCfg.defaultModel,
        error: describeAiHttpError(res.status, detail),
      });
    }

    const payload = await res.json().catch(() => null);
    if (!payload) {
      return NextResponse.json({
        configured: true,
        ok: false,
        latencyMs,
        models: [],
        defaultModel: serverCfg.defaultModel,
        error: 'Server AI membalas 200 tetapi isinya bukan JSON model list.',
      });
    }

    return NextResponse.json({
      configured: true,
      ok: true,
      latencyMs: Date.now() - startedAt,
      models: parseModelList(payload),
      defaultModel: serverCfg.defaultModel,
      error: null,
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const aborted = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    return NextResponse.json({
      configured: true,
      ok: false,
      latencyMs,
      models: [],
      defaultModel: serverCfg.defaultModel,
      error: aborted
        ? `Tidak ada jawaban dalam ${Math.round(AI_PROBE_TIMEOUT_MS / 1000)} detik.`
        : err instanceof Error
          ? err.message
          : 'Gagal menghubungi server AI.',
    });
  } finally {
    clearTimeout(timer);
  }
}
