import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PERMISSION_MATRIX,
  hasPermission,
  isAssignableStaffRole,
} from './rbac';
import {
  addMinutesToTime,
  formatDateVN,
  getVietnameseGreeting,
  validateAppointmentSchedule,
} from './scheduling';
import {
  buildCSV,
  calculateInvoiceBalance,
  canDirectlyDeleteVoucher,
  computeFinanceSummary,
  deriveInvoiceStatus,
  formatVND,
} from './finance';
import {
  ALL_PERMANENT_TEETH,
  ALL_PRIMARY_TEETH,
  findToothSpec,
} from './dentalChart';
import type { Appointment, Expense, Invoice, Payment, WorkingHour } from './types';

const sampleWorkingHours: WorkingHour[] = [
  {
    id: 'wh-0',
    clinicId: 'clinic-1',
    dayOfWeek: 0,
    dayLabel: 'Sunday',
    isOpen: false,
    openTime: '08:00',
    closeTime: '17:00',
    lunchStart: '12:00',
    lunchEnd: '13:30',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'wh-1',
    clinicId: 'clinic-1',
    dayOfWeek: 1,
    dayLabel: 'Monday',
    isOpen: true,
    openTime: '08:00',
    closeTime: '19:00',
    lunchStart: '12:00',
    lunchEnd: '13:30',
    updatedAt: '2026-12-01T00:00:00Z',
  },
];

const existingAppointments: Appointment[] = [
  {
    id: 'appt-1',
    clinicId: 'clinic-1',
    patientId: 'pat-1',
    dentistId: 'mem-doc-1',
    serviceId: 'srv-1',
    chairId: 'chair-1',
    date: '2026-12-07',
    startTime: '09:00',
    endTime: '10:00',
    status: 'confirmed',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    createdBy: 'usr-1',
  },
  {
    id: 'appt-2',
    clinicId: 'clinic-1',
    patientId: 'pat-2',
    dentistId: 'mem-doc-2',
    serviceId: 'srv-2',
    chairId: 'chair-2',
    date: '2026-12-07',
    startTime: '10:00',
    endTime: '10:45',
    status: 'cancelled',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    createdBy: 'usr-1',
  },
];

test('RBAC enforces strict role-based boundaries', () => {
  assert.equal(hasPermission(DEFAULT_PERMISSION_MATRIX.clinic_owner, 'finance', 'manage'), true);
  assert.equal(hasPermission(DEFAULT_PERMISSION_MATRIX.clinic_owner, 'staff', 'manage'), true);
  assert.equal(hasPermission(DEFAULT_PERMISSION_MATRIX.dentist, 'treatments', 'create'), true);
  assert.equal(hasPermission(DEFAULT_PERMISSION_MATRIX.dentist, 'finance', 'view'), false);
  assert.equal(hasPermission(DEFAULT_PERMISSION_MATRIX.receptionist, 'appointments', 'create'), true);
  assert.equal(hasPermission(DEFAULT_PERMISSION_MATRIX.receptionist, 'staff', 'view'), false);
  assert.equal(hasPermission(DEFAULT_PERMISSION_MATRIX.dental_assistant, 'finance', 'view'), false);
  assert.equal(isAssignableStaffRole('clinic_owner'), false);
  assert.equal(isAssignableStaffRole('dentist'), true);
});

test('Scheduling detects dentist overlap, chair overlap, lunch break, and closed day', () => {
  const docConflict = validateAppointmentSchedule(
    {
      clinicId: 'clinic-1',
      date: '2026-12-07',
      startTime: '09:30',
      endTime: '10:15',
      dentistId: 'mem-doc-1',
      chairId: 'chair-2',
    },
    existingAppointments,
    sampleWorkingHours
  );
  assert.equal(docConflict.ok, false);
  assert.equal(docConflict.code, 'DENTIST_CONFLICT');

  const chairConflict = validateAppointmentSchedule(
    {
      clinicId: 'clinic-1',
      date: '2026-12-07',
      startTime: '09:15',
      endTime: '09:45',
      dentistId: 'mem-doc-2',
      chairId: 'chair-1',
    },
    existingAppointments,
    sampleWorkingHours
  );
  assert.equal(chairConflict.ok, false);
  assert.equal(chairConflict.code, 'CHAIR_CONFLICT');

  const lunchConflict = validateAppointmentSchedule(
    {
      clinicId: 'clinic-1',
      date: '2026-12-07',
      startTime: '11:45',
      endTime: '12:30',
      dentistId: 'mem-doc-2',
      chairId: 'chair-2',
    },
    existingAppointments,
    sampleWorkingHours
  );
  assert.equal(lunchConflict.ok, false);
  assert.equal(lunchConflict.code, 'LUNCH_BREAK');

  const closedDay = validateAppointmentSchedule(
    {
      clinicId: 'clinic-1',
      date: '2026-12-06',
      startTime: '09:00',
      endTime: '10:00',
      dentistId: 'mem-doc-2',
      chairId: 'chair-2',
    },
    existingAppointments,
    sampleWorkingHours
  );
  assert.equal(closedDay.ok, false);
  assert.equal(closedDay.code, 'CLINIC_CLOSED');

  const validSlot = validateAppointmentSchedule(
    {
      clinicId: 'clinic-1',
      date: '2026-12-07',
      startTime: '10:00',
      endTime: '10:45',
      dentistId: 'mem-doc-2',
      chairId: 'chair-2',
    },
    existingAppointments,
    sampleWorkingHours
  );
  assert.equal(validSlot.ok, true);

  const selfReschedule = validateAppointmentSchedule(
    {
      clinicId: 'clinic-1',
      date: '2026-12-07',
      startTime: '09:15',
      endTime: '10:15',
      dentistId: 'mem-doc-1',
      chairId: 'chair-1',
      excludeAppointmentId: 'appt-1',
    },
    existingAppointments,
    sampleWorkingHours
  );
  assert.equal(selfReschedule.ok, true);
});

