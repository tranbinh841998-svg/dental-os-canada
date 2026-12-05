import type { Expense, Invoice, InvoiceStatus, Payment, PaymentMethod } from './types';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  transfer: 'Interac e-Transfer',
  card: 'Credit / Debit Card',
  other: 'Other',
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  unpaid: 'Unpaid',
  partial: 'Partially Paid',
  paid: 'Paid',
  refunded: 'Refunded',
  adjusted: 'Adjusted',
};

export function formatVND(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const formatted = new Intl.NumberFormat('en-CA').format(abs);
  return rounded < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function calculateInvoicePaidAmount(invoiceId: string, payments: Payment[]): number {
  return payments
    .filter((p) => p.invoiceId === invoiceId)
    .reduce((sum, p) => sum + p.amount, 0);
}

export function calculateInvoiceBalance(invoice: Invoice, payments: Payment[]): number {
  const paid = calculateInvoicePaidAmount(invoice.id, payments);
  return Math.max(0, invoice.finalAmount - paid);
}

export function deriveInvoiceStatus(invoice: Invoice, payments: Payment[]): InvoiceStatus {
  const invoicePayments = payments.filter((p) => p.invoiceId === invoice.id);
  const netPaid = invoicePayments.reduce((sum, p) => sum + p.amount, 0);
  const hasRefund = invoicePayments.some((p) => p.type === 'refund');
  const hasAdjustment = invoicePayments.some((p) => p.type === 'adjustment');

  if (hasRefund && netPaid <= 0) return 'refunded';
  if (netPaid >= invoice.finalAmount && invoice.finalAmount > 0) {
    return hasAdjustment ? 'adjusted' : 'paid';
  }
  if (netPaid > 0 && netPaid < invoice.finalAmount) return 'partial';
  return invoice.isConfirmed ? 'unpaid' : 'draft';
}

export interface FinanceSummary {
  totalRevenue: number;
  totalExpenses: number;
  totalCollected: number;
  totalDebt: number;
  netBalance: number;
}

export function computeFinanceSummary(
  invoices: Invoice[],
  payments: Payment[],
  expenses: Expense[]
): FinanceSummary {
  const confirmedInvoices = invoices.filter((inv) => inv.status !== 'draft');
  const totalRevenue = confirmedInvoices.reduce((sum, inv) => sum + inv.finalAmount, 0);
  const totalCollected = payments.reduce((sum, pay) => sum + pay.amount, 0);
  const totalDebt = confirmedInvoices.reduce(
    (sum, inv) => sum + calculateInvoiceBalance(inv, payments),
    0
  );
  const totalExpenses = expenses.reduce((sum, exp) => sum + exp.amount, 0);
  const netBalance = totalCollected - totalExpenses;

  return {
    totalRevenue,
    totalExpenses,
    totalCollected,
    totalDebt,
    netBalance,
  };
}

export function canDirectlyDeleteVoucher(isConfirmed: boolean): boolean {
  return !isConfirmed;
}

export function escapeCSVCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildCSV(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [
    headers.map(escapeCSVCell).join(','),
    ...rows.map((row) => row.map(escapeCSVCell).join(',')),
  ];
  return `\uFEFF${lines.join('\n')}`;
}
