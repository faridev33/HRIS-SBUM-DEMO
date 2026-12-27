export interface Env {
  HRIS_BUCKET: R2Bucket;
  SUPABASE_JWT_SECRET?: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  INTERNAL_R2_SECRET?: string;
  ALLOWED_ORIGINS: string;
  BOOTSTRAP_ADMIN_EMAIL: string;
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

interface JwtPayload {
  sub?: string;
  email?: string;
  exp?: number;
  email_verified?: boolean;
}

const VALID_KEY_PATTERN =
  /^(profiles|documents|contracts|ematerai|attendance|todos|leaves|payroll)\/[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9._-]{1,160}$/;
const MAX_PERMANENT_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MiB (Foto Profil, Foto KTP/KK, scan gambar kontrak)
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MiB (Presensi, Tugas, Izin)
// Dokumen pendukung karyawan (PDF, Word, Excel, CSV) wajar berukuran beberapa MB.
const MAX_DOCUMENT_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MiB
const DOCUMENT_FILE_EXTENSION = /\.(pdf|doc|docx|xls|xlsx|csv)$/i;

// Tipe yang aman ditampilkan inline. Selain ini selalu diunduh sebagai
// application/octet-stream agar konten HTML/SVG yang disamarkan sebagai gambar
// tidak bisa dieksekusi di origin aplikasi saat dibuka dari blob URL.
const SAFE_MEDIA_TYPES: Record<string, true> = {
  'image/jpeg': true,
  'image/png': true,
  'image/webp': true,
  'image/gif': true,
  'application/pdf': true,
  // Dokumen kantor: hanya agar Content-Type tersimpan benar saat diunduh kembali.
  // Penyajian tetap dipaksa "attachment" oleh handler GET /file (non-gambar).
  'application/msword': true,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': true,
  'application/vnd.ms-excel': true,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': true,
  'text/csv': true,
};

function safeMediaType(raw: string | null | undefined): string {
  const clean = (raw ?? '').trim().toLowerCase();
  return SAFE_MEDIA_TYPES[clean] ? clean : 'application/octet-stream';
}

/**
 * Cocokkan satu origin dengan satu entri ALLOWED_ORIGINS.
 * Entri boleh berupa origin pasti, atau pola dengan `*` sebagai wildcard
 * (contoh: `https://fix-pt-sinar-bunga-mas*.vercel.app` untuk menutup semua
 * alias deploy/preview Vercel dari project yang sama).
 */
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

function getCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '';
  const allowed = env.ALLOWED_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '3600',
    Vary: 'Origin',
  };
  // Hanya pantulkan origin yang benar-benar diizinkan. Bila tidak cocok,
  // header ACAO tidak dikirim sama sekali supaya browser tidak salah membaca
  // origin lain sebagai izin akses.
  if (origin && allowed.some((pattern) => matchesOriginPattern(origin, pattern))) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function json(data: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const b64 = b64url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

interface JwkKey {
  kty?: string;
  kid?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
}

const JWKS_TTL_MS = 10 * 60 * 1000;
let jwksCache: { keys: JwkKey[]; fetchedAt: number } | null = null;

/**
 * Ambil kunci publik Supabase (JWKS) untuk memverifikasi token bertanda tangan
 * asimetris (ES256/RS256) — default project Supabase baru. Di-cache 10 menit;
 * `force` dipakai saat `kid` tidak ditemukan (kemungkinan rotasi kunci).
 */
async function fetchSupabaseJwks(env: Env, force = false): Promise<JwkKey[]> {
  if (!env.SUPABASE_URL) return [];
  if (!force && jwksCache && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  try {
    const res = await fetch(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return jwksCache?.keys ?? [];
    const data = (await res.json()) as { keys?: JwkKey[] };
    jwksCache = {
      keys: Array.isArray(data.keys) ? data.keys : [],
      fetchedAt: Date.now(),
    };
    return jwksCache.keys;
  } catch {
    return jwksCache?.keys ?? [];
  }
}

/** Verifikasi JWT RS256/ES256 memakai kunci publik JWKS Supabase. */
async function verifyWithJwks(
  token: string,
  kid: string | undefined,
  alg: string,
  env: Env
): Promise<JwtPayload | null> {
  const [headerB64, payloadB64, sigB64] = token.split('.');
  const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlToUint8Array(sigB64);

  let keys = await fetchSupabaseJwks(env);
  let jwk = kid ? keys.find((key) => key.kid === kid) : keys[0];
  if (!jwk) {
    keys = await fetchSupabaseJwks(env, true);
    jwk = kid ? keys.find((key) => key.kid === kid) : keys[0];
  }
  if (!jwk) return null;

  try {
    let verifyAlgorithm: SubtleCryptoSignAlgorithm;
    let key: CryptoKey;
    if (alg === 'RS256') {
      key = await crypto.subtle.importKey(
        'jwk',
        jwk as unknown as JsonWebKey,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      );
      verifyAlgorithm = { name: 'RSASSA-PKCS1-v1_5' };
    } else {
      key = await crypto.subtle.importKey(
        'jwk',
        jwk as unknown as JsonWebKey,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify']
      );
      verifyAlgorithm = { name: 'ECDSA', hash: 'SHA-256' };
    }
    const valid = await crypto.subtle.verify(verifyAlgorithm, key, signature, data);
    if (!valid) return null;
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlToUint8Array(payloadB64))
    ) as JwtPayload;
    if (!payload.sub || (payload.exp && payload.exp < Math.floor(Date.now() / 1000))) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

async function verifyViaSupabaseAuthApi(token: string, env: Env): Promise<JwtPayload | null> {
  const apiKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY;
  if (!env.SUPABASE_URL || !apiKey) return null;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as {
    id?: string;
    email?: string;
    email_confirmed_at?: string | null;
  };
  if (!user.id) return null;
  return {
    sub: user.id,
    email: user.email,
    email_verified: Boolean(user.email_confirmed_at),
  };
}

async function verifySupabaseToken(token: string, env: Env): Promise<JwtPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(headerB64))) as {
      alg?: string;
      kid?: string;
    };
  } catch {
    return null;
  }

  const alg = header.alg ?? '';

  // 1) Projek lama yang masih memakai JWT secret simetris (HS256).
  if (alg === 'HS256' && env.SUPABASE_JWT_SECRET) {
    try {
      const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(env.SUPABASE_JWT_SECRET),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify']
      );
      const valid = await crypto.subtle.verify(
        'HMAC',
        key,
        base64UrlToUint8Array(sigB64),
        new TextEncoder().encode(`${headerB64}.${payloadB64}`)
      );
      if (valid) {
        const payload = JSON.parse(
          new TextDecoder().decode(base64UrlToUint8Array(payloadB64))
        ) as JwtPayload;
        if (!payload.sub || (payload.exp && payload.exp < Math.floor(Date.now() / 1000))) {
          return null;
        }
        return payload;
      }
    } catch {
      // Lanjut ke verifikasi asimetris / Auth API.
    }
  }

  // 2) Projek dengan signing key asimetris (ES256/RS256) — default Supabase baru.
  if (alg === 'RS256' || alg === 'ES256') {
    const verified = await verifyWithJwks(token, header.kid, alg, env);
    if (verified) return verified;
  }

  // 3) Fallback terakhir: tanya Supabase Auth API (butuh ANON/SERVICE_ROLE key).
  return verifyViaSupabaseAuthApi(token, env);
}

