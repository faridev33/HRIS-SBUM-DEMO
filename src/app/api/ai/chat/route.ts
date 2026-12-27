import { NextResponse, type NextRequest } from 'next/server';
import { assertHrdApiCaller, getServerAiConfig } from '@/lib/ai/serverProxy';
import { describeAiHttpError } from '@/utils/aiConfig';

export async function POST(request: NextRequest) {
  const caller = await assertHrdApiCaller();
  if (!caller.ok) {
    return NextResponse.json({ error: caller.error }, { status: caller.status });
  }

  const serverCfg = getServerAiConfig();
  if (!serverCfg.configured) {
    return NextResponse.json(
      { error: 'AI_BASE_URL belum dikonfigurasi di server.' },
      { status: 503 }
    );
  }

  let body: {
    model?: unknown;
    messages?: unknown;
    temperature?: unknown;
    max_tokens?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const model =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim()
      : serverCfg.defaultModel;
  if (!model) {
    return NextResponse.json({ error: 'Model asisten AI belum dipilih.' }, { status: 400 });
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return NextResponse.json({ error: 'Pesan chat wajib diisi.' }, { status: 400 });
  }

  const temperature =
    typeof body.temperature === 'number' && Number.isFinite(body.temperature)
      ? Math.min(1, Math.max(0, body.temperature))
      : 0.3;
  const maxTokens =
    typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)
      ? Math.min(8192, Math.max(16, Math.round(body.max_tokens)))
      : 900;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 65000);

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (serverCfg.apiKey) {
      headers.Authorization = `Bearer ${serverCfg.apiKey}`;
    }

    const res = await fetch(`${serverCfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      cache: 'no-store',
      body: JSON.stringify({
        model,
        messages: body.messages,
        temperature,
        max_tokens: maxTokens,
        stream: false,
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return NextResponse.json(
        { error: describeAiHttpError(res.status, detail) },
        { status: res.status }
      );
    }

    const payload = await res.json().catch(() => null);
    if (!payload) {
      return NextResponse.json(
        { error: 'Server AI membalas 200 tetapi isinya bukan JSON chat completion.' },
        { status: 502 }
      );
    }

    return NextResponse.json(payload);
  } catch (err) {
    const aborted = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    return NextResponse.json(
      {
        error: aborted
          ? 'Server AI terlalu lama merespons.'
          : err instanceof Error
            ? err.message
            : 'Gagal menghubungi server AI.',
      },
      { status: aborted ? 504 : 502 }
    );
  } finally {
    clearTimeout(timer);
  }
}
