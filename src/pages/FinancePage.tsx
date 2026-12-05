import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarRange,
  ChartNoAxesCombined,
  CreditCard,
  Download,
  FileText,
  LayoutGrid,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Stethoscope,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import {
  buildCSV,
  formatVND,
  INVOICE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  type FinanceSummary,
} from '../shared/finance';
import { formatDateTimeVN, formatDateVN, getTodayISOInVN } from '../shared/scheduling';
import type { DentalService, Expense, Invoice, Payment, PaymentMethod } from '../shared/types';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  PermissionDenied,
  StatusIndicator,
  TableSkeleton,
  inputClassName,
} from '../components/ui/Primitives';

interface EnrichedInvoice extends Invoice {
  patientName: string;
  patientCode: string;
  patientPhone: string;
  dentistName: string;
  paidAmount: number;
  balanceAmount: number;
}

interface EnrichedPayment extends Payment {
  patientName: string;
  invoiceCode: string;
}

interface FinanceRevenueRow {
  name: string;
  amount: number;
}

interface FinanceResponse {
  summary: FinanceSummary;
  invoices: EnrichedInvoice[];
  payments: EnrichedPayment[];
  expenses: Expense[];
  reports: {
    byDay: Array<{ date: string; revenue: number; collected: number; expense: number }>;
    byService: FinanceRevenueRow[];
    byDentist: FinanceRevenueRow[];
  };
  patients: Array<{ id: string; code: string; fullName: string; phone: string }>;
  services: DentalService[];
  dentists: Array<{ id: string; fullName: string }>;
}

type FinanceTab = 'overview' | 'invoices' | 'expenses' | 'payments' | 'debts' | 'reports';

