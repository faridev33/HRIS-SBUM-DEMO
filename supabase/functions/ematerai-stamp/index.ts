import { getAdminClient, HttpError } from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  RESMI_BASE_URL,
  assertVerifiedUser,
  fetchEmateraiPdfFromR2,
  getResmiApiKey,
  getResmiKeyMode,
  isPlainObject,
} from '../_shared/ematerai.ts';

const EMATERAI_KEY_PATTERN = /^ematerai\/[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9._-]{1,160}\.pdf$/i;
const VALID_CORNERS: Record<string, true> = {
  bottom_right: true,
  bottom_left: true,
  top_right: true,
  top_left: true,
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleCorsPreflight(req);
  if (req.method !== 'POST') return jsonResponse({ error: 'Method tidak diizinkan.' }, 405, req);

  const adminClient = getAdminClient();
  let consumedStampId: string | null = null;

  try {
    const caller = await assertVerifiedUser(req, adminClient);
    const bodyRaw = await req.json().catch(() => ({}));
    const body = isPlainObject(bodyRaw) ? bodyRaw : {};

    const sourceR2Key = typeof body.sourceR2Key === 'string' ? body.sourceR2Key.trim() : '';
    const docTitle = typeof body.docTitle === 'string' ? body.docTitle.trim().slice(0, 200) : '';
    const documentType =
      typeof body.documentType === 'string' ? body.documentType.trim().slice(0, 120) : '';
    const documentNumber =
      typeof body.documentNumber === 'string' ? body.documentNumber.trim().slice(0, 120) : '';
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim().length >= 8
        ? body.idempotencyKey.trim().slice(0, 128)
        : `STAMP-${crypto.randomUUID()}`;
    const pageNumber = Math.max(1, Math.floor(Number(body.pageNumber ?? 1) || 1));

    const hasCoords =
      typeof body.posX === 'number' &&
      Number.isFinite(body.posX) &&
      typeof body.posY === 'number' &&
      Number.isFinite(body.posY);
    const posX = hasCoords && typeof body.posX === 'number' ? Math.max(0, body.posX) : null;
    const posY = hasCoords && typeof body.posY === 'number' ? Math.max(0, body.posY) : null;
    const rawCorner = typeof body.corner === 'string' ? body.corner.trim() : 'bottom_right';
    const corner = VALID_CORNERS[rawCorner] ? rawCorner : 'bottom_right';

    if (!EMATERAI_KEY_PATTERN.test(sourceR2Key)) {
      return jsonResponse({ error: 'Key file PDF tidak valid.' }, 400, req);
    }
    const keyOwnerUid = sourceR2Key.split('/')[1];
    if (!caller.isAdmin && keyOwnerUid !== caller.uid) {
      return jsonResponse({ error: 'Anda tidak diizinkan membubuhkan file pengguna lain.' }, 403, req);
    }
    if (!documentType) {
      return jsonResponse({ error: 'Jenis dokumen Peruri wajib dipilih.' }, 400, req);
    }

    const apiKey = getResmiApiKey();
    const keyMode = getResmiKeyMode(apiKey);

    // 1. Potong 1 saldo user secara atomik + idempoten berdasarkan Idempotency-Key.
    const { data: stamp, error: consumeErr } = await adminClient.rpc('ematerai_consume_for_stamp', {
      p_owner_uid: caller.uid,
      p_idempotency_key: idempotencyKey,
      p_doc_title: docTitle || 'Dokumen e-Meterai',
      p_document_type: documentType,
      p_document_number: documentNumber || null,
      p_page_number: pageNumber,
      p_corner: hasCoords ? null : corner,
      p_pos_x: posX,
      p_pos_y: posY,
      p_source_r2_key: sourceR2Key,
      p_mode: keyMode,
    });
    if (consumeErr || !stamp) {
      const msg = consumeErr?.message ?? 'Saldo e-Meterai tidak mencukupi.';
      const status = consumeErr?.code === 'P0001' || consumeErr?.code === '22023' ? 400 : 500;
      return jsonResponse({ error: msg }, status, req);
    }

    // Jika request adalah retry idempoten untuk job yang sudah dikirim ke Resmi.ID, kembalikan langsung.
    if (stamp.resmi_job_id || stamp.status === 'stamped' || stamp.status === 'failed') {
      return jsonResponse({ ok: true, stamp, replay: true }, 200, req);
    }
    consumedStampId = String(stamp.id);

    // 2. Ambil PDF asli dari R2.
    const pdfBytes = await fetchEmateraiPdfFromR2(sourceR2Key, caller.accessToken);
    const safeBytes = new Uint8Array(pdfBytes.byteLength);
    safeBytes.set(pdfBytes);

    // 3. Kirim ke Resmi.ID POST /emeterai.
    const form = new FormData();
    const filename = sourceR2Key.split('/').pop() ?? 'dokumen.pdf';
    form.append('file', new Blob([safeBytes], { type: 'application/pdf' }), filename);
    form.append('document_type', documentType);
    if (documentNumber) form.append('document_number', documentNumber);
    form.append('page', String(pageNumber));
    if (posX !== null && posY !== null) {
      form.append('x', String(Math.round(posX * 100) / 100));
      form.append('y', String(Math.round(posY * 100) / 100));
    } else {
      form.append('corner', corner);
    }
    form.append('external_ref', String(stamp.id));

    const resmiRes = await fetch(`${RESMI_BASE_URL}/emeterai`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Idempotency-Key': idempotencyKey,
      },
      body: form,
    });

    const resmiJsonRaw = await resmiRes.json().catch(() => null);
    const resmiJson = isPlainObject(resmiJsonRaw) ? resmiJsonRaw : {};

    if (!resmiRes.ok) {
      const errObj = isPlainObject(resmiJson.error) ? resmiJson.error : {};
      const errCode = typeof errObj.code === 'string' ? errObj.code : `http_${resmiRes.status}`;
      const errMsg =
        typeof errObj.message === 'string' && errObj.message.trim()
          ? errObj.message
          : `Provider e-Meterai gagal menerima dokumen (HTTP ${resmiRes.status}).`;

      if (resmiRes.status === 402 || errCode === 'insufficient_balance') {
        await adminClient.rpc('ematerai_mark_insufficient_balance');
      }

      // Refund saldo user karena serial number belum terbit.
      await adminClient.rpc('ematerai_refund_stamp', {
        p_stamp_id: stamp.id,
        p_error_code: errCode,
        p_error_message:
          resmiRes.status === 402 || errCode === 'insufficient_balance'
            ? 'Saldo provider e-Meterai sedang habis. Saldo Anda telah dikembalikan; hubungi HRD.'
            : errMsg,
        p_provider_refunded: true,
      });
      consumedStampId = null;
      return jsonResponse({ error: errMsg, code: errCode }, resmiRes.status === 402 ? 402 : 502, req);
    }

    const job = isPlainObject(resmiJson.data) ? resmiJson.data : {};
    const { data: updated, error: updErr } = await adminClient
      .from('ematerai_stamps')
      .update({
        resmi_job_id: typeof job.id === 'string' ? job.id : null,
        mode: job.mode === 'live' ? 'live' : keyMode,
        status: job.status === 'processing' ? 'processing' : 'queued',
        provider_price_idr: typeof job.price_idr === 'number' ? job.price_idr : null,
      })
      .eq('id', stamp.id)
      .select('*')
      .single();

    if (updErr) {
      throw new HttpError(500, 'Gagal menyimpan status job pembubuhan.');
    }

    return jsonResponse({ ok: true, stamp: updated }, 202, req);
  } catch (err) {
    if (consumedStampId) {
      await adminClient
        .rpc('ematerai_refund_stamp', {
          p_stamp_id: consumedStampId,
          p_error_code: 'submit_error',
          p_error_message: err instanceof Error ? err.message : 'Gagal mengirim dokumen ke provider.',
          p_provider_refunded: true,
        })
        .then(() => undefined, () => undefined);
    }
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Terjadi kesalahan saat membubuhkan e-Meterai.' },
      500,
      req
    );
  }
});
