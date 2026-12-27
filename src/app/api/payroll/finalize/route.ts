import { NextResponse, type NextRequest } from 'next/server';
import { assertHrdApiCaller } from '@/lib/ai/serverProxy';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { PayslipBreakdown } from '@/types/hris';
import { buildPayslipSnapshotPayload } from '@/utils/payslipSnapshot';

export async function POST(request: NextRequest) {
  const caller = await assertHrdApiCaller();
  if (!caller.ok) {
    return NextResponse.json({ error: caller.error }, { status: caller.status });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase belum dikonfigurasi.' }, { status: 503 });
  }

  let body: {
    periodKey?: unknown;
    snapshots?: Array<{ uid?: unknown; slip?: PayslipBreakdown }>;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const periodKey = typeof body.periodKey === 'string' ? body.periodKey.trim() : '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)) {
    return NextResponse.json({ error: 'Format periode harus YYYY-MM.' }, { status: 400 });
  }

  const entries = Array.isArray(body.snapshots) ? body.snapshots : [];
  if (entries.length === 0) {
    return NextResponse.json({ error: 'Daftar slip periode tidak boleh kosong.' }, { status: 400 });
  }

  const rows = [];
  const allLineItems = [];
  const payslipIds: string[] = [];

  for (const entry of entries) {
    const uid = typeof entry.uid === 'string' ? entry.uid.trim() : '';
    if (!uid || !entry.slip) continue;
    const { row, lineItems } = buildPayslipSnapshotPayload(uid, {
      ...entry.slip,
      periodKey,
    });
    rows.push(row);
    payslipIds.push(row.id);
    allLineItems.push(...lineItems);
  }

  if (rows.length === 0) {
    return NextResponse.json({ error: 'Tidak ada data slip yang valid.' }, { status: 400 });
  }

  const { error: upsertErr } = await supabase
    .from('payslips')
    .upsert(rows, { onConflict: 'employee_uid,period_key' });

  if (upsertErr) {
    return NextResponse.json(
      { error: `Gagal menyimpan snapshot slip: ${upsertErr.message}` },
      { status: 500 }
    );
  }

  // Hapus rincian lama untuk slip yang sama lalu sisipkan rincian terbaru
  const { error: delErr } = await supabase
    .from('payslip_line_items')
    .delete()
    .in('payslip_id', payslipIds);

  if (delErr) {
    return NextResponse.json(
      { error: `Gagal memperbarui rincian slip: ${delErr.message}` },
      { status: 500 }
    );
  }

  if (allLineItems.length > 0) {
    const { error: insErr } = await supabase.from('payslip_line_items').insert(allLineItems);
    if (insErr) {
      return NextResponse.json(
        { error: `Gagal menyimpan rincian slip: ${insErr.message}` },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ ok: true, periodKey, publishedCount: rows.length });
}

export async function DELETE(request: NextRequest) {
  const caller = await assertHrdApiCaller();
  if (!caller.ok) {
    return NextResponse.json({ error: caller.error }, { status: caller.status });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase belum dikonfigurasi.' }, { status: 503 });
  }

  const periodKey = request.nextUrl.searchParams.get('periodKey')?.trim() ?? '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)) {
    return NextResponse.json({ error: 'Format periode harus YYYY-MM.' }, { status: 400 });
  }

  const { error } = await supabase.from('payslips').delete().eq('period_key', periodKey);
  if (error) {
    return NextResponse.json(
      { error: `Gagal membuka kunci slip periode: ${error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, periodKey });
}
