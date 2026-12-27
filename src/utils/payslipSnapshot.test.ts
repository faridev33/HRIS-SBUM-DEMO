import assert from 'node:assert/strict';
import test from 'node:test';
import type { PayslipBreakdown } from '../types/hris';
import {
  buildPayslipSnapshotId,
  buildPayslipSnapshotPayload,
  payslipBreakdownFromRow,
} from './payslipSnapshot';

test('payslipSnapshot: round-trip buildPayslipSnapshotPayload -> payslipBreakdownFromRow', () => {
  const slip: PayslipBreakdown = {
    periodKey: '2026-11',
    periodLabel: 'November 2026',
    periodStartDate: '2026-10-18',
    periodEndDate: '2026-11-17',
    baseSalary: 5000000,
    allowanceTotal: 500000,
    workDaysTarget: 26,
    dailyBaseRate: 192308,
    earnedBasePay: 5000000,
    overtimeHours: 4,
    overtimePay: 150000,
    grossPay: 5650000,
    bpjsKesehatan: 50000,
    bpjsKetenagakerjaan: 150000,
    pph21: 45000,
    lateMinutesTotal: 0,
    lateDeduction: 0,
    totalDeductions: 245000,
    netPay: 5405000,
    attendanceDays: 26,
    payoutStatus: 'active',
    bosAddition: 0,
    bosDeduction: 0,
    bosNote: '',
    earnings: [
      { code: 'BASE', label: 'Gaji Pokok (26 HK)', amount: 5000000, kind: 'earning' },
      { code: 'OVT', label: 'Lembur (4 jam)', amount: 150000, kind: 'earning' },
    ],
    deductions: [
      { code: 'BPJS_KES', label: 'BPJS Kesehatan', amount: 50000, kind: 'deduction' },
      { code: 'PPH21', label: 'PPh 21', amount: 45000, kind: 'deduction' },
    ],
    overtimeRateMode: 'perJam',
  };

  const { row, lineItems } = buildPayslipSnapshotPayload('uid-emp-01', slip);
  assert.equal(row.id, buildPayslipSnapshotId('uid-emp-01', '2026-11'));
  assert.equal(row.net_pay, 5405000);
  assert.equal(lineItems.length, 4);

  const restored = payslipBreakdownFromRow(row, lineItems);
  assert.equal(restored.netPay, 5405000);
  assert.equal(restored.pph21, 45000);
  assert.equal(restored.earnings.length, 2);
  assert.equal(restored.deductions.length, 2);
  assert.equal(restored.overtimeRateMode, 'perJam');
});