function formatAxisCAD(value: number): string {
  const n = Number(value) || 0;
  if (Math.abs(n) >= 1000) {
    const k = n / 1000;
    return `$${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `$${Math.round(n)}`;
}

function FinanceReportCard({ title, rows, icon: Icon, className = '' }: {
  title: string;
  rows: FinanceRevenueRow[];
  icon: LucideIcon;
  className?: string;
}) {
  const maxAmount = rows.reduce((max, row) => Math.max(max, row.amount), 1);

  return (
    <Card className={`min-w-0 p-5 space-y-4 ${className}`}>
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-ink">
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">{title}</h2>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
          No revenue in this date range.
        </p>
      ) : (
        <ul className="ui-stagger space-y-3">
          {rows.map((row) => (
            <li key={row.name} className="space-y-2">
              <div className="flex items-start justify-between gap-3 text-sm">
                <span className="min-w-0 break-words text-slate-700 dark:text-slate-200">{row.name}</span>
                <span className="shrink-0 font-bold tabular-nums text-slate-900 dark:text-slate-50">
                  {formatVND(row.amount)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-brand-tint" aria-hidden="true">
                <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(0, row.amount) / maxAmount * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function FinancePage() {
  const { clinic, can, pushToast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [tab, setTab] = useState<FinanceTab>('overview');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState<FinanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create Invoice Modal
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [invPatientId, setInvPatientId] = useState('');
  const [invDentistId, setInvDentistId] = useState('');
  const [invServiceId, setInvServiceId] = useState('');
  const [invQuantity, setInvQuantity] = useState('1');
  const [invDiscount, setInvDiscount] = useState('0');
  const [invNotes, setInvNotes] = useState('');

  // Record Payment / Refund Modal
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payInvoice, setPayInvoice] = useState<EnrichedInvoice | null>(null);
  const [payType, setPayType] = useState<'payment' | 'refund' | 'adjustment'>('payment');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('transfer');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Create Expense Modal
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expCategory, setExpCategory] = useState('Dental Supplies');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState<PaymentMethod>('transfer');
  const [expVendor, setExpVendor] = useState('');
  const [expDate, setExpDate] = useState(getTodayISOInVN());

  // Print Receipt Modal
  const [receiptInvoice, setReceiptInvoice] = useState<EnrichedInvoice | null>(null);

  const loadFinance = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const res = await apiRequest<FinanceResponse>(`/api/finance?${qs.toString()}`);
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load financial data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (can('finance', 'view')) loadFinance();
    else setLoading(false);
  }, [fromDate, toDate]);

  useEffect(() => {
    if (!data) return;
    if (searchParams.get('action') === 'payment' && can('finance', 'create')) {
      const unpaid = data.invoices.find((i) => i.balanceAmount > 0);
      if (unpaid) {
        openPaymentModal(unpaid, 'payment');
      } else {
        setInvoiceModalOpen(true);
      }
      setSearchParams({}, { replace: true });
    }
  }, [data, searchParams]);

  const openPaymentModal = (inv: EnrichedInvoice, type: 'payment' | 'refund' | 'adjustment') => {
    setPayInvoice(inv);
    setPayType(type);
    setPayAmount(String(type === 'payment' ? inv.balanceAmount : inv.paidAmount));
    setPayMethod('transfer');
    setPayRef('');
    setPayNotes('');
    setPayModalOpen(true);
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const srv = data?.services.find((s) => s.id === invServiceId);
    if (!invPatientId || !srv) {
      pushToast('error', 'Please select a patient and a service');
      return;
    }
    try {
      await apiRequest('/api/finance/invoices', {
        method: 'POST',
        body: {
          patientId: invPatientId,
          dentistId: invDentistId || undefined,
          items: [
            {
              serviceId: srv.id,
              description: srv.name,
              quantity: Math.max(1, Number(invQuantity) || 1),
              unitPrice: srv.price,
            },
          ],
          discountAmount: Number(invDiscount) || 0,
          notes: invNotes,
        },
      });
      pushToast('success', 'Invoice created');
      setInvoiceModalOpen(false);
      setInvNotes('');
      loadFinance();
    } catch (err) {
      pushToast('error', 'Failed to create invoice', err instanceof ApiError ? err.message : undefined);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoice) return;
    try {
      await apiRequest('/api/finance/payments', {
        method: 'POST',
        body: {
          invoiceId: payInvoice.id,
          amount: Number(payAmount),
          type: payType,
          method: payMethod,
          referenceCode: payRef,
          notes: payNotes,
        },
      });
      pushToast(
        'success',
        payType === 'refund'
          ? 'Refund recorded'
          : payType === 'adjustment'
            ? 'Adjustment recorded'
            : 'Payment recorded'
      );
      setPayModalOpen(false);
      loadFinance();
    } catch (err) {
      pushToast('error', 'Transaction failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expDesc.trim() || !expAmount) {
      pushToast('error', 'Please enter an expense description and amount');
      return;
    }
    try {
      await apiRequest('/api/finance/expenses', {
        method: 'POST',
        body: {
          category: expCategory,
          description: expDesc.trim(),
          amount: Number(expAmount),
          method: expMethod,
          vendor: expVendor.trim() || undefined,
          expenseDate: expDate,
        },
      });
      pushToast('success', 'Expense recorded');
      setExpModalOpen(false);
      setExpDesc('');
      setExpAmount('');
      loadFinance();
    } catch (err) {
      pushToast('error', 'Failed to record expense', err instanceof ApiError ? err.message : undefined);
    }
  };

  const handleExportCSV = () => {
    if (!data) return;
    const csv = buildCSV(
      ['Invoice #', 'Issue Date', 'Patient', 'Dentist', 'Total (CAD)', 'Collected (CAD)', 'Balance (CAD)', 'Status'],
      data.invoices.map((inv) => [
        inv.code,
        formatDateVN(inv.issueDate),
        inv.patientName,
        inv.dentistName,
        inv.finalAmount,
        inv.paidAmount,
        inv.balanceAmount,
        INVOICE_STATUS_LABELS[inv.status],
      ])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dental-os-finance-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'Finance CSV exported');
  };

  if (!can('finance', 'view')) {
    return <PermissionDenied moduleName="Billing & Finance" />;
  }
  if (error) return <ErrorState message={error} onRetry={loadFinance} />;

  const canCreate = can('finance', 'create');
  const debtInvoices = (data?.invoices || []).filter((i) => i.balanceAmount > 0);

  const openInvoiceModal = () => {
    setInvPatientId(data?.patients[0]?.id || '');
    setInvDentistId(data?.dentists[0]?.id || '');
    setInvServiceId(data?.services[0]?.id || '');
    setInvoiceModalOpen(true);
  };

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        title="Billing & Finance"
        description="Track clinic revenue, operating expenses, patient balances, and immutable payment records (CAD)."
        actions={
          <>
            {can('finance', 'export') && (
              <Button variant="secondary" onClick={handleExportCSV}>
                <Download className="w-4 h-4" />
                Export CSV
              </Button>
            )}
            {canCreate && (
              <>
                <Button variant="secondary" onClick={() => setExpModalOpen(true)}>
                  <Plus className="w-4 h-4" />
                  Record Expense
                </Button>
                <Button onClick={openInvoiceModal}>
                  <Plus className="w-4 h-4" />
                  New Invoice
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="ui-stagger grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
        {[
          { label: 'Total Billed', value: data?.summary.totalRevenue ?? 0, icon: FileText, tone: 'bg-brand-tint text-brand-ink' },
          { label: 'Total Collected', value: data?.summary.totalCollected ?? 0, icon: ArrowDownLeft, tone: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300' },
          { label: 'Outstanding Balance', value: data?.summary.totalDebt ?? 0, icon: Wallet, tone: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' },
          { label: 'Total Expenses', value: data?.summary.totalExpenses ?? 0, icon: ArrowUpRight, tone: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
          { label: 'Net Cash Flow', value: data?.summary.netBalance ?? 0, icon: ChartNoAxesCombined, tone: 'bg-brand text-white', featured: true },
        ].map(({ label, value, icon: Icon, tone, featured }) => (
          <Card key={label} className={`min-w-0 p-3.5 sm:p-4 ${featured ? 'ui-detail-hero col-span-2 xl:col-span-1' : 'ui-accent-card'}`}>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tone}`}>
                <Icon aria-hidden="true" className="size-4" />
              </span>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{label}</p>
            </div>
            <p className={`mt-3 break-words font-heading text-xl font-bold tracking-tight tabular-nums sm:text-2xl ${featured ? 'text-brand-ink' : 'text-slate-900 dark:text-slate-50'}`}>
              {loading ? '—' : formatVND(value)}
            </p>
          </Card>
        ))}
      </div>

      <div className="flex min-w-0 flex-col items-start justify-between gap-3 2xl:flex-row 2xl:items-start">
        <div role="group" aria-label="Finance sections" className="ui-segmented w-fit min-w-0">
          {(
            [
              { id: 'overview', label: 'Overview', icon: LayoutGrid },
              { id: 'invoices', label: 'Invoices', icon: FileText },
              { id: 'expenses', label: 'Expenses', icon: Wallet },
              { id: 'payments', label: 'Payments', icon: CreditCard },
              { id: 'debts', label: `Balances (${debtInvoices.length})`, icon: ReceiptText },
              { id: 'reports', label: 'Reports', icon: ChartNoAxesCombined },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-pressed={tab === id}
              className="ui-tab"
            >
              <Icon aria-hidden="true" className="size-4" />
              {label}
            </button>
          ))}
        </div>

        <div role="group" aria-labelledby="finance-date-range" className="flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-panel px-2.5 py-1.5 text-xs dark:border-slate-800">
          <span id="finance-date-range" className="flex w-full items-center gap-1.5 font-semibold text-slate-600 min-[420px]:w-auto dark:text-slate-300">
            <CalendarRange aria-hidden="true" className="size-4 shrink-0 text-brand-ink" />
            Date Range
          </span>
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="min-w-0 rounded-lg border border-slate-200 bg-panel px-1.5 py-1.5 tabular-nums focus-visible:outline-brand sm:px-2.5 dark:border-slate-700"
          />
          <span aria-hidden="true" className="text-slate-400">–</span>
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="min-w-0 rounded-lg border border-slate-200 bg-panel px-1.5 py-1.5 tabular-nums focus-visible:outline-brand sm:px-2.5 dark:border-slate-700"
          />
          {(fromDate || toDate) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <Card>
          <TableSkeleton rows={5} />
        </Card>
      ) : (
        <>
          {tab === 'overview' && data && (
            <div className="ui-panel-enter grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="min-w-0 lg:col-span-8 p-5 space-y-4">
                <div className="flex items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-ink">
                    <ChartNoAxesCombined aria-hidden="true" className="size-4" />
                  </span>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Daily Financial Activity</h2>
                </div>
                {data.reports.byDay.length === 0 ? (
                  <EmptyState icon={ChartNoAxesCombined} title="No financial activity" description="Billed amounts, collections, and operating expenses will appear here for the selected date range." />
                ) : (
                  <>
                    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-300">
                      <li className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-(--chart-billed)" />Billed</li>
                      <li className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-(--chart-collected)" />Collected</li>
                      <li className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-(--chart-expenses)" />Expenses</li>
                    </ul>
                    <div className="h-64 sm:h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.reports.byDay}>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                          <XAxis dataKey="date" tickFormatter={(date) => formatDateVN(date).slice(0, 5)} tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} />
                          <YAxis tickFormatter={formatAxisCAD} tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} />
                          <Tooltip
                            formatter={(value) => formatVND(Number(value) || 0)}
                            isAnimationActive="auto"
                            contentStyle={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-primary)', borderRadius: 12 }}
                          />
                          <Bar dataKey="revenue" name="Billed" fill="var(--chart-billed)" radius={[4, 4, 0, 0]} isAnimationActive="auto" />
                          <Bar dataKey="collected" name="Collected" fill="var(--chart-collected)" radius={[4, 4, 0, 0]} isAnimationActive="auto" />
                          <Bar dataKey="expense" name="Expenses" fill="var(--chart-expenses)" radius={[4, 4, 0, 0]} isAnimationActive="auto" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </>
                )}
              </Card>

              <FinanceReportCard title="Revenue by Dentist" rows={data.reports.byDentist} icon={Stethoscope} className="lg:col-span-4" />
            </div>
          )}

          {(tab === 'invoices' || tab === 'debts') && data && (
            <Card key={tab} className="ui-panel-enter overflow-hidden">
              {tab === 'invoices' && data.invoices.length > 0 && (
                <p className="border-b border-slate-200 bg-brand-tint/45 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  Confirmed invoices are immutable. Use refunds or adjustments to record corrections.
                </p>
              )}
              {(tab === 'debts' ? debtInvoices : data.invoices).length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title={tab === 'debts' ? 'No outstanding balances' : 'No invoices yet'}
                  description={tab === 'debts' ? 'Invoices with an unpaid balance will appear here.' : 'Create a new invoice when completing a patient visit or procedure.'}
                  action={tab === 'invoices' && canCreate ? <Button onClick={openInvoiceModal}>New Invoice</Button> : undefined}
                />
              ) : (
                <div role="region" aria-label={tab === 'debts' ? 'Outstanding balances' : 'Invoices'} tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 bg-slate-50/70 dark:bg-slate-800/40">
                        <th className="py-3 px-4 whitespace-nowrap">Invoice #</th>
                        <th className="py-3 px-4 whitespace-nowrap">Issue Date</th>
                        <th className="py-3 px-4 whitespace-nowrap">Patient</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Total</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Collected</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Balance</th>
                        <th className="py-3 px-4 whitespace-nowrap">Status</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(tab === 'debts' ? debtInvoices : data.invoices).map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 tabular-nums text-xs font-semibold whitespace-nowrap">
                            {inv.code}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-xs whitespace-nowrap">
                            {formatDateVN(inv.issueDate)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className="font-medium text-slate-900 dark:text-slate-100">{inv.patientName}</p>
                            <p className="text-xs text-slate-500">{inv.dentistName}</p>
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-medium whitespace-nowrap">
                            {formatVND(inv.finalAmount)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-green-700 dark:text-green-400 whitespace-nowrap">
                            {formatVND(inv.paidAmount)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                            {formatVND(inv.balanceAmount)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <StatusIndicator
                              colorClass={
                                inv.status === 'paid'
                                  ? 'bg-green-600'
                                  : inv.status === 'partial'
                                    ? 'bg-amber-500'
                                    : inv.status === 'refunded'
                                      ? 'bg-slate-400'
                                      : 'bg-red-600'
                              }
                              textClass={
                                inv.status === 'paid'
                                  ? 'text-green-700 dark:text-green-300'
                                  : inv.status === 'partial'
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-red-700 dark:text-red-300'
                              }
                              label={INVOICE_STATUS_LABELS[inv.status]}
                            />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                            {canCreate && inv.balanceAmount > 0 && (
                              <Button
                                size="sm"
                                onClick={() => openPaymentModal(inv, 'payment')}
                              >
                                Collect
                              </Button>
                            )}
                            {canCreate && inv.paidAmount > 0 && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openPaymentModal(inv, 'refund')}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Refund
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setReceiptInvoice(inv)}
                              aria-label={`Print receipt ${inv.code}`}
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Receipt
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'payments' && data && (
            <Card className="ui-panel-enter overflow-hidden">
              {data.payments.length === 0 ? (
                <EmptyState
                  icon={CreditCard}
                  title="No payments recorded"
                  description="Payments, refunds, and ledger adjustments will appear here."
                />
              ) : (
                <div role="region" aria-label="Payments" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 bg-slate-50/70 dark:bg-slate-800/40">
                        <th className="py-3 px-4 whitespace-nowrap">Txn ID</th>
                        <th className="py-3 px-4 whitespace-nowrap">Timestamp</th>
                        <th className="py-3 px-4 whitespace-nowrap">Invoice</th>
                        <th className="py-3 px-4 whitespace-nowrap">Patient</th>
                        <th className="py-3 px-4 whitespace-nowrap">Type / Method</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Amount</th>
                        <th className="py-3 px-4 whitespace-nowrap">Recorded By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-3 px-4 tabular-nums text-xs font-semibold whitespace-nowrap">
                            {p.code}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-xs whitespace-nowrap">
                            {formatDateTimeVN(p.paidAt)}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-xs whitespace-nowrap">
                            {p.invoiceCode}
                          </td>
                          <td className="py-3 px-4 font-medium whitespace-nowrap">{p.patientName}</td>
                          <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {p.type === 'refund' ? 'Refund' : p.type === 'adjustment' ? 'Adjustment' : 'Payment'} ·{' '}
                            {PAYMENT_METHOD_LABELS[p.method]}
                          </td>
                          <td
                            className={`py-3 px-4 text-right tabular-nums font-semibold whitespace-nowrap ${
                              p.amount < 0 ? 'text-red-600' : 'text-green-700 dark:text-green-400'
                            }`}
                          >
                            {formatVND(p.amount)}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                            {p.createdByName}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'expenses' && data && (
            <Card className="ui-panel-enter overflow-hidden">
              {data.expenses.length === 0 ? (
                <EmptyState
                  icon={Wallet}
                  title="No operating expenses recorded"
                  description="Log dental lab invoices, supplies, and clinic overhead to monitor net cash flow."
                  action={canCreate ? <Button onClick={() => setExpModalOpen(true)}>Record Expense</Button> : undefined}
                />
              ) : (
                <div role="region" aria-label="Operating expenses" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 bg-slate-50/70 dark:bg-slate-800/40">
                        <th className="py-3 px-4 whitespace-nowrap">Expense #</th>
                        <th className="py-3 px-4 whitespace-nowrap">Date</th>
                        <th className="py-3 px-4 whitespace-nowrap">Category</th>
                        <th className="py-3 px-4 whitespace-nowrap">Description & Vendor</th>
                        <th className="py-3 px-4 whitespace-nowrap">Method</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.expenses.map((exp) => (
                        <tr key={exp.id}>
                          <td className="py-3 px-4 tabular-nums text-xs font-semibold whitespace-nowrap">
                            {exp.code}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-xs whitespace-nowrap">
                            {formatDateVN(exp.expenseDate)}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">{exp.category}</td>
                          <td className="py-3 px-4">
                            <p className="text-slate-900 dark:text-slate-100">{exp.description}</p>
                            {exp.vendor && <p className="text-xs text-slate-500">{exp.vendor}</p>}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                            {PAYMENT_METHOD_LABELS[exp.method]}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                            {formatVND(exp.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'reports' && data && (
            <div className="ui-panel-enter grid grid-cols-1 lg:grid-cols-2 gap-6">
              <FinanceReportCard title="Revenue by Service" rows={data.reports.byService} icon={ReceiptText} />
              <FinanceReportCard title="Revenue by Dentist" rows={data.reports.byDentist} icon={Stethoscope} />
            </div>
          )}
        </>
      )}

      {/* Create Invoice Modal */}
      <Modal
        open={invoiceModalOpen}
        onClose={() => setInvoiceModalOpen(false)}
        title="New Invoice"
      >
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Patient" htmlFor="inv-pat" required>
              <select
                id="inv-pat"
                value={invPatientId}
                onChange={(e) => setInvPatientId(e.target.value)}
                className={inputClassName}
              >
                {(data?.patients || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.code})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Provider" htmlFor="inv-doc">
              <select
                id="inv-doc"
                value={invDentistId}
                onChange={(e) => setInvDentistId(e.target.value)}
                className={inputClassName}
              >
                {(data?.dentists || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Dental Service" htmlFor="inv-srv" required>
            <select
              id="inv-srv"
              value={invServiceId}
              onChange={(e) => setInvServiceId(e.target.value)}
              className={inputClassName}
            >
              {(data?.services || []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {formatVND(s.price)}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity" htmlFor="inv-qty">
              <input
                id="inv-qty"
                type="number"
                min={1}
                value={invQuantity}
                onChange={(e) => setInvQuantity(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Discount (CAD)" htmlFor="inv-disc">
              <input
                id="inv-disc"
                type="number"
                min={0}
                step={25}
                value={invDiscount}
                onChange={(e) => setInvDiscount(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
          </div>
          <Field label="Invoice Notes" htmlFor="inv-notes">
            <textarea
              id="inv-notes"
              rows={2}
              value={invNotes}
              onChange={(e) => setInvNotes(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setInvoiceModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Invoice</Button>
          </div>
        </form>
      </Modal>

      {/* Record Payment / Refund Modal */}
      <Modal
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title={
          payType === 'refund'
            ? `Record Refund — ${payInvoice?.code}`
            : `Record Payment — ${payInvoice?.code}`
        }
        description={
          payInvoice
            ? `Patient: ${payInvoice.patientName} · Balance Due: ${formatVND(payInvoice.balanceAmount)}`
            : undefined
        }
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (CAD)" htmlFor="pay-amt" required>
              <input
                id="pay-amt"
                type="number"
                min={1}
                step={25}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Payment Method" htmlFor="pay-method">
              <select
                id="pay-method"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                className={inputClassName}
              >
                <option value="cash">Cash</option>
                <option value="transfer">Interac e-Transfer</option>
                <option value="card">Credit / Debit Card</option>
                <option value="other">Other</option>
              </select>
            </Field>
          </div>
          <Field label="Reference Code (optional)" htmlFor="pay-ref">
            <input
              id="pay-ref"
              placeholder="e.g. ETR-849201"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className={`${inputClassName} tabular-nums`}
            />
          </Field>
          <Field label="Transaction Notes" htmlFor="pay-notes">
            <textarea
              id="pay-notes"
              rows={2}
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPayModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">
              {payType === 'refund' ? 'Confirm Refund' : 'Confirm Payment'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create Expense Modal */}
      <Modal
        open={expModalOpen}
        onClose={() => setExpModalOpen(false)}
        title="Record Operating Expense"
      >
        <form onSubmit={handleCreateExpense} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category" htmlFor="exp-cat" required>
              <select
                id="exp-cat"
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className={inputClassName}
              >
                <option value="Dental Supplies">Dental Supplies</option>
                <option value="Lab Fees">Lab Fees</option>
                <option value="Clinic Operations">Clinic Operations</option>
                <option value="Payroll & Benefits">Payroll & Benefits</option>
                <option value="Other">Other</option>
              </select>
            </Field>
            <Field label="Expense Date" htmlFor="exp-date" required>
              <input
                id="exp-date"
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
          </div>
          <Field label="Description" htmlFor="exp-desc" required>
            <input
              id="exp-desc"
              placeholder="e.g. Monthly composite and sterilization consumables"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (CAD)" htmlFor="exp-amt" required>
              <input
                id="exp-amt"
                type="number"
                min={1}
                step={25}
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Payment Method" htmlFor="exp-method">
              <select
                id="exp-method"
                value={expMethod}
                onChange={(e) => setExpMethod(e.target.value as PaymentMethod)}
                className={inputClassName}
              >
                <option value="transfer">Interac e-Transfer</option>
                <option value="cash">Cash</option>
                <option value="card">Credit / Debit Card</option>
                <option value="other">Other</option>
              </select>
            </Field>
          </div>
          <Field label="Vendor / Supplier" htmlFor="exp-vendor">
            <input
              id="exp-vendor"
              placeholder="e.g. Henry Schein Canada"
              value={expVendor}
              onChange={(e) => setExpVendor(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setExpModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Expense</Button>
          </div>
        </form>
      </Modal>

      {/* Printable Payment Receipt Modal */}
      <Modal
        open={Boolean(receiptInvoice)}
        onClose={() => setReceiptInvoice(null)}
        title="Clinic Payment Receipt"
        maxWidth="max-w-xl"
      >
        {receiptInvoice && (
          <div className="space-y-4 text-sm">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex justify-between">
              <div>
                <p className="font-bold text-base">{clinic?.name}</p>
                <p className="text-xs text-slate-500">{clinic?.address}</p>
                <p className="text-xs tabular-nums text-slate-500">Tel: {clinic?.phone}</p>
              </div>
              <div className="text-right">
                <p className="tabular-nums font-bold text-brand-ink">{receiptInvoice.code}</p>
                <p className="text-xs tabular-nums text-slate-500">
                  Date: {formatDateVN(receiptInvoice.issueDate)}
                </p>
              </div>
            </div>
            <div className="text-xs space-y-1">
              <p>
                <strong>Patient:</strong> {receiptInvoice.patientName} ({receiptInvoice.patientCode})
              </p>
              <p>
                <strong>Phone:</strong> {receiptInvoice.patientPhone}
              </p>
              <p>
                <strong>Provider:</strong> {receiptInvoice.dentistName}
              </p>
            </div>
            <table className="w-full text-xs border-y border-slate-200 dark:border-slate-700">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                  <th className="py-2 text-left">Service Item</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {receiptInvoice.items.map((it) => (
                  <tr key={it.id}>
                    <td className="py-2">{it.description}</td>
                    <td className="py-2 text-right tabular-nums">{it.quantity}</td>
                    <td className="py-2 text-right tabular-nums">{formatVND(it.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-1 text-right text-xs">
              <p>
                Total Billed:{' '}
                <strong className="tabular-nums text-sm">{formatVND(receiptInvoice.finalAmount)}</strong>
              </p>
              <p className="text-green-700 dark:text-green-400">
                Collected: <strong className="tabular-nums">{formatVND(receiptInvoice.paidAmount)}</strong>
              </p>
              <p className="text-red-600 dark:text-red-400">
                Balance Due: <strong className="tabular-nums">{formatVND(receiptInvoice.balanceAmount)}</strong>
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-3 no-print">
              <Button variant="secondary" onClick={() => setReceiptInvoice(null)}>
                Close
              </Button>
              <Button onClick={() => window.print()}>
                <Printer className="w-4 h-4" />
                Print Receipt
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