test('Financial calculations handle partial payment, debt, refunds, and immutability', () => {
  const invoices: Invoice[] = [
    {
      id: 'inv-1',
      clinicId: 'clinic-1',
      code: 'INV-2026-001',
      patientId: 'pat-1',
      items: [{ id: 'i1', description: 'Porcelain Crown', quantity: 1, unitPrice: 1200, total: 1200 }],
      totalAmount: 1200,
      discountAmount: 0,
      finalAmount: 1200,
      status: 'partial',
      isConfirmed: true,
      issueDate: '2026-12-04',
      createdAt: '2026-12-04T02:00:00Z',
      updatedAt: '2026-12-04T02:00:00Z',
      createdBy: 'usr-1',
    },
  ];
  const payments: Payment[] = [
    {
      id: 'pay-1',
      clinicId: 'clinic-1',
      code: 'PAY-001',
      invoiceId: 'inv-1',
      patientId: 'pat-1',
      amount: 500,
      type: 'payment',
      method: 'transfer',
      paidAt: '2026-12-04T03:00:00Z',
      isConfirmed: true,
      createdAt: '2026-12-04T03:00:00Z',
      createdBy: 'usr-1',
      createdByName: 'Hannah Brooks',
    },
  ];
  const expenses: Expense[] = [
    {
      id: 'exp-1',
      clinicId: 'clinic-1',
      code: 'EXP-001',
      category: 'Lab Fees',
      description: 'Zirconia crown fabrication',
      amount: 320,
      method: 'transfer',
      expenseDate: '2026-12-04',
      isConfirmed: true,
      createdAt: '2026-12-04T04:00:00Z',
      createdBy: 'usr-1',
      createdByName: 'Dr. Marcus Vance',
    },
  ];

  assert.equal(calculateInvoiceBalance(invoices[0], payments), 700);
  assert.equal(deriveInvoiceStatus(invoices[0], payments), 'partial');
  assert.equal(canDirectlyDeleteVoucher(true), false);
  assert.equal(canDirectlyDeleteVoucher(false), true);

  const summary = computeFinanceSummary(invoices, payments, expenses);
  assert.equal(summary.totalRevenue, 1200);
  assert.equal(summary.totalCollected, 500);
  assert.equal(summary.totalDebt, 700);
  assert.equal(summary.totalExpenses, 320);
  assert.equal(summary.netBalance, 180);
  assert.equal(formatVND(1200), '$1,200');

  const csv = buildCSV(['Code', 'Notes'], [['INV-001', 'Exam, "urgent"']]);
  assert.ok(csv.includes('"Exam, ""urgent"""'));
});

test('FDI dental chart has 32 unique permanent teeth and 20 unique primary teeth', () => {
  assert.equal(ALL_PERMANENT_TEETH.length, 32);
  assert.equal(ALL_PRIMARY_TEETH.length, 20);

  const permSet = new Set(ALL_PERMANENT_TEETH.map((t) => t.fdi));
  const primSet = new Set(ALL_PRIMARY_TEETH.map((t) => t.fdi));
  assert.equal(permSet.size, 32);
  assert.equal(primSet.size, 20);

  assert.equal(findToothSpec('16')?.kind, 'molar');
  assert.equal(findToothSpec('51')?.dentition, 'primary');
  assert.equal(formatDateVN('2026-12-04'), '12/04/2026');
  assert.equal(addMinutesToTime('08:30', 45), '09:15');
  assert.equal(getVietnameseGreeting('Dr. Marcus Vance', 'clinic_owner', 9), 'Good morning, Dr. Marcus Vance');
  assert.equal(getVietnameseGreeting('Hannah Brooks', 'receptionist', 15), 'Good afternoon, Hannah Brooks');
});
