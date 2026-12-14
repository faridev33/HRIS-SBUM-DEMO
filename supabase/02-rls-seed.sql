-- =============================================================================
-- SUPABASE SETUP: SEED DATA, REALTIME & ROW LEVEL SECURITY (24 TABEL)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Emas
-- Jalankan file ini di Supabase SQL Editor SETELAH menjalankan database_schema.sql
-- =============================================================================

-- =============================================================================
-- 1. SEED DATA AWAL (MASTER & PENGATURAN DEFAULT)
-- =============================================================================

INSERT INTO divisions (id, name, allow_shift_swap) VALUES
  ('div-hrd', 'HRD', FALSE),
  ('div-sec', 'Security', TRUE),
  ('div-cs', 'Cleaning Service', TRUE),
  ('div-ops', 'Operasional', TRUE),
  ('div-fin', 'Keuangan', FALSE)
ON CONFLICT (name) DO NOTHING;

INSERT INTO shift_templates (code, name, label, start_time, end_time) VALUES
  ('REGULER', 'Reguler', 'Reguler (08:00 - 17:00)', '08:00', '17:00'),
  ('PAGI', 'Pagi', 'Shift Pagi (06:00 - 14:00)', '06:00', '14:00'),
  ('SIANG', 'Siang', 'Shift Siang (14:00 - 22:00)', '14:00', '22:00'),
  ('MALAM', 'Malam', 'Shift Malam (22:00 - 06:00)', '22:00', '06:00'),
  ('SECURITY24', 'Security 24 Jam', 'Security 24 Jam', '07:00', '07:00')
ON CONFLICT (code) DO NOTHING;

