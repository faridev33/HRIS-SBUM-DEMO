import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type {
  OvertimeRateMode,
  PayslipBreakdown,
  PayslipLineItem,
  EmployeePayoutStatus,
} from '@/types/hris';

export interface PayslipRow {
  id: string;
  employee_uid: string;
  period_key: string;
  period_label: string;
  period_start_date: string;
  period_end_date: string;
  work_days_target: number;
  attendance_days: number;
  base_salary: number | string;
  earned_base_pay: number | string;
  allowance_total: number | string;
  overtime_hours: number | string;
  overtime_pay: number | string;
  gross_pay: number | string;
  bpjs_kesehatan: number | string;
  bpjs_ketenagakerjaan: number | string;
  pph21: number | string;
  late_minutes_total: number;
  late_deduction: number | string;
  total_deductions: number | string;
  net_pay: number | string;
  payout_status: string;
  bos_addition: number | string;
  bos_deduction: number | string;
  bos_note: string;
  overtime_rate_mode: string;
  created_at?: string;
}

export interface PayslipLineItemRow {
  id: string;
  payslip_id: string;
  code: string;
  label: string;
  amount: number | string;
  kind: string;
}

const VALID_PAYOUT_STATUS: Record<string, EmployeePayoutStatus> = {
  active: 'active',
  resign_paid: 'resign_paid',
  resign_hold: 'resign_hold',
  batal_join: 'batal_join',
};

export function buildPayslipSnapshotId(uid: string, periodKey: string): string {
  return `slip_${periodKey}_${uid}`.slice(0, 64);
}

export function payslipBreakdownFromRow(
  row: PayslipRow,
  lineItems: PayslipLineItemRow[]
): PayslipBreakdown {
  const workDaysTarget = Number(row.work_days_target) || 0;
  const baseSalary = Number(row.base_salary) || 0;
  const dailyBaseRate = workDaysTarget > 0 ? Math.round(baseSalary / workDaysTarget) : 0;
  const earnings: PayslipLineItem[] = [];
  const deductions: PayslipLineItem[] = [];

  for (const item of lineItems) {
    const line: PayslipLineItem = {
      code: item.code,
      label: item.label,
      amount: Number(item.amount) || 0,
      kind: item.kind === 'deduction' ? 'deduction' : 'earning',
    };
    if (line.kind === 'deduction') {
      deductions.push(line);
    } else {
      earnings.push(line);
    }
  }

  const overtimeRateMode: OvertimeRateMode =
    row.overtime_rate_mode === 'perSesi' ? 'perSesi' : 'perJam';

  return {
    periodKey: row.period_key,
    periodLabel: row.period_label,
    periodStartDate: row.period_start_date,
    periodEndDate: row.period_end_date,
    periodRangeLabel:
      row.period_start_date && row.period_end_date
        ? `${row.period_start_date} s/d ${row.period_end_date}`
        : undefined,
    baseSalary,
    allowanceTotal: Number(row.allowance_total) || 0,
    workDaysTarget,
    dailyBaseRate,
    earnedBasePay: Number(row.earned_base_pay) || 0,
    overtimeHours: Number(row.overtime_hours) || 0,
    overtimePay: Number(row.overtime_pay) || 0,
    grossPay: Number(row.gross_pay) || 0,
    bpjsKesehatan: Number(row.bpjs_kesehatan) || 0,
    bpjsKetenagakerjaan: Number(row.bpjs_ketenagakerjaan) || 0,
    pph21: Number(row.pph21) || 0,
    lateMinutesTotal: Number(row.late_minutes_total) || 0,
    lateDeduction: Number(row.late_deduction) || 0,
    totalDeductions: Number(row.total_deductions) || 0,
    netPay: Number(row.net_pay) || 0,
    attendanceDays: Number(row.attendance_days) || 0,
    payoutStatus: VALID_PAYOUT_STATUS[row.payout_status] ?? 'active',
    bosAddition: Number(row.bos_addition) || 0,
    bosDeduction: Number(row.bos_deduction) || 0,
    bosNote: row.bos_note || '',
    earnings,
    deductions,
    overtimeRateMode,
  };
}

