-- =============================================================================
-- SETUP SKEMA LENGKAP — Presensi, HRIS, Payroll & Invoice PT Sinar Bunga Mas
-- Gabungan berurutan dari supabase/01..19 + 22 (TANPA 04 akun demo & 09 cron push).
--
-- Cara pakai:
--   1. Supabase Dashboard -> SQL Editor -> New query
--   2. Tempel SELURUH isi berkas ini, tekan Run (sekali jalan)
--   3. Jalankan "NOTIFY pgrst, 'reload schema';" di query baru
--   4. Verifikasi: node scripts/check-schema.mjs --url <url> --key <key>
--
-- Berkas terpisah (sengaja TIDAK digabung):
--   supabase/04-demo-accounts.sql  -> 50-70 akun + data demo (371 KB, jalankan sendiri)
--   supabase/09-push-cron.sql      -> cron send-push (butuh pg_cron, pg_net, Vault)
--   supabase/22-login-directory.sql-> sudah ikut di bawah (kartu login = isi database)
--
-- Skema ini dibuat untuk database KOSONG. Berkas 01 memakai CREATE TABLE tanpa
-- IF NOT EXISTS, jadi jangan dijalankan dua kali di project yang sama.
--
-- Dibangkitkan oleh scripts/make-setup-sql.mjs (npm run setup:sql) — jangan
-- disunting manual.
-- =============================================================================


-- #############################################################################
-- ### 01-schema.sql
-- #############################################################################

-- =============================================================================
-- RANCANGAN SKEMA DATABASE RELASIONAL (PostgreSQL 15+)
-- Sistem Presensi, HRIS, Payroll & Invoice Outsourcing — PT Sinar Bunga Emas
-- Sumber model domain: frontend/src/types/hris.ts & frontend/src/context/HrisContext.tsx
-- =============================================================================

-- Ekstensi opsional untuk UUID jika diperlukan
-- CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =============================================================================
-- 1. MASTER & ORGANISASI
-- =============================================================================

CREATE TABLE divisions (
    id              VARCHAR(36) PRIMARY KEY,
    name            VARCHAR(32) NOT NULL UNIQUE,
    allow_shift_swap BOOLEAN NOT NULL DEFAULT TRUE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_division_name_len CHECK (char_length(name) >= 2)
);

CREATE TABLE shift_templates (
    code              VARCHAR(16) PRIMARY KEY,
    name              VARCHAR(60) NOT NULL,
    label             VARCHAR(80) NOT NULL,
    start_time        TIME NOT NULL,
    end_time          TIME NOT NULL,
    tolerance_minutes INTEGER NOT NULL DEFAULT 15 CHECK (tolerance_minutes >= 0),
    early_out_minutes INTEGER NOT NULL DEFAULT 15 CHECK (early_out_minutes >= 0),
    late_out_minutes  INTEGER NOT NULL DEFAULT 15 CHECK (late_out_minutes >= 0),
    is_custom         BOOLEAN NOT NULL DEFAULT FALSE,
    is_hidden         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_shift_code_format CHECK (code ~ '^[A-Z0-9][A-Z0-9_]*[A-Z0-9]$')
);

CREATE TABLE division_shift_rules (
    id                VARCHAR(36) PRIMARY KEY,
    division_id       VARCHAR(36) NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
    shift_code        VARCHAR(16) NOT NULL REFERENCES shift_templates(code) ON DELETE RESTRICT,
    is_default        BOOLEAN NOT NULL DEFAULT FALSE,
    custom_start_time TIME,
    custom_end_time   TIME,
    early_in_minutes  INTEGER CHECK (early_in_minutes >= 0),
    late_in_minutes   INTEGER CHECK (late_in_minutes >= 0),
    early_out_minutes INTEGER CHECK (early_out_minutes >= 0),
    late_out_minutes  INTEGER CHECK (late_out_minutes >= 0),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_division_shift UNIQUE (division_id, shift_code)
);