INSERT INTO attendance_locations (id, name, lat, lng, radius_meters, enforce_radius, is_active)
VALUES ('loc-default', 'Kantor Pusat PT Sinar Bunga Emas', -6.2000000, 106.8166667, 100, TRUE, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO payroll_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO invoice_settings (id, vendor_name)
VALUES (1, 'PT Sinar Bunga Emas')
ON CONFLICT (id) DO NOTHING;

-- =============================================================================
-- 2. AKTIFKAN SUPABASE REALTIME
-- =============================================================================

ALTER PUBLICATION supabase_realtime ADD TABLE
  divisions,
  shift_templates,
  division_shift_rules,
  attendance_locations,
  employees,
  employee_profiles,
  employee_documents,
  employee_contracts,
  contract_templates,
  schedules,
  attendance_records,
  leave_requests,
  overtime_requests,
  shift_swap_requests,
  exit_clearance_requests,
  exit_clearance_items,
  todo_tasks,
  payroll_settings,
  salary_acuan_templates,
  payslip_components,
  user_payroll_configs,
  invoice_settings;

-- =============================================================================
-- 3. AKTIFKAN ROW LEVEL SECURITY (RLS) PADA SELURUH 24 TABEL
-- =============================================================================

ALTER TABLE divisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE division_shift_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE contract_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE overtime_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_swap_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE exit_clearance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE exit_clearance_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE todo_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_acuan_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE payslip_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_payroll_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE payslips ENABLE ROW LEVEL SECURITY;
ALTER TABLE payslip_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_period_incomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_payouts ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 4. HELPER FUNCTIONS RBAC (PADANAN firestore.rules)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_verified_user()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL
    AND (
      COALESCE((auth.jwt() ->> 'email_verified')::boolean, FALSE) IS TRUE
      OR COALESCE((auth.jwt() -> 'user_metadata' ->> 'email_verified')::boolean, FALSE) IS TRUE
      OR EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE u.id = auth.uid()
          AND u.email_confirmed_at IS NOT NULL
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_bootstrap_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_verified_user()
    AND lower(COALESCE(auth.jwt() ->> 'email', '')) = 'admin@demo.sbe.local';
$$;

CREATE OR REPLACE FUNCTION public.is_active_employee()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_verified_user() AND EXISTS (
    SELECT 1
    FROM public.employees e
    WHERE e.uid = auth.uid()::text
      AND e.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_bootstrap_admin()
    OR (
      public.is_verified_user() AND (
        EXISTS (
          SELECT 1
          FROM public.employees e
          JOIN public.divisions d ON d.id = e.division_id
          WHERE e.uid = auth.uid()::text
            AND e.is_active = TRUE
            AND e.role = 'hrd'
            AND d.name = 'HRD'
        )
        OR EXISTS (
          SELECT 1
          FROM public.admin_grants g
          LEFT JOIN public.employees e ON e.uid = g.uid
          WHERE g.uid = auth.uid()::text
            AND (e.uid IS NULL OR e.is_active = TRUE)
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_supervisor_of(target_uid TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_active_employee() AND EXISTS (
    SELECT 1
    FROM public.employees sup
    JOIN public.employees emp ON emp.uid = target_uid
    WHERE sup.uid = auth.uid()::text
      AND sup.role = 'supervisor'
      AND emp.supervisor_uid = sup.uid
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_supervisor_in_division(target_division_id TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_active_employee() AND EXISTS (
    SELECT 1
    FROM public.employees sup
    WHERE sup.uid = auth.uid()::text
      AND sup.role = 'supervisor'
      AND sup.division_id = target_division_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_supervisor_any()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_active_employee() AND EXISTS (
    SELECT 1
    FROM public.employees sup
    WHERE sup.uid = auth.uid()::text
      AND sup.role = 'supervisor'
  );
$$;

-- =============================================================================
-- 5. RLS POLICIES — KELOMPOK 1: MASTER & ORGANISASI
-- =============================================================================

-- divisions
CREATE POLICY "divisions_read" ON divisions FOR SELECT USING (
  public.is_active_employee() OR public.is_admin()
);
CREATE POLICY "divisions_admin_write" ON divisions FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- shift_templates
CREATE POLICY "shift_templates_read" ON shift_templates FOR SELECT USING (
  public.is_active_employee() OR public.is_admin()
);
CREATE POLICY "shift_templates_admin_write" ON shift_templates FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());
CREATE POLICY "shift_templates_supervisor_insert" ON shift_templates FOR INSERT WITH CHECK (
  is_custom = TRUE AND public.is_active_supervisor_any()
);
CREATE POLICY "shift_templates_supervisor_update" ON shift_templates FOR UPDATE USING (
  is_custom = TRUE AND public.is_active_supervisor_any()
) WITH CHECK (
  is_custom = TRUE AND public.is_active_supervisor_any()
);

-- division_shift_rules
CREATE POLICY "division_shift_rules_read" ON division_shift_rules FOR SELECT USING (
  public.is_active_employee() OR public.is_admin()
);
CREATE POLICY "division_shift_rules_admin_write" ON division_shift_rules FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());
CREATE POLICY "division_shift_rules_supervisor_write" ON division_shift_rules FOR INSERT WITH CHECK (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.uid = auth.uid()::text
      AND e.is_active = TRUE
      AND e.role = 'supervisor'
      AND e.division_id = division_shift_rules.division_id
  )
);
CREATE POLICY "division_shift_rules_supervisor_update" ON division_shift_rules FOR UPDATE USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.uid = auth.uid()::text
      AND e.is_active = TRUE
      AND e.role = 'supervisor'
      AND e.division_id = division_shift_rules.division_id
  )
) WITH CHECK (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.uid = auth.uid()::text
      AND e.is_active = TRUE
      AND e.role = 'supervisor'
      AND e.division_id = division_shift_rules.division_id
  )
);
CREATE POLICY "division_shift_rules_supervisor_delete" ON division_shift_rules FOR DELETE USING (
  public.is_admin() OR public.is_active_supervisor_in_division(division_id)
);

-- attendance_locations
CREATE POLICY "attendance_locations_read" ON attendance_locations FOR SELECT USING (
  public.is_active_employee() OR public.is_admin()
);
CREATE POLICY "attendance_locations_admin_write" ON attendance_locations FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- =============================================================================
-- 6. RLS POLICIES — KELOMPOK 2: KEPEGAWAIAN, AKSES & DOKUMEN
-- =============================================================================

-- employees
CREATE POLICY "employees_select" ON employees FOR SELECT USING (
  public.is_admin()
  OR uid = auth.uid()::text
  OR public.is_supervisor_of(uid)
);
CREATE POLICY "employees_admin_write" ON employees FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());
CREATE POLICY "employees_supervisor_insert" ON employees FOR INSERT WITH CHECK (
  role = 'employee'
  AND supervisor_uid = auth.uid()::text
  AND public.is_active_supervisor_in_division(division_id)
);
CREATE POLICY "employees_supervisor_update" ON employees FOR UPDATE USING (
  public.is_supervisor_of(uid)
) WITH CHECK (
  public.is_supervisor_of(uid)
  AND role = 'employee'
  AND supervisor_uid = auth.uid()::text
  AND public.is_active_supervisor_in_division(division_id)
);

-- admin_grants (hanya admin HRD)
CREATE POLICY "admin_grants_admin_only" ON admin_grants FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- employee_profiles (PII sensitif: pemilik + HRD + supervisor bawahan langsung)
CREATE POLICY "employee_profiles_select" ON employee_profiles FOR SELECT USING (
  public.is_admin()
  OR (public.is_active_employee() AND uid = auth.uid()::text)
  OR public.is_supervisor_of(uid)
);
CREATE POLICY "employee_profiles_upsert_own" ON employee_profiles FOR INSERT WITH CHECK (
  public.is_admin()
  OR (public.is_active_employee() AND uid = auth.uid()::text)
  OR public.is_supervisor_of(uid)
);
CREATE POLICY "employee_profiles_update_own" ON employee_profiles FOR UPDATE USING (
  public.is_admin()
  OR (public.is_active_employee() AND uid = auth.uid()::text)
  OR public.is_supervisor_of(uid)
) WITH CHECK (
  public.is_admin()
  OR (public.is_active_employee() AND uid = auth.uid()::text)
  OR public.is_supervisor_of(uid)
);
CREATE POLICY "employee_profiles_admin_delete" ON employee_profiles FOR DELETE USING (
  public.is_admin()
);

-- employee_documents (KTP / KK: pemilik + HRD + supervisor bawahan langsung)
CREATE POLICY "employee_documents_select" ON employee_documents FOR SELECT USING (
  public.is_admin()
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
  OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "employee_documents_insert_own" ON employee_documents FOR INSERT WITH CHECK (
  public.is_admin()
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
  OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "employee_documents_update" ON employee_documents FOR UPDATE USING (
  public.is_admin()
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
  OR public.is_supervisor_of(employee_uid)
) WITH CHECK (
  public.is_admin()
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
  OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "employee_documents_admin_delete" ON employee_documents FOR DELETE USING (
  public.is_admin() OR public.is_supervisor_of(employee_uid)
);

-- employee_contracts
-- Karyawan hanya membaca kontrak miliknya. Penulisan tetap khusus Admin HRD;
-- persetujuan + coretan TTD karyawan masuk lewat RPC SECURITY DEFINER
-- submit_my_contract_signature() di 16-contract-templates-and-signatures.sql.
CREATE POLICY "employee_contracts_select" ON employee_contracts FOR SELECT USING (
  public.is_admin() OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
);
CREATE POLICY "employee_contracts_admin_write" ON employee_contracts FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- contract_templates
CREATE POLICY "contract_templates_select" ON contract_templates FOR SELECT USING (
  public.is_admin()
);
CREATE POLICY "contract_templates_admin_write" ON contract_templates FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- =============================================================================
-- 7. RLS POLICIES — KELOMPOK 3: OPERASIONAL PRESENSI & JADWAL
-- =============================================================================

-- schedules
-- CATATAN KINERJA: policy ini dievaluasi per baris saat SELECT. Memakai
-- public.is_supervisor_of(employee_uid) berarti SATU panggilan fungsi
-- SECURITY DEFINER per baris; dengan ±12 ribu baris jadwal, query biasa
-- aplikasi (.order('id').range(0,999)) melewati statement timeout 8 detik dan
-- gagal HTTP 500 untuk supervisor/karyawan. Karena itu bagian yang tidak
-- bergantung baris dibungkus subquery skalar (dievaluasi sekali sebagai
-- InitPlan) dan bagian yang bergantung baris memakai IN (subquery).
CREATE POLICY "schedules_select" ON schedules FOR SELECT USING (
  (SELECT public.is_admin())
  OR ((SELECT public.is_active_employee()) AND employee_uid = auth.uid()::text)
  OR (
    (SELECT public.is_active_employee())
    AND employee_uid IN (
      SELECT e.uid
      FROM public.employees e
      JOIN public.employees sup ON sup.uid = auth.uid()::text
      WHERE sup.role = 'supervisor' AND sup.is_active = TRUE AND e.supervisor_uid = sup.uid
    )
  )
);
CREATE POLICY "schedules_supervisor_insert" ON schedules FOR INSERT WITH CHECK (
  public.is_admin() OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "schedules_supervisor_update" ON schedules FOR UPDATE USING (
  public.is_admin() OR public.is_supervisor_of(employee_uid)
) WITH CHECK (
  public.is_admin() OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "schedules_admin_delete" ON schedules FOR DELETE USING (
  public.is_admin()
);

-- attendance_records
-- CATATAN KINERJA: sama seperti schedules_select. is_supervisor_of() dipanggil
-- per baris presensi (±12 ribu baris) sehingga query presensi supervisor/
-- karyawan melewati timeout 8 detik. Subquery skalar = InitPlan (sekali), IN
-- (subquery) = hashed subplan (sekali), sisa perbandingan per baris jadi murah.
CREATE POLICY "attendance_select" ON attendance_records FOR SELECT USING (
  (SELECT public.is_admin())
  OR ((SELECT public.is_active_employee()) AND employee_uid = auth.uid()::text)
  OR (
    (SELECT public.is_active_employee())
    AND employee_uid IN (
      SELECT e.uid
      FROM public.employees e
      JOIN public.employees sup ON sup.uid = auth.uid()::text
      WHERE sup.role = 'supervisor' AND sup.is_active = TRUE AND e.supervisor_uid = sup.uid
    )
  )
);
CREATE POLICY "attendance_insert_own" ON attendance_records FOR INSERT WITH CHECK (
  public.is_admin() OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
);
CREATE POLICY "attendance_update" ON attendance_records FOR UPDATE USING (
  public.is_admin()
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
  OR public.is_supervisor_of(employee_uid)
) WITH CHECK (
  public.is_admin()
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
  OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "attendance_admin_delete" ON attendance_records FOR DELETE USING (
  public.is_admin()
);

-- =============================================================================
-- 8. RLS POLICIES — KELOMPOK 4: PENGAJUAN & TUGAS
-- =============================================================================
-- leave_requests
CREATE POLICY "leave_select" ON leave_requests FOR SELECT USING (
  public.is_admin()
  OR (public.is_active_employee() AND (employee_uid = auth.uid()::text OR backup_uid = auth.uid()::text))
  OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "leave_insert_own" ON leave_requests FOR INSERT WITH CHECK (
  public.is_admin() OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
);
CREATE POLICY "leave_update" ON leave_requests FOR UPDATE USING (
  public.is_admin()
  OR public.is_supervisor_of(employee_uid)
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text AND status = 'Menunggu')
);
CREATE POLICY "leave_admin_delete" ON leave_requests FOR DELETE USING (
  public.is_admin()
);

-- overtime_requests
CREATE POLICY "overtime_select" ON overtime_requests FOR SELECT USING (
  public.is_admin()
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
  OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "overtime_insert_own" ON overtime_requests FOR INSERT WITH CHECK (
  public.is_admin() OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
);
CREATE POLICY "overtime_update" ON overtime_requests FOR UPDATE USING (
  public.is_admin()
  OR public.is_supervisor_of(employee_uid)
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text AND status = 'Menunggu')
);
CREATE POLICY "overtime_admin_delete" ON overtime_requests FOR DELETE USING (
  public.is_admin()
);

-- shift_swap_requests
CREATE POLICY "swap_select" ON shift_swap_requests FOR SELECT USING (
  public.is_admin()
  OR (public.is_active_employee() AND (employee_uid = auth.uid()::text OR target_uid = auth.uid()::text))
  OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "swap_insert_own" ON shift_swap_requests FOR INSERT WITH CHECK (
  public.is_admin() OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
);
CREATE POLICY "swap_update" ON shift_swap_requests FOR UPDATE USING (
  public.is_admin()
  OR public.is_supervisor_of(employee_uid)
  OR (public.is_active_employee() AND (employee_uid = auth.uid()::text OR target_uid = auth.uid()::text))
);
CREATE POLICY "swap_admin_delete" ON shift_swap_requests FOR DELETE USING (
  public.is_admin()
);

-- exit_clearance_requests
CREATE POLICY "exit_select" ON exit_clearance_requests FOR SELECT USING (
  public.is_admin()
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
  OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "exit_insert_own" ON exit_clearance_requests FOR INSERT WITH CHECK (
  public.is_admin() OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
);
CREATE POLICY "exit_admin_update_delete" ON exit_clearance_requests FOR UPDATE USING (
  public.is_admin() OR public.is_supervisor_of(employee_uid)
);
CREATE POLICY "exit_admin_delete" ON exit_clearance_requests FOR DELETE USING (
  public.is_admin()
);

-- exit_clearance_items
CREATE POLICY "exit_items_select" ON exit_clearance_items FOR SELECT USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM exit_clearance_requests r
    WHERE r.id = exit_request_id
      AND ((public.is_active_employee() AND r.employee_uid = auth.uid()::text) OR public.is_supervisor_of(r.employee_uid))
  )
);
CREATE POLICY "exit_items_write" ON exit_clearance_items FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- todo_tasks
CREATE POLICY "todo_select" ON todo_tasks FOR SELECT USING (
  public.is_admin()
  OR (public.is_active_employee() AND (assigned_to_uid = auth.uid()::text OR assigned_by_uid = auth.uid()::text))
  OR public.is_supervisor_of(assigned_to_uid)
);
CREATE POLICY "todo_insert" ON todo_tasks FOR INSERT WITH CHECK (
  public.is_admin() OR public.is_supervisor_of(assigned_to_uid)
);
CREATE POLICY "todo_update" ON todo_tasks FOR UPDATE USING (
  public.is_admin()
  OR public.is_supervisor_of(assigned_to_uid)
  OR (public.is_active_employee() AND assigned_to_uid = auth.uid()::text)
);
CREATE POLICY "todo_delete" ON todo_tasks FOR DELETE USING (
  public.is_admin()
);

-- =============================================================================
-- 9. RLS POLICIES — KELOMPOK 5: PAYROLL & INVOICE
-- =============================================================================

-- payroll_settings
CREATE POLICY "payroll_settings_read" ON payroll_settings FOR SELECT USING (
  public.is_active_employee() OR public.is_admin()
);
CREATE POLICY "payroll_settings_admin" ON payroll_settings FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- salary_acuan_templates (khusus HRD)
CREATE POLICY "salary_acuan_admin" ON salary_acuan_templates FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- payslip_components
CREATE POLICY "payslip_components_read" ON payslip_components FOR SELECT USING (
  public.is_admin()
  OR (
    public.is_active_employee() AND (
      scope = 'global'
      OR employee_uid = auth.uid()::text
      OR (
        scope = 'division'
        AND division_id = (
          SELECT e.division_id FROM public.employees e WHERE e.uid = auth.uid()::text
        )
      )
    )
  )
);
CREATE POLICY "payslip_components_admin" ON payslip_components FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- user_payroll_configs
CREATE POLICY "user_payroll_configs_read" ON user_payroll_configs FOR SELECT USING (
  public.is_admin() OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
);
CREATE POLICY "user_payroll_configs_admin" ON user_payroll_configs FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- employee_period_incomes (THR/bonus/insentif): HRD kelola, karyawan hanya lihat miliknya.
CREATE POLICY "period_incomes_admin" ON employee_period_incomes FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());
CREATE POLICY "period_incomes_read_own" ON employee_period_incomes FOR SELECT USING (
  public.is_active_employee() AND employee_uid = auth.uid()::text
);

-- payroll_payouts (bukti transfer bulanan): HRD kelola, karyawan lihat miliknya.
CREATE POLICY "payroll_payouts_admin" ON payroll_payouts FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());
CREATE POLICY "payroll_payouts_read_own" ON payroll_payouts FOR SELECT USING (
  public.is_active_employee() AND employee_uid = auth.uid()::text
);

-- payroll_payout_audit (riwayat pencatatan/perubahan/penghapusan): HRD saja.
ALTER TABLE payroll_payout_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payroll_payout_audit_admin" ON payroll_payout_audit FOR SELECT USING (
  public.is_admin()
);

-- invoice_settings (khusus HRD)
CREATE POLICY "invoice_settings_admin" ON invoice_settings FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- payslips & payslip_line_items
CREATE POLICY "payslips_select" ON payslips FOR SELECT USING (
  public.is_admin() OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
);
CREATE POLICY "payslips_admin_write" ON payslips FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

CREATE POLICY "payslip_line_items_select" ON payslip_line_items FOR SELECT USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM payslips p
    WHERE p.id = payslip_id
      AND public.is_active_employee()
      AND p.employee_uid = auth.uid()::text
  )
);
CREATE POLICY "payslip_line_items_admin_write" ON payslip_line_items FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

-- =============================================================================
-- 15. TAMBAHAN KEBIJAKAN UNTUK APLIKASI ANDROID (SUPERVISOR)
-- Lihat juga `supabase_migrasi_rls_android.sql` untuk instalasi yang sudah jalan.
-- =============================================================================

-- Tugas: supervisor boleh menghapus tugas bawahannya.
DROP POLICY IF EXISTS "todo_delete_supervisor" ON public.todo_tasks;
CREATE POLICY "todo_delete_supervisor" ON public.todo_tasks FOR DELETE USING (
  public.is_admin() OR public.is_supervisor_of(assigned_to_uid)
);

-- Jadwal: supervisor boleh menghapus jadwal bawahannya.
DROP POLICY IF EXISTS "schedules_supervisor_delete" ON public.schedules;
CREATE POLICY "schedules_supervisor_delete" ON public.schedules FOR DELETE USING (
  public.is_admin() OR public.is_supervisor_of(employee_uid)
);

-- Presensi: supervisor boleh menulis presensi terbantu untuk bawahannya.
DROP POLICY IF EXISTS "attendance_insert_supervisor" ON public.attendance_records;
CREATE POLICY "attendance_insert_supervisor" ON public.attendance_records FOR INSERT WITH CHECK (
  public.is_admin()
  OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
  OR public.is_supervisor_of(employee_uid)
);

-- Realtime untuk tabel yang belum masuk publikasi.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'admin_grants'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_grants;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'employee_period_incomes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.employee_period_incomes;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'payroll_payouts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.payroll_payouts;
  END IF;
END $$;