async function isHrdOrSupervisor(
  callerUid: string,
  targetUid: string,
  env: Env,
  allowSupervisor = true
): Promise<boolean> {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return false;
  const [empRes, grantRes] = await Promise.all([
    fetch(
      `${env.SUPABASE_URL}/rest/v1/employees?uid=in.(${encodeURIComponent(callerUid)},${encodeURIComponent(targetUid)})&select=uid,role,is_active,supervisor_uid,divisions(name)`,
      {
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    ),
    fetch(
      `${env.SUPABASE_URL}/rest/v1/admin_grants?uid=eq.${encodeURIComponent(callerUid)}&select=uid`,
      {
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    ),
  ]);

  const rows = empRes.ok
    ? ((await empRes.json()) as Array<{
        uid: string;
        role: string;
        is_active: boolean;
        supervisor_uid: string | null;
        divisions?: { name?: string } | null;
      }>)
    : [];
  const grants = grantRes.ok ? ((await grantRes.json()) as Array<{ uid: string }>) : [];

  const caller = rows.find((r) => r.uid === callerUid);
  if (grants.length > 0 && (!caller || caller.is_active)) return true;
  if (!caller || !caller.is_active) return false;
  if (caller.role === 'hrd' && caller.divisions?.name === 'HRD') return true;

  const target = rows.find((r) => r.uid === targetUid);
  return (
    allowSupervisor &&
    caller.role === 'supervisor' &&
    target?.supervisor_uid === callerUid
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = getCorsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);

    // GET /health — probe Lapis 1 tanpa JWT user: buktikan Worker hidup dan
    // binding HRIS_BUCKET dapat diakses (head ke key non-sensitif).
    if (request.method === 'GET' && url.pathname === '/health') {
      try {
        await env.HRIS_BUCKET.head('_healthcheck_probe');
        return json({ ok: true, service: 'sbe-r2-gateway', bucket: 'reachable' }, 200, cors);
      } catch (err) {
        return json(
          { ok: false, service: 'sbe-r2-gateway', error: err instanceof Error ? err.message : 'R2 error' },
          503,
          cors
        );
      }
    }

    // Akses server-ke-server terbatas (khusus Edge Function e-Meterai) untuk
    // menyimpan/membaca PDF di prefix `ematerai/` tanpa JWT user (mis. webhook).
    const internalSecret = request.headers.get('X-Internal-Secret') ?? '';
    const isInternalEmaterai =
      Boolean(env.INTERNAL_R2_SECRET) &&
      internalSecret.length > 0 &&
      constantTimeEqual(internalSecret, env.INTERNAL_R2_SECRET ?? '');

    if (isInternalEmaterai) {
      if (request.method === 'POST' && url.pathname === '/upload') {
        const form = await request.formData();
        const file = form.get('file');
        const key = String(form.get('key') ?? '').trim();
        if (!file || typeof file === 'string') {
          return json({ error: 'File wajib disertakan.' }, 400, cors);
        }
        if (!VALID_KEY_PATTERN.test(key) || !key.startsWith('ematerai/')) {
          return json({ error: 'Akses internal hanya diizinkan untuk folder ematerai/.' }, 403, cors);
        }
        const upload = file as unknown as {
          size: number;
          type: string;
          arrayBuffer(): Promise<ArrayBuffer>;
        };
        if (upload.size === 0 || upload.size > MAX_DOCUMENT_UPLOAD_BYTES) {
          return json({ error: 'Ukuran dokumen e-Meterai maksimal 8 MB.' }, 400, cors);
        }
        await env.HRIS_BUCKET.put(key, await upload.arrayBuffer(), {
          httpMetadata: { contentType: safeMediaType(upload.type) },
        });
        return json({ ok: true, key }, 200, cors);
      }

      if (request.method === 'GET' && url.pathname === '/file') {
        const key = (url.searchParams.get('key') ?? '').trim();
        if (!VALID_KEY_PATTERN.test(key) || !key.startsWith('ematerai/')) {
          return json({ error: 'Akses internal hanya diizinkan untuk folder ematerai/.' }, 403, cors);
        }
        const object = await env.HRIS_BUCKET.get(key);
        if (!object) return json({ error: 'File tidak ditemukan.' }, 404, cors);
        const headers = new Headers(cors);
        object.writeHttpMetadata(headers);
        headers.set('Content-Type', 'application/octet-stream');
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(object.body, { status: 200, headers });
      }

      return json({ error: 'Endpoint internal tidak diizinkan.' }, 403, cors);
    }

    const authHeader = request.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      return json({ error: 'Token otorisasi tidak ditemukan.' }, 401, cors);
    }

    const payload = await verifySupabaseToken(authHeader.slice(7).trim(), env);
    if (!payload?.sub) {
      return json({ error: 'Token tidak valid atau sudah kedaluwarsa.' }, 401, cors);
    }

    const isVerified = payload.email_verified === true;
    if (!isVerified) {
      return json({ error: 'Verifikasi email akun Anda terlebih dahulu.' }, 403, cors);
    }

    const callerUid = payload.sub;
    const isBootstrap = (payload.email ?? '').toLowerCase() === env.BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

    // POST /attendance-purge — sapu foto absensi yatim di bucket.
    //
    // Objek di folder `attendance/` hanya berguna selama dirujuk kolom
    // `attendance_records.clock_in_photo_url` / `clock_out_photo_url`.
    // Thumbnail (`..._t.jpg`) ikut dianggap yatim bila foto induknya tidak
    // dirujuk. Endpoint dipakai untuk membersihkan sisa thumbnail dari record
    // yang sudah divalidasi sebelum purge thumbnail diperbaiki; tanpa ini
    // wajah karyawan tetap tersimpan di R2 tanpa referensi database.
    if (request.method === 'POST' && url.pathname === '/attendance-purge') {
      const isHrdActor =
        isBootstrap || (await isHrdOrSupervisor(callerUid, callerUid, env, false));
      if (!isHrdActor) {
        return json({ error: 'Hanya HRD yang boleh membersihkan media absensi.' }, 403, cors);
      }
      if (!env.SUPABASE_SERVICE_ROLE_KEY) {
        return json({ error: 'SUPABASE_SERVICE_ROLE_KEY belum diset pada Worker.' }, 500, cors);
      }
      const apply = url.searchParams.get('apply') === '1';

      try {
        const referenced = new Set<string>();
        const pageSize = 1000;
        for (let offset = 0; ; offset += pageSize) {
          const res = await fetch(
            `${env.SUPABASE_URL}/rest/v1/attendance_records?select=clock_in_photo_url,clock_out_photo_url&order=id.asc&limit=${pageSize}&offset=${offset}`,
            {
              headers: {
                apikey: env.SUPABASE_SERVICE_ROLE_KEY,
                Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
              },
            }
          );
          if (!res.ok) {
            return json(
              { error: `Gagal membaca attendance_records (HTTP ${res.status}).` },
              502,
              cors
            );
          }
          const rows = (await res.json()) as Array<{
            clock_in_photo_url?: string | null;
            clock_out_photo_url?: string | null;
          }>;
          for (const row of rows) {
            for (const value of [row.clock_in_photo_url, row.clock_out_photo_url]) {
              if (typeof value === 'string' && value.startsWith('attendance/')) {
                referenced.add(value);
              }
            }
          }
          if (rows.length < pageSize) break;
        }

        const objects: string[] = [];
        let cursor: string | undefined;
        do {
          const listed = await env.HRIS_BUCKET.list({ prefix: 'attendance/', limit: 1000, cursor });
          for (const object of listed.objects) objects.push(object.key);
          cursor = listed.truncated ? listed.cursor : undefined;
        } while (cursor);

        const stale = objects.filter((key) => {
          if (referenced.has(key)) return false;
          const baseKey = key.replace(/_t(\.[a-z0-9]+)$/i, '$1');
          return baseKey === key || !referenced.has(baseKey);
        });

        const deleted: string[] = [];
        if (apply) {
          for (let i = 0; i < stale.length; i += 1000) {
            const batch = stale.slice(i, i + 1000);
            await env.HRIS_BUCKET.delete(batch);
            deleted.push(...batch);
          }
        }

        return json(
          {
            ok: true,
            applied: apply,
            scanned: objects.length,
            referenced: referenced.size,
            stale: stale.length,
            deleted: deleted.length,
            sample: stale.slice(0, 20),
          },
          200,
          cors
        );
      } catch (err) {
        return json(
          {
            error: 'Pembersihan media absensi gagal.',
            detail: err instanceof Error ? err.message : String(err),
          },
          500,
          cors
        );
      }
    }

    // POST /upload
    if (request.method === 'POST' && url.pathname === '/upload') {
      const form = await request.formData();
      const file = form.get('file');
      const key = String(form.get('key') ?? '').trim();

      if (!file || typeof file === 'string') {
        return json({ error: 'File wajib disertakan.' }, 400, cors);
      }
      const upload = file as unknown as {
        size: number;
        type: string;
        arrayBuffer(): Promise<ArrayBuffer>;
      };
      if (!VALID_KEY_PATTERN.test(key)) {
        return json({ error: 'Format object key tidak valid.' }, 400, cors);
      }
      const folder = key.split('/')[0];
      // Gambar profil/KTP/KK tetap 2 MB; dokumen pendukung (PDF/Word/Excel/CSV)
      // di folder documents, contracts, dan ematerai boleh sampai 8 MB.
      const isDocumentFile =
        (folder === 'documents' || folder === 'contracts' || folder === 'ematerai') &&
        DOCUMENT_FILE_EXTENSION.test(key);
      const isPermanentMedia =
        folder === 'profiles' ||
        folder === 'documents' ||
        folder === 'contracts' ||
        folder === 'ematerai';
      const maxBytes = isDocumentFile
        ? MAX_DOCUMENT_UPLOAD_BYTES
        : isPermanentMedia
          ? MAX_PERMANENT_UPLOAD_BYTES
          : MAX_UPLOAD_BYTES;
      if (upload.size === 0 || upload.size > maxBytes) {
        return json(
          {
            error: isDocumentFile
              ? 'Ukuran dokumen pendukung maksimal 8 MB.'
              : isPermanentMedia
                ? 'Ukuran foto profil, KTP, dan KK maksimal 2 MB.'
                : 'Ukuran file maksimal 5 MB.',
          },
          400,
          cors
        );
      }

      const pathOwnerUid = key.split('/')[1];
      if (!isBootstrap && pathOwnerUid !== callerUid) {
        // Bukti transfer gaji, kontrak, dan dokumen e-Meterai hanya boleh diunggah HRD, bukan supervisor.
        const allowed = await isHrdOrSupervisor(
          callerUid,
          pathOwnerUid,
          env,
          folder !== 'payroll' && folder !== 'contracts' && folder !== 'ematerai'
        );
        if (!allowed) return json({ error: 'Tidak diizinkan mengunggah ke folder pengguna lain.' }, 403, cors);
      }

      await env.HRIS_BUCKET.put(key, await upload.arrayBuffer(), {
        httpMetadata: { contentType: safeMediaType(upload.type) },
      });
      return json({ ok: true, key }, 200, cors);
    }

    // GET /file?key=...
    if (request.method === 'GET' && url.pathname === '/file') {
      const key = (url.searchParams.get('key') ?? '').trim();
      if (!VALID_KEY_PATTERN.test(key)) {
        return json({ error: 'Format object key tidak valid.' }, 400, cors);
      }

      const pathOwnerUid = key.split('/')[1];
      if (!isBootstrap && pathOwnerUid !== callerUid) {
        // Bukti transfer gaji, kontrak, dan dokumen e-Meterai hanya boleh dibaca HRD, bukan supervisor.
        const keyFolder = key.split('/')[0];
        const allowed = await isHrdOrSupervisor(
          callerUid,
          pathOwnerUid,
          env,
          keyFolder !== 'payroll' && keyFolder !== 'contracts' && keyFolder !== 'ematerai'
        );
        if (!allowed) return json({ error: 'Akses file ditolak.' }, 403, cors);
      }

      const object = await env.HRIS_BUCKET.get(key);
      if (!object) {
        return json({ error: 'File tidak ditemukan.' }, 404, cors);
      }

      const headers = new Headers(cors);
      object.writeHttpMetadata(headers);
      const storedType = (headers.get('Content-Type') ?? '').toLowerCase();
      if (!storedType.startsWith('image/')) {
        const fileName = (key.split('/').pop() ?? 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
        headers.set('Content-Type', 'application/octet-stream');
        headers.set('Content-Disposition', `attachment; filename="${fileName}"`);
      }
      headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
      headers.set('Cache-Control', 'private, max-age=3600');
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(object.body, { status: 200, headers });
    }

    // DELETE /file?key=...
    if (request.method === 'DELETE' && url.pathname === '/file') {
      const key = (url.searchParams.get('key') ?? '').trim();
      if (!VALID_KEY_PATTERN.test(key)) {
        return json({ error: 'Format object key tidak valid.' }, 400, cors);
      }

      const pathOwnerUid = key.split('/')[1];
      if (!isBootstrap && pathOwnerUid !== callerUid) {
        // Bukti transfer gaji, kontrak, dan dokumen e-Meterai hanya boleh dihapus HRD, bukan supervisor.
        const keyFolder = key.split('/')[0];
        const allowed = await isHrdOrSupervisor(
          callerUid,
          pathOwnerUid,
          env,
          keyFolder !== 'payroll' && keyFolder !== 'contracts' && keyFolder !== 'ematerai'
        );
        if (!allowed) return json({ error: 'Tidak diizinkan menghapus file ini.' }, 403, cors);
      }

      await env.HRIS_BUCKET.delete(key);
      return json({ ok: true, deleted: key }, 200, cors);
    }

    return json({ error: 'Endpoint tidak ditemukan.' }, 404, cors);
  },
};
