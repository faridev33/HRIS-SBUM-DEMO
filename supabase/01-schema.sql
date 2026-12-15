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