CREATE TABLE attendance_locations (
    id            VARCHAR(36) PRIMARY KEY,
    name          VARCHAR(160) NOT NULL,
    lat           NUMERIC(10, 7) NOT NULL CHECK (lat BETWEEN -90 AND 90),
    lng           NUMERIC(10, 7) NOT NULL CHECK (lng BETWEEN -180 AND 180),
    radius_meters INTEGER NOT NULL DEFAULT 100 CHECK (radius_meters BETWEEN 10 AND 300),
    enforce_radius BOOLEAN NOT NULL DEFAULT TRUE,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by    VARCHAR(100),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 2. KEPEGAWAIAN, AKSES & DOKUMEN
-- =============================================================================

CREATE TABLE employees (
    uid                      VARCHAR(128) PRIMARY KEY,
    nik                      VARCHAR(24) NOT NULL UNIQUE,
    name                     VARCHAR(100) NOT NULL,
    email                    VARCHAR(120) NOT NULL UNIQUE,
    phone                    VARCHAR(30) NOT NULL DEFAULT '',
    address                  VARCHAR(240) NOT NULL DEFAULT '',
    position                 VARCHAR(80) NOT NULL,
    division_id              VARCHAR(36) NOT NULL REFERENCES divisions(id) ON DELETE RESTRICT,
    role                     VARCHAR(16) NOT NULL CHECK (role IN ('hrd', 'supervisor', 'employee')),
    supervisor_uid           VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    shift_code               VARCHAR(16) NOT NULL REFERENCES shift_templates(code) ON DELETE RESTRICT,
    join_date                DATE NOT NULL,
    contract_type            VARCHAR(10) NOT NULL CHECK (contract_type IN ('PKWT', 'PKO', 'PKWTT')),
    contract_end             DATE NOT NULL,
    contract_signed          BOOLEAN NOT NULL DEFAULT FALSE,
    contract_signed_at       TIMESTAMPTZ,
    base_salary              NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
    leave_quota              INTEGER NOT NULL DEFAULT 12 CHECK (leave_quota >= 0),
    photo_url                TEXT NOT NULL DEFAULT '',
    is_active                BOOLEAN NOT NULL DEFAULT TRUE,
    -- true = bebas presensi (tidak perlu absen); menu Presensi disembunyikan & gaji penuh.
    attendance_exempt        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_nik_format CHECK (nik ~ '^[A-Z0-9\-]{3,24}$'),
    CONSTRAINT chk_no_self_supervisor CHECK (supervisor_uid IS NULL OR supervisor_uid <> uid),
    -- R2 object key (<300 chars) atau fallback Data URL maksimal 2 MiB (~2.800.000 char Base64)
    CONSTRAINT chk_employee_photo_url_size CHECK (char_length(photo_url) <= 2800000)
);

CREATE TABLE admin_grants (
    uid        VARCHAR(128) PRIMARY KEY REFERENCES employees(uid) ON DELETE CASCADE,
    email      VARCHAR(120) NOT NULL,
    granted_by VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE employee_profiles (
    uid                     VARCHAR(128) PRIMARY KEY REFERENCES employees(uid) ON DELETE CASCADE,
    ktp_number              VARCHAR(16) NOT NULL DEFAULT '' CHECK (ktp_number = '' OR ktp_number ~ '^[0-9]{16}$'),
    kk_number               VARCHAR(16) NOT NULL DEFAULT '' CHECK (kk_number = '' OR kk_number ~ '^[0-9]{16}$'),
    full_name_ktp           VARCHAR(100) NOT NULL DEFAULT '',
    birth_place             VARCHAR(80) NOT NULL DEFAULT '',
    birth_date              DATE,
    ktp_address             VARCHAR(240) NOT NULL DEFAULT '',
    gender                  VARCHAR(15) NOT NULL DEFAULT '' CHECK (gender IN ('', 'Laki-laki', 'Perempuan')),
    mother_name             VARCHAR(100) NOT NULL DEFAULT '',
    work_region             VARCHAR(80) NOT NULL DEFAULT '',
    project_name            VARCHAR(100) NOT NULL DEFAULT '',
    marital_status          VARCHAR(20) NOT NULL DEFAULT '' CHECK (marital_status IN ('', 'Belum Menikah', 'Menikah', 'Cerai Hidup', 'Cerai Mati')),
    -- NULL = jumlah anak belum diisi HRD; 0 = benar-benar tanpa tanggungan anak.
    children_count          INTEGER CHECK (children_count IS NULL OR children_count BETWEEN 0 AND 20),
    -- Jumlah tanggungan keluarga selain anak (orang tua/adik); total tanggungan dibatasi 3 oleh kode.
    dependents_others       INTEGER NOT NULL DEFAULT 0 CHECK (dependents_others BETWEEN 0 AND 20),
    -- Kapan data keluarga (status pernikahan + tanggungan) dikonfirmasi HRD.
    family_verified_at      TIMESTAMPTZ,
    bank_name               VARCHAR(60) NOT NULL DEFAULT '',
    bank_account_number     VARCHAR(30) NOT NULL DEFAULT '' CHECK (bank_account_number ~ '^[0-9]*$'),
    bank_account_name       VARCHAR(100) NOT NULL DEFAULT '',
    emergency_contact_name  VARCHAR(100) NOT NULL DEFAULT '',
    emergency_contact_phone VARCHAR(30) NOT NULL DEFAULT '',
    last_education          VARCHAR(10) NOT NULL DEFAULT '' CHECK (last_education IN ('', 'SD', 'SMP', 'SMA/SMK', 'D3', 'S1', 'S2', 'S3')),
    ptkp_status             VARCHAR(5) NOT NULL DEFAULT '' CHECK (ptkp_status IN ('', 'TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3')),
    -- Skema PTKP: 'otomatis' (turunan status pernikahan + tanggungan), 'TK'/'K' manual,
    -- 'MT' bagi karyawati menikah yang memilih penghasilan digabung suami.
    ptkp_scheme             VARCHAR(12) NOT NULL DEFAULT 'otomatis' CHECK (ptkp_scheme IN ('otomatis', 'K', 'TK', 'MT')),
    -- Status pegawai untuk memilih metode PPh 21: TER bulanan (pegawai tetap) atau Pasal 17.
    tax_employment_status   VARCHAR(16) NOT NULL DEFAULT 'tetap' CHECK (tax_employment_status IN ('tetap', 'tidak_tetap', 'bukan_pegawai')),
    npwp_number             VARCHAR(16) NOT NULL DEFAULT '' CHECK (npwp_number = '' OR npwp_number ~ '^[0-9]{15,16}$'),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE employee_documents (
    id                VARCHAR(140) PRIMARY KEY,
    employee_uid      VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    kind              VARCHAR(10) NOT NULL CHECK (kind IN ('ktp', 'kk')),
    file_url          TEXT NOT NULL,
    validation_status VARCHAR(16) NOT NULL DEFAULT 'Menunggu' CHECK (validation_status IN ('Menunggu', 'Valid', 'Ditolak')),
    validation_notes  VARCHAR(300) NOT NULL DEFAULT '',
    validated_by      VARCHAR(120) NOT NULL DEFAULT '',
    validated_at      TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_employee_doc_kind UNIQUE (employee_uid, kind),
    -- R2 object key (<300 chars) atau fallback Data URL KTP/KK maksimal 2 MiB (~2.800.000 char Base64)
    CONSTRAINT chk_employee_doc_file_url_size CHECK (char_length(file_url) <= 2800000)
);

-- Template PKO/PKWT/PKWTT yang dibuat HRD dan dapat disebarkan ke banyak karyawan.
CREATE TABLE contract_templates (
    id              VARCHAR(128) PRIMARY KEY,
    title           VARCHAR(160) NOT NULL,
    contract_type   VARCHAR(10) NOT NULL CHECK (contract_type IN ('PKWT', 'PKO', 'PKWTT')),
    contract_number VARCHAR(80) NOT NULL,
    intro_text      TEXT NOT NULL,
    clauses         JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes           VARCHAR(500) NOT NULL DEFAULT '',
    created_by      VARCHAR(120) NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Satu baris per karyawan: dokumen yang disebarkan HRD (snapshot template),
-- status persetujuan "sudah membaca & setuju", dan coretan tanda tangannya.
CREATE TABLE employee_contracts (
    employee_uid       VARCHAR(128) PRIMARY KEY REFERENCES employees(uid) ON DELETE CASCADE,
    contract_number    VARCHAR(80) NOT NULL UNIQUE,
    intro_text         TEXT NOT NULL,
    clauses            JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes              VARCHAR(500) NOT NULL DEFAULT '',
    template_id        VARCHAR(128) REFERENCES contract_templates(id) ON DELETE SET NULL,
    template_title     VARCHAR(160) NOT NULL DEFAULT '',
    contract_type      VARCHAR(10) NOT NULL DEFAULT 'PKWT' CHECK (contract_type IN ('PKWT', 'PKO', 'PKWTT')),
    assigned_at        TIMESTAMPTZ,
    assigned_by        VARCHAR(120) NOT NULL DEFAULT '',
    signature_data_url TEXT NOT NULL DEFAULT '',
    consent_at         TIMESTAMPTZ,
    signed_at          TIMESTAMPTZ,
    signed_scan_url    TEXT NOT NULL DEFAULT '',
    signed_scan_uploaded_at TIMESTAMPTZ,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_contract_signature_size CHECK (char_length(signature_data_url) <= 700000)
);

-- =============================================================================
-- 3. OPERASIONAL PRESENSI & JADWAL
-- =============================================================================

CREATE TABLE schedules (
    id               VARCHAR(64) PRIMARY KEY,
    employee_uid     VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    schedule_date    DATE NOT NULL,
    shift_code       VARCHAR(16) NOT NULL REFERENCES shift_templates(code) ON DELETE RESTRICT,
    location         VARCHAR(160) NOT NULL,
    notes            VARCHAR(300) NOT NULL DEFAULT '',
    patrol_completed BOOLEAN NOT NULL DEFAULT FALSE,
    supervisor_uid   VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    is_backup        BOOLEAN NOT NULL DEFAULT FALSE,
    replaced_uid     VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_schedule_emp_date UNIQUE (employee_uid, schedule_date)
);

CREATE TABLE attendance_records (
    id                       VARCHAR(64) PRIMARY KEY,
    employee_uid             VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    attendance_date          DATE NOT NULL,
    shift_code               VARCHAR(16) NOT NULL REFERENCES shift_templates(code) ON DELETE RESTRICT,
    supervisor_uid           VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    clock_in_time            TIME NOT NULL,
    clock_in_photo_verified  BOOLEAN NOT NULL DEFAULT FALSE,
    clock_in_photo_url       TEXT NOT NULL DEFAULT '',
    clock_in_lat             NUMERIC(10, 7) NOT NULL,
    clock_in_lng             NUMERIC(10, 7) NOT NULL,
    clock_in_address         VARCHAR(200) NOT NULL DEFAULT '',
    clock_in_distance_meters NUMERIC(10, 2) NOT NULL DEFAULT 0,
    late_minutes             INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
    clock_out_time           TIME,
    clock_out_photo_verified BOOLEAN NOT NULL DEFAULT FALSE,
    clock_out_photo_url      TEXT NOT NULL DEFAULT '',
    clock_out_lat            NUMERIC(10, 7),
    clock_out_lng            NUMERIC(10, 7),
    clock_out_address        VARCHAR(200) NOT NULL DEFAULT '',
    work_minutes             INTEGER NOT NULL DEFAULT 0 CHECK (work_minutes >= 0),
    status                   VARCHAR(24) NOT NULL CHECK (status IN ('Tepat Waktu', 'Terlambat', 'Selesai', 'Belum Pulang')),
    admin_validation_status  VARCHAR(16) NOT NULL DEFAULT 'Menunggu' CHECK (admin_validation_status IN ('Menunggu', 'Valid', 'Ditolak')),
    admin_validation_notes   VARCHAR(300) NOT NULL DEFAULT '',
    validated_by             VARCHAR(120) NOT NULL DEFAULT '',
    validated_at             TIMESTAMPTZ,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_attendance_emp_date UNIQUE (employee_uid, attendance_date)
);

-- =============================================================================
-- 4. PENGAJUAN (APPROVAL WORKFLOW) & TUGAS
-- =============================================================================

CREATE TABLE leave_requests (
    id                     VARCHAR(64) PRIMARY KEY,
    employee_uid           VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    supervisor_uid         VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    type                   VARCHAR(32) NOT NULL CHECK (type IN ('Cuti Tahunan', 'Izin Sakit', 'Izin Khusus', 'Izin Pribadi')),
    start_date             DATE NOT NULL,
    end_date               DATE NOT NULL,
    days                   INTEGER NOT NULL CHECK (days >= 1),
    reason                 VARCHAR(500) NOT NULL,
    attachment_url         TEXT NOT NULL DEFAULT '',
    backup_uid             VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    backup_activated       BOOLEAN NOT NULL DEFAULT FALSE,
    status                 VARCHAR(16) NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Disetujui', 'Ditolak')),
    supervisor_status      VARCHAR(16) NOT NULL DEFAULT '' CHECK (supervisor_status IN ('', 'Menunggu', 'Disetujui', 'Ditolak')),
    supervisor_reviewed_by VARCHAR(100) NOT NULL DEFAULT '',
    supervisor_reviewed_at TIMESTAMPTZ,
    hrd_status             VARCHAR(16) NOT NULL DEFAULT '' CHECK (hrd_status IN ('', 'Menunggu', 'Disetujui', 'Ditolak')),
    hrd_reviewed_by        VARCHAR(100) NOT NULL DEFAULT '',
    hrd_reviewed_at        TIMESTAMPTZ,
    reviewed_by            VARCHAR(100) NOT NULL DEFAULT '',
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_leave_dates CHECK (end_date >= start_date)
);

CREATE TABLE overtime_requests (
    id                     VARCHAR(64) PRIMARY KEY,
    employee_uid           VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    supervisor_uid         VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    overtime_date          DATE NOT NULL,
    start_time             TIME NOT NULL,
    end_time               TIME NOT NULL,
    hours                  NUMERIC(5, 2) NOT NULL CHECK (hours > 0),
    estimated_pay          NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (estimated_pay >= 0),
    reason                 VARCHAR(500) NOT NULL,
    status                 VARCHAR(16) NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Disetujui', 'Ditolak')),
    supervisor_status      VARCHAR(16) NOT NULL DEFAULT '' CHECK (supervisor_status IN ('', 'Menunggu', 'Disetujui', 'Ditolak')),
    supervisor_reviewed_by VARCHAR(100) NOT NULL DEFAULT '',
    supervisor_reviewed_at TIMESTAMPTZ,
    hrd_status             VARCHAR(16) NOT NULL DEFAULT '' CHECK (hrd_status IN ('', 'Menunggu', 'Disetujui', 'Ditolak')),
    hrd_reviewed_by        VARCHAR(100) NOT NULL DEFAULT '',
    hrd_reviewed_at        TIMESTAMPTZ,
    reviewed_by            VARCHAR(100) NOT NULL DEFAULT '',
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE shift_swap_requests (
    id                VARCHAR(64) PRIMARY KEY,
    employee_uid      VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    supervisor_uid    VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    swap_date         DATE NOT NULL,
    from_shift        VARCHAR(16) NOT NULL REFERENCES shift_templates(code) ON DELETE RESTRICT,
    to_shift          VARCHAR(16) NOT NULL REFERENCES shift_templates(code) ON DELETE RESTRICT,
    target_uid        VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    target_shift_code VARCHAR(16) REFERENCES shift_templates(code) ON DELETE RESTRICT,
    reason            VARCHAR(500) NOT NULL,
    peer_status       VARCHAR(16) NOT NULL DEFAULT 'Menunggu' CHECK (peer_status IN ('Menunggu', 'Disetujui', 'Ditolak')),
    peer_reviewed_at  TIMESTAMPTZ,
    supervisor_status VARCHAR(16) NOT NULL DEFAULT '' CHECK (supervisor_status IN ('', 'Menunggu', 'Disetujui', 'Ditolak')),
    hrd_status        VARCHAR(16) NOT NULL DEFAULT '' CHECK (hrd_status IN ('', 'Menunggu', 'Disetujui', 'Ditolak')),
    status            VARCHAR(16) NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Disetujui', 'Ditolak')),
    reviewed_by       VARCHAR(100) NOT NULL DEFAULT '',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE exit_clearance_requests (
    id                VARCHAR(64) PRIMARY KEY,
    employee_uid      VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    supervisor_uid    VARCHAR(128) REFERENCES employees(uid) ON DELETE SET NULL,
    last_working_date DATE NOT NULL,
    reason            VARCHAR(500) NOT NULL,
    status            VARCHAR(16) NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Disetujui', 'Ditolak')),
    reviewed_by       VARCHAR(100) NOT NULL DEFAULT '',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE exit_clearance_items (
    id              VARCHAR(64) PRIMARY KEY,
    exit_request_id VARCHAR(64) NOT NULL REFERENCES exit_clearance_requests(id) ON DELETE CASCADE,
    department      VARCHAR(32) NOT NULL CHECK (department IN ('HRD', 'Operasional', 'IT & Aset', 'Keuangan')),
    task            VARCHAR(200) NOT NULL,
    cleared         BOOLEAN NOT NULL DEFAULT FALSE,
    cleared_at      TIMESTAMPTZ
);

CREATE TABLE todo_tasks (
    id                   VARCHAR(64) PRIMARY KEY,
    title                VARCHAR(160) NOT NULL,
    description          TEXT NOT NULL DEFAULT '',
    assigned_to_uid      VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    assigned_to_division VARCHAR(36) NOT NULL REFERENCES divisions(id) ON DELETE RESTRICT,
    assigned_by_uid      VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE RESTRICT,
    due_date             DATE NOT NULL,
    report_types         JSONB NOT NULL DEFAULT '["pesan"]'::jsonb,
    status               VARCHAR(24) NOT NULL DEFAULT 'Belum Dikerjakan' CHECK (
        status IN ('Belum Dikerjakan', 'Sedang Dikerjakan', 'Menunggu Review', 'Selesai', 'Ditolak')
    ),
    report_text          TEXT NOT NULL DEFAULT '',
    report_photo_name    VARCHAR(200) NOT NULL DEFAULT '',
    report_photo_url     TEXT NOT NULL DEFAULT '',
    report_document_name VARCHAR(200) NOT NULL DEFAULT '',
    report_document_url  TEXT NOT NULL DEFAULT '',
    submitted_at         TIMESTAMPTZ,
    review_notes         VARCHAR(500) NOT NULL DEFAULT '',
    reviewed_by          VARCHAR(120) NOT NULL DEFAULT '',
    reviewed_at          TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 5. PAYROLL & INVOICE OUTSOURCING
-- =============================================================================

CREATE TABLE payroll_settings (
    id                           INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    bpjs_kesehatan_rate          NUMERIC(6, 4) NOT NULL DEFAULT 0.0100,
    bpjs_ketenagakerjaan_rate    NUMERIC(6, 4) NOT NULL DEFAULT 0.0200,
    -- Rincian iuran karyawan: JHT 2% + JP 1% (jumlah 3% = tarif gabungan di atas bila disetarakan).
    bpjs_jht_employee_rate       NUMERIC(6, 4) NOT NULL DEFAULT 0.0200,
    bpjs_jp_employee_rate        NUMERIC(6, 4) NOT NULL DEFAULT 0.0100,
    -- Batas upah kena iuran JP; 0 = tanpa batas.
    bpjs_jp_salary_cap           NUMERIC(15, 2) NOT NULL DEFAULT 0,
    pph21_rate                   NUMERIC(6, 4) NOT NULL DEFAULT 0.0000,
    late_deduction_per_minute    NUMERIC(12, 2) NOT NULL DEFAULT 0,
    overtime_rate_mode           VARCHAR(16) NOT NULL DEFAULT 'perJam' CHECK (overtime_rate_mode IN ('perJam', 'perSesi')),
    overtime_hourly_multiplier   NUMERIC(5, 2) NOT NULL DEFAULT 1.50,
    overtime_session_rate        NUMERIC(15, 2) NOT NULL DEFAULT 0,
    period_mode                  VARCHAR(16) NOT NULL DEFAULT 'calendar' CHECK (period_mode IN ('calendar', 'cutoff')),
    cutoff_start_day             INTEGER NOT NULL DEFAULT 18 CHECK (cutoff_start_day BETWEEN 1 AND 28),
    work_days_target_mode        VARCHAR(20) NOT NULL DEFAULT 'fixed' CHECK (work_days_target_mode IN ('fixed', 'sixDaySchedule')),
    default_work_days_target     INTEGER NOT NULL DEFAULT 26 CHECK (default_work_days_target BETWEEN 1 AND 31),
    holidays_count               INTEGER NOT NULL DEFAULT 0 CHECK (holidays_count >= 0),
    cap_at_target_days           BOOLEAN NOT NULL DEFAULT TRUE,
    exclude_rejected_attendance  BOOLEAN NOT NULL DEFAULT TRUE,
    require_validated_attendance BOOLEAN NOT NULL DEFAULT FALSE,
    require_clock_out_for_pay    BOOLEAN NOT NULL DEFAULT FALSE,
    -- Premi BPJS porsi perusahaan (dipakai slip gaji, tagihan invoice, dan dasar PPh 21).
    employer_bpjs_kes_rate       NUMERIC(6, 4) NOT NULL DEFAULT 0.0400,
    employer_bpjs_tk_rate        NUMERIC(6, 4) NOT NULL DEFAULT 0.0624,
    -- Rincian premi pemberi kerja: JHT 3,7% + JP 2% + JKK 0,24% + JKM 0,30% = 6,24% (tarif gabungan).
    bpjs_jht_employer_rate       NUMERIC(6, 4) NOT NULL DEFAULT 0.0370,
    bpjs_jp_employer_rate        NUMERIC(6, 4) NOT NULL DEFAULT 0.0200,
    bpjs_jkk_rate                NUMERIC(6, 4) NOT NULL DEFAULT 0.0024,
    bpjs_jkm_rate                NUMERIC(6, 4) NOT NULL DEFAULT 0.0030,
    -- TRUE = premi JKK/JKM/Kes yang dibayar perusahaan menambah penghasilan bruto dasar TER.
    pph21_include_employer_premiums BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE salary_acuan_templates (
    id                     VARCHAR(64) PRIMARY KEY,
    name                   VARCHAR(100) NOT NULL,
    branch                 VARCHAR(80) NOT NULL,
    base_salary            NUMERIC(15, 2) NOT NULL DEFAULT 0,
    meal_allowance         NUMERIC(15, 2) NOT NULL DEFAULT 0,
    position_allowance     NUMERIC(15, 2) NOT NULL DEFAULT 0,
    bpjs_base_amount       NUMERIC(15, 2) NOT NULL DEFAULT 0,
    employee_bpjs_kes_rate NUMERIC(6, 4) NOT NULL DEFAULT 0.0100,
    employee_bpjs_tk_rate  NUMERIC(6, 4) NOT NULL DEFAULT 0.0300,
    employer_bpjs_active   BOOLEAN NOT NULL DEFAULT TRUE,
    bpjs_bpu_amount        NUMERIC(15, 2) NOT NULL DEFAULT 0,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payslip_components (
    id           VARCHAR(64) PRIMARY KEY,
    name         VARCHAR(100) NOT NULL,
    kind         VARCHAR(16) NOT NULL CHECK (kind IN ('earning', 'deduction')),
    basis        VARCHAR(20) NOT NULL CHECK (basis IN ('nominal', 'persenGajiPokok')),
    amount       NUMERIC(15, 4) NOT NULL DEFAULT 0,
    scope        VARCHAR(16) NOT NULL CHECK (scope IN ('global', 'division', 'employee')),
    division_id  VARCHAR(36) REFERENCES divisions(id) ON DELETE CASCADE,
    employee_uid VARCHAR(128) REFERENCES employees(uid) ON DELETE CASCADE,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_component_scope CHECK (
        (scope = 'global' AND division_id IS NULL AND employee_uid IS NULL) OR
        (scope = 'division' AND division_id IS NOT NULL AND employee_uid IS NULL) OR
        (scope = 'employee' AND employee_uid IS NOT NULL AND division_id IS NULL)
    )
);

CREATE TABLE user_payroll_configs (
    employee_uid               VARCHAR(128) PRIMARY KEY REFERENCES employees(uid) ON DELETE CASCADE,
    work_days_target           INTEGER NOT NULL DEFAULT 26 CHECK (work_days_target BETWEEN 0 AND 31),
    bpjs_kesehatan_rate        NUMERIC(6, 4),
    bpjs_ketenagakerjaan_rate  NUMERIC(6, 4),
    bpjs_jht_employee_rate     NUMERIC(6, 4),
    bpjs_jp_employee_rate      NUMERIC(6, 4),
    pph21_rate                 NUMERIC(6, 4),
    late_deduction_per_minute  NUMERIC(12, 2),
    overtime_rate_mode         VARCHAR(16) CHECK (overtime_rate_mode IN ('perJam', 'perSesi')),
    overtime_hourly_multiplier NUMERIC(5, 2),
    overtime_session_rate      NUMERIC(15, 2),
    payout_status              VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (payout_status IN ('active', 'resign_paid', 'resign_hold', 'batal_join')),
    resign_date                DATE,
    work_branch                VARCHAR(80) NOT NULL DEFAULT '',
    bos_addition               NUMERIC(15, 2) NOT NULL DEFAULT 0,
    bos_deduction              NUMERIC(15, 2) NOT NULL DEFAULT 0,
    bos_note                   VARCHAR(300) NOT NULL DEFAULT '',
    include_in_invoice         BOOLEAN NOT NULL DEFAULT TRUE,
    employer_bpjs_active       BOOLEAN NOT NULL DEFAULT TRUE,
    bpjs_base_mode             VARCHAR(16) NOT NULL DEFAULT 'baseSalary' CHECK (bpjs_base_mode IN ('baseSalary', 'custom')),
    bpjs_custom_base           NUMERIC(15, 2) NOT NULL DEFAULT 0,
    employer_bpjs_kes_rate     NUMERIC(6, 4),
    employer_bpjs_tk_rate      NUMERIC(6, 4),
    bpjs_jkk_rate              NUMERIC(6, 4),
    bpjs_jkm_rate              NUMERIC(6, 4),
    bpjs_bpu_amount            NUMERIC(15, 2) NOT NULL DEFAULT 0,
    po_number                  VARCHAR(60) NOT NULL DEFAULT '',
    updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Penghasilan periodik di luar gaji bulanan (THR, bonus, insentif). Menambah penghasilan
-- bruto bulan berjalan (dasar TER) dan bruto setahun pada Kertas Kerja PPh 21.
CREATE TABLE employee_period_incomes (
    id           VARCHAR(64) PRIMARY KEY,
    employee_uid VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    period_key   CHAR(7) NOT NULL, -- YYYY-MM
    kind         VARCHAR(16) NOT NULL CHECK (kind IN ('THR', 'BONUS', 'INSENTIF', 'LAIN')),
    amount       NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
    note         VARCHAR(300) NOT NULL DEFAULT '',
    created_by   VARCHAR(120) NOT NULL DEFAULT '',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Bukti transfer gaji per karyawan per periode. Satu baris = sudah ditransfer;
-- tidak ada baris = belum. Nominal & rekening disnapshot saat HRD menandai.
CREATE TABLE payroll_payouts (
    id                  VARCHAR(64) PRIMARY KEY,
    employee_uid        VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    period_key          CHAR(7) NOT NULL, -- YYYY-MM
    amount              NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
    bank_name           VARCHAR(60) NOT NULL DEFAULT '',
    bank_account_number VARCHAR(30) NOT NULL DEFAULT '' CHECK (bank_account_number ~ '^[0-9]*$'),
    bank_account_name   VARCHAR(100) NOT NULL DEFAULT '',
    paid_date           DATE NOT NULL,
    transfer_ref        VARCHAR(80) NOT NULL DEFAULT '',
    proof_url           TEXT NOT NULL DEFAULT '',
    note                VARCHAR(300) NOT NULL DEFAULT '',
    recorded_by         VARCHAR(128) NOT NULL DEFAULT '',
    recorded_by_uid     VARCHAR(128) NOT NULL DEFAULT '',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_payroll_payout_emp_period UNIQUE (employee_uid, period_key),
    CONSTRAINT chk_payroll_payout_period CHECK (period_key ~ '^\d{4}-(0[1-9]|1[0-2])$')
);

-- Jejak audit bukti transfer: siapa mencatat, mengubah, atau menghapus.
-- Sengaja tanpa FK agar riwayat tetap ada setelah payout/karyawan dihapus.
CREATE TABLE payroll_payout_audit (
    id                  BIGSERIAL PRIMARY KEY,
    payout_id           VARCHAR(64) NOT NULL,
    employee_uid        VARCHAR(128) NOT NULL,
    period_key          CHAR(7) NOT NULL,
    action              VARCHAR(8) NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
    actor_uid           VARCHAR(128) NOT NULL DEFAULT '',
    actor_name          VARCHAR(128) NOT NULL DEFAULT '',
    old_row             JSONB,
    new_row             JSONB,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE invoice_settings (
    id                          INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    vendor_name                 VARCHAR(120) NOT NULL,
    vendor_address              VARCHAR(240) NOT NULL DEFAULT '',
    vendor_email                VARCHAR(120) NOT NULL DEFAULT '',
    vendor_phone                VARCHAR(30) NOT NULL DEFAULT '',
    vendor_npwp                 VARCHAR(30) NOT NULL DEFAULT '',
    vendor_signatory_name       VARCHAR(100) NOT NULL DEFAULT '',
    vendor_signatory_title      VARCHAR(80) NOT NULL DEFAULT '',
    client_name                 VARCHAR(120) NOT NULL DEFAULT '',
    client_attn                 VARCHAR(100) NOT NULL DEFAULT '',
    client_address              VARCHAR(240) NOT NULL DEFAULT '',
    client_npwp                 VARCHAR(30) NOT NULL DEFAULT '',
    invoice_number              VARCHAR(80) NOT NULL DEFAULT '',
    invoice_date                VARCHAR(60) NOT NULL DEFAULT '',
    term_of_payment             VARCHAR(60) NOT NULL DEFAULT '',
    job_number                  VARCHAR(60) NOT NULL DEFAULT '',
    management_fee_rate         NUMERIC(6, 4) NOT NULL DEFAULT 0.0800,
    use_dpp_nilai_lain          BOOLEAN NOT NULL DEFAULT TRUE,
    dpp_ratio_numerator         INTEGER NOT NULL DEFAULT 11,
    dpp_ratio_denominator       INTEGER NOT NULL DEFAULT 12,
    ppn_rate                    NUMERIC(6, 4) NOT NULL DEFAULT 0.1200,
    pph23_rate                  NUMERIC(6, 4) NOT NULL DEFAULT 0.0200,
    pph23_basis                 VARCHAR(20) NOT NULL DEFAULT 'managementFee' CHECK (pph23_basis IN ('managementFee', 'subtotal')),
    employer_bpjs_kes_rate      NUMERIC(6, 4) NOT NULL DEFAULT 0.0400,
    employer_bpjs_tk_rate       NUMERIC(6, 4) NOT NULL DEFAULT 0.0624,
    include_bpu_in_main_invoice BOOLEAN NOT NULL DEFAULT TRUE,
    -- Nota tambahan per periode invoice (key YYYY-MM): baris non-payroll mis. peminjaman
    -- seragam oleh perusahaan klien + catatan bebas. Bentuk: {"2026-11": {"charges": [...], "note": ""}}
    period_extras               JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tabel snapshot historis slip gaji agar hasil perhitungan periode lalu tetap konsisten
CREATE TABLE payslips (
    id                        VARCHAR(64) PRIMARY KEY,
    employee_uid              VARCHAR(128) NOT NULL REFERENCES employees(uid) ON DELETE CASCADE,
    period_key                CHAR(7) NOT NULL, -- YYYY-MM
    period_label              VARCHAR(40) NOT NULL,
    period_start_date         DATE NOT NULL,
    period_end_date           DATE NOT NULL,
    work_days_target          INTEGER NOT NULL,
    attendance_days           INTEGER NOT NULL,
    base_salary               NUMERIC(15, 2) NOT NULL,
    earned_base_pay           NUMERIC(15, 2) NOT NULL,
    -- Total komponen earning (payslip_components) yang berlaku pada periode slip.
    allowance_total           NUMERIC(15, 2) NOT NULL DEFAULT 0,
    overtime_hours            NUMERIC(6, 2) NOT NULL DEFAULT 0,
    overtime_pay              NUMERIC(15, 2) NOT NULL DEFAULT 0,
    gross_pay                 NUMERIC(15, 2) NOT NULL,
    bpjs_kesehatan            NUMERIC(15, 2) NOT NULL DEFAULT 0,
    bpjs_ketenagakerjaan      NUMERIC(15, 2) NOT NULL DEFAULT 0,
    pph21                     NUMERIC(15, 2) NOT NULL DEFAULT 0,
    late_minutes_total        INTEGER NOT NULL DEFAULT 0,
    late_deduction            NUMERIC(15, 2) NOT NULL DEFAULT 0,
    total_deductions          NUMERIC(15, 2) NOT NULL DEFAULT 0,
    net_pay                   NUMERIC(15, 2) NOT NULL,
    payout_status             VARCHAR(16) NOT NULL DEFAULT 'active',
    bos_addition              NUMERIC(15, 2) NOT NULL DEFAULT 0,
    bos_deduction             NUMERIC(15, 2) NOT NULL DEFAULT 0,
    bos_note                  VARCHAR(300) NOT NULL DEFAULT '',
    overtime_rate_mode        VARCHAR(16) NOT NULL DEFAULT 'perJam',
    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_payslip_emp_period UNIQUE (employee_uid, period_key)
);

CREATE TABLE payslip_line_items (
    id         VARCHAR(64) PRIMARY KEY,
    payslip_id VARCHAR(64) NOT NULL REFERENCES payslips(id) ON DELETE CASCADE,
    code       VARCHAR(40) NOT NULL,
    label      VARCHAR(120) NOT NULL,
    amount     NUMERIC(15, 2) NOT NULL,
    kind       VARCHAR(16) NOT NULL CHECK (kind IN ('earning', 'deduction'))
);

-- =============================================================================
-- 6. INDEKS PERFORMA QUERY
-- =============================================================================

CREATE INDEX idx_employees_division       ON employees(division_id);
CREATE INDEX idx_employees_supervisor     ON employees(supervisor_uid);
CREATE INDEX idx_employees_active_role    ON employees(is_active, role);

CREATE INDEX idx_schedules_date           ON schedules(schedule_date);
CREATE INDEX idx_schedules_supervisor     ON schedules(supervisor_uid, schedule_date);

CREATE INDEX idx_attendance_date          ON attendance_records(attendance_date);
CREATE INDEX idx_attendance_supervisor    ON attendance_records(supervisor_uid, attendance_date);
CREATE INDEX idx_attendance_validation    ON attendance_records(admin_validation_status, attendance_date);

CREATE INDEX idx_leaves_emp_status        ON leave_requests(employee_uid, status);
CREATE INDEX idx_leaves_supervisor        ON leave_requests(supervisor_uid, supervisor_status);

CREATE INDEX idx_overtimes_emp_date       ON overtime_requests(employee_uid, overtime_date);
CREATE INDEX idx_overtimes_supervisor     ON overtime_requests(supervisor_uid, supervisor_status);

CREATE INDEX idx_swaps_emp_date           ON shift_swap_requests(employee_uid, swap_date);
CREATE INDEX idx_swaps_target             ON shift_swap_requests(target_uid, peer_status);

CREATE INDEX idx_todos_assigned_to        ON todo_tasks(assigned_to_uid, status, due_date);
CREATE INDEX idx_payslips_period          ON payslips(period_key);
CREATE INDEX idx_period_incomes_emp_period ON employee_period_incomes(employee_uid, period_key);
CREATE INDEX idx_payroll_payouts_period   ON payroll_payouts(period_key);
CREATE INDEX idx_payroll_payout_audit_emp ON payroll_payout_audit(employee_uid, period_key, created_at DESC);

-- =============================================================================
-- 7. TRIGGER AUTO-UPDATE KOLOM updated_at
-- =============================================================================

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- `recorded_by` tidak boleh dipercaya dari client. Trigger mengisinya dari sesi
-- login; nama hanya pelengkap untuk tampilan/ekspor.
CREATE OR REPLACE FUNCTION set_payroll_payout_recorded_by()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid TEXT := auth.uid()::text;
    v_name TEXT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT e.name INTO v_name FROM public.employees e WHERE e.uid = v_uid;
        NEW.recorded_by_uid := COALESCE(v_uid, '');
        NEW.recorded_by := COALESCE(v_name, '');
    ELSIF OLD.recorded_by_uid = '' THEN
        SELECT e.name INTO v_name FROM public.employees e WHERE e.uid = v_uid;
        NEW.recorded_by_uid := COALESCE(v_uid, '');
        NEW.recorded_by := COALESCE(v_name, '');
    ELSE
        NEW.recorded_by_uid := OLD.recorded_by_uid;
        NEW.recorded_by := OLD.recorded_by;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION log_payroll_payout_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid TEXT := auth.uid()::text;
    v_name TEXT;
BEGIN
    SELECT e.name INTO v_name FROM public.employees e WHERE e.uid = v_uid;
    INSERT INTO public.payroll_payout_audit (
        payout_id, employee_uid, period_key, action, actor_uid, actor_name, old_row, new_row
    ) VALUES (
        COALESCE(NEW.id, OLD.id),
        COALESCE(NEW.employee_uid, OLD.employee_uid),
        COALESCE(NEW.period_key, OLD.period_key),
        TG_OP,
        COALESCE(v_uid, ''),
        COALESCE(v_name, ''),
        CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END,
        CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_payroll_payouts_recorded_by ON payroll_payouts;
CREATE TRIGGER trg_payroll_payouts_recorded_by
    BEFORE INSERT OR UPDATE ON payroll_payouts
    FOR EACH ROW EXECUTE FUNCTION set_payroll_payout_recorded_by();

DROP TRIGGER IF EXISTS trg_payroll_payouts_audit ON payroll_payouts;
CREATE TRIGGER trg_payroll_payouts_audit
    AFTER INSERT OR UPDATE OR DELETE ON payroll_payouts
    FOR EACH ROW EXECUTE FUNCTION log_payroll_payout_audit();

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'divisions',
        'shift_templates',
        'division_shift_rules',
        'attendance_locations',
        'employees',
        'employee_profiles',
        'employee_documents',
        'employee_contracts',
        'schedules',
        'attendance_records',
        'leave_requests',
        'overtime_requests',
        'shift_swap_requests',
        'exit_clearance_requests',
        'todo_tasks',
        'payroll_settings',
        'salary_acuan_templates',
        'payslip_components',
        'user_payroll_configs',
        'employee_period_incomes',
        'payroll_payouts',
        'invoice_settings'
    ]
    LOOP
        EXECUTE format(
            'DROP TRIGGER IF EXISTS trg_%I_updated_at ON %I; CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at();',
            tbl, tbl, tbl, tbl
        );
    END LOOP;
END;
$$;


-- #############################################################################
-- ### 02-rls-seed.sql
-- #############################################################################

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
            AND (e.uid IS NULL OR (e.is_active = TRUE AND e.role = 'hrd'))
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


-- #############################################################################
-- ### 03-self-service.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI: AKSI MANDIRI KARYAWAN (TTD KONTRAK, KONTAK, FOTO PROFIL)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Emas
--
-- Jalankan file ini di Supabase SQL Editor SETELAH supabase_setup_rls_seed.sql.
--
-- Latar belakang: tabel `employees` hanya punya policy UPDATE untuk Admin HRD
-- dan supervisor-atasan. Tanpa policy mandiri, `.update()` dari karyawan mengenai
-- 0 baris dan PostgREST tetap mengembalikan sukses, sehingga TTD kontrak, nomor HP,
-- alamat, dan foto profil hilang tanpa error. RPC SECURITY DEFINER di bawah ini
-- hanya mengizinkan user mengubah kolom miliknya sendiri dan tidak menyentuh
-- kolom sensitif (role, gaji, divisi, status aktif, dsb).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.sign_my_contract()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;
  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.';
  END IF;

  UPDATE public.employees
     SET contract_signed = TRUE,
         contract_signed_at = NOW(),
         updated_at = NOW()
   WHERE uid = v_uid
     AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun karyawan tidak ditemukan atau sudah nonaktif.';
  END IF;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_my_contact(
  p_phone TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_photo_url TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::TEXT;
  v_photo TEXT := btrim(p_photo_url);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;
  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.';
  END IF;

  IF p_photo_url IS NOT NULL AND v_photo <> '' THEN
    IF NOT (
      v_photo ~ '^(profiles|documents|contracts|attendance|todos)/[A-Za-z0-9_-]{1,128}/[A-Za-z0-9._-]{1,160}$'
      OR v_photo ~* '^https://'
      OR v_photo ~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$'
    ) THEN
      RAISE EXCEPTION 'Format foto profil tidak diizinkan.' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.employees
     SET phone = CASE
                   WHEN p_phone IS NULL THEN phone
                   ELSE LEFT(COALESCE(p_phone, ''), 30)
                 END,
         address = CASE
                     WHEN p_address IS NULL THEN address
                     ELSE LEFT(COALESCE(p_address, ''), 240)
                   END,
         photo_url = CASE
                       WHEN p_photo_url IS NULL THEN photo_url
                       ELSE COALESCE(p_photo_url, '')
                     END,
         updated_at = NOW()
   WHERE uid = v_uid
     AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun karyawan tidak ditemukan atau sudah nonaktif.';
  END IF;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.sign_my_contract() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_my_contact(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sign_my_contract() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_contact(TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- #############################################################################
-- ### 05-invoice-period-extras.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI: NOTA TAMBAHAN PER PERIODE PADA INVOICE KLIEN (mis. PEMINJAMAN SERAGAM)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Emas
--
-- Jalankan file ini di Supabase SQL Editor SETELAH supabase/01-schema.sql.
-- Skema segar yang dibuat dari 01-schema.sql sudah memuat kolom ini, sehingga
-- file ini cukup dijalankan pada instalasi lama (idempoten, aman dijalankan ulang).
--
-- Latar belakang: invoice klien hanya menagih biaya tenaga kerja + management fee,
-- sehingga tagihan non-payroll seperti peminjaman seragam oleh perusahaan klien
-- tidak punya tempat. Tanpa kolom ini, upsert `invoice_settings` dari menu Invoice
-- Klien gagal dengan "column period_extras does not exist" dan pengaturan invoice
-- (termasuk nota tambahan) tidak tersimpan.
--
-- Bentuk data: {"2026-11": {"charges": [{"id","description","qty","unit","unitPrice"}], "note": ""}}
-- =============================================================================

ALTER TABLE invoice_settings
    ADD COLUMN IF NOT EXISTS period_extras JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN invoice_settings.period_extras IS
    'Nota tambahan per periode invoice (key YYYY-MM): baris tagihan non-payroll + catatan bebas.';


-- #############################################################################
-- ### 06-migrate-allowances-to-components.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI: tunjangan tetap karyawan -> komponen gaji (payslip_components)
-- =============================================================================
-- Tunjangan Jabatan & Tunjangan Makan/Transport tidak lagi disimpan di kolom
-- employees; keduanya menjadi komponen gaji scope 'employee' sehingga dibayar
-- penuh setiap bulan (tidak diprorata kehadiran).
--
-- Idempoten: setiap langkah dijaga keberadaan kolomnya, sehingga aman
-- dijalankan ulang pada database yang sudah dimigrasi (seluruh langkah no-op).

BEGIN;

-- 1. Pindahkan nilai tunjangan lama menjadi komponen gaji per karyawan.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'employees'
      AND column_name = 'position_allowance'
  ) THEN
    INSERT INTO public.payslip_components
      (id, name, kind, basis, amount, scope, division_id, employee_uid, is_active)
    SELECT
      'comp-jabatan-' || e.uid,
      'Tunjangan Jabatan',
      'earning',
      'nominal',
      e.position_allowance,
      'employee',
      NULL,
      e.uid,
      TRUE
    FROM public.employees e
    WHERE e.position_allowance > 0
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'employees'
      AND column_name = 'meal_transport_allowance'
  ) THEN
    INSERT INTO public.payslip_components
      (id, name, kind, basis, amount, scope, division_id, employee_uid, is_active)
    SELECT
      'comp-makan-' || e.uid,
      'Tunjangan Makan & Transport',
      'earning',
      'nominal',
      e.meal_transport_allowance,
      'employee',
      NULL,
      e.uid,
      TRUE
    FROM public.employees e
    WHERE e.meal_transport_allowance > 0
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

-- 2. Snapshot slip gaji: satu kolom total tunjangan komponen.
ALTER TABLE public.payslips
  ADD COLUMN IF NOT EXISTS allowance_total NUMERIC(15, 2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payslips'
      AND column_name = 'earned_position_allowance'
  ) THEN
    EXECUTE 'UPDATE public.payslips
             SET allowance_total = COALESCE(earned_position_allowance, 0)
                                 + COALESCE(earned_meal_allowance, 0)';
  END IF;
END $$;

-- 3. Hapus kolom lama yang sudah tidak dipakai aplikasi.
ALTER TABLE public.employees DROP COLUMN IF EXISTS position_allowance;
ALTER TABLE public.employees DROP COLUMN IF EXISTS meal_transport_allowance;

ALTER TABLE public.payslips DROP COLUMN IF EXISTS position_allowance;
ALTER TABLE public.payslips DROP COLUMN IF EXISTS meal_transport_allowance;
ALTER TABLE public.payslips DROP COLUMN IF EXISTS earned_position_allowance;
ALTER TABLE public.payslips DROP COLUMN IF EXISTS earned_meal_allowance;

COMMIT;

-- #############################################################################
-- ### 07-push-subscriptions.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI: WEB PUSH SUBSCRIPTIONS (FASE 1)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Mas
--
-- Menyimpan endpoint push browser per perangkat. Endpoint bersifat unik:
-- satu perangkat hanya boleh menerima notifikasi untuk satu akun. Saat akun
-- lain login di perangkat yang sama, RPC register memindahkan endpoint itu.
--
-- Jalankan di Supabase SQL Editor SETELAH supabase/02-rls-seed.sql.
-- Idempoten: aman dijalankan ulang.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_uid     VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
  endpoint     TEXT NOT NULL,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  platform     TEXT,
  user_agent   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at   TIMESTAMPTZ,
  CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint),
  CONSTRAINT push_subscriptions_endpoint_len CHECK (char_length(endpoint) BETWEEN 16 AND 2048),
  CONSTRAINT push_subscriptions_p256dh_len CHECK (char_length(p256dh) BETWEEN 16 AND 512),
  CONSTRAINT push_subscriptions_auth_len CHECK (char_length(auth) BETWEEN 8 AND 128)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON public.push_subscriptions(user_uid);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Klien hanya boleh membaca/menghapus langganan miliknya sendiri.
-- Pendaftaran (termasuk perpindahan perangkat antar-akun) lewat RPC di bawah.
DROP POLICY IF EXISTS "push_subscriptions_select_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_select_own" ON public.push_subscriptions
  FOR SELECT USING (
    public.is_verified_user() AND user_uid = auth.uid()::text
  );

DROP POLICY IF EXISTS "push_subscriptions_delete_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_delete_own" ON public.push_subscriptions
  FOR DELETE USING (
    public.is_verified_user() AND user_uid = auth.uid()::text
  );

-- -----------------------------------------------------------------------------
-- RPC: daftarkan/perbarui langganan push perangkat ini.
-- SECURITY DEFINER agar dapat memindahkan endpoint dari akun lama ke akun baru.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_push_subscription(
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT,
  p_platform TEXT DEFAULT NULL,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid TEXT := auth.uid()::TEXT;
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;
  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.';
  END IF;
  IF p_endpoint IS NULL OR char_length(p_endpoint) < 16 OR char_length(p_endpoint) > 2048 THEN
    RAISE EXCEPTION 'Endpoint push tidak valid.';
  END IF;
  IF p_p256dh IS NULL OR char_length(p_p256dh) < 16 OR char_length(p_p256dh) > 512 THEN
    RAISE EXCEPTION 'Kunci p256dh tidak valid.';
  END IF;
  IF p_auth IS NULL OR char_length(p_auth) < 8 OR char_length(p_auth) > 128 THEN
    RAISE EXCEPTION 'Kunci auth tidak valid.';
  END IF;

  -- Satu perangkat = satu akun. Lepas endpoint dari pemilik lama agar
  -- notifikasi jadwal tidak bocor ke pengguna sebelumnya.
  DELETE FROM public.push_subscriptions
   WHERE endpoint = p_endpoint
     AND user_uid <> v_uid;

  INSERT INTO public.push_subscriptions
    (user_uid, endpoint, p256dh, auth, platform, user_agent, last_seen_at, revoked_at)
  VALUES
    (
      v_uid,
      p_endpoint,
      p_p256dh,
      p_auth,
      left(p_platform, 40),
      left(p_user_agent, 300),
      NOW(),
      NULL
    )
  ON CONFLICT (endpoint) DO UPDATE
    SET user_uid     = EXCLUDED.user_uid,
        p256dh       = EXCLUDED.p256dh,
        auth         = EXCLUDED.auth,
        platform     = EXCLUDED.platform,
        user_agent   = EXCLUDED.user_agent,
        last_seen_at = NOW(),
        revoked_at   = NULL
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC: cabut langganan perangkat ini (logout atau toggle dimatikan).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_push_subscription(p_endpoint TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid TEXT := auth.uid()::TEXT;
  v_deleted BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;

  DELETE FROM public.push_subscriptions
   WHERE user_uid = v_uid
     AND endpoint = p_endpoint;

  v_deleted := FOUND;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.register_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_push_subscription(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_push_subscription(TEXT) TO authenticated;

GRANT SELECT ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;

COMMIT;


-- #############################################################################
-- ### 08-push-outbox.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI: OUTBOX NOTIFIKASI PUSH (FASE 2)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Mas
--
-- Outbox memisahkan pembuatan event (jadwal berubah, pengingat H-1) dari
-- pengiriman. Edge Function `send-push` mengklaim baris secara atomik lewat RPC
-- di bawah, sehingga cron yang berjalan bersamaan tidak mengirim dobel.
--
-- Jalankan SETELAH supabase/07-push-subscriptions.sql.
-- Idempoten: aman dijalankan ulang.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.notification_outbox (
  id           BIGSERIAL PRIMARY KEY,
  user_uid     VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
  channel      TEXT NOT NULL DEFAULT 'push',
  event_key    TEXT NOT NULL,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  url          TEXT,
  tag          TEXT,
  priority     TEXT NOT NULL DEFAULT 'normal',
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status       TEXT NOT NULL DEFAULT 'pending',
  attempts     INTEGER NOT NULL DEFAULT 0,
  last_error   TEXT,
  locked_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at      TIMESTAMPTZ,
  CONSTRAINT notification_outbox_channel_check CHECK (channel IN ('push', 'inapp')),
  CONSTRAINT notification_outbox_priority_check CHECK (priority IN ('low', 'normal', 'high')),
  CONSTRAINT notification_outbox_status_check CHECK (
    status IN ('pending', 'sending', 'sent', 'failed', 'skipped')
  ),
  CONSTRAINT notification_outbox_attempts_check CHECK (attempts >= 0),
  CONSTRAINT notification_outbox_title_len CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT notification_outbox_body_len CHECK (char_length(body) BETWEEN 1 AND 2000),
  CONSTRAINT notification_outbox_event_key_len CHECK (char_length(event_key) BETWEEN 1 AND 200),
  CONSTRAINT notification_outbox_event_key_unique UNIQUE (user_uid, channel, event_key)
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_due
  ON public.notification_outbox(status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_user
  ON public.notification_outbox(user_uid, created_at DESC);

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;

-- Hanya service role (Edge Function/cron) yang boleh menyentuh outbox.
-- Tidak ada policy: anon/authenticated tidak punya akses.
REVOKE ALL ON public.notification_outbox FROM anon, authenticated;
GRANT ALL ON public.notification_outbox TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.notification_outbox_id_seq TO service_role;

-- -----------------------------------------------------------------------------
-- RPC: klaim baris yang siap dikirim. attempts dinaikkan saat klaim, bukan saat
-- selesai, agar percobaan yang crash tetap terhitung.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_push_outbox(p_limit INTEGER DEFAULT 20)
RETURNS SETOF public.notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'p_limit harus antara 1 dan 100.';
  END IF;

  -- Kembalikan baris yang tertinggal oleh invocation yang mati.
  UPDATE public.notification_outbox
     SET status = 'pending',
         locked_at = NULL
   WHERE status = 'sending'
     AND locked_at IS NOT NULL
     AND locked_at < NOW() - INTERVAL '10 minutes';

  RETURN QUERY
  UPDATE public.notification_outbox AS o
     SET status = 'sending',
         attempts = o.attempts + 1,
         locked_at = NOW()
    FROM (
      SELECT id
        FROM public.notification_outbox
       WHERE status = 'pending'
         AND channel = 'push'
         AND scheduled_at <= NOW()
       ORDER BY (priority = 'high') DESC, scheduled_at ASC, id ASC
       LIMIT p_limit
       FOR UPDATE SKIP LOCKED
    ) AS claimed
   WHERE o.id = claimed.id
  RETURNING o.*;
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC: selesaikan klaim. Status `pending` berarti retry pada p_retry_at.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_push_outbox(
  p_id BIGINT,
  p_status TEXT,
  p_error TEXT DEFAULT NULL,
  p_retry_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated INTEGER;
BEGIN
  IF p_status NOT IN ('sent', 'failed', 'skipped', 'pending') THEN
    RAISE EXCEPTION 'p_status tidak valid: %', p_status;
  END IF;

  UPDATE public.notification_outbox
     SET status = p_status,
         last_error = CASE
           WHEN p_status = 'sent' THEN NULL
           ELSE left(COALESCE(p_error, ''), 500)
         END,
         sent_at = CASE
           WHEN p_status = 'sent' THEN NOW()
           ELSE sent_at
         END,
         scheduled_at = CASE
           WHEN p_status = 'pending' THEN
             COALESCE(p_retry_at, NOW() + INTERVAL '1 minute')
           ELSE scheduled_at
         END,
         locked_at = NULL
   WHERE id = p_id
     AND status = 'sending';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_push_outbox(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_push_outbox(BIGINT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_push_outbox(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_push_outbox(BIGINT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;

COMMIT;


-- #############################################################################
-- ### 10-schedule-events.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI: EVENT JADWAL & PENGINGAT H-1 (FASE 3)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Mas
--
-- 1. Trigger schedules (UPDATE/DELETE) -> notification_outbox.
--    - Hanya perubahan bermakna: tanggal, shift, lokasi, catatan, backup,
--      pengganti, supervisor, atau karyawan.
--    - patrol_completed / updated_at tidak memicu notifikasi.
--    - Hanya jadwal hari ini s/d 7 hari ke depan.
--    - Perubahan <= H+1 langsung (high); selebihnya dijadwalkan 19:00 WIB.
--    - Event key memakai bucket 5 menit agar edit beruntun tidak spam.
-- 2. enqueue_schedule_reminders(): pengingat H-1 untuk jadwal besok.
--    Dipanggil cron 12:00 UTC (19:00 WIB). Idempoten.
--
-- Jalankan SETELAH supabase/08-push-outbox.sql.
-- Idempoten: aman dijalankan ulang (trigger di-drop lalu dibuat).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Label tanggal bahasa Indonesia, dipakai body notifikasi.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.format_schedule_date(p_date DATE)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT (
    CASE EXTRACT(ISODOW FROM p_date)
      WHEN 1 THEN 'Senin'
      WHEN 2 THEN 'Selasa'
      WHEN 3 THEN 'Rabu'
      WHEN 4 THEN 'Kamis'
      WHEN 5 THEN 'Jumat'
      WHEN 6 THEN 'Sabtu'
      WHEN 7 THEN 'Minggu'
    END
  ) || ', ' || to_char(p_date, 'DD/MM/YYYY');
$$;

-- -----------------------------------------------------------------------------
-- Waktu kirim berikutnya: 19:00 WIB (UTC+7). Jika sudah lewat, besok.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.next_schedule_notify_at(
  p_from TIMESTAMPTZ DEFAULT NOW()
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_wib_now TIMESTAMP := (p_from AT TIME ZONE 'UTC') + INTERVAL '7 hours';
  v_target TIMESTAMP;
BEGIN
  v_target := date_trunc('day', v_wib_now) + TIME '19:00';
  IF v_target <= v_wib_now THEN
    v_target := v_target + INTERVAL '1 day';
  END IF;
  -- Kembalikan sebagai timestamptz UTC.
  RETURN (v_target - INTERVAL '7 hours') AT TIME ZONE 'UTC';
END;
$$;

-- -----------------------------------------------------------------------------
-- Trigger perubahan jadwal.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_schedule_change_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid VARCHAR(128);
  v_date DATE;
  v_today DATE := ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date;
  v_send_at TIMESTAMPTZ;
  v_priority TEXT;
  v_old_desc TEXT;
  v_new_desc TEXT;
  v_event_key TEXT;
  v_title TEXT;
  v_body TEXT;
  v_url TEXT;
  v_tag TEXT;
BEGIN
  -- Seed/migrasi di SQL Editor berjalan tanpa auth.uid(); jangan kirim notifikasi.
  IF auth.uid() IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_uid := OLD.employee_uid;
    v_date := OLD.schedule_date;

    IF v_date < v_today OR v_date > v_today + 7 THEN
      RETURN OLD;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.employees e WHERE e.uid = v_uid AND e.is_active
    ) THEN
      RETURN OLD;
    END IF;

    SELECT format(
      '%s (%s–%s)',
      st.label,
      to_char(st.start_time, 'HH24:MI'),
      to_char(st.end_time, 'HH24:MI')
    )
      INTO v_old_desc
      FROM public.shift_templates st
     WHERE st.code = OLD.shift_code;

    IF v_date <= v_today + 1 THEN
      v_priority := 'high';
      v_send_at := NOW();
    ELSE
      v_priority := 'normal';
      v_send_at := public.next_schedule_notify_at();
    END IF;

    v_event_key := format(
      'schedule-change:%s:%s:%s',
      v_uid,
      v_date,
      floor(extract(epoch FROM clock_timestamp()) / 300)::bigint
    );
    v_title := 'Jadwal kerja dibatalkan';
    v_body := format(
      'Jadwal kerja Anda pada %s dibatalkan.%sShift: %s',
      public.format_schedule_date(OLD.schedule_date),
      E'\n',
      COALESCE(v_old_desc, OLD.shift_code)
    );
    v_url := format('/?tab=schedule&date=%s&push=1', to_char(v_date, 'YYYY-MM-DD'));
    v_tag := format('schedule-%s', to_char(v_date, 'YYYY-MM-DD'));

    INSERT INTO public.notification_outbox
      (user_uid, channel, event_key, title, body, url, tag, priority, scheduled_at)
    VALUES
      (v_uid, 'push', v_event_key, v_title, v_body, v_url, v_tag, v_priority, v_send_at)
    ON CONFLICT (user_uid, channel, event_key) DO UPDATE
      SET title = EXCLUDED.title,
          body = EXCLUDED.body,
          url = EXCLUDED.url,
          tag = EXCLUDED.tag,
          priority = EXCLUDED.priority,
          scheduled_at = EXCLUDED.scheduled_at,
          status = CASE
            WHEN public.notification_outbox.status = 'sending' THEN 'sending'
            ELSE 'pending'
          END,
          attempts = CASE
            WHEN public.notification_outbox.status = 'sending'
              THEN public.notification_outbox.attempts
            ELSE 0
          END,
          last_error = CASE
            WHEN public.notification_outbox.status = 'sending'
              THEN public.notification_outbox.last_error
            ELSE NULL
          END,
          locked_at = CASE
            WHEN public.notification_outbox.status = 'sending'
              THEN public.notification_outbox.locked_at
            ELSE NULL
          END,
          sent_at = CASE
            WHEN public.notification_outbox.status = 'sending'
              THEN public.notification_outbox.sent_at
            ELSE NULL
          END;

    RETURN OLD;
  END IF;

  -- UPDATE: abaikan perubahan yang tidak berdampak ke karyawan.
  IF NEW.employee_uid IS NOT DISTINCT FROM OLD.employee_uid
     AND NEW.schedule_date IS NOT DISTINCT FROM OLD.schedule_date
     AND NEW.shift_code IS NOT DISTINCT FROM OLD.shift_code
     AND NEW.location IS NOT DISTINCT FROM OLD.location
     AND NEW.notes IS NOT DISTINCT FROM OLD.notes
     AND NEW.is_backup IS NOT DISTINCT FROM OLD.is_backup
     AND NEW.replaced_uid IS NOT DISTINCT FROM OLD.replaced_uid
     AND NEW.supervisor_uid IS NOT DISTINCT FROM OLD.supervisor_uid
  THEN
    RETURN NEW;
  END IF;

  v_uid := NEW.employee_uid;
  v_date := NEW.schedule_date;

  IF v_date < v_today THEN
    RETURN NEW;
  END IF;

  -- Jadwal jauh (>7 hari) tidak dikirimi perubahan; pengingat H-1 tetap jalan.
  IF v_date > v_today + 7 AND OLD.schedule_date > v_today + 7 THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.employees e WHERE e.uid = v_uid AND e.is_active
  ) THEN
    RETURN NEW;
  END IF;

  SELECT format(
    '%s (%s–%s)',
    st.label,
    to_char(st.start_time, 'HH24:MI'),
    to_char(st.end_time, 'HH24:MI')
  )
    INTO v_old_desc
    FROM public.shift_templates st
   WHERE st.code = OLD.shift_code;

  SELECT format(
    '%s (%s–%s)',
    st.label,
    to_char(st.start_time, 'HH24:MI'),
    to_char(st.end_time, 'HH24:MI')
  )
    INTO v_new_desc
    FROM public.shift_templates st
   WHERE st.code = NEW.shift_code;

  IF v_date <= v_today + 1 OR OLD.schedule_date <= v_today + 1 THEN
    v_priority := 'high';
    v_send_at := NOW();
  ELSE
    v_priority := 'normal';
    v_send_at := public.next_schedule_notify_at();
  END IF;

  v_event_key := format(
    'schedule-change:%s:%s:%s',
    v_uid,
    v_date,
    floor(extract(epoch FROM clock_timestamp()) / 300)::bigint
  );
  v_title := 'Jadwal kerja berubah';
  v_body :=
    'Jadwal kerja Anda berubah.' || E'\n' ||
    'Semula: ' || public.format_schedule_date(OLD.schedule_date) || ' · ' ||
      COALESCE(v_old_desc, OLD.shift_code) || E'\n' ||
    'Menjadi: ' || public.format_schedule_date(NEW.schedule_date) || ' · ' ||
      COALESCE(v_new_desc, NEW.shift_code) || E'\n' ||
    'Lokasi: ' || NEW.location ||
    CASE WHEN NEW.notes <> '' THEN E'\nCatatan: ' || NEW.notes ELSE '' END ||
    CASE WHEN NEW.is_backup THEN E'\nStatus: Petugas backup' ELSE '' END ||
    CASE WHEN NEW.replaced_uid IS NOT NULL THEN
      E'\nMenggantikan: ' || COALESCE(
        (SELECT name FROM public.employees WHERE uid = NEW.replaced_uid),
        'Rekan'
      )
    ELSE '' END;
  v_url := format('/?tab=schedule&date=%s&push=1', to_char(v_date, 'YYYY-MM-DD'));
  v_tag := format('schedule-%s', to_char(v_date, 'YYYY-MM-DD'));

  INSERT INTO public.notification_outbox
    (user_uid, channel, event_key, title, body, url, tag, priority, scheduled_at)
  VALUES
    (v_uid, 'push', v_event_key, v_title, v_body, v_url, v_tag, v_priority, v_send_at)
  ON CONFLICT (user_uid, channel, event_key) DO UPDATE
    SET title = EXCLUDED.title,
        body = EXCLUDED.body,
        url = EXCLUDED.url,
        tag = EXCLUDED.tag,
        priority = EXCLUDED.priority,
        scheduled_at = EXCLUDED.scheduled_at,
        status = CASE
          WHEN public.notification_outbox.status = 'sending' THEN 'sending'
          ELSE 'pending'
        END,
        attempts = CASE
          WHEN public.notification_outbox.status = 'sending'
            THEN public.notification_outbox.attempts
          ELSE 0
        END,
        last_error = CASE
          WHEN public.notification_outbox.status = 'sending'
            THEN public.notification_outbox.last_error
          ELSE NULL
        END,
        locked_at = CASE
          WHEN public.notification_outbox.status = 'sending'
            THEN public.notification_outbox.locked_at
          ELSE NULL
        END,
        sent_at = CASE
          WHEN public.notification_outbox.status = 'sending'
            THEN public.notification_outbox.sent_at
          ELSE NULL
        END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_schedules_push_notification ON public.schedules;
CREATE TRIGGER trg_schedules_push_notification
AFTER UPDATE OR DELETE ON public.schedules
FOR EACH ROW
EXECUTE FUNCTION public.enqueue_schedule_change_notification();

-- -----------------------------------------------------------------------------
-- Pengingat H-1: satu baris outbox per karyawan untuk jadwal besok.
-- Idempoten lewat unique (user_uid, channel, event_key).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_schedule_reminders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := ((NOW() AT TIME ZONE 'UTC') + INTERVAL '7 hours')::date;
  v_count INTEGER;
BEGIN
  INSERT INTO public.notification_outbox
    (user_uid, channel, event_key, title, body, url, tag, priority, scheduled_at)
  SELECT
    s.employee_uid,
    'push',
    format('schedule-reminder:%s:%s', s.employee_uid, s.schedule_date),
    'Pengingat jadwal besok',
    'Besok, ' || public.format_schedule_date(s.schedule_date) ||
      ' Anda dijadwalkan.' || E'\n' ||
      st.label || ' (' || to_char(st.start_time, 'HH24:MI') || '–' ||
      to_char(st.end_time, 'HH24:MI') || ')' || E'\n' ||
      'Lokasi: ' || s.location ||
      CASE WHEN s.notes <> '' THEN E'\nCatatan: ' || s.notes ELSE '' END,
    '/?tab=schedule&date=' || to_char(s.schedule_date, 'YYYY-MM-DD') || '&push=1',
    'schedule-' || to_char(s.schedule_date, 'YYYY-MM-DD'),
    'normal',
    NOW()
  FROM public.schedules s
  JOIN public.shift_templates st ON st.code = s.shift_code
  JOIN public.employees e ON e.uid = s.employee_uid
  WHERE s.schedule_date = v_today + 1
    AND e.is_active = TRUE
  ON CONFLICT (user_uid, channel, event_key) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.format_schedule_date(DATE) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.next_schedule_notify_at(TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enqueue_schedule_change_notification() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enqueue_schedule_reminders() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.next_schedule_notify_at(TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_schedule_reminders() TO service_role;

COMMIT;


-- #############################################################################
-- ### 11-push-hardening.sql
-- #############################################################################

-- =============================================================================
-- 11-push-hardening.sql — kill switch, metrik, dan pencatatan klik (Fase 4)
--
-- Objek:
--   push_settings  — satu baris global, saklar pengiriman Web Push
--   push_clicks    — klik notifikasi (hanya untuk metrik, bukan data pribadi)
--   set_push_enabled()   — ubah saklar; hanya HRD/admin
--   record_push_click()  — catat klik milik user yang login
--   push_dashboard()     — ringkasan operasional untuk panel HRD
--
-- RLS: tabel tertutup untuk klien. Semua akses lewat fungsi SECURITY DEFINER
-- yang memeriksa public.is_admin() atau auth.uid().
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.push_settings (
  id          TEXT PRIMARY KEY DEFAULT 'global',
  enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by  VARCHAR(128),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.push_settings (id, enabled)
VALUES ('global', TRUE)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.push_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.push_clicks (
  id          BIGSERIAL PRIMARY KEY,
  user_uid    VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  clicked_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS push_clicks_clicked_at_idx
  ON public.push_clicks (clicked_at DESC);

ALTER TABLE public.push_clicks ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- Saklar global. Hanya HRD/admin yang boleh mengubah.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_push_enabled(p_enabled BOOLEAN)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_enabled BOOLEAN;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya HRD/admin yang dapat mengubah pengiriman notifikasi.';
  END IF;

  UPDATE public.push_settings
     SET enabled = COALESCE(p_enabled, FALSE),
         updated_by = auth.uid()::text,
         updated_at = NOW()
   WHERE id = 'global'
  RETURNING enabled INTO v_enabled;

  IF v_enabled IS NULL THEN
    INSERT INTO public.push_settings (id, enabled, updated_by)
    VALUES ('global', COALESCE(p_enabled, FALSE), auth.uid()::text)
    ON CONFLICT (id) DO UPDATE
      SET enabled = EXCLUDED.enabled,
          updated_by = EXCLUDED.updated_by,
          updated_at = NOW()
    RETURNING enabled INTO v_enabled;
  END IF;

  RETURN v_enabled;
END;
$$;

-- -----------------------------------------------------------------------------
-- Klik notifikasi. URL wajib membawa penanda push=1 agar tidak bisa dipakai
-- mencatat klik biasa. Tidak menyimpan judul/isi notifikasi.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_push_click(p_url TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  IF COALESCE(p_url, '') !~ '[?&]push=1([&#]|$)' THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.employees e
     WHERE e.uid = auth.uid()::text
       AND e.is_active = TRUE
  ) THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.push_clicks (user_uid, url)
  VALUES (auth.uid()::text, left(p_url, 500));

  RETURN TRUE;
END;
$$;

-- -----------------------------------------------------------------------------
-- Ringkasan operasional. Angka 24 jam memakai created_at outbox, kecuali klik.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.push_dashboard()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_enabled          BOOLEAN;
  v_active_employees INTEGER;
  v_subscriptions    INTEGER;
  v_opted_in         INTEGER;
  v_pending          INTEGER;
  v_sent             INTEGER;
  v_failed           INTEGER;
  v_expired          INTEGER;
  v_clicks           INTEGER;
  v_last_sent        TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya HRD/admin yang dapat melihat metrik notifikasi.';
  END IF;

  SELECT COALESCE(
    (SELECT enabled FROM public.push_settings WHERE id = 'global'),
    FALSE
  ) INTO v_enabled;

  SELECT count(*)::int INTO v_active_employees
    FROM public.employees
   WHERE is_active = TRUE;

  SELECT count(*)::int INTO v_subscriptions
    FROM public.push_subscriptions
   WHERE revoked_at IS NULL;

  SELECT count(DISTINCT s.user_uid)::int INTO v_opted_in
    FROM public.push_subscriptions s
    JOIN public.employees e ON e.uid = s.user_uid
   WHERE s.revoked_at IS NULL
     AND e.is_active = TRUE;

  SELECT
    count(*) FILTER (WHERE status = 'pending'),
    count(*) FILTER (WHERE status = 'sent' AND sent_at >= NOW() - INTERVAL '24 hours'),
    count(*) FILTER (WHERE status = 'failed' AND created_at >= NOW() - INTERVAL '24 hours'),
    count(*) FILTER (
      WHERE status IN ('failed', 'skipped')
        AND COALESCE(last_error, '') LIKE '%410%'
        AND created_at >= NOW() - INTERVAL '24 hours'
    )
  INTO v_pending, v_sent, v_failed, v_expired
  FROM public.notification_outbox
  WHERE channel = 'push';

  SELECT count(*)::int INTO v_clicks
    FROM public.push_clicks
   WHERE clicked_at >= NOW() - INTERVAL '24 hours';

  SELECT max(sent_at) INTO v_last_sent
    FROM public.notification_outbox
   WHERE channel = 'push'
     AND status = 'sent';

  RETURN jsonb_build_object(
    'enabled', v_enabled,
    'active_employees', v_active_employees,
    'active_subscriptions', v_subscriptions,
    'opted_in_employees', v_opted_in,
    'opt_in_rate', CASE
      WHEN v_active_employees = 0 THEN 0
      ELSE round(100.0 * v_opted_in / v_active_employees, 1)
    END,
    'pending', v_pending,
    'sent_24h', v_sent,
    'failed_24h', v_failed,
    'expired_24h', v_expired,
    'clicks_24h', v_clicks,
    'last_sent_at', v_last_sent
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_push_enabled(BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_push_click(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.push_dashboard() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.set_push_enabled(BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_push_click(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.push_dashboard() TO authenticated;

GRANT SELECT ON public.push_settings TO service_role;
GRANT ALL ON public.push_clicks TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.push_clicks_id_seq TO service_role;

COMMIT;


-- #############################################################################
-- ### 12-payroll-payouts.sql
-- #############################################################################

-- =============================================================================
-- 12-payroll-payouts.sql — bukti transfer gaji per karyawan per periode
--
-- Satu baris = gaji periode tersebut SUDAH ditransfer. Tidak ada baris = belum.
-- Nominal, rekening, tanggal, referensi, dan bukti di-snapshot saat HRD menandai
-- supaya perubahan absensi/slip setelahnya tidak menghapus bukti transfer.
--
-- RLS: HRD/admin boleh menulis; karyawan hanya boleh membaca baris miliknya.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.payroll_payouts (
  id                  VARCHAR(64) PRIMARY KEY,
  employee_uid        VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
  period_key          CHAR(7) NOT NULL, -- YYYY-MM
  amount              NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
  bank_name           VARCHAR(60) NOT NULL DEFAULT '',
  bank_account_number VARCHAR(30) NOT NULL DEFAULT '' CHECK (bank_account_number ~ '^[0-9]*$'),
  bank_account_name   VARCHAR(100) NOT NULL DEFAULT '',
  paid_date           DATE NOT NULL,
  transfer_ref        VARCHAR(80) NOT NULL DEFAULT '',
  proof_url           TEXT NOT NULL DEFAULT '',
  note                VARCHAR(300) NOT NULL DEFAULT '',
  recorded_by         VARCHAR(128) NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_payroll_payout_emp_period UNIQUE (employee_uid, period_key),
  CONSTRAINT chk_payroll_payout_period CHECK (period_key ~ '^\d{4}-(0[1-9]|1[0-2])$')
);

CREATE INDEX IF NOT EXISTS idx_payroll_payouts_period
  ON public.payroll_payouts(period_key);

ALTER TABLE public.payroll_payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payroll_payouts_admin" ON public.payroll_payouts;
CREATE POLICY "payroll_payouts_admin" ON public.payroll_payouts FOR ALL USING (
  public.is_admin()
) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "payroll_payouts_read_own" ON public.payroll_payouts;
CREATE POLICY "payroll_payouts_read_own" ON public.payroll_payouts FOR SELECT USING (
  public.is_active_employee() AND employee_uid = auth.uid()::text
);

DROP TRIGGER IF EXISTS trg_payroll_payouts_updated_at ON public.payroll_payouts;
CREATE TRIGGER trg_payroll_payouts_updated_at
  BEFORE UPDATE ON public.payroll_payouts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'payroll_payouts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.payroll_payouts;
  END IF;
END $$;

COMMIT;


-- #############################################################################
-- ### 13-payroll-payout-audit.sql
-- #############################################################################

-- =============================================================================
-- 13-payroll-payout-audit.sql — aktor tepercaya + riwayat audit bukti transfer
--
-- Wajib untuk database yang sudah menjalankan 12-payroll-payouts.sql.
-- Skema segar dari 01-schema.sql sudah memuat kolom dan tabel ini.
--
-- `recorded_by` tidak lagi dipercaya dari client: trigger mengisinya dari
-- auth.uid(). Setiap INSERT/UPDATE/DELETE pada payroll_payouts dicatat ke
-- payroll_payout_audit beserta aktor dan snapshot baris lama/baru.
-- =============================================================================

BEGIN;

ALTER TABLE public.payroll_payouts
  ADD COLUMN IF NOT EXISTS recorded_by_uid VARCHAR(128) NOT NULL DEFAULT '';

-- Tanpa FK: riwayat harus tetap ada setelah payout atau karyawan dihapus.
CREATE TABLE IF NOT EXISTS public.payroll_payout_audit (
  id                  BIGSERIAL PRIMARY KEY,
  payout_id           VARCHAR(64) NOT NULL,
  employee_uid        VARCHAR(128) NOT NULL,
  period_key          CHAR(7) NOT NULL,
  action              VARCHAR(8) NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  actor_uid           VARCHAR(128) NOT NULL DEFAULT '',
  actor_name          VARCHAR(128) NOT NULL DEFAULT '',
  old_row             JSONB,
  new_row             JSONB,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Unique (employee_uid, period_key) sudah memberi index; hapus duplikat lama.
DROP INDEX IF EXISTS public.idx_payroll_payouts_employee;

CREATE INDEX IF NOT EXISTS idx_payroll_payout_audit_emp
  ON public.payroll_payout_audit(employee_uid, period_key, created_at DESC);

ALTER TABLE public.payroll_payout_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payroll_payout_audit_admin" ON public.payroll_payout_audit;
CREATE POLICY "payroll_payout_audit_admin" ON public.payroll_payout_audit FOR SELECT USING (
  public.is_admin()
);

CREATE OR REPLACE FUNCTION public.set_payroll_payout_recorded_by()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::text;
  v_name TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT e.name INTO v_name FROM public.employees e WHERE e.uid = v_uid;
    NEW.recorded_by_uid := COALESCE(v_uid, '');
    NEW.recorded_by := COALESCE(v_name, '');
  ELSIF OLD.recorded_by_uid = '' THEN
    SELECT e.name INTO v_name FROM public.employees e WHERE e.uid = v_uid;
    NEW.recorded_by_uid := COALESCE(v_uid, '');
    NEW.recorded_by := COALESCE(v_name, '');
  ELSE
    NEW.recorded_by_uid := OLD.recorded_by_uid;
    NEW.recorded_by := OLD.recorded_by;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payroll_payouts_recorded_by ON public.payroll_payouts;
CREATE TRIGGER trg_payroll_payouts_recorded_by
  BEFORE INSERT OR UPDATE ON public.payroll_payouts
  FOR EACH ROW EXECUTE FUNCTION public.set_payroll_payout_recorded_by();

CREATE OR REPLACE FUNCTION public.log_payroll_payout_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::text;
  v_name TEXT;
BEGIN
  SELECT e.name INTO v_name FROM public.employees e WHERE e.uid = v_uid;
  INSERT INTO public.payroll_payout_audit (
    payout_id, employee_uid, period_key, action, actor_uid, actor_name, old_row, new_row
  ) VALUES (
    COALESCE(NEW.id, OLD.id),
    COALESCE(NEW.employee_uid, OLD.employee_uid),
    COALESCE(NEW.period_key, OLD.period_key),
    TG_OP,
    COALESCE(v_uid, ''),
    COALESCE(v_name, ''),
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_payroll_payouts_audit ON public.payroll_payouts;
CREATE TRIGGER trg_payroll_payouts_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.payroll_payouts
  FOR EACH ROW EXECUTE FUNCTION public.log_payroll_payout_audit();

COMMIT;


-- #############################################################################
-- ### 14-hardening-pajak-rekening.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI 14 — PENGAMANAN KOLOM GAJI, PAJAK, DAN REKENING
-- =============================================================================
-- Kenapa perlu:
--   * RLS hanya membatasi BARIS, bukan KOLOM. Policy `employee_profiles_update_own`
--     dan `is_supervisor_of()` membuat karyawan bisa mengubah PTKP/status pegawai/
--     rekeningnya sendiri, dan supervisor bisa mengubah gaji/PTKP bawahannya
--     lewat REST API (sudah diuji: HTTP 200, 1 baris berubah).
--   * Aplikasi kini mengunci field itu di UI + context, tetapi lapisan database
--     tetap harus menolak agar tidak bisa dilewati dengan memanggil REST langsung.
--
-- Aman dijalankan berulang (idempoten). Jalankan di Supabase SQL Editor.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Lindungi kolom pajak & rekening pada employee_profiles
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_sensitive_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.ptkp_status          IS DISTINCT FROM OLD.ptkp_status
     OR NEW.ptkp_scheme        IS DISTINCT FROM OLD.ptkp_scheme
     OR NEW.tax_employment_status IS DISTINCT FROM OLD.tax_employment_status
     OR NEW.family_verified_at IS DISTINCT FROM OLD.family_verified_at
     OR NEW.marital_status     IS DISTINCT FROM OLD.marital_status
     OR NEW.children_count     IS DISTINCT FROM OLD.children_count
     OR NEW.dependents_others  IS DISTINCT FROM OLD.dependents_others
     OR NEW.npwp_number        IS DISTINCT FROM OLD.npwp_number
     OR NEW.bank_name          IS DISTINCT FROM OLD.bank_name
     OR NEW.bank_account_number IS DISTINCT FROM OLD.bank_account_number
     OR NEW.bank_account_name  IS DISTINCT FROM OLD.bank_account_name
  THEN
    RAISE EXCEPTION 'Kolom pajak (PTKP/status/NPWP), data keluarga, dan rekening hanya boleh diubah Admin HRD.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_sensitive_profile_columns ON public.employee_profiles;
CREATE TRIGGER trg_guard_sensitive_profile_columns
  BEFORE UPDATE ON public.employee_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_sensitive_profile_columns();

-- ---------------------------------------------------------------------------
-- 2. Lindungi gaji pokok pada employees
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_employee_salary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.base_salary IS DISTINCT FROM OLD.base_salary THEN
    RAISE EXCEPTION 'Gaji pokok hanya boleh diubah Admin HRD.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_employee_salary ON public.employees;
CREATE TRIGGER trg_guard_employee_salary
  BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.guard_employee_salary();

-- ---------------------------------------------------------------------------
-- 3. Penghasilan periodik (THR/bonus) tidak boleh dobel per karyawan+periode+jenis
--    Duplikat lama (bila ada) dipertahankan yang paling awal, sisanya dihapus.
-- ---------------------------------------------------------------------------
DELETE FROM public.employee_period_incomes a
USING public.employee_period_incomes b
WHERE a.employee_uid = b.employee_uid
  AND a.period_key   = b.period_key
  AND a.kind         = b.kind
  AND (a.created_at, a.id) < (b.created_at, b.id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_period_incomes_unique_kind'
  ) THEN
    ALTER TABLE public.employee_period_incomes
      ADD CONSTRAINT employee_period_incomes_unique_kind
      UNIQUE (employee_uid, period_key, kind);
  END IF;
END $$;

COMMIT;

-- Wajib: beri tahu PostgREST agar schema cache dimuat ulang.
NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- VERIFIKASI (jalankan setelah migrasi):
--   1. Login sebagai karyawan, coba ubah PTKP sendiri -> harus 403/42501.
--   2. Login sebagai supervisor, coba ubah base_salary bawahan -> harus 403/42501.
--   3. Tambah THR dua kali untuk karyawan+periode yang sama -> baris tetap satu
--      (aplikasi meng-upsert, constraint mencegah duplikat dari luar aplikasi).
-- =============================================================================


-- #############################################################################
-- ### 15-employee-document-kinds.sql
-- #############################################################################

-- 15-employee-document-kinds.sql
--
-- Meluaskan jenis dokumen karyawan pada tabel `employee_documents`.
--
-- Sebelumnya CHECK constraint hanya mengizinkan 'ktp' dan 'kk', sehingga unggahan
-- dokumen pendukung (Ijazah, Sertifikat, Dokumen lain — boleh PDF/Word/Excel yang
-- disimpan di Cloudflare R2) ditolak dengan:
--   ERROR 23514: new row for relation "employee_documents" violates check
--   constraint "employee_documents_kind_check"
--
-- Jalankan di Supabase SQL Editor, lalu skema di-reload agar PostgREST tahu
-- nilai baru. Idempoten: aman dijalankan berulang.

begin;

alter table public.employee_documents
  drop constraint if exists employee_documents_kind_check;

alter table public.employee_documents
  add constraint employee_documents_kind_check
  check (kind in ('ktp', 'kk', 'ijazah', 'sertifikat', 'lainnya'));

comment on constraint employee_documents_kind_check on public.employee_documents is
  'Jenis dokumen karyawan: ktp/kk berupa foto terkompresi; ijazah, sertifikat, dan lainnya boleh PDF/Word/Excel (disimpan di Cloudflare R2).';

commit;

notify pgrst, 'reload schema';


-- #############################################################################
-- ### 16-contract-templates-and-signatures.sql
-- #############################################################################

-- =============================================================================
-- 16-contract-templates-and-signatures.sql
-- Template PKO/PKWT/PKWTT, distribusi per karyawan, tombol "Saya Sudah
-- Membaca dan Setuju", serta coretan tanda tangan (PNG Data URL).
--
-- Jalankan di Supabase SQL Editor SETELAH 02-rls-seed.sql (dan 16 aman
-- dijalankan berulang). Idempoten: hanya menambah tabel/kolom/fungsi yang
-- belum ada, tidak menghapus data kontrak lama.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Tabel template buatan HRD
-- -----------------------------------------------------------------------------
create table if not exists public.contract_templates (
  id              varchar(128) primary key,
  title           varchar(160) not null,
  contract_type   varchar(10) not null check (contract_type in ('PKWT', 'PKO', 'PKWTT')),
  contract_number varchar(80) not null,
  intro_text      text not null,
  clauses         jsonb not null default '[]'::jsonb,
  notes           varchar(500) not null default '',
  created_by      varchar(120) not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

grant select, insert, update, delete on public.contract_templates to authenticated;

alter table public.contract_templates enable row level security;
drop policy if exists "contract_templates_select" on public.contract_templates;
create policy "contract_templates_select" on public.contract_templates
  for select using (public.is_admin());
drop policy if exists "contract_templates_admin_write" on public.contract_templates;
create policy "contract_templates_admin_write" on public.contract_templates
  for all using (public.is_admin()) with check (public.is_admin());

-- -----------------------------------------------------------------------------
-- 2. Kolom distribusi + persetujuan + tanda tangan pada kontrak per karyawan
-- -----------------------------------------------------------------------------
alter table public.employee_contracts
  add column if not exists template_id        varchar(128),
  add column if not exists template_title     varchar(160) not null default '',
  add column if not exists contract_type      varchar(10) not null default 'PKWT',
  add column if not exists assigned_at        timestamptz,
  add column if not exists assigned_by        varchar(120) not null default '',
  add column if not exists signature_data_url text not null default '',
  add column if not exists consent_at         timestamptz,
  add column if not exists signed_at          timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.employee_contracts'::regclass
       and conname = 'chk_contract_signature_size'
  ) then
    alter table public.employee_contracts
      add constraint chk_contract_signature_size
      check (char_length(signature_data_url) <= 700000);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.employee_contracts'::regclass
       and conname = 'employee_contracts_contract_type_check'
  ) then
    alter table public.employee_contracts
      add constraint employee_contracts_contract_type_check
      check (contract_type in ('PKWT', 'PKO', 'PKWTT'));
  end if;
end $$;

-- Komentar skema untuk dokumentasi PostgREST / dashboard.
comment on column public.employee_contracts.signature_data_url is
  'Coretan tanda tangan karyawan (PNG Data URL, maksimal 700.000 karakter).';
comment on column public.employee_contracts.consent_at is
  'Waktu karyawan menekan "Saya Sudah Membaca dan Setuju" saat menandatangani.';
comment on column public.employee_contracts.signed_at is
  'Waktu tanda tangan coretan disimpan.';

-- -----------------------------------------------------------------------------
-- 3. RPC tanda tangan mandiri: hanya boleh mengubah kontrak milik sendiri.
--    Dilindungi SECURITY DEFINER, karena karyawan tidak punya hak UPDATE
--    langsung pada tabel employee_contracts / employees.
-- -----------------------------------------------------------------------------
create or replace function public.submit_my_contract_signature(
  p_signature_data text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid text := auth.uid()::text;
  v_sig text := coalesce(p_signature_data, '');
begin
  if v_uid is null then
    raise exception 'Sesi login tidak aktif.';
  end if;
  if not public.is_verified_user() then
    raise exception 'Verifikasi email akun Anda terlebih dahulu.';
  end if;
  if v_sig not like 'data:image/png;base64,%' then
    raise exception 'Tanda tangan tidak valid.';
  end if;
  if char_length(v_sig) > 700000 then
    raise exception 'Ukuran tanda tangan terlalu besar.';
  end if;

  update public.employee_contracts
     set signature_data_url = v_sig,
         consent_at = now(),
         signed_at = now(),
         updated_at = now()
   where employee_uid = v_uid;

  if not found then
    raise exception 'Dokumen kontrak belum ditetapkan HRD.';
  end if;

  update public.employees
     set contract_signed = true,
         contract_signed_at = now(),
         updated_at = now()
   where uid = v_uid
     and is_active = true;

  if not found then
    raise exception 'Akun karyawan tidak ditemukan atau sudah nonaktif.';
  end if;

  return true;
end;
$$;

revoke all on function public.submit_my_contract_signature(text) from public;
grant execute on function public.submit_my_contract_signature(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Realtime + reload PostgREST
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'contract_templates'
  ) then
    alter publication supabase_realtime add table public.contract_templates;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;


-- #############################################################################
-- ### 17-employee-inventory.sql
-- #############################################################################

-- =============================================================================
-- 17-employee-inventory.sql — INVENTARIS BARANG YANG DIPEGANG KARYAWAN
-- =============================================================================
-- Fitur:
--   * Master jenis barang (seragam, ID card, perangkat, kunci, dll) yang bisa
--     ditambah/diubah HRD tanpa mengubah kode.
--   * Penugasan barang ke karyawan: jumlah, tanggal serah, kondisi, status.
--   * Snapshot barang pada pengajuan Exit Clearance (`asset_checklist`) supaya
--     HRD tahu apa yang harus dikembalikan saat proses keluar.
--
-- Aman dijalankan berulang (IF NOT EXISTS / DROP POLICY IF EXISTS).
-- Jalankan di SQL Editor proyek DEMO, atau:
--   npx supabase db push
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Master jenis barang inventaris
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_items (
    id              VARCHAR(64) PRIMARY KEY,
    name            VARCHAR(120) NOT NULL,
    category        VARCHAR(40) NOT NULL DEFAULT 'Lainnya',
    unit            VARCHAR(20) NOT NULL DEFAULT 'pcs',
    requires_return BOOLEAN NOT NULL DEFAULT TRUE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    notes           VARCHAR(300) NOT NULL DEFAULT '',
    created_by      VARCHAR(120) NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 2. Barang yang dipegang karyawan
--    item_name/category/unit/requires_return disalin dari master saat serah
--    terima agar riwayat tetap utuh bila master diubah atau dihapus.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_inventory (
    id              VARCHAR(64) PRIMARY KEY,
    employee_uid    VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
    item_id         VARCHAR(64) REFERENCES public.inventory_items(id) ON DELETE SET NULL,
    item_name       VARCHAR(120) NOT NULL,
    category        VARCHAR(40) NOT NULL DEFAULT 'Lainnya',
    unit            VARCHAR(20) NOT NULL DEFAULT 'pcs',
    requires_return BOOLEAN NOT NULL DEFAULT TRUE,
    quantity        INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 999),
    issued_date     DATE NOT NULL DEFAULT CURRENT_DATE,
    condition       VARCHAR(20) NOT NULL DEFAULT 'Baik'
                    CHECK (condition IN ('Baik', 'Rusak Ringan', 'Rusak Berat')),
    status          VARCHAR(20) NOT NULL DEFAULT 'Dipegang'
                    CHECK (status IN ('Dipegang', 'Dikembalikan', 'Hilang', 'Rusak')),
    returned_at     TIMESTAMPTZ,
    notes           VARCHAR(300) NOT NULL DEFAULT '',
    recorded_by     VARCHAR(120) NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_employee_inventory_employee
    ON public.employee_inventory (employee_uid, status);
CREATE INDEX IF NOT EXISTS idx_employee_inventory_item
    ON public.employee_inventory (item_id);

-- -----------------------------------------------------------------------------
-- 3. Snapshot barang pada pengajuan Exit Clearance
--    Contoh isi: [{"inventoryId":"inv_...","itemName":"Seragam","quantity":2,
--    "requiresReturn":true,"status":"Dipegang",...}]
-- -----------------------------------------------------------------------------
ALTER TABLE public.exit_clearance_requests
    ADD COLUMN IF NOT EXISTS asset_checklist JSONB NOT NULL DEFAULT '[]'::jsonb;

-- -----------------------------------------------------------------------------
-- 4. Hak akses (RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_inventory ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventory_items TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_inventory TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "inventory_items_select" ON public.inventory_items;
CREATE POLICY "inventory_items_select" ON public.inventory_items FOR SELECT USING (
    public.is_admin() OR public.is_active_employee()
);

DROP POLICY IF EXISTS "inventory_items_insert" ON public.inventory_items;
CREATE POLICY "inventory_items_insert" ON public.inventory_items FOR INSERT WITH CHECK (
    public.is_admin()
);

DROP POLICY IF EXISTS "inventory_items_update" ON public.inventory_items;
CREATE POLICY "inventory_items_update" ON public.inventory_items FOR UPDATE USING (
    public.is_admin()
) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "inventory_items_delete" ON public.inventory_items;
CREATE POLICY "inventory_items_delete" ON public.inventory_items FOR DELETE USING (
    public.is_admin()
);

DROP POLICY IF EXISTS "employee_inventory_select" ON public.employee_inventory;
CREATE POLICY "employee_inventory_select" ON public.employee_inventory FOR SELECT USING (
    public.is_admin()
    OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
    OR public.is_supervisor_of(employee_uid)
);

DROP POLICY IF EXISTS "employee_inventory_insert" ON public.employee_inventory;
CREATE POLICY "employee_inventory_insert" ON public.employee_inventory FOR INSERT WITH CHECK (
    public.is_admin()
);

DROP POLICY IF EXISTS "employee_inventory_update" ON public.employee_inventory;
CREATE POLICY "employee_inventory_update" ON public.employee_inventory FOR UPDATE USING (
    public.is_admin()
) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "employee_inventory_delete" ON public.employee_inventory;
CREATE POLICY "employee_inventory_delete" ON public.employee_inventory FOR DELETE USING (
    public.is_admin()
);

-- -----------------------------------------------------------------------------
-- 5. Trigger updated_at
-- -----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_inventory_items_updated_at ON public.inventory_items;
CREATE TRIGGER trg_inventory_items_updated_at
    BEFORE UPDATE ON public.inventory_items
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_employee_inventory_updated_at ON public.employee_inventory;
CREATE TRIGGER trg_employee_inventory_updated_at
    BEFORE UPDATE ON public.employee_inventory
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. Realtime (perubahan barang langsung terlihat di sesi lain)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'inventory_items'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory_items;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'employee_inventory'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.employee_inventory;
    END IF;
END $$;

-- Verifikasi cepat.
SELECT
    to_regclass('public.inventory_items')    AS tabel_master,
    to_regclass('public.employee_inventory') AS tabel_penugasan,
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'exit_clearance_requests'
        AND column_name = 'asset_checklist')  AS kolom_asset_checklist;

COMMIT;


-- #############################################################################
-- ### 18-contract-signed-scan.sql
-- #############################################################################

-- =============================================================================
-- 18-contract-signed-scan.sql
-- Menyimpan hasil pindaian kontrak PKO/PKWT/PKWTT yang sudah ditandatangani
-- basah dan diberi materai. Berkasnya sendiri ada di Cloudflare R2 folder
-- `documents/<uid>/`; tabel hanya menyimpan object key + waktu unggah.
--
-- Jalankan di Supabase SQL Editor SETELAH 16-contract-templates-and-signatures.sql.
-- Idempoten: aman dijalankan berulang dan tidak menghapus data kontrak lama.
-- =============================================================================

begin;

alter table public.employee_contracts
  add column if not exists signed_scan_url         text not null default '',
  add column if not exists signed_scan_uploaded_at timestamptz;

comment on column public.employee_contracts.signed_scan_url is
  'Object key Cloudflare R2 hasil pindaian kontrak bertanda tangan basah & bermaterai (kosong bila belum diunggah).';
comment on column public.employee_contracts.signed_scan_uploaded_at is
  'Waktu Admin HRD mengunggah hasil pindaian kontrak.';

notify pgrst, 'reload schema';

commit;


-- #############################################################################
-- ### 19-contract-scan-review.sql
-- #############################################################################

-- =============================================================================
-- 19-contract-scan-review.sql
-- Karyawan mengunggah hasil pindaian kontrak PKO/PKWT/PKWTT yang sudah
-- ditandatangani basah & bermaterai; Admin HRD memverifikasi berkas tersebut.
--
-- Berkas disimpan di Cloudflare R2 folder `contracts/<uid>/`. Tabel hanya
-- menyimpan object key, aktor, dan status verifikasi.
--
-- Jalankan di Supabase SQL Editor SETELAH 18-contract-signed-scan.sql.
-- Idempoten: aman dijalankan berulang dan tidak menghapus data kontrak lama.
-- =============================================================================

begin;

alter table public.employee_contracts
  add column if not exists signed_scan_review_status text not null default 'Belum',
  add column if not exists signed_scan_review_notes  text not null default '',
  add column if not exists signed_scan_reviewed_by   text not null default '',
  add column if not exists signed_scan_reviewed_at   timestamptz,
  add column if not exists signed_scan_uploaded_by   text not null default '';

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'chk_contract_scan_review_status'
       and conrelid = 'public.employee_contracts'::regclass
  ) then
    alter table public.employee_contracts
      add constraint chk_contract_scan_review_status
      check (signed_scan_review_status in ('Belum', 'Menunggu', 'Valid', 'Ditolak'));
  end if;
end $$;

comment on column public.employee_contracts.signed_scan_review_status is
  'Status verifikasi HRD atas hasil pindaian: Belum/Menunggu/Valid/Ditolak.';
comment on column public.employee_contracts.signed_scan_review_notes is
  'Alasan HRD bila hasil pindaian ditolak (maks. 300 karakter).';
comment on column public.employee_contracts.signed_scan_reviewed_by is
  'Nama Admin HRD yang memverifikasi hasil pindaian.';
comment on column public.employee_contracts.signed_scan_reviewed_at is
  'Waktu Admin HRD memverifikasi hasil pindaian.';
comment on column public.employee_contracts.signed_scan_uploaded_by is
  'Aktor pengunggah hasil pindaian: Karyawan atau Admin HRD.';

-- Data lama: berkas sudah ada tetapi belum pernah diverifikasi. Masukkan ke
-- antrean HRD sekali agar statusnya jelas.
update public.employee_contracts
   set signed_scan_review_status = 'Menunggu',
       signed_scan_uploaded_by = case
         when btrim(signed_scan_uploaded_by) = '' then 'Admin HRD'
         else signed_scan_uploaded_by
       end
 where signed_scan_url <> ''
   and signed_scan_review_status = 'Belum';

-- -----------------------------------------------------------------------------
-- Karyawan: unggah / ganti / hapus hasil pindaian kontrak miliknya sendiri.
-- RLS employee_contracts hanya mengizinkan HRD menulis, jadi aksi ini lewat
-- SECURITY DEFINER dengan validasi ketat: key wajib di folder contracts/<uid>/.
-- Kirim p_scan_url = '' untuk menghapus (hanya bila belum berstatus Valid).
-- -----------------------------------------------------------------------------
create or replace function public.submit_my_contract_scan(
  p_scan_url text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid text := auth.uid()::text;
  v_key text := btrim(coalesce(p_scan_url, ''));
  v_status text;
begin
  if v_uid is null then
    raise exception 'Sesi login tidak aktif.';
  end if;
  if not public.is_verified_user() then
    raise exception 'Verifikasi email akun Anda terlebih dahulu.';
  end if;
  if not exists (
    select 1 from public.employees
     where uid = v_uid and is_active = true
  ) then
    raise exception 'Akun karyawan tidak ditemukan atau sudah nonaktif.';
  end if;

  if v_key <> '' then
    if char_length(v_key) > 300
       or split_part(v_key, '/', 1) <> 'contracts'
       or split_part(v_key, '/', 2) <> v_uid
       or split_part(v_key, '/', 3) !~ '^[A-Za-z0-9._-]{1,160}$'
       or split_part(v_key, '/', 4) <> ''
    then
      raise exception 'Berkas harus tersimpan di Cloudflare R2 folder contracts/%/.', v_uid;
    end if;
  end if;

  select signed_scan_review_status
    into v_status
    from public.employee_contracts
   where employee_uid = v_uid
     for update;

  if not found then
    raise exception 'Dokumen kontrak belum ditetapkan HRD.';
  end if;
  if v_status = 'Valid' then
    raise exception 'Hasil pindaian sudah diverifikasi HRD. Hubungi Admin HRD untuk menggantinya.';
  end if;

  update public.employee_contracts
     set signed_scan_url = v_key,
         signed_scan_uploaded_at = case when v_key = '' then null else now() end,
         signed_scan_uploaded_by = case when v_key = '' then '' else 'Karyawan' end,
         signed_scan_review_status = case when v_key = '' then 'Belum' else 'Menunggu' end,
         signed_scan_review_notes = '',
         signed_scan_reviewed_by = '',
         signed_scan_reviewed_at = null,
         updated_at = now()
   where employee_uid = v_uid;

  return true;
end;
$$;

revoke all on function public.submit_my_contract_scan(text) from public;
grant execute on function public.submit_my_contract_scan(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Admin HRD: validasi / tolak hasil pindaian milik karyawan mana pun.
-- -----------------------------------------------------------------------------
create or replace function public.review_contract_scan(
  p_employee_uid text,
  p_status text,
  p_notes text default ''
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reviewer text;
begin
  if not public.is_admin() then
    raise exception 'Hanya Admin HRD yang dapat memverifikasi kontrak.';
  end if;
  if p_status not in ('Valid', 'Ditolak') then
    raise exception 'Status verifikasi tidak valid.';
  end if;
  if p_status = 'Ditolak' and btrim(coalesce(p_notes, '')) = '' then
    raise exception 'Isi catatan alasan penolakan terlebih dahulu.';
  end if;

  select name
    into v_reviewer
    from public.employees
   where uid = auth.uid()::text;
  v_reviewer := coalesce(nullif(btrim(v_reviewer), ''), 'Admin HRD');

  update public.employee_contracts
     set signed_scan_review_status = p_status,
         signed_scan_review_notes = left(btrim(coalesce(p_notes, '')), 300),
         signed_scan_reviewed_by = v_reviewer,
         signed_scan_reviewed_at = now(),
         updated_at = now()
   where employee_uid = p_employee_uid
     and signed_scan_url <> '';

  if not found then
    raise exception 'Belum ada hasil pindaian kontrak untuk diverifikasi.';
  end if;

  -- Sinkronkan status kontrak tertandatangani pada tabel employees agar
  -- konsisten dengan hasil validasi pindaian PKWT/PKO/PKWTT.
  update public.employees
     set contract_signed = (p_status = 'Valid'),
         contract_signed_at = case
           when p_status = 'Valid' then coalesce(contract_signed_at, now())
           else null
         end,
         updated_at = now()
   where uid = p_employee_uid;

  return true;
end;
$$;

-- Backfill satu kali untuk kontrak yang sudah berstatus Valid agar
-- kolom employees.contract_signed ikut sinkron.
update public.employees e
   set contract_signed = true,
       contract_signed_at = coalesce(e.contract_signed_at, c.signed_scan_reviewed_at, now())
  from public.employee_contracts c
 where c.employee_uid = e.uid
   and c.signed_scan_review_status = 'Valid'
   and e.contract_signed = false;

revoke all on function public.review_contract_scan(text, text, text) from public;
grant execute on function public.review_contract_scan(text, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;


-- #############################################################################
-- ### 22-login-directory.sql
-- #############################################################################

-- =============================================================================
-- 22. DIREKTORI LOGIN — kartu "Masuk cepat" mengikuti isi database
-- =============================================================================
-- Halaman login menampilkan kartu akun yang bisa diklik. Sebelum berkas ini,
-- daftar kartu ditulis mati di frontend (70 akun demo). Akibatnya project yang
-- hanya berisi 1 akun HRD (mis. hasil `20-bootstrap-admin.sql` atau
-- `21-reset-keep-hrd-only.sql`) tetap menampilkan 70 kartu yang tidak ada di
-- database — semuanya gagal login.
--
-- Fungsi `public.login_directory()` membuat kartu mengikuti isi tabel
-- `employees`: 1 akun di database = 1 kartu, 50 akun = 50 kartu, 0 akun = tidak
-- ada kartu (formulir email + kata sandi tetap bisa dipakai).
--
-- Kenapa perlu fungsi SECURITY DEFINER: sebelum login aplikasi hanya memegang
-- anon key, sedangkan policy RLS `employees` menolak anon. Fungsi ini pemiliknya
-- postgres sehingga membaca tabel tanpa RLS, dan hanya membuka kolom di bawah.
--
-- Kolom yang dibuka sengaja MINIMAL: nama, email, peran, jabatan, divisi, status
-- aktif, dan `has_login` (apakah emailnya punya akun di auth.users). NIK, gaji,
-- alamat, tanggal lahir, dan foto TIDAK ikut — halaman login tidak
-- membutuhkannya, dan anon key ikut terkirim ke setiap browser.
--
-- `has_login` mencegah kebingungan yang nyata: seeder (mis. `demo:seed50` /
-- `seed-demo-2years`) mengisi tabel `employees` lebih dulu, sedangkan akun
-- login-nya dibuat belakangan dengan menempelkan SQL akun. Selama akun login itu
-- belum ada, satu klik pada kartunya selalu gagal dengan pesan "Email atau kata
-- sandi salah" (Supabase tidak membedakan akun tak ada vs sandi salah). Dengan
-- kolom ini kartunya ditandai "Belum ada akun login" alih-alih dicoba.
--
-- Mematikan fitur ini (daftar kartu kembali ke akun demo bawaan aplikasi):
--   revoke execute on function public.login_directory() from anon;
--
-- Aman dijalankan berulang. Jalankan di SQL Editor setelah 01..03; tidak wajib
-- untuk database yang sudah berjalan, tetapi tanpa berkas ini kartu login memakai
-- daftar demo bawaan.
-- =============================================================================

BEGIN;

-- Fungsi versi lama (6 kolom, tanpa has_login) HARUS dibuang dulu: menambah kolom
-- pada RETURNS TABLE mengubah tipe balikan, dan CREATE OR REPLACE menolaknya
-- dengan "ERROR: 42P13 cannot change return type of existing function". GRANT di
-- bawah mengembalikan hak akses anon yang ikut hilang bersama fungsi lama.
DROP FUNCTION IF EXISTS public.login_directory();

-- "position" WAJIB dikutip: tanpa kutip, PostgreSQL membacanya sebagai awal
-- sintaks POSITION(...) dan berkas gagal dengan syntax error at or near "position".
CREATE OR REPLACE FUNCTION public.login_directory()
RETURNS TABLE (
    email      TEXT,
    name       TEXT,
    role       TEXT,
    "position" TEXT,
    division   TEXT,
    is_active  BOOLEAN,
    has_login  BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.email::TEXT,
    e.name::TEXT,
    e.role::TEXT,
    e.position::TEXT,
    COALESCE(d.name, '')::TEXT,
    e.is_active,
    EXISTS (
      SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(e.email)
    ) AS has_login
  FROM public.employees e
  LEFT JOIN public.divisions d ON d.id = e.division_id
  WHERE e.email <> ''
  ORDER BY e.is_active DESC, e.name ASC;
$$;

REVOKE ALL ON FUNCTION public.login_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_directory() TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Verifikasi cepat (opsional, jalankan terpisah):
--   SELECT count(*) FROM public.login_directory();
--   SELECT * FROM public.login_directory() ORDER BY name;
--   -- baris kepegawaian yang belum punya akun login (kartunya akan ditandai):
--   SELECT email, name FROM public.login_directory() WHERE NOT has_login;


-- #############################################################################
-- ### 23-security-audit-hardening.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI 23 — PENGUATAN KEAMANAN AUDIT PENUH (RLS, TRIGGER & RPC)
-- =============================================================================
-- Memperbaiki temuan audit keamanan tanpa memutus alur sah HRD/Supervisor/Karyawan:
-- 1. `is_verified_user()` tidak lagi mempercayai `user_metadata.email_verified`
--    yang dapat diubah sendiri oleh user lewat `auth.updateUser()`.
-- 2. `is_admin()` memastikan pemilik `admin_grants` yang masih punya baris
--    `employees` tetap wajib berstatus aktif & berperan `'hrd'`, serta trigger
--    otomatis mencabut `admin_grants` ketika peran turun dari `'hrd'`.
-- 3. Trigger `guard_sensitive_profile_columns` dan `guard_employee_salary`
--    berlaku untuk `BEFORE INSERT OR UPDATE` (tidak bisa dilewati lewat INSERT).
-- 4. Guard kolom sisi server (`BEFORE INSERT OR UPDATE`) pada `attendance_records`,
--    `leave_requests`, `overtime_requests`, `shift_swap_requests`, `todo_tasks`,
--    dan `employee_documents` agar karyawan tidak dapat menyetujui/memvalidasi
--    atau memanipulasi angka lembur/presensi miliknya sendiri lewat REST API.
-- 5. Validasi skema URL aman pada `update_my_contact` dan segmen key R2 di
--    `submit_my_contract_scan`.
--
-- Aman dijalankan berulang (idempoten). Jalankan di Supabase SQL Editor.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. is_verified_user(): hanya klaim root JWT / auth.users.email_confirmed_at
-- ---------------------------------------------------------------------------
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
      OR EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE u.id = auth.uid()
          AND u.email_confirmed_at IS NOT NULL
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- 2. is_admin() + sinkronisasi otomatis admin_grants saat demosi/nonaktif
-- ---------------------------------------------------------------------------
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
            AND (e.uid IS NULL OR (e.is_active = TRUE AND e.role = 'hrd'))
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sync_admin_grants_on_employee_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role <> 'hrd' OR NEW.is_active = FALSE THEN
    DELETE FROM public.admin_grants WHERE uid = NEW.uid;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sync_admin_grants_on_employee_change ON public.employees;
CREATE TRIGGER trg_sync_admin_grants_on_employee_change
  AFTER UPDATE OF role, is_active ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.sync_admin_grants_on_employee_change();

-- Bersihkan grant yatim jika sebelumnya sudah ada user yang didemosikan/nonaktif.
DELETE FROM public.admin_grants g
USING public.employees e
WHERE e.uid = g.uid
  AND (e.role <> 'hrd' OR e.is_active = FALSE);

-- ---------------------------------------------------------------------------
-- 3. Perluas guard pajak/rekening & gaji agar melindungi INSERT juga
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_sensitive_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.ptkp_status, '') <> ''
       OR COALESCE(NEW.ptkp_scheme, 'otomatis') <> 'otomatis'
       OR COALESCE(NEW.tax_employment_status, 'tetap') <> 'tetap'
       OR NEW.family_verified_at IS NOT NULL
       OR COALESCE(NEW.marital_status, '') <> ''
       OR NEW.children_count IS NOT NULL
       OR COALESCE(NEW.dependents_others, 0) <> 0
       OR COALESCE(NEW.npwp_number, '') <> ''
       OR COALESCE(NEW.bank_name, '') <> ''
       OR COALESCE(NEW.bank_account_number, '') <> ''
       OR COALESCE(NEW.bank_account_name, '') <> ''
    THEN
      RAISE EXCEPTION 'Kolom pajak (PTKP/status/NPWP), data keluarga, dan rekening hanya boleh diisi Admin HRD.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.ptkp_status          IS DISTINCT FROM OLD.ptkp_status
     OR NEW.ptkp_scheme        IS DISTINCT FROM OLD.ptkp_scheme
     OR NEW.tax_employment_status IS DISTINCT FROM OLD.tax_employment_status
     OR NEW.family_verified_at IS DISTINCT FROM OLD.family_verified_at
     OR NEW.marital_status     IS DISTINCT FROM OLD.marital_status
     OR NEW.children_count     IS DISTINCT FROM OLD.children_count
     OR NEW.dependents_others  IS DISTINCT FROM OLD.dependents_others
     OR NEW.npwp_number        IS DISTINCT FROM OLD.npwp_number
     OR NEW.bank_name          IS DISTINCT FROM OLD.bank_name
     OR NEW.bank_account_number IS DISTINCT FROM OLD.bank_account_number
     OR NEW.bank_account_name  IS DISTINCT FROM OLD.bank_account_name
  THEN
    RAISE EXCEPTION 'Kolom pajak (PTKP/status/NPWP), data keluarga, dan rekening hanya boleh diubah Admin HRD.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_sensitive_profile_columns ON public.employee_profiles;
CREATE TRIGGER trg_guard_sensitive_profile_columns
  BEFORE INSERT OR UPDATE ON public.employee_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_sensitive_profile_columns();

CREATE OR REPLACE FUNCTION public.guard_employee_salary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.base_salary, 0) <> 0 OR NEW.attendance_exempt IS TRUE THEN
      RAISE EXCEPTION 'Gaji pokok dan bebas presensi hanya boleh ditetapkan Admin HRD.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.base_salary IS DISTINCT FROM OLD.base_salary
     OR NEW.attendance_exempt IS DISTINCT FROM OLD.attendance_exempt
     OR NEW.role IS DISTINCT FROM OLD.role
  THEN
    RAISE EXCEPTION 'Gaji pokok, peran, dan status bebas presensi hanya boleh diubah Admin HRD.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_employee_salary ON public.employees;
CREATE TRIGGER trg_guard_employee_salary
  BEFORE INSERT OR UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.guard_employee_salary();

-- ---------------------------------------------------------------------------
-- 4. Guard kolom workflow pada presensi, dokumen, cuti, lembur, tukar shift, tugas
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_attendance_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.admin_validation_status <> 'Menunggu'
       OR COALESCE(NEW.admin_validation_notes, '') <> ''
       OR COALESCE(NEW.validated_by, '') <> ''
       OR NEW.validated_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'Status validasi presensi hanya boleh ditetapkan Admin/Supervisor.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF NEW.employee_uid IS DISTINCT FROM OLD.employee_uid
     OR NEW.attendance_date IS DISTINCT FROM OLD.attendance_date
     OR NEW.shift_code IS DISTINCT FROM OLD.shift_code
     OR NEW.clock_in_time IS DISTINCT FROM OLD.clock_in_time
     OR NEW.late_minutes IS DISTINCT FROM OLD.late_minutes
     OR NEW.admin_validation_status IS DISTINCT FROM OLD.admin_validation_status
     OR NEW.admin_validation_notes IS DISTINCT FROM OLD.admin_validation_notes
     OR NEW.validated_by IS DISTINCT FROM OLD.validated_by
     OR NEW.validated_at IS DISTINCT FROM OLD.validated_at
  THEN
    RAISE EXCEPTION 'Karyawan tidak diizinkan mengubah jam masuk, keterlambatan, atau hasil validasi presensi.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_attendance_columns ON public.attendance_records;
CREATE TRIGGER trg_guard_attendance_columns
  BEFORE INSERT OR UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.guard_attendance_columns();

CREATE OR REPLACE FUNCTION public.guard_employee_document_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.validation_status <> 'Menunggu'
       OR COALESCE(NEW.validation_notes, '') <> ''
       OR COALESCE(NEW.validated_by, '') <> ''
       OR NEW.validated_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'Status validasi KTP/KK hanya boleh ditetapkan Admin/Supervisor.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF NEW.validation_status <> 'Menunggu'
     OR COALESCE(NEW.validation_notes, '') <> ''
     OR COALESCE(NEW.validated_by, '') <> ''
     OR NEW.validated_at IS NOT NULL
  THEN
    RAISE EXCEPTION 'Karyawan tidak diizinkan menyetujui dokumen KTP/KK miliknya sendiri.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_employee_document_columns ON public.employee_documents;
CREATE TRIGGER trg_guard_employee_document_columns
  BEFORE INSERT OR UPDATE ON public.employee_documents
  FOR EACH ROW EXECUTE FUNCTION public.guard_employee_document_columns();

CREATE OR REPLACE FUNCTION public.guard_leave_and_overtime_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() OR public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'Menunggu'
       OR COALESCE(NEW.hrd_status, '') <> ''
       OR COALESCE(NEW.supervisor_status, '') NOT IN ('', 'Menunggu')
       OR COALESCE(NEW.reviewed_by, '') <> ''
       OR COALESCE(NEW.hrd_reviewed_by, '') <> ''
       OR NEW.hrd_reviewed_at IS NOT NULL
       OR COALESCE(NEW.supervisor_reviewed_by, '') <> ''
       OR NEW.supervisor_reviewed_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'Pengajuan baru harus berstatus Menunggu.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.hrd_status IS DISTINCT FROM OLD.hrd_status
     OR NEW.supervisor_status IS DISTINCT FROM OLD.supervisor_status
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.hrd_reviewed_by IS DISTINCT FROM OLD.hrd_reviewed_by
     OR NEW.hrd_reviewed_at IS DISTINCT FROM OLD.hrd_reviewed_at
     OR NEW.supervisor_reviewed_by IS DISTINCT FROM OLD.supervisor_reviewed_by
     OR NEW.supervisor_reviewed_at IS DISTINCT FROM OLD.supervisor_reviewed_at
  THEN
    RAISE EXCEPTION 'Status persetujuan hanya boleh diubah oleh Supervisor atau Admin HRD.'
      USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'overtime_requests' AND (
     NEW.hours IS DISTINCT FROM OLD.hours
     OR NEW.estimated_pay IS DISTINCT FROM OLD.estimated_pay
  ) THEN
    RAISE EXCEPTION 'Jam dan estimasi upah lembur tidak boleh diubah sepihak.'
      USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'leave_requests' AND (
     NEW.days IS DISTINCT FROM OLD.days
     OR NEW.backup_activated IS DISTINCT FROM OLD.backup_activated
  ) THEN
    RAISE EXCEPTION 'Jumlah hari atau aktivasi pengganti cuti hanya boleh diubah pengelola.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_leave_columns ON public.leave_requests;
CREATE TRIGGER trg_guard_leave_columns
  BEFORE INSERT OR UPDATE ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_leave_and_overtime_columns();

DROP TRIGGER IF EXISTS trg_guard_overtime_columns ON public.overtime_requests;
CREATE TRIGGER trg_guard_overtime_columns
  BEFORE INSERT OR UPDATE ON public.overtime_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_leave_and_overtime_columns();

CREATE OR REPLACE FUNCTION public.guard_shift_swap_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() OR public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'Menunggu'
       OR COALESCE(NEW.hrd_status, '') <> ''
       OR COALESCE(NEW.supervisor_status, '') NOT IN ('', 'Menunggu')
       OR COALESCE(NEW.peer_status, 'Menunggu') <> 'Menunggu'
       OR COALESCE(NEW.reviewed_by, '') <> ''
    THEN
      RAISE EXCEPTION 'Pengajuan tukar shift baru harus berstatus Menunggu.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'Menunggu' THEN
    RAISE EXCEPTION 'Pengajuan tukar shift yang sudah diputuskan tidak dapat diubah.'
      USING ERRCODE = '42501';
  END IF;

  -- Karyawan pengaju tidak boleh menyetujui respon rekan (peer_status) miliknya sendiri.
  IF auth.uid()::text = OLD.employee_uid AND NEW.peer_status IS DISTINCT FROM OLD.peer_status THEN
    RAISE EXCEPTION 'Persetujuan rekan hanya boleh diisi oleh rekan tujuan tukar shift.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.hrd_status IS DISTINCT FROM OLD.hrd_status
     OR NEW.supervisor_status IS DISTINCT FROM OLD.supervisor_status
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.employee_uid IS DISTINCT FROM OLD.employee_uid
     OR NEW.target_uid IS DISTINCT FROM OLD.target_uid
     OR NEW.swap_date IS DISTINCT FROM OLD.swap_date
     OR NEW.from_shift IS DISTINCT FROM OLD.from_shift
     OR NEW.to_shift IS DISTINCT FROM OLD.to_shift
     OR NEW.target_shift_code IS DISTINCT FROM OLD.target_shift_code
  THEN
    RAISE EXCEPTION 'Keputusan akhir dan detail jadwal tukar shift hanya boleh diubah Supervisor/HRD.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_shift_swap_columns ON public.shift_swap_requests;
CREATE TRIGGER trg_guard_shift_swap_columns
  BEFORE INSERT OR UPDATE ON public.shift_swap_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_shift_swap_columns();

CREATE OR REPLACE FUNCTION public.guard_todo_task_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_admin() OR public.is_supervisor_of(NEW.assigned_to_uid) THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'Selesai'
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.review_notes IS DISTINCT FROM OLD.review_notes
     OR NEW.assigned_to_uid IS DISTINCT FROM OLD.assigned_to_uid
     OR NEW.assigned_by_uid IS DISTINCT FROM OLD.assigned_by_uid
  THEN
    RAISE EXCEPTION 'Penilaian akhir tugas hanya boleh dilakukan oleh Supervisor atau Admin HRD.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_todo_task_columns ON public.todo_tasks;
CREATE TRIGGER trg_guard_todo_task_columns
  BEFORE UPDATE ON public.todo_tasks
  FOR EACH ROW EXECUTE FUNCTION public.guard_todo_task_columns();

-- ---------------------------------------------------------------------------
-- 5. Validasi skema photo_url di update_my_contact() + kontrak key R2
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_my_contact(
  p_phone TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_photo_url TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::TEXT;
  v_photo TEXT := btrim(p_photo_url);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak aktif.';
  END IF;
  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.';
  END IF;

  IF p_photo_url IS NOT NULL AND v_photo <> '' THEN
    IF NOT (
      v_photo ~ '^(profiles|documents|contracts|attendance|todos)/[A-Za-z0-9_-]{1,128}/[A-Za-z0-9._-]{1,160}$'
      OR v_photo ~* '^https://'
      OR v_photo ~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$'
    ) THEN
      RAISE EXCEPTION 'Format foto profil tidak diizinkan.' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.employees
     SET phone = CASE
                   WHEN p_phone IS NULL THEN phone
                   ELSE LEFT(COALESCE(p_phone, ''), 30)
                 END,
         address = CASE
                     WHEN p_address IS NULL THEN address
                     ELSE LEFT(COALESCE(p_address, ''), 240)
                   END,
         photo_url = CASE
                       WHEN p_photo_url IS NULL THEN photo_url
                       ELSE COALESCE(p_photo_url, '')
                     END,
         updated_at = NOW()
   WHERE uid = v_uid
     AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun karyawan tidak ditemukan atau sudah nonaktif.';
  END IF;

  RETURN TRUE;
END;
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';


-- #############################################################################
-- ### 24-attendance-integrity.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI 24 — INTEGRITAS PRESENSI SISI SERVER (GPS, WAKTU & FOTO)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Emas (DEMO)
--
-- Memastikan server PostgreSQL memvalidasi dan menghitung nilai presensi mandiri
-- karyawan (tanggal WIB, jadwal aktif, bebas cuti/izin, jarak geofence Haversine,
-- clock_in_time/clock_out_time server, late_minutes, work_minutes, serta foto)
-- sehingga payload REST API yang dimodifikasi klien tidak dapat memalsukan absensi.
--
-- Aman dijalankan berulang (idempoten).
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.guard_attendance_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now_wib         timestamp;
  v_today_wib       date;
  v_now_time        time;
  v_emp_active      boolean;
  v_emp_exempt      boolean;
  v_emp_division_id varchar(36);
  v_sched_shift     varchar(16);
  v_loc             record;
  v_dist_m          double precision;
  v_tpl_start       time;
  v_tpl_end         time;
  v_tpl_tol         integer;
  v_rule_start      time;
  v_rule_late_in    integer;
  v_eff_start       time;
  v_late_tol        integer;
  v_in_min          integer;
  v_start_min       integer;
  v_out_min         integer;
  v_delta_min       integer;
  v_work_min        integer;
  v_photo           text;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.employee_uid IS DISTINCT FROM OLD.employee_uid THEN
    RAISE EXCEPTION 'Kepemilikan data presensi tidak boleh dipindahkan.'
      USING ERRCODE = '42501';
  END IF;
  IF public.is_supervisor_of(NEW.employee_uid) THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_verified_user() THEN
    RAISE EXCEPTION 'Verifikasi email akun Anda terlebih dahulu.'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.employee_uid IS DISTINCT FROM auth.uid()::text THEN
    RAISE EXCEPTION 'Anda hanya dapat mencatat presensi untuk akun sendiri.'
      USING ERRCODE = '42501';
  END IF;

  SELECT is_active, attendance_exempt, division_id
    INTO v_emp_active, v_emp_exempt, v_emp_division_id
    FROM public.employees
   WHERE uid = NEW.employee_uid;

  IF NOT FOUND OR v_emp_active IS NOT TRUE THEN
    RAISE EXCEPTION 'Akun karyawan tidak ditemukan atau sedang nonaktif.'
      USING ERRCODE = '42501';
  END IF;
  IF v_emp_exempt IS TRUE THEN
    RAISE EXCEPTION 'Akun berstatus bebas presensi tidak memerlukan absensi.'
      USING ERRCODE = '42501';
  END IF;

  v_now_wib := (now() AT TIME ZONE 'UTC') + INTERVAL '7 hours';
  v_today_wib := v_now_wib::date;
  v_now_time := date_trunc('second', v_now_wib)::time;

  IF TG_OP = 'INSERT' THEN
    IF NEW.attendance_date IS DISTINCT FROM v_today_wib THEN
      RAISE EXCEPTION 'Tanggal presensi harus tanggal hari ini (WIB).'
        USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
      SELECT 1
        FROM public.leave_requests l
       WHERE l.employee_uid = NEW.employee_uid
         AND l.status = 'Disetujui'
         AND v_today_wib BETWEEN l.start_date AND l.end_date
    ) THEN
      RAISE EXCEPTION 'Anda sedang menjalani izin/cuti disetujui pada tanggal ini.'
        USING ERRCODE = '42501';
    END IF;

    SELECT s.shift_code
      INTO v_sched_shift
      FROM public.schedules s
     WHERE s.employee_uid = NEW.employee_uid
       AND s.schedule_date = v_today_wib
     LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Anda belum memiliki jadwal masuk kerja hari ini.'
        USING ERRCODE = '42501';
    END IF;
    NEW.shift_code := v_sched_shift;

    v_photo := btrim(COALESCE(NEW.clock_in_photo_url, ''));
    IF v_photo <> '' AND NOT (
      (
        split_part(v_photo, '/', 1) = 'attendance'
        AND split_part(v_photo, '/', 2) = NEW.employee_uid
        AND split_part(v_photo, '/', 3) ~ '^[A-Za-z0-9._-]{1,160}$'
        AND split_part(v_photo, '/', 4) = ''
      )
      OR v_photo ~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$'
    ) THEN
      RAISE EXCEPTION 'Format foto presensi tidak diizinkan.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.clock_in_lat IS NULL OR NEW.clock_in_lng IS NULL
       OR NEW.clock_in_lat < -90 OR NEW.clock_in_lat > 90
       OR NEW.clock_in_lng < -180 OR NEW.clock_in_lng > 180
    THEN
      RAISE EXCEPTION 'Koordinat GPS absen masuk tidak valid.'
        USING ERRCODE = '22023';
    END IF;

    SELECT l.lat, l.lng, l.radius_meters, l.enforce_radius
      INTO v_loc
      FROM public.attendance_locations l
     WHERE l.is_active = TRUE
     ORDER BY l.updated_at DESC, l.id ASC
     LIMIT 1;

    IF FOUND THEN
      v_dist_m := 6371000.0 * 2.0 * asin(least(1.0::double precision, sqrt(
        power(sin(radians((NEW.clock_in_lat::double precision - v_loc.lat::double precision) / 2.0)), 2)
        + cos(radians(v_loc.lat::double precision))
        * cos(radians(NEW.clock_in_lat::double precision))
        * power(sin(radians((NEW.clock_in_lng::double precision - v_loc.lng::double precision) / 2.0)), 2)
      )));
      IF v_loc.enforce_radius IS TRUE THEN
        IF (NEW.clock_in_lat = 0 AND NEW.clock_in_lng = 0)
           OR round(v_dist_m) > v_loc.radius_meters
        THEN
          RAISE EXCEPTION 'Lokasi absen masuk berada di luar radius (% m > maks % m).',
            round(v_dist_m)::int, v_loc.radius_meters
            USING ERRCODE = '42501';
        END IF;
      END IF;
      NEW.clock_in_distance_meters := round(v_dist_m)::numeric(10, 2);
    ELSE
      NEW.clock_in_distance_meters := 0;
    END IF;

    NEW.clock_in_time := v_now_time;

    SELECT st.start_time, st.end_time, st.tolerance_minutes
      INTO v_tpl_start, v_tpl_end, v_tpl_tol
      FROM public.shift_templates st
     WHERE st.code = NEW.shift_code;

    SELECT r.custom_start_time, r.late_in_minutes
      INTO v_rule_start, v_rule_late_in
      FROM public.division_shift_rules r
     WHERE r.division_id = v_emp_division_id
       AND r.shift_code = NEW.shift_code
     LIMIT 1;

    v_eff_start := COALESCE(v_rule_start, v_tpl_start, TIME '08:00');
    v_late_tol := greatest(0, COALESCE(v_rule_late_in, v_tpl_tol, 15));

    v_in_min := floor(extract(epoch FROM NEW.clock_in_time) / 60)::int;
    v_start_min := floor(extract(epoch FROM v_eff_start) / 60)::int;
    v_delta_min := v_in_min - v_start_min;
    WHILE v_delta_min > 720 LOOP v_delta_min := v_delta_min - 1440; END LOOP;
    WHILE v_delta_min < -720 LOOP v_delta_min := v_delta_min + 1440; END LOOP;

    NEW.late_minutes := CASE WHEN v_delta_min <= v_late_tol THEN 0 ELSE v_delta_min END;
    NEW.status := CASE WHEN NEW.late_minutes > 0 THEN 'Terlambat' ELSE 'Tepat Waktu' END;
    NEW.clock_out_time := NULL;
    NEW.clock_out_photo_verified := FALSE;
    NEW.clock_out_photo_url := '';
    NEW.clock_out_lat := NULL;
    NEW.clock_out_lng := NULL;
    NEW.clock_out_address := '';
    NEW.work_minutes := 0;
    NEW.admin_validation_status := 'Menunggu';
    NEW.admin_validation_notes := '';
    NEW.validated_by := '';
    NEW.validated_at := NULL;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.employee_uid IS DISTINCT FROM OLD.employee_uid
     OR NEW.attendance_date IS DISTINCT FROM OLD.attendance_date
     OR NEW.shift_code IS DISTINCT FROM OLD.shift_code
     OR NEW.supervisor_uid IS DISTINCT FROM OLD.supervisor_uid
     OR NEW.clock_in_time IS DISTINCT FROM OLD.clock_in_time
     OR NEW.clock_in_photo_verified IS DISTINCT FROM OLD.clock_in_photo_verified
     OR NEW.clock_in_photo_url IS DISTINCT FROM OLD.clock_in_photo_url
     OR NEW.clock_in_lat IS DISTINCT FROM OLD.clock_in_lat
     OR NEW.clock_in_lng IS DISTINCT FROM OLD.clock_in_lng
     OR NEW.clock_in_address IS DISTINCT FROM OLD.clock_in_address
     OR NEW.clock_in_distance_meters IS DISTINCT FROM OLD.clock_in_distance_meters
     OR NEW.late_minutes IS DISTINCT FROM OLD.late_minutes
     OR NEW.admin_validation_status IS DISTINCT FROM OLD.admin_validation_status
     OR NEW.admin_validation_notes IS DISTINCT FROM OLD.admin_validation_notes
     OR NEW.validated_by IS DISTINCT FROM OLD.validated_by
     OR NEW.validated_at IS DISTINCT FROM OLD.validated_at
  THEN
    RAISE EXCEPTION 'Karyawan tidak diizinkan mengubah jam masuk, foto masuk, keterlambatan, atau hasil validasi presensi.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.clock_out_time IS NOT NULL THEN
    RAISE EXCEPTION 'Absen pulang sudah tercatat dan tidak dapat diubah lagi.'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.clock_out_time IS NULL THEN
    RAISE EXCEPTION 'Pembaruan presensi hanya diperbolehkan untuk mencatat absen pulang.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.leave_requests l
     WHERE l.employee_uid = OLD.employee_uid
       AND l.status = 'Disetujui'
       AND OLD.attendance_date BETWEEN l.start_date AND l.end_date
  ) THEN
    RAISE EXCEPTION 'Anda sedang menjalani izin/cuti disetujui pada tanggal sesi ini.'
      USING ERRCODE = '42501';
  END IF;

  v_photo := btrim(COALESCE(NEW.clock_out_photo_url, ''));
  IF v_photo <> '' AND NOT (
    (
      split_part(v_photo, '/', 1) = 'attendance'
      AND split_part(v_photo, '/', 2) = OLD.employee_uid
      AND split_part(v_photo, '/', 3) ~ '^[A-Za-z0-9._-]{1,160}$'
      AND split_part(v_photo, '/', 4) = ''
    )
    OR v_photo ~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$'
  ) THEN
    RAISE EXCEPTION 'Format foto absen pulang tidak diizinkan.'
      USING ERRCODE = '22023';
  END IF;

  SELECT l.lat, l.lng, l.radius_meters, l.enforce_radius
    INTO v_loc
    FROM public.attendance_locations l
   WHERE l.is_active = TRUE
   ORDER BY l.updated_at DESC, l.id ASC
   LIMIT 1;

  IF FOUND AND v_loc.enforce_radius IS TRUE THEN
    IF NEW.clock_out_lat IS NULL OR NEW.clock_out_lng IS NULL
       OR NEW.clock_out_lat < -90 OR NEW.clock_out_lat > 90
       OR NEW.clock_out_lng < -180 OR NEW.clock_out_lng > 180
       OR (NEW.clock_out_lat = 0 AND NEW.clock_out_lng = 0)
    THEN
      RAISE EXCEPTION 'Koordinat GPS absen pulang tidak valid.'
        USING ERRCODE = '22023';
    END IF;
    v_dist_m := 6371000.0 * 2.0 * asin(least(1.0::double precision, sqrt(
      power(sin(radians((NEW.clock_out_lat::double precision - v_loc.lat::double precision) / 2.0)), 2)
      + cos(radians(v_loc.lat::double precision))
      * cos(radians(NEW.clock_out_lat::double precision))
      * power(sin(radians((NEW.clock_out_lng::double precision - v_loc.lng::double precision) / 2.0)), 2)
    )));
    IF round(v_dist_m) > v_loc.radius_meters THEN
      RAISE EXCEPTION 'Lokasi absen pulang berada di luar radius (% m > maks % m).',
        round(v_dist_m)::int, v_loc.radius_meters
        USING ERRCODE = '42501';
    END IF;
  END IF;

  NEW.clock_out_time := v_now_time;

  SELECT st.start_time, st.end_time
    INTO v_tpl_start, v_tpl_end
    FROM public.shift_templates st
   WHERE st.code = OLD.shift_code;

  v_in_min := floor(extract(epoch FROM OLD.clock_in_time) / 60)::int;
  v_out_min := floor(extract(epoch FROM NEW.clock_out_time) / 60)::int;
  IF v_out_min < v_in_min THEN
    v_out_min := v_out_min + 1440;
  END IF;
  v_work_min := v_out_min - v_in_min;
  IF (upper(OLD.shift_code) = 'SECURITY24' OR (v_tpl_start IS NOT NULL AND v_tpl_start = v_tpl_end))
     AND v_work_min <= 180
  THEN
    v_work_min := v_work_min + 1440;
  END IF;

  NEW.work_minutes := least(1440, greatest(0, v_work_min));
  NEW.status := CASE WHEN OLD.late_minutes > 0 THEN 'Terlambat' ELSE 'Selesai' END;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_attendance_columns ON public.attendance_records;
CREATE TRIGGER trg_guard_attendance_columns
  BEFORE INSERT OR UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.guard_attendance_columns();

COMMIT;

NOTIFY pgrst, 'reload schema';


-- #############################################################################
-- ### 25-ematerai.sql
-- #############################################################################

-- =============================================================================
-- MIGRASI 25 — MODUL E-METERAI (QRIS MIDTRANS + RESMI.ID API)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Emas (DEMO)
--
-- Mencakup:
-- 1. Pengaturan global & stok terkelola (`ematerai_settings`)
-- 2. Batch pembelian / top-up saldo HRD (`ematerai_stock_batches`)
-- 3. Audit mutasi stok immutable (`ematerai_stock_ledger`)
-- 4. Transaksi pembelian user via QRIS (`ematerai_orders`)
-- 5. Saldo e-Meterai siap pakai per user (`ematerai_wallets`)
-- 6. Job & riwayat pembubuhan dokumen (`ematerai_stamps`)
-- 7. RPC atomik (`FOR UPDATE` + idempoten) untuk mencegah oversell / double credit
-- 8. RLS ketat: user hanya baca milik sendiri; mutasi saldo/status hanya server/HRD
--
-- Aman dijalankan berulang (idempoten). Jalankan di Supabase SQL Editor.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. PENGATURAN & RINGKASAN STOK GLOBAL
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_settings (
  id                           VARCHAR(32) PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  unit_price_rp                INTEGER NOT NULL DEFAULT 14000 CHECK (unit_price_rp >= 10000),
  service_fee_rp               INTEGER NOT NULL DEFAULT 0 CHECK (service_fee_rp >= 0),
  low_stock_threshold          INTEGER NOT NULL DEFAULT 10 CHECK (low_stock_threshold >= 0),
  is_sales_enabled             BOOLEAN NOT NULL DEFAULT TRUE,
  provider_mode                VARCHAR(24) NOT NULL DEFAULT 'resmi_test'
                                 CHECK (provider_mode IN ('resmi_test', 'resmi_live')),
  stock_available              INTEGER NOT NULL DEFAULT 0 CHECK (stock_available >= 0),
  stock_reserved               INTEGER NOT NULL DEFAULT 0 CHECK (stock_reserved >= 0),
  total_sold                   INTEGER NOT NULL DEFAULT 0 CHECK (total_sold >= 0),
  last_insufficient_balance_at TIMESTAMPTZ,
  updated_by                   VARCHAR(128),
  updated_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.ematerai_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. BATCH PEMBELIAN / TOP-UP SALDO OLEH HRD
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_stock_batches (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code    VARCHAR(64) NOT NULL UNIQUE,
  qty_added     INTEGER NOT NULL CHECK (qty_added > 0),
  unit_cost_rp  INTEGER NOT NULL DEFAULT 10500 CHECK (unit_cost_rp >= 0),
  total_cost_rp INTEGER NOT NULL CHECK (total_cost_rp >= 0),
  supplier_name VARCHAR(120) NOT NULL DEFAULT 'Resmi.ID',
  invoice_ref   VARCHAR(120),
  proof_r2_key  VARCHAR(320),
  note          TEXT,
  created_by    VARCHAR(128),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ematerai_stock_batches_created_at
  ON public.ematerai_stock_batches (created_at DESC);

-- ---------------------------------------------------------------------------
-- 3. LEDGER MUTASI STOK (IMMUTABLE AUDIT TRAIL)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_stock_ledger (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  direction       VARCHAR(16) NOT NULL
                    CHECK (direction IN ('IN', 'RESERVE', 'RELEASE', 'OUT', 'ADJUST', 'REFUND')),
  qty             INTEGER NOT NULL CHECK (qty <> 0),
  available_after INTEGER NOT NULL CHECK (available_after >= 0),
  reserved_after  INTEGER NOT NULL CHECK (reserved_after >= 0),
  ref_type        VARCHAR(32) NOT NULL,
  ref_id          VARCHAR(128),
  actor_uid       VARCHAR(128),
  note            TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ematerai_stock_ledger_created_at
  ON public.ematerai_stock_ledger (created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. ORDER PEMBELIAN USER VIA MIDTRANS QRIS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_orders (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code       VARCHAR(64) NOT NULL UNIQUE,
  buyer_uid        VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE RESTRICT,
  qty              INTEGER NOT NULL CHECK (qty > 0 AND qty <= 100),
  unit_price_rp    INTEGER NOT NULL CHECK (unit_price_rp >= 0),
  service_fee_rp   INTEGER NOT NULL DEFAULT 0 CHECK (service_fee_rp >= 0),
  gross_amount_rp  INTEGER NOT NULL CHECK (gross_amount_rp > 0),
  status           VARCHAR(24) NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'refunded', 'challenge')),
  stock_released   BOOLEAN NOT NULL DEFAULT FALSE,
  midtrans_tx_id   VARCHAR(128),
  midtrans_status  VARCHAR(64),
  payment_type     VARCHAR(32) NOT NULL DEFAULT 'qris',
  qris_url         TEXT,
  qris_string      TEXT,
  expires_at       TIMESTAMPTZ,
  paid_at          TIMESTAMPTZ,
  raw_notification JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ematerai_orders_buyer_created
  ON public.ematerai_orders (buyer_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ematerai_orders_status_expires
  ON public.ematerai_orders (status, expires_at);

-- ---------------------------------------------------------------------------
-- 5. SALDO E-METERAI SIAP PAKAI PER USER
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_wallets (
  uid        VARCHAR(128) PRIMARY KEY REFERENCES public.employees(uid) ON DELETE CASCADE,
  balance    INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 6. RIWAYAT & JOB PEMBUBUHAN DOKUMEN (RESMI.ID API)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_stamps (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid          VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE RESTRICT,
  idempotency_key    VARCHAR(128) NOT NULL UNIQUE,
  resmi_job_id       VARCHAR(128) UNIQUE,
  mode               VARCHAR(16) NOT NULL DEFAULT 'test' CHECK (mode IN ('test', 'live')),
  document_type      VARCHAR(120) NOT NULL,
  document_number    VARCHAR(120),
  doc_title          VARCHAR(200) NOT NULL,
  page_number        INTEGER NOT NULL DEFAULT 1 CHECK (page_number >= 1),
  corner             VARCHAR(24)
                       CHECK (corner IS NULL OR corner IN ('bottom_right', 'bottom_left', 'top_right', 'top_left')),
  pos_x              NUMERIC(10, 2),
  pos_y              NUMERIC(10, 2),
  source_r2_key      VARCHAR(320) NOT NULL,
  stamped_r2_key     VARCHAR(320),
  serial_number      VARCHAR(128),
  provider_price_idr INTEGER,
  status             VARCHAR(24) NOT NULL DEFAULT 'queued'
                       CHECK (status IN ('queued', 'processing', 'stamped', 'failed')),
  charged_wallet     BOOLEAN NOT NULL DEFAULT TRUE,
  wallet_refunded    BOOLEAN NOT NULL DEFAULT FALSE,
  provider_refunded  BOOLEAN NOT NULL DEFAULT FALSE,
  error_code         VARCHAR(64),
  error_message      TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at       TIMESTAMPTZ,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ematerai_stamps_owner_created
  ON public.ematerai_stamps (owner_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ematerai_stamps_status
  ON public.ematerai_stamps (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- 7. TRIGGER AUTO-UPDATE updated_at
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ematerai_settings',
    'ematerai_orders',
    'ematerai_wallets',
    'ematerai_stamps'
  ] LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I; '
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      t, t, t, t
    );
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS)
-- ---------------------------------------------------------------------------
ALTER TABLE public.ematerai_settings      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_stock_ledger  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_orders        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_wallets       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_stamps        ENABLE ROW LEVEL SECURITY;

-- ematerai_settings: user terverifikasi & HRD boleh baca harga & status stok.
DROP POLICY IF EXISTS ematerai_settings_select ON public.ematerai_settings;
CREATE POLICY ematerai_settings_select ON public.ematerai_settings
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_verified_user());

-- ematerai_stock_batches: hanya HRD.
DROP POLICY IF EXISTS ematerai_stock_batches_select ON public.ematerai_stock_batches;
CREATE POLICY ematerai_stock_batches_select ON public.ematerai_stock_batches
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ematerai_stock_ledger: hanya HRD.
DROP POLICY IF EXISTS ematerai_stock_ledger_select ON public.ematerai_stock_ledger;
CREATE POLICY ematerai_stock_ledger_select ON public.ematerai_stock_ledger
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ematerai_orders: pembeli lihat milik sendiri; HRD lihat semua.
DROP POLICY IF EXISTS ematerai_orders_select ON public.ematerai_orders;
CREATE POLICY ematerai_orders_select ON public.ematerai_orders
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_verified_user() AND buyer_uid = auth.uid()::text)
  );

-- ematerai_wallets: user lihat saldo sendiri; HRD lihat semua.
DROP POLICY IF EXISTS ematerai_wallets_select ON public.ematerai_wallets;
CREATE POLICY ematerai_wallets_select ON public.ematerai_wallets
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_verified_user() AND uid = auth.uid()::text)
  );

-- ematerai_stamps: pemilik lihat riwayat sendiri; HRD lihat semua.
DROP POLICY IF EXISTS ematerai_stamps_select ON public.ematerai_stamps;
CREATE POLICY ematerai_stamps_select ON public.ematerai_stamps
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_verified_user() AND owner_uid = auth.uid()::text)
  );

-- ---------------------------------------------------------------------------
-- 9. RPC HRD (DIPANGGIL OLEH HRD / SERVICE ROLE)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ematerai_hrd_add_stock(
  p_qty           INTEGER,
  p_unit_cost_rp  INTEGER DEFAULT 10500,
  p_supplier_name TEXT DEFAULT 'Resmi.ID',
  p_invoice_ref   TEXT DEFAULT NULL,
  p_proof_r2_key  TEXT DEFAULT NULL,
  p_note          TEXT DEFAULT NULL
)
RETURNS public.ematerai_stock_batches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor      VARCHAR(128);
  v_settings   public.ematerai_settings%ROWTYPE;
  v_batch      public.ematerai_stock_batches%ROWTYPE;
  v_batch_code VARCHAR(64);
  v_supplier   VARCHAR(120);
  v_proof      VARCHAR(320);
BEGIN
  IF NOT (COALESCE(auth.jwt() ->> 'role', '') = 'service_role' OR public.is_admin()) THEN
    RAISE EXCEPTION 'Hanya Admin HRD yang boleh menambah stok e-Meterai.'
      USING ERRCODE = '42501';
  END IF;

  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Jumlah stok yang ditambahkan harus lebih dari 0.'
      USING ERRCODE = '22023';
  END IF;
  IF p_unit_cost_rp IS NULL OR p_unit_cost_rp < 0 THEN
    RAISE EXCEPTION 'Harga modal per unit tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  v_proof := NULLIF(BTRIM(COALESCE(p_proof_r2_key, '')), '');
  IF v_proof IS NOT NULL AND v_proof !~ '^ematerai/[a-zA-Z0-9_-]{1,128}/[a-zA-Z0-9._-]{1,160}$' THEN
    RAISE EXCEPTION 'Format key bukti pembelian tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  v_actor := NULLIF(auth.uid()::text, '');
  v_supplier := COALESCE(NULLIF(BTRIM(p_supplier_name), ''), 'Resmi.ID');
  v_batch_code := 'BATCH-' || TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS')
                  || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 6));

  SELECT * INTO v_settings
    FROM public.ematerai_settings
   WHERE id = 'default'
     FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.ematerai_settings (id) VALUES ('default')
    RETURNING * INTO v_settings;
  END IF;

  UPDATE public.ematerai_settings
     SET stock_available = v_settings.stock_available + p_qty,
         last_insufficient_balance_at = NULL,
         updated_by = v_actor
   WHERE id = 'default'
   RETURNING * INTO v_settings;

  INSERT INTO public.ematerai_stock_batches (
    batch_code, qty_added, unit_cost_rp, total_cost_rp,
    supplier_name, invoice_ref, proof_r2_key, note, created_by
  )
  VALUES (
    v_batch_code, p_qty, p_unit_cost_rp, p_qty * p_unit_cost_rp,
    v_supplier, NULLIF(BTRIM(COALESCE(p_invoice_ref, '')), ''),
    v_proof, NULLIF(BTRIM(COALESCE(p_note, '')), ''), v_actor
  )
  RETURNING * INTO v_batch;

  INSERT INTO public.ematerai_stock_ledger (
    direction, qty, available_after, reserved_after,
    ref_type, ref_id, actor_uid, note
  )
  VALUES (
    'IN', p_qty, v_settings.stock_available, v_settings.stock_reserved,
    'batch', v_batch.id::text, v_actor,
    COALESCE(NULLIF(BTRIM(COALESCE(p_note, '')), ''), 'Tambah stok ' || v_batch.batch_code)
  );

  RETURN v_batch;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_hrd_adjust_stock(
  p_delta INTEGER,
  p_note  TEXT
)
RETURNS public.ematerai_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor    VARCHAR(128);
  v_settings public.ematerai_settings%ROWTYPE;
  v_next     INTEGER;
BEGIN
  IF NOT (COALESCE(auth.jwt() ->> 'role', '') = 'service_role' OR public.is_admin()) THEN
    RAISE EXCEPTION 'Hanya Admin HRD yang boleh menyesuaikan stok e-Meterai.'
      USING ERRCODE = '42501';
  END IF;

  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'Nilai penyesuaian stok tidak boleh 0.'
      USING ERRCODE = '22023';
  END IF;
  IF NULLIF(BTRIM(COALESCE(p_note, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Catatan alasan penyesuaian stok wajib diisi.'
      USING ERRCODE = '22023';
  END IF;

  v_actor := NULLIF(auth.uid()::text, '');

  SELECT * INTO v_settings
    FROM public.ematerai_settings
   WHERE id = 'default'
     FOR UPDATE;

  v_next := v_settings.stock_available + p_delta;
  IF v_next < 0 THEN
    RAISE EXCEPTION 'Penyesuaian gagal: stok tersedia tidak boleh kurang dari 0 (saat ini %).', v_settings.stock_available
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.ematerai_settings
     SET stock_available = v_next,
         updated_by = v_actor
   WHERE id = 'default'
   RETURNING * INTO v_settings;

  INSERT INTO public.ematerai_stock_ledger (
    direction, qty, available_after, reserved_after,
    ref_type, ref_id, actor_uid, note
  )
  VALUES (
    'ADJUST', p_delta, v_settings.stock_available, v_settings.stock_reserved,
    'adjustment', NULL, v_actor, BTRIM(p_note)
  );

  RETURN v_settings;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_hrd_update_settings(
  p_unit_price_rp       INTEGER,
  p_service_fee_rp      INTEGER,
  p_low_stock_threshold INTEGER,
  p_is_sales_enabled    BOOLEAN,
  p_provider_mode       TEXT DEFAULT NULL
)
RETURNS public.ematerai_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.ematerai_settings%ROWTYPE;
BEGIN
  IF NOT (COALESCE(auth.jwt() ->> 'role', '') = 'service_role' OR public.is_admin()) THEN
    RAISE EXCEPTION 'Hanya Admin HRD yang boleh mengubah pengaturan e-Meterai.'
      USING ERRCODE = '42501';
  END IF;

  IF p_unit_price_rp IS NULL OR p_unit_price_rp < 10000 THEN
    RAISE EXCEPTION 'Harga jual per unit minimal Rp 10.000.'
      USING ERRCODE = '22023';
  END IF;
  IF p_service_fee_rp IS NULL OR p_service_fee_rp < 0 THEN
    RAISE EXCEPTION 'Biaya layanan tidak boleh negatif.'
      USING ERRCODE = '22023';
  END IF;
  IF p_low_stock_threshold IS NULL OR p_low_stock_threshold < 0 THEN
    RAISE EXCEPTION 'Batas minimum stok tidak boleh negatif.'
      USING ERRCODE = '22023';
  END IF;
  IF p_provider_mode IS NOT NULL AND p_provider_mode NOT IN ('resmi_test', 'resmi_live') THEN
    RAISE EXCEPTION 'Mode provider tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.ematerai_settings
     SET unit_price_rp       = p_unit_price_rp,
         service_fee_rp      = p_service_fee_rp,
         low_stock_threshold = p_low_stock_threshold,
         is_sales_enabled    = COALESCE(p_is_sales_enabled, TRUE),
         provider_mode       = COALESCE(p_provider_mode, provider_mode),
         updated_by          = NULLIF(auth.uid()::text, '')
   WHERE id = 'default'
   RETURNING * INTO v_settings;

  RETURN v_settings;
END;
$$;

-- ---------------------------------------------------------------------------
-- 10. RPC SERVICE-ROLE ONLY (EDGE FUNCTIONS MIDTRANS & RESMI.ID)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ematerai_reserve_order(
  p_buyer_uid  TEXT,
  p_order_code TEXT,
  p_qty        INTEGER
)
RETURNS public.ematerai_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.ematerai_settings%ROWTYPE;
  v_order    public.ematerai_orders%ROWTYPE;
  v_gross    INTEGER;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 OR p_qty > 100 THEN
    RAISE EXCEPTION 'Jumlah pembelian harus antara 1 sampai 100 lembar.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_settings
    FROM public.ematerai_settings
   WHERE id = 'default'
     FOR UPDATE;

  IF NOT FOUND OR v_settings.is_sales_enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'Penjualan e-Meterai sedang ditutup sementara oleh HRD.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_settings.stock_available < p_qty THEN
    RAISE EXCEPTION 'Stok e-Meterai tidak mencukupi (tersedia %).', v_settings.stock_available
      USING ERRCODE = 'P0001';
  END IF;

  v_gross := (p_qty * v_settings.unit_price_rp) + v_settings.service_fee_rp;

  UPDATE public.ematerai_settings
     SET stock_available = stock_available - p_qty,
         stock_reserved  = stock_reserved + p_qty
   WHERE id = 'default'
   RETURNING * INTO v_settings;

  INSERT INTO public.ematerai_orders (
    order_code, buyer_uid, qty, unit_price_rp, service_fee_rp,
    gross_amount_rp, status, stock_released, payment_type
  )
  VALUES (
    p_order_code, p_buyer_uid, p_qty, v_settings.unit_price_rp, v_settings.service_fee_rp,
    v_gross, 'pending', FALSE, 'qris'
  )
  RETURNING * INTO v_order;

  INSERT INTO public.ematerai_stock_ledger (
    direction, qty, available_after, reserved_after,
    ref_type, ref_id, actor_uid, note
  )
  VALUES (
    'RESERVE', -p_qty, v_settings.stock_available, v_settings.stock_reserved,
    'order', v_order.id::text, p_buyer_uid, 'Reservasi QRIS ' || p_order_code
  );

  RETURN v_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_settle_order(
  p_order_code       TEXT,
  p_midtrans_tx_id   TEXT DEFAULT NULL,
  p_midtrans_status  TEXT DEFAULT 'settlement',
  p_payment_type     TEXT DEFAULT 'qris',
  p_raw_notification JSONB DEFAULT NULL
)
RETURNS public.ematerai_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order    public.ematerai_orders%ROWTYPE;
  v_settings public.ematerai_settings%ROWTYPE;
BEGIN
  SELECT * INTO v_order
    FROM public.ematerai_orders
   WHERE order_code = p_order_code
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % tidak ditemukan.', p_order_code
      USING ERRCODE = 'P0002';
  END IF;

  -- Idempoten: bila sudah lunas, kembalikan langsung tanpa mengkredit saldo dua kali.
  IF v_order.status = 'paid' THEN
    RETURN v_order;
  END IF;

  SELECT * INTO v_settings
    FROM public.ematerai_settings
   WHERE id = 'default'
     FOR UPDATE;

  IF v_order.stock_released THEN
    -- Settlement datang terlambat setelah stok sempat dilepas (expired/cancel).
    IF v_settings.stock_available < v_order.qty THEN
      RAISE EXCEPTION 'Order % lunas terlambat, tetapi stok tersedia tidak mencukupi (%). Perlu tindak lanjut HRD.',
        p_order_code, v_settings.stock_available
        USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.ematerai_settings
       SET stock_available = stock_available - v_order.qty,
           total_sold      = total_sold + v_order.qty
     WHERE id = 'default'
     RETURNING * INTO v_settings;
  ELSE
    UPDATE public.ematerai_settings
       SET stock_reserved = GREATEST(stock_reserved - v_order.qty, 0),
           total_sold     = total_sold + v_order.qty
     WHERE id = 'default'
     RETURNING * INTO v_settings;
  END IF;

  UPDATE public.ematerai_orders
     SET status           = 'paid',
         stock_released   = FALSE,
         midtrans_tx_id   = COALESCE(p_midtrans_tx_id, midtrans_tx_id),
         midtrans_status  = COALESCE(p_midtrans_status, midtrans_status),
         payment_type     = COALESCE(NULLIF(BTRIM(p_payment_type), ''), payment_type),
         paid_at          = COALESCE(paid_at, NOW()),
         raw_notification = COALESCE(p_raw_notification, raw_notification)
   WHERE id = v_order.id
   RETURNING * INTO v_order;

  INSERT INTO public.ematerai_wallets (uid, balance)
  VALUES (v_order.buyer_uid, v_order.qty)
  ON CONFLICT (uid) DO UPDATE
    SET balance = public.ematerai_wallets.balance + EXCLUDED.balance;

  INSERT INTO public.ematerai_stock_ledger (
    direction, qty, available_after, reserved_after,
    ref_type, ref_id, actor_uid, note
  )
  VALUES (
    'OUT', -v_order.qty, v_settings.stock_available, v_settings.stock_reserved,
    'order', v_order.id::text, v_order.buyer_uid, 'Pembayaran QRIS lunas ' || v_order.order_code
  );

  RETURN v_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_release_expired_order(
  p_order_code       TEXT,
  p_new_status       TEXT DEFAULT 'expired',
  p_midtrans_tx_id   TEXT DEFAULT NULL,
  p_midtrans_status  TEXT DEFAULT NULL,
  p_raw_notification JSONB DEFAULT NULL
)
RETURNS public.ematerai_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order    public.ematerai_orders%ROWTYPE;
  v_settings public.ematerai_settings%ROWTYPE;
BEGIN
  IF p_new_status NOT IN ('failed', 'expired', 'refunded', 'challenge') THEN
    RAISE EXCEPTION 'Status akhir order tidak valid: %', p_new_status
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order
    FROM public.ematerai_orders
   WHERE order_code = p_order_code
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % tidak ditemukan.', p_order_code
      USING ERRCODE = 'P0002';
  END IF;

  -- Jangan pernah menurunkan order yang sudah lunas kecuali explicit refund.
  IF v_order.status = 'paid' AND p_new_status <> 'refunded' THEN
    RETURN v_order;
  END IF;
  IF v_order.status = 'refunded' THEN
    RETURN v_order;
  END IF;

  IF NOT v_order.stock_released AND p_new_status IN ('failed', 'expired') THEN
    SELECT * INTO v_settings
      FROM public.ematerai_settings
     WHERE id = 'default'
       FOR UPDATE;

    UPDATE public.ematerai_settings
       SET stock_available = stock_available + v_order.qty,
           stock_reserved  = GREATEST(stock_reserved - v_order.qty, 0)
     WHERE id = 'default'
     RETURNING * INTO v_settings;

    INSERT INTO public.ematerai_stock_ledger (
      direction, qty, available_after, reserved_after,
      ref_type, ref_id, actor_uid, note
    )
    VALUES (
      'RELEASE', v_order.qty, v_settings.stock_available, v_settings.stock_reserved,
      'order', v_order.id::text, v_order.buyer_uid,
      'Stok dikembalikan (' || p_new_status || ') ' || v_order.order_code
    );

    v_order.stock_released := TRUE;
  END IF;

  UPDATE public.ematerai_orders
     SET status           = p_new_status,
         stock_released   = v_order.stock_released,
         midtrans_tx_id   = COALESCE(p_midtrans_tx_id, midtrans_tx_id),
         midtrans_status  = COALESCE(p_midtrans_status, midtrans_status),
         raw_notification = COALESCE(p_raw_notification, raw_notification)
   WHERE id = v_order.id
   RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_consume_for_stamp(
  p_owner_uid       TEXT,
  p_idempotency_key TEXT,
  p_doc_title       TEXT,
  p_document_type   TEXT,
  p_document_number TEXT DEFAULT NULL,
  p_page_number     INTEGER DEFAULT 1,
  p_corner          TEXT DEFAULT 'bottom_right',
  p_pos_x           NUMERIC DEFAULT NULL,
  p_pos_y           NUMERIC DEFAULT NULL,
  p_source_r2_key   TEXT DEFAULT NULL,
  p_mode            TEXT DEFAULT 'test'
)
RETURNS public.ematerai_stamps
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.ematerai_stamps%ROWTYPE;
  v_wallet   public.ematerai_wallets%ROWTYPE;
  v_stamp    public.ematerai_stamps%ROWTYPE;
BEGIN
  -- Idempoten: retry dengan Idempotency-Key yang sama tidak memotong saldo dua kali.
  SELECT * INTO v_existing
    FROM public.ematerai_stamps
   WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  INSERT INTO public.ematerai_wallets (uid, balance)
  VALUES (p_owner_uid, 0)
  ON CONFLICT (uid) DO NOTHING;

  SELECT * INTO v_wallet
    FROM public.ematerai_wallets
   WHERE uid = p_owner_uid
     FOR UPDATE;

  IF v_wallet.balance < 1 THEN
    RAISE EXCEPTION 'Saldo e-Meterai Anda tidak mencukupi. Silakan beli terlebih dahulu.'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.ematerai_wallets
     SET balance = balance - 1
   WHERE uid = p_owner_uid;

  INSERT INTO public.ematerai_stamps (
    owner_uid, idempotency_key, mode, document_type, document_number,
    doc_title, page_number, corner, pos_x, pos_y,
    source_r2_key, status, charged_wallet, wallet_refunded
  )
  VALUES (
    p_owner_uid,
    p_idempotency_key,
    CASE WHEN p_mode = 'live' THEN 'live' ELSE 'test' END,
    p_document_type,
    NULLIF(BTRIM(COALESCE(p_document_number, '')), ''),
    COALESCE(NULLIF(BTRIM(p_doc_title), ''), 'Dokumen e-Meterai'),
    GREATEST(COALESCE(p_page_number, 1), 1),
    CASE WHEN p_pos_x IS NOT NULL AND p_pos_y IS NOT NULL THEN NULL ELSE COALESCE(p_corner, 'bottom_right') END,
    p_pos_x,
    p_pos_y,
    p_source_r2_key,
    'queued',
    TRUE,
    FALSE
  )
  RETURNING * INTO v_stamp;

  RETURN v_stamp;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_refund_stamp(
  p_stamp_id          UUID,
  p_error_code        TEXT DEFAULT NULL,
  p_error_message     TEXT DEFAULT NULL,
  p_provider_refunded BOOLEAN DEFAULT TRUE
)
RETURNS public.ematerai_stamps
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stamp public.ematerai_stamps%ROWTYPE;
BEGIN
  SELECT * INTO v_stamp
    FROM public.ematerai_stamps
   WHERE id = p_stamp_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job pembubuhan % tidak ditemukan.', p_stamp_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_stamp.charged_wallet AND NOT v_stamp.wallet_refunded THEN
    INSERT INTO public.ematerai_wallets (uid, balance)
    VALUES (v_stamp.owner_uid, 1)
    ON CONFLICT (uid) DO UPDATE
      SET balance = public.ematerai_wallets.balance + 1;
  END IF;

  UPDATE public.ematerai_stamps
     SET status            = 'failed',
         wallet_refunded   = CASE WHEN v_stamp.charged_wallet THEN TRUE ELSE v_stamp.wallet_refunded END,
         provider_refunded = COALESCE(p_provider_refunded, provider_refunded),
         error_code        = COALESCE(p_error_code, error_code),
         error_message     = COALESCE(p_error_message, error_message),
         completed_at      = COALESCE(completed_at, NOW())
   WHERE id = v_stamp.id
   RETURNING * INTO v_stamp;

  RETURN v_stamp;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_mark_insufficient_balance()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.ematerai_settings
     SET last_insufficient_balance_at = NOW()
   WHERE id = 'default';
$$;

-- ---------------------------------------------------------------------------
-- 11. HAK AKSES RPC (LEAST PRIVILEGE)
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.ematerai_hrd_add_stock(INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ematerai_hrd_adjust_stock(INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ematerai_hrd_update_settings(INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ematerai_hrd_add_stock(INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_hrd_adjust_stock(INTEGER, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_hrd_update_settings(INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.ematerai_reserve_order(TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_settle_order(TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_release_expired_order(TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_consume_for_stamp(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_refund_stamp(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_mark_insufficient_balance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ematerai_reserve_order(TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_settle_order(TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_release_expired_order(TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_consume_for_stamp(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_refund_stamp(UUID, TEXT, TEXT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_mark_insufficient_balance() TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';


-- Selesai. Muat ulang cache skema agar PostgREST langsung mengenal tabel baru:
NOTIFY pgrst, 'reload schema';
