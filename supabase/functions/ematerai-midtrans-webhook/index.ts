import { getAdminClient } from '../_shared/auth.ts';
import {
  mapMidtransStatus,
  verifyMidtransSignature,
} from '../_shared/ematerai.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const payload = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!payload) {
      return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
    }

    const orderId = String(payload.order_id ?? '').trim();
    const statusCode = String(payload.status_code ?? '').trim();
    const grossAmount = String(payload.gross_amount ?? '').trim();
    const signatureKey = String(payload.signature_key ?? '').trim();
    const txStatus = String(payload.transaction_status ?? '').trim();
    const fraudStatus =
      typeof payload.fraud_status === 'string' ? payload.fraud_status.trim() : undefined;
    const txId = typeof payload.transaction_id === 'string' ? payload.transaction_id : null;
    const paymentType =
      typeof payload.payment_type === 'string' ? payload.payment_type : 'qris';

    if (!orderId || !statusCode || !grossAmount || !signatureKey || !txStatus) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), { status: 400 });
    }

    const validSig = await verifyMidtransSignature({
      orderId,
      statusCode,
      grossAmount,
      signatureKey,
    });
    if (!validSig) {
      return new Response(JSON.stringify({ error: 'Invalid signature' }), { status: 401 });
    }

    const adminClient = getAdminClient();
    const { data: order } = await adminClient
      .from('ematerai_orders')
      .select('order_code, gross_amount_rp')
      .eq('order_code', orderId)
      .maybeSingle();

    if (!order) {
      // Bukan order e-Meterai (atau sudah dihapus) -> balas 200 agar Midtrans tidak retry terus.
      return new Response(JSON.stringify({ ok: true, ignored: true }), { status: 200 });
    }

    const incomingAmount = Math.round(Number(grossAmount));
    if (!Number.isFinite(incomingAmount) || incomingAmount !== order.gross_amount_rp) {
      return new Response(JSON.stringify({ error: 'Amount mismatch' }), { status: 400 });
    }

    const mapped = mapMidtransStatus(txStatus, fraudStatus);
    if (mapped === 'paid') {
      const { error } = await adminClient.rpc('ematerai_settle_order', {
        p_order_code: orderId,
        p_midtrans_tx_id: txId,
        p_midtrans_status: txStatus,
        p_payment_type: paymentType,
        p_raw_notification: payload,
      });
      if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500 });
      }
    } else if (mapped === 'expired' || mapped === 'failed' || mapped === 'refunded' || mapped === 'challenge') {
      const { error } = await adminClient.rpc('ematerai_release_expired_order', {
        p_order_code: orderId,
        p_new_status: mapped,
        p_midtrans_tx_id: txId,
        p_midtrans_status: txStatus,
        p_raw_notification: payload,
      });
      if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500 });
      }
    } else {
      await adminClient
        .from('ematerai_orders')
        .update({ midtrans_tx_id: txId, midtrans_status: txStatus })
        .eq('order_code', orderId);
    }

    return new Response(JSON.stringify({ ok: true, status: mapped }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
