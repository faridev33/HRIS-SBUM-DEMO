import { getAdminClient, HttpError } from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import { assertVerifiedUser, chargeMidtransQris } from '../_shared/ematerai.ts';

function generateOrderCode(): string {
  const ts = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  return `EMT-${ts}-${rand}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleCorsPreflight(req);
  if (req.method !== 'POST') return jsonResponse({ error: 'Method tidak diizinkan.' }, 405, req);

  const adminClient = getAdminClient();
  let reservedOrderCode: string | null = null;

  try {
    const caller = await assertVerifiedUser(req, adminClient);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const qty = Math.floor(Number(body.qty ?? 0));

    if (!Number.isFinite(qty) || qty < 1 || qty > 100) {
      return jsonResponse({ error: 'Jumlah pembelian harus antara 1 sampai 100 lembar.' }, 400, req);
    }

    const orderCode = generateOrderCode();
    const { data: order, error: reserveErr } = await adminClient.rpc('ematerai_reserve_order', {
      p_buyer_uid: caller.uid,
      p_order_code: orderCode,
      p_qty: qty,
    });
    if (reserveErr || !order) {
      const msg = reserveErr?.message ?? 'Gagal mereservasi stok e-Meterai.';
      const status = reserveErr?.code === 'P0001' || reserveErr?.code === '22023' ? 400 : 500;
      return jsonResponse({ error: msg }, status, req);
    }
    reservedOrderCode = orderCode;

    const qris = await chargeMidtransQris({
      orderCode,
      grossAmountRp: order.gross_amount_rp,
      qty: order.qty,
      unitPriceRp: order.unit_price_rp,
      serviceFeeRp: order.service_fee_rp,
      customerName: caller.displayName,
      customerEmail: caller.email,
    });

    const { data: updated, error: updateErr } = await adminClient
      .from('ematerai_orders')
      .update({
        midtrans_tx_id: qris.txId,
        midtrans_status: qris.txStatus,
        qris_url: qris.qrisUrl,
        qris_string: qris.qrisString,
        expires_at: qris.expiresAt,
        raw_notification: qris.raw,
      })
      .eq('id', order.id)
      .select('*')
      .single();

    if (updateErr) {
      throw new HttpError(500, 'Gagal menyimpan detail QRIS ke database.');
    }

    return jsonResponse({ ok: true, order: updated }, 200, req);
  } catch (err) {
    // Bila charge Midtrans gagal setelah stok direservasi, langsung kembalikan stok.
    if (reservedOrderCode) {
      await adminClient
        .rpc('ematerai_release_expired_order', {
          p_order_code: reservedOrderCode,
          p_new_status: 'failed',
          p_midtrans_status: 'charge_failed',
          p_raw_notification: { error: err instanceof Error ? err.message : String(err) },
        })
        .then(() => undefined, () => undefined);
    }
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' },
      500,
      req
    );
  }
});
