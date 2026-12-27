import { getAdminClient, HttpError } from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  assertVerifiedUser,
  getMidtransStatus,
  mapMidtransStatus,
} from '../_shared/ematerai.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleCorsPreflight(req);
  if (req.method !== 'POST') return jsonResponse({ error: 'Method tidak diizinkan.' }, 405, req);

  try {
    const adminClient = getAdminClient();
    const caller = await assertVerifiedUser(req, adminClient);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const orderCode = typeof body.orderCode === 'string' ? body.orderCode.trim() : '';

    if (!orderCode) {
      return jsonResponse({ error: 'orderCode wajib diisi.' }, 400, req);
    }

    const { data: order, error: fetchErr } = await adminClient
      .from('ematerai_orders')
      .select('*')
      .eq('order_code', orderCode)
      .maybeSingle();

    if (fetchErr || !order) {
      return jsonResponse({ error: 'Transaksi tidak ditemukan.' }, 404, req);
    }
    if (!caller.isAdmin && order.buyer_uid !== caller.uid) {
      return jsonResponse({ error: 'Anda tidak berhak melihat transaksi ini.' }, 403, req);
    }

    // Jika sudah lunas/refunded, kembalikan langsung tanpa memanggil Midtrans.
    if (order.status === 'paid' || order.status === 'refunded') {
      return jsonResponse({ ok: true, order }, 200, req);
    }

    const remote = await getMidtransStatus(orderCode);
    if (!remote) {
      return jsonResponse({ ok: true, order }, 200, req);
    }

    const txStatus = String(remote.transaction_status ?? '');
    const fraudStatus =
      typeof remote.fraud_status === 'string' ? remote.fraud_status : undefined;
    const txId = typeof remote.transaction_id === 'string' ? remote.transaction_id : null;
    const paymentType = typeof remote.payment_type === 'string' ? remote.payment_type : 'qris';
    const mapped = mapMidtransStatus(txStatus, fraudStatus);

    if (mapped === 'paid') {
      const incomingAmount = Math.round(Number(remote.gross_amount ?? order.gross_amount_rp));
      if (incomingAmount !== order.gross_amount_rp) {
        return jsonResponse({ error: 'Nominal transaksi Midtrans tidak sesuai.' }, 400, req);
      }
      const { data: settled, error } = await adminClient.rpc('ematerai_settle_order', {
        p_order_code: orderCode,
        p_midtrans_tx_id: txId,
        p_midtrans_status: txStatus,
        p_payment_type: paymentType,
        p_raw_notification: remote,
      });
      if (error) throw new HttpError(500, error.message);
      return jsonResponse({ ok: true, order: settled }, 200, req);
    }

    if (mapped === 'expired' || mapped === 'failed' || mapped === 'refunded' || mapped === 'challenge') {
      const { data: released, error } = await adminClient.rpc('ematerai_release_expired_order', {
        p_order_code: orderCode,
        p_new_status: mapped,
        p_midtrans_tx_id: txId,
        p_midtrans_status: txStatus,
        p_raw_notification: remote,
      });
      if (error) throw new HttpError(500, error.message);
      return jsonResponse({ ok: true, order: released }, 200, req);
    }

    return jsonResponse({ ok: true, order }, 200, req);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Gagal memeriksa status pembayaran.' },
      500,
      req
    );
  }
});
