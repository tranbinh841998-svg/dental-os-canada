import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Calendar,
  CalendarPlus,
  Clock,
  ClipboardCheck,
  UserRoundPlus,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import {
  APPOINTMENT_STATUS_META,
  formatDateTimeVN,
  formatDateVN,
  getTodayISOInVN,
  getVietnameseGreeting,
} from '../shared/scheduling';
import { formatVND } from '../shared/finance';
import { ROLE_LABELS } from '../shared/rbac';
import type { AppointmentStatus, AuditLog } from '../shared/types';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  StatusIndicator,
  TableSkeleton,
} from '../components/ui/Primitives';

interface DashboardData {
  today: string;
  kpis: {
    todayAppointmentsCount: number;
    waitingPatientsCount: number;
    activeTreatmentsCount: number;
    todayRevenue: number | null;
  };
  canViewFinance: boolean;
  todayAppointments: Array<{
    id: string;
    startTime: string;
    endTime: string;
    patientId: string;
    patientName: string;
    patientPhone: string;
    serviceName: string;
    dentistName: string;
    chairCode: string;
    status: AppointmentStatus;
  }>;
  upcomingAppointments: Array<{
    id: string;
    date: string;
    startTime: string;
    patientId: string;
    patientName: string;
    serviceName: string;
    dentistName: string;
    isFollowUp?: boolean;
  }>;
  revenueSeries: Array<{
    date: string;
    label: string;
    revenue: number;
    collected: number;
  }>;
  activityFeed: AuditLog[];
}

interface DashboardMetric {
  label: string;
  value: string | number;
  detail: string;
  icon: LucideIcon;
  iconClass: string;
  path: string;
  linkLabel: string;
}

function MetricCard({ metric, loading }: { metric: DashboardMetric; loading: boolean }) {
  const Icon = metric.icon;

  return (
    <Card className="ui-accent-card min-w-0 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{metric.label}</p>
        <Icon className={`size-9 shrink-0 rounded-xl p-2 ${metric.iconClass}`} aria-hidden="true" />
      </div>
      <p className="font-heading mt-1.5 text-3xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-slate-50">
        {loading ? '—' : metric.value}
      </p>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200/70 dark:border-slate-800 pt-2.5 text-xs">
        <span className="text-slate-500 dark:text-slate-400">{metric.detail}</span>
        <Link to={metric.path} className="group inline-flex shrink-0 items-center gap-1 font-semibold text-brand-ink hover:text-brand-ink-hover">
          {metric.linkLabel}
          <ArrowRight className="size-3 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      </div>
    </Card>
  );
}

function formatAxisCAD(value: number): string {
  const num = Number(value) || 0;
  if (num >= 1000) {
    return `$${(num / 1000).toFixed(num % 1000 === 0 ? 0 : 1)}k`;
  }
  return `$${num}`;
}