export function buildPayslipSnapshotPayload(
  uid: string,
  slip: PayslipBreakdown
): { row: Omit<PayslipRow, 'created_at'>; lineItems: PayslipLineItemRow[] } {
  const payslipId = buildPayslipSnapshotId(uid, slip.periodKey);
  const startDate =
    slip.periodStartDate && /^\d{4}-\d{2}-\d{2}$/.test(slip.periodStartDate)
      ? slip.periodStartDate
      : `${slip.periodKey}-01`;
  const endDate =
    slip.periodEndDate && /^\d{4}-\d{2}-\d{2}$/.test(slip.periodEndDate)
      ? slip.periodEndDate
      : `${slip.periodKey}-28`;

  const row: Omit<PayslipRow, 'created_at'> = {
    id: payslipId,
    employee_uid: uid,
    period_key: slip.periodKey,
    period_label: slip.periodLabel.slice(0, 40),
    period_start_date: startDate,
    period_end_date: endDate,
    work_days_target: Math.max(0, Math.round(slip.workDaysTarget)),
    attendance_days: Math.max(0, Math.round(slip.attendanceDays)),
    base_salary: Math.round(slip.baseSalary),
    earned_base_pay: Math.round(slip.earnedBasePay),
    allowance_total: Math.round(slip.allowanceTotal),
    overtime_hours: Number(slip.overtimeHours.toFixed(2)),
    overtime_pay: Math.round(slip.overtimePay),
    gross_pay: Math.round(slip.grossPay),
    bpjs_kesehatan: Math.round(slip.bpjsKesehatan),
    bpjs_ketenagakerjaan: Math.round(slip.bpjsKetenagakerjaan),
    pph21: Math.round(slip.pph21),
    late_minutes_total: Math.max(0, Math.round(slip.lateMinutesTotal)),
    late_deduction: Math.round(slip.lateDeduction),
    total_deductions: Math.round(slip.totalDeductions),
    net_pay: Math.round(slip.netPay),
    payout_status: slip.payoutStatus ?? 'active',
    bos_addition: Math.round(slip.bosAddition ?? 0),
    bos_deduction: Math.round(slip.bosDeduction ?? 0),
    bos_note: (slip.bosNote ?? '').slice(0, 300),
    overtime_rate_mode: slip.overtimeRateMode,
  };

  const allItems = [...slip.earnings, ...slip.deductions];
  const lineItems: PayslipLineItemRow[] = allItems.map((item, idx) => ({
    id: `${payslipId}_li_${idx}`.slice(0, 64),
    payslip_id: payslipId,
    code: item.code.slice(0, 40),
    label: item.label.slice(0, 120),
    amount: Math.round(item.amount),
    kind: item.kind,
  }));

  return { row, lineItems };
}

export async function loadPayslipSnapshot(
  uid: string,
  periodKey: string
): Promise<PayslipBreakdown | null> {
  const client = getSupabaseBrowserClient();
  if (!client || !uid || !/^\d{4}-\d{2}$/.test(periodKey)) return null;

  const { data: row, error } = await client
    .from('payslips')
    .select('*')
    .eq('employee_uid', uid)
    .eq('period_key', periodKey)
    .maybeSingle();

  if (error || !row) return null;

  const { data: lineItems } = await client
    .from('payslip_line_items')
    .select('*')
    .eq('payslip_id', (row as PayslipRow).id);

  return payslipBreakdownFromRow(
    row as PayslipRow,
    Array.isArray(lineItems) ? (lineItems as PayslipLineItemRow[]) : []
  );
}

export async function loadPeriodPayslipCount(periodKey: string): Promise<number> {
  const client = getSupabaseBrowserClient();
  if (!client || !/^\d{4}-\d{2}$/.test(periodKey)) return 0;
  const { count, error } = await client
    .from('payslips')
    .select('id', { count: 'exact', head: true })
    .eq('period_key', periodKey);
  if (error || typeof count !== 'number') return 0;
  return count;
}
