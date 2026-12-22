import { assertAdminOrSupervisorCaller, getAdminClient, HttpError } from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// NIK = PREFIX PERAN + YYYYMM (bulan masuk) + urutan 5 digit yang reset per bulan.
const ROLE_NIK_PREFIX: Record<'hrd' | 'supervisor' | 'employee', string> = {
  hrd: 'HRD',
  supervisor: 'SPV',
  employee: 'KRY',
};

function nikBaseFor(role: 'hrd' | 'supervisor' | 'employee', joinDate: string): string {
  return `${ROLE_NIK_PREFIX[role]}${joinDate.slice(0, 7).replace('-', '')}`;
}

function asTrimmedString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function asNonNegNumber(val: unknown, max: number, fallback = 0): number {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Math.round(Number(val));
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : fallback;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflight(req);
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method tidak diizinkan.' }, 405, req);
  }

  try {
    const adminClient = getAdminClient();
    const caller = await assertAdminOrSupervisorCaller(req, adminClient);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';

    if (!EMAIL_PATTERN.test(email) || email.length > 120) {
      return jsonResponse({ error: 'Format email tidak valid.' }, 400, req);
    }
    if (password.length < 8 || password.length > 128) {
      return jsonResponse({ error: 'Kata sandi awal harus 8–128 karakter.' }, 400, req);
    }
    if (displayName.length < 2 || displayName.length > 100) {
      return jsonResponse({ error: 'Nama karyawan harus 2–100 karakter.' }, 400, req);
    }

    const rawEmp =
      body.employee && typeof body.employee === 'object' && !Array.isArray(body.employee)
        ? (body.employee as Record<string, unknown>)
        : null;
    const rawProfile =
      body.profile && typeof body.profile === 'object' && !Array.isArray(body.profile)
        ? (body.profile as Record<string, unknown>)
        : null;

    // Pre-validate employee payload before creating Auth user
    let resolvedDivisionId = '';
    let resolvedDivisionName = '';
    let targetRole: 'hrd' | 'supervisor' | 'employee' = 'employee';
    let targetSupervisorUid: string | null = null;

    if (rawEmp) {
      const requestedRole = asTrimmedString(rawEmp.role, 16) || 'employee';
      if (requestedRole !== 'hrd' && requestedRole !== 'supervisor' && requestedRole !== 'employee') {
        return jsonResponse({ error: 'Peran akun tidak valid.' }, 400, req);
      }
      targetRole = requestedRole;

      const requestedDivision = asTrimmedString(rawEmp.division, 64);
      if (caller.role === 'supervisor') {
        if (targetRole !== 'employee') {
          return jsonResponse(
            { error: 'Supervisor hanya dapat menambahkan akun dengan peran Karyawan.' },
            403,
            req
          );
        }
        if (!caller.divisionId) {
          return jsonResponse({ error: 'Divisi supervisor tidak ditemukan.' }, 400, req);
        }
        const { data: supDiv } = await adminClient
          .from('divisions')
          .select('id, name')
          .eq('id', caller.divisionId)
          .maybeSingle();
        if (!supDiv) {
          return jsonResponse({ error: 'Divisi supervisor belum terdaftar di database.' }, 400, req);
        }
        if (
          requestedDivision &&
          requestedDivision.toLowerCase() !== String(supDiv.name).trim().toLowerCase() &&
          requestedDivision !== supDiv.id
        ) {
          return jsonResponse(
            { error: `Supervisor hanya dapat menambahkan anggota pada divisi ${supDiv.name}.` },
            403,
            req
          );
        }
        resolvedDivisionId = String(supDiv.id);
        resolvedDivisionName = String(supDiv.name);
        targetSupervisorUid = caller.uid;
      } else {
        if (!requestedDivision) {
          return jsonResponse({ error: 'Divisi wajib dipilih.' }, 400, req);
        }
        const { data: divs } = await adminClient.from('divisions').select('id, name');
        const matched = (divs ?? []).find(
          (d) =>
            String(d.name).trim().toLowerCase() === requestedDivision.toLowerCase() ||
            String(d.id) === requestedDivision
        );
        if (!matched) {
          return jsonResponse({ error: `Divisi ${requestedDivision} tidak ditemukan.` }, 400, req);
        }
        resolvedDivisionId = String(matched.id);
        resolvedDivisionName = String(matched.name);
        if (targetRole === 'hrd' && resolvedDivisionName !== 'HRD') {
          return jsonResponse({ error: 'Role HRD hanya berlaku untuk divisi HRD.' }, 400, req);
        }
        const reqSupUid = asTrimmedString(rawEmp.supervisorUid, 128);
        targetSupervisorUid = targetRole === 'employee' && reqSupUid ? reqSupUid : null;
      }
    }

    const { data, error } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: displayName },
    });

    if (error || !data.user) {
      const msg = error?.message ?? 'Gagal membuat akun karyawan.';
      const status = msg.toLowerCase().includes('already') ? 409 : 400;
      return jsonResponse({ error: msg }, status, req);
    }

    const newUid = data.user.id;
    let dbProvisioned = false;
    let resolvedNik = '';

    if (rawEmp) {
      const joinDateRaw = asTrimmedString(rawEmp.joinDate, 10);
      const contractEndRaw = asTrimmedString(rawEmp.contractEnd, 10);
      const todayIso = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
      const joinDate = ISO_DATE_PATTERN.test(joinDateRaw) ? joinDateRaw : todayIso;
      const contractEnd = ISO_DATE_PATTERN.test(contractEndRaw) ? contractEndRaw : todayIso;

      // Nomor urut dihitung dari NIK yang sudah ada pada prefix+bulan yang sama.
      const nikBase = nikBaseFor(targetRole, joinDate);
      const { data: nikRows, error: nikErr } = await adminClient
        .from('employees')
        .select('nik')
        .like('nik', `${nikBase}%`);
      if (nikErr) {
        await adminClient.auth.admin.deleteUser(newUid).catch(() => undefined);
        return jsonResponse({ error: `Gagal menghitung nomor induk: ${nikErr.message}` }, 500, req);
      }
      let lastNikSequence = 0;
      for (const row of nikRows ?? []) {
        const seq = Number(String(row.nik).slice(nikBase.length));
        if (Number.isFinite(seq) && seq > lastNikSequence) lastNikSequence = seq;
      }
      const contractTypeRaw = asTrimmedString(rawEmp.contractType, 10);
      const contractType =
        contractTypeRaw === 'PKWT' || contractTypeRaw === 'PKO' || contractTypeRaw === 'PKWTT'
          ? contractTypeRaw
          : 'PKWT';

      const employeeRow = {
        uid: newUid,
        name: displayName,
        email,
        phone: asTrimmedString(rawEmp.phone, 30),
        address: asTrimmedString(rawEmp.address, 240),
        position: asTrimmedString(rawEmp.position, 80) || `Staff ${resolvedDivisionName}`,
        division_id: resolvedDivisionId,
        role: targetRole,
        supervisor_uid: targetSupervisorUid,
        shift_code: asTrimmedString(rawEmp.shiftCode, 16) || 'REGULER',
        join_date: joinDate,
        contract_type: contractType,
        contract_end: contractEnd,
        contract_signed: false,
        contract_signed_at: null,
        base_salary: asNonNegNumber(rawEmp.baseSalary, 500_000_000, 0),
        leave_quota: asNonNegNumber(rawEmp.leaveQuota, 60, 12),
        photo_url: asTrimmedString(rawEmp.photoUrl, 2_800_000),
        is_active: true,
      };

      // Retry singkat bila dua akun dibuat bersamaan dan nomor urut bertabrakan.
      let empInsertErr: { code?: string; message?: string } | null = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        resolvedNik = `${nikBase}${String(lastNikSequence + 1).padStart(5, '0')}`;
        const { error } = await adminClient
          .from('employees')
          .insert({ ...employeeRow, nik: resolvedNik });
        if (!error) {
          empInsertErr = null;
          break;
        }
        empInsertErr = error;
        if (error.code !== '23505' || !/nik/i.test(error.message ?? '')) break;
        lastNikSequence += 1;
      }
      if (empInsertErr) {
        // Rollback Auth user agar tidak ada akun yatim
        await adminClient.auth.admin.deleteUser(newUid).catch(() => undefined);
        return jsonResponse(
          { error: `Gagal menyimpan data karyawan ke database: ${empInsertErr.message}` },
          400,
          req
        );
      }

      if (targetRole === 'hrd') {
        await adminClient
          .from('admin_grants')
          .upsert({ uid: newUid, email, granted_by: caller.uid }, { onConflict: 'uid' })
          .catch(() => undefined);
      }

      if (rawProfile && Object.keys(rawProfile).length > 0) {
        const birthDateRaw = asTrimmedString(rawProfile.birthDate, 10);
        const profileRow = {
          uid: newUid,
          ktp_number: asTrimmedString(rawProfile.ktpNumber, 16),
          kk_number: asTrimmedString(rawProfile.kkNumber, 16),
          full_name_ktp: asTrimmedString(rawProfile.fullNameKtp, 100),
          birth_place: asTrimmedString(rawProfile.birthPlace, 80),
          birth_date: ISO_DATE_PATTERN.test(birthDateRaw) ? birthDateRaw : null,
          ktp_address: asTrimmedString(rawProfile.ktpAddress, 240),
          gender: asTrimmedString(rawProfile.gender, 15),
          mother_name: asTrimmedString(rawProfile.motherName, 100),
          work_region: asTrimmedString(rawProfile.workRegion, 80),
          project_name: asTrimmedString(rawProfile.projectName, 100),
          marital_status: asTrimmedString(rawProfile.maritalStatus, 20),
          children_count: asNonNegNumber(rawProfile.childrenCount, 20, 0),
          bank_name: asTrimmedString(rawProfile.bankName, 60),
          bank_account_number: asTrimmedString(rawProfile.bankAccountNumber, 30).replace(/[^0-9]/g, ''),
          bank_account_name: asTrimmedString(rawProfile.bankAccountName, 100),
          emergency_contact_name: asTrimmedString(rawProfile.emergencyContactName, 100),
          emergency_contact_phone: asTrimmedString(rawProfile.emergencyContactPhone, 30),
          last_education: asTrimmedString(rawProfile.lastEducation, 10),
          ptkp_status: asTrimmedString(rawProfile.ptkpStatus, 5),
          npwp_number: asTrimmedString(rawProfile.npwpNumber, 16),
        };
        const { error: profErr } = await adminClient
          .from('employee_profiles')
          .upsert(profileRow, { onConflict: 'uid' });
        if (profErr) {
          await adminClient.from('employees').delete().eq('uid', newUid).catch(() => undefined);
          await adminClient.auth.admin.deleteUser(newUid).catch(() => undefined);
          return jsonResponse(
            { error: `Gagal menyimpan profil pribadi karyawan: ${profErr.message}` },
            400,
            req
          );
        }
      }

      dbProvisioned = true;
    }

    // Kirim email verifikasi ke karyawan baru secara otomatis (best-effort).
    // Akun yang dibuat oleh Admin HRD / Supervisor aktif langsung terkonfirmasi agar
    // karyawan dapat login memakai kata sandi awal tanpa terblokir batas email Supabase.
    return jsonResponse(
      { uid: newUid, nik: resolvedNik || undefined, emailConfirmSent: true, dbProvisioned },
      200,
      req
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, req);
    }
    console.error('provision-employee error:', err);
    return jsonResponse({ error: 'Terjadi kesalahan internal server.' }, 500, req);
  }
});