export default function DashboardPage() {
  const { user, member, can, pushToast } = useAuth();
  const [range, setRange] = useState<'7d' | '30d' | 'month'>('7d');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');

    apiRequest<DashboardData>(`/api/dashboard?range=${range}`)
      .then((result) => {
        if (current) setData(result);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : 'Unable to load dashboard overview.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });

    return () => { current = false; };
  }, [range, refreshCount]);

  const handleQuickStatus = async (apptId: string, nextStatus: AppointmentStatus) => {
    try {
      await apiRequest(`/api/appointments/${apptId}`, {
        method: 'PUT',
        body: { status: nextStatus, reason: 'Quick status update from Dashboard' },
      });
      pushToast('success', 'Appointment status updated');
      setRefreshCount((count) => count + 1);
    } catch (err: any) {
      pushToast('error', 'Unable to update status', err?.message);
    }
  };

  if (error) {
    return <ErrorState message={error} onRetry={() => setRefreshCount((count) => count + 1)} />;
  }

  const greeting = getVietnameseGreeting(user?.fullName || '', member?.roleKey);
  const initialLoad = !data;
  const metrics: DashboardMetric[] = [
    {
      label: "Today's Appointments",
      value: data?.kpis.todayAppointmentsCount ?? 0,
      detail: member?.roleKey === 'dentist' ? 'Assigned to you' : 'All operatories',
      icon: Calendar,
      iconClass: 'bg-brand-tint text-brand-ink',
      path: '/appointments',
      linkLabel: 'Schedule',
    },
    {
      label: 'Waiting Patients',
      value: data?.kpis.waitingPatientsCount ?? 0,
      detail: 'Pending / checked in',
      icon: Clock,
      iconClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
      path: '/appointments',
      linkLabel: 'Check in',
    },
    {
      label: 'Active Treatment Plans',
      value: data?.kpis.activeTreatmentsCount ?? 0,
      detail: 'In progress & follow-up',
      icon: ClipboardCheck,
      iconClass: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200',
      path: '/treatments',
      linkLabel: 'Plans',
    },
    data?.canViewFinance || can('finance', 'view') ? {
      label: "Today's Collections (CAD)",
      value: formatVND(data?.kpis.todayRevenue ?? 0),
      detail: 'Confirmed receipts today',
      icon: Wallet,
      iconClass: 'bg-brand-tint text-brand-ink',
      path: '/finance',
      linkLabel: 'Finance',
    } : {
      label: 'Upcoming Recalls',
      value: data?.upcomingAppointments.length ?? 0,
      detail: 'Prepare charts & rooms',
      icon: Activity,
      iconClass: 'bg-brand-tint text-brand-ink',
      path: '/patients',
      linkLabel: 'Patients',
    },
  ];

  return (
    <div className="space-y-6">
      <section className="dashboard-hero ui-panel-enter relative overflow-hidden rounded-3xl px-5 py-7 sm:px-7 sm:py-8 lg:px-9 flex flex-col xl:flex-row xl:items-end xl:justify-between gap-5 text-white">
        <div>
          <p className="tabular-nums text-xs font-medium tracking-wide text-[#f6d2b8]">
            {formatDateVN(getTodayISOInVN())}
            {member && <span className="font-sans tracking-normal"> · {ROLE_LABELS[member.roleKey]}</span>}
          </p>
          <h1 className="display-title mt-2.5 text-[clamp(2rem,3.6vw,3.35rem)] text-white">
            {greeting}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {can('appointments', 'create') && (
            <Link to="/appointments?action=create" className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#f3c99f] hover:bg-[#ffdfbd] px-4 py-2 text-sm font-bold text-[#34223c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-colors">
              <CalendarPlus className="size-4" /> New Appointment
            </Link>
          )}
          {can('patients', 'create') && (
            <Link to="/patients?action=create" className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-white/35 bg-white/8 hover:bg-white/18 px-4 py-2 text-sm font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-colors">
              <UserRoundPlus className="size-4" /> Add Patient
            </Link>
          )}
        </div>
      </section>

      {/* KPI Cards */}
      <div className="ui-stagger grid grid-cols-1 min-[520px]:grid-cols-2 xl:grid-cols-4 gap-4" aria-busy={initialLoad}>
        {metrics.map((metric) => <MetricCard key={metric.label} metric={metric} loading={initialLoad} />)}
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left 8 cols: Today Appointments + Revenue Overview */}
        <div className="xl:col-span-8 space-y-6">
          {/* Today's Appointments */}
          <Card className="overflow-hidden">
            <div className="ui-detail-hero px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Today&apos;s Appointments
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Track patient check-ins and update appointment status in real time
                </p>
              </div>
              <Link
                to="/appointments"
                className="text-xs font-medium text-brand-ink hover:text-brand-ink-hover whitespace-nowrap"
              >
                Full calendar
              </Link>
            </div>

            {initialLoad ? (
              <TableSkeleton rows={4} />
            ) : !data || data.todayAppointments.length === 0 ? (
              <EmptyState
                icon={Calendar}
                title="No appointments scheduled today"
                description="Book a new appointment to start organizing today's operatory schedule."
              />
            ) : (
              <div className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink" tabIndex={0} role="region" aria-label="Today's appointments table">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                      <th className="py-3 px-3.5 whitespace-nowrap">Time</th>
                      <th className="py-3 px-3.5 whitespace-nowrap">Patient</th>
                      <th className="py-3 px-3.5 whitespace-nowrap">Procedure &amp; Dentist</th>
                      <th className="py-3 px-3.5 whitespace-nowrap">Status</th>
                      <th className="py-3 px-3.5 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {data.todayAppointments.map((appt) => {
                      const meta = APPOINTMENT_STATUS_META[appt.status];
                      return (
                        <tr
                          key={appt.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3 px-3.5 tabular-nums text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {appt.startTime} – {appt.endTime}
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <Link
                              to={`/patients/${appt.patientId}`}
                              className="font-medium text-slate-900 dark:text-slate-100 hover:text-brand-ink block"
                            >
                              {appt.patientName}
                            </Link>
                            <p className="text-xs tabular-nums text-slate-400">{appt.chairCode}</p>
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <p className="text-slate-800 dark:text-slate-200 font-medium">
                              {appt.serviceName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {appt.dentistName}
                            </p>
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <StatusIndicator
                              colorClass={meta.dotClass}
                              textClass={meta.textClass}
                              label={meta.label}
                            />
                          </td>
                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            {can('appointments', 'edit') && appt.status === 'pending' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => handleQuickStatus(appt.id, 'confirmed')}
                              >
                                Confirm
                              </Button>
                            )}
                            {can('appointments', 'edit') && appt.status === 'confirmed' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => handleQuickStatus(appt.id, 'arrived')}
                              >
                                Check In
                              </Button>
                            )}
                            {can('appointments', 'edit') && appt.status === 'arrived' && (
                              <Button
                                size="sm"
                                onClick={() => handleQuickStatus(appt.id, 'in_progress')}
                              >
                                Seat Patient
                              </Button>
                            )}
                            {can('appointments', 'edit') && appt.status === 'in_progress' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => handleQuickStatus(appt.id, 'completed')}
                              >
                                Complete
                              </Button>
                            )}
                            {appt.status === 'completed' && (
                              <span className="text-xs text-slate-400">Done</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Revenue Overview Chart (Finance-Authorized Only) */}
          {data?.canViewFinance && (
            <Card className="ui-accent-card ui-panel-enter p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                    Billing &amp; Collections Overview
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Currency: CAD ($) · Billed production vs. collected receipts
                  </p>
                </div>
                <div className="ui-segmented self-start" role="group" aria-label="Billing chart period">
                  {(
                    [
                      { key: '7d', label: '7 Days' },
                      { key: '30d', label: '30 Days' },
                      { key: 'month', label: 'This Month' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setRange(tab.key)}
                      aria-pressed={range === tab.key}
                      className="ui-tab"
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-[var(--chart-billed)]" aria-hidden="true" />
                  Billed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-[var(--chart-collected)]" aria-hidden="true" />
                  Collected
                </span>
              </div>

              <div className="h-60 w-full" aria-busy={loading}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.revenueSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="dashboard-billed-fill" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="var(--chart-billed)" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="var(--chart-billed)" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="dashboard-collected-fill" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="var(--chart-collected)" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="var(--chart-collected)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }}
                      tickFormatter={(v) => formatAxisCAD(Number(v))}
                    />
                    <Tooltip
                      formatter={(value: any, name: any) => [
                        formatVND(Number(value) || 0),
                        name === 'collected' ? 'Collected' : 'Billed Revenue',
                      ]}
                      contentStyle={{
                        borderRadius: '10px',
                        borderColor: 'var(--color-border)',
                        background: 'var(--color-surface)',
                        color: 'var(--color-text-primary)',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name="revenue"
                      stroke="var(--chart-billed)"
                      fill="url(#dashboard-billed-fill)"
                      fillOpacity={1}
                      strokeWidth={2}
                      isAnimationActive="auto"
                      animationDuration={460}
                    />
                    <Area
                      type="monotone"
                      dataKey="collected"
                      name="collected"
                      stroke="var(--chart-collected)"
                      fill="url(#dashboard-collected-fill)"
                      fillOpacity={1}
                      strokeWidth={2}
                      isAnimationActive="auto"
                      animationDuration={460}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}
        </div>

        {/* Right 4 cols: Upcoming Appointments & Activity Feed */}
        <div className="xl:col-span-4 space-y-6">
          <Card className="overflow-hidden">
            <div className="ui-detail-hero gap-2 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Upcoming Appointments
              </h2>
              <Link to="/appointments" className="text-xs font-medium text-brand-ink whitespace-nowrap">
                View all
              </Link>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {initialLoad ? (
                <TableSkeleton rows={3} />
              ) : !data || data.upcomingAppointments.length === 0 ? (
                <p className="p-6 text-xs text-center text-slate-500">
                  No upcoming appointments.
                </p>
              ) : (
                data.upcomingAppointments.map((u) => (
                  <div key={u.id} className="px-4 sm:px-5 py-3.5 flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/patients/${u.patientId}`}
                        className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-brand-ink block truncate"
                      >
                        {u.patientName}
                      </Link>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {u.serviceName} · {u.dentistName}
                      </p>
                      {u.isFollowUp && (
                        <p className="text-[11px] text-brand-ink font-medium mt-0.5">
                          Scheduled follow-up recall
                        </p>
                      )}
                    </div>
                    <div className="rounded-lg border border-brand-border/70 bg-brand-tint/50 px-2 py-1.5 text-right shrink-0">
                      <time dateTime={u.date} className="block text-[11px] tabular-nums font-semibold text-brand-ink">
                        {formatDateVN(u.date)}
                      </time>
                      <p className="text-[11px] tabular-nums text-slate-600 dark:text-slate-300">{u.startTime}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="ui-detail-hero px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Recent Activity
              </h2>
            </div>
            <div className="max-h-96 overflow-y-auto">
              {initialLoad ? (
                <TableSkeleton rows={4} />
              ) : !data || data.activityFeed.length === 0 ? (
                <p className="p-6 text-xs text-center text-slate-500">No recent activity logged.</p>
              ) : (
                <ul className="mx-5 my-4 border-s border-brand-border">
                  {data.activityFeed.map((log) => (
                    <li key={log.id} className="relative pb-4 ps-4 last:pb-0">
                      <span className="absolute -start-[4px] top-1.5 size-[7px] rounded-full bg-brand ring-2 ring-panel" aria-hidden="true" />
                      <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                        {log.summary}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {log.actorName} · {formatDateTimeVN(log.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
