import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  History,
  List,
  Plus,
  Search,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import {
  APPOINTMENT_STATUS_META,
  addMinutesToTime,
  formatDateTimeVN,
  formatDateVN,
  getTodayISOInVN,
} from '../shared/scheduling';
import type {
  AppointmentHistory,
  AppointmentStatus,
  DentalChair,
  DentalService,
  WorkingHour,
} from '../shared/types';
import {
  Button,
  Card,
  Drawer,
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

interface EnrichedAppointment {
  id: string;
  patientId: string;
  patientName: string;
  patientPhone: string;
  patientCode: string;
  dentistId: string;
  dentistName: string;
  serviceId: string;
  serviceName: string;
  serviceDuration: number;
  chairId: string;
  chairCode: string;
  chairRoom: string;
  date: string;
  startTime: string;
  endTime: string;
  status: AppointmentStatus;
  notes?: string;
  isFollowUp?: boolean;
  history: AppointmentHistory[];
}

interface AppointmentsResponse {
  appointments: EnrichedAppointment[];
  dentists: Array<{ id: string; fullName: string; title: string }>;
  services: DentalService[];
  chairs: DentalChair[];
  patients: Array<{ id: string; code: string; fullName: string; phone: string }>;
  workingHours: WorkingHour[];
}

const TIME_SLOTS = [
  '08:00',
  '08:30',
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '13:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
  '17:00',
  '17:30',
  '18:00',
];

function shiftISO(baseISO: string, days: number): string {
  const [y, m, day] = baseISO.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, day + days));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function shiftMonth(baseISO: string, months: number): string {
  const [year, month, day] = baseISO.split('-').map(Number);
  const lastDayOfTargetMonth = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  const target = new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDayOfTargetMonth)));
  return target.toISOString().slice(0, 10);
}

function getWeekDates(anchorISO: string): string[] {
  const [y, m, dayNum] = anchorISO.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, dayNum)).getUTCDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = shiftISO(anchorISO, mondayOffset);
  return Array.from({ length: 7 }, (_, i) => shiftISO(monday, i));
}

function getMonthGrid(anchorISO: string): string[] {
  const [y, m] = anchorISO.split('-').map(Number);
  const firstOfMonth = `${y}-${String(m).padStart(2, '0')}-01`;
  const startDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const lead = startDow === 0 ? 6 : startDow - 1;
  const startISO = shiftISO(firstOfMonth, -lead);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const visibleDays = Math.ceil((lead + daysInMonth) / 7) * 7;
  return Array.from({ length: visibleDays }, (_, i) => shiftISO(startISO, i));
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const SCHEDULE_VIEWS = [
  { id: 'day', label: 'Day', icon: CalendarIcon },
  { id: 'week', label: 'Week', icon: CalendarRange },
  { id: 'month', label: 'Month', icon: CalendarDays },
  { id: 'list', label: 'List', icon: List },
] as const;

const DATE_NAV_CONTROL =
  'cursor-pointer text-slate-600 dark:text-slate-300 transition-colors hover:bg-brand-tint hover:text-brand-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

export default function AppointmentsPage() {
  const { member, can, pushToast } = useAuth();
  const frontDesk = member?.roleKey === 'clinic_owner' || member?.roleKey === 'receptionist';
  const workflowAccess = frontDesk || member?.roleKey === 'dentist';
  const [searchParams, setSearchParams] = useSearchParams();
  const canView = can('appointments', 'view');
  const linkedAppointmentId = searchParams.get('appointmentId');

  const [viewMode, setViewMode] = useState<(typeof SCHEDULE_VIEWS)[number]['id']>('week');
  const [selectedDate, setSelectedDate] = useState(getTodayISOInVN());
  const [filterDentist, setFilterDentist] = useState('all');
  const [filterService, setFilterService] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [data, setData] = useState<AppointmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<EnrichedAppointment | null>(null);
  const [patientMode, setPatientMode] = useState<'existing' | 'new'>('existing');
  const [patientId, setPatientId] = useState('');
  const [newPatientName, setNewPatientName] = useState('');
  const [newPatientPhone, setNewPatientPhone] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [dentistId, setDentistId] = useState('');
  const [chairId, setChairId] = useState('');
  const [date, setDate] = useState(getTodayISOInVN());
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('09:45');
  const [status, setStatus] = useState<AppointmentStatus>('pending');
  const [notes, setNotes] = useState('');
  const [isFollowUp, setIsFollowUp] = useState(false);
  const [deskRequestId, setDeskRequestId] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const activeVisit = editingAppt && ['in_progress', 'awaiting_checkout', 'completed', 'cancelled', 'no_show'].includes(editingAppt.status);
  const appointmentStatusOptions: AppointmentStatus[] = !editingAppt
    ? ['pending', 'confirmed'] : frontDesk && !activeVisit
      ? ['pending', 'confirmed', 'arrived', 'cancelled', 'no_show'] : [editingAppt.status];

  // Drag & Drop reschedule confirmation
  const [draggedAppt, setDraggedAppt] = useState<EnrichedAppointment | null>(null);
  const [pendingDrop, setPendingDrop] = useState<{
    appt: EnrichedAppointment;
    targetDate: string;
    targetStartTime: string;
    targetEndTime: string;
  } | null>(null);

  const loadAppointments = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (filterDentist !== 'all') qs.set('dentistId', filterDentist);
      if (filterService !== 'all') qs.set('serviceId', filterService);
      if (filterStatus !== 'all') qs.set('status', filterStatus);
      if (searchQuery.trim()) qs.set('search', searchQuery.trim());
      const res = await apiRequest<AppointmentsResponse>(`/api/appointments?${qs.toString()}`);
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load appointments.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (canView) loadAppointments();
    else setLoading(false);
  }, [canView, filterDentist, filterService, filterStatus, searchQuery]);

  // Support ?action=create&patientId=...
  useEffect(() => {
    if (!data) return;
    if (searchParams.get('action') === 'create' && can('appointments', 'create')) {
      const prePatient = searchParams.get('patientId') || '';
      const requestId = searchParams.get('deskRequestId');
      const requestedDate = searchParams.get('date');
      const requestedDentist = searchParams.get('dentistId');
      openCreateDrawer(requestedDate && requestedDate >= getTodayISOInVN() ? requestedDate : selectedDate, '09:00', prePatient);
      if (requestId && frontDesk) {
        setDeskRequestId(requestId);
        setIsFollowUp(true);
        if (requestedDentist) setDentistId(requestedDentist);
      }
      const remainingParams = new URLSearchParams(searchParams);
      remainingParams.delete('action');
      remainingParams.delete('patientId');
      remainingParams.delete('dentistId');
      remainingParams.delete('date');
      remainingParams.delete('deskRequestId');
      setSearchParams(remainingParams, { replace: true });
    }
  }, [data, searchParams]);

  const openCreateDrawer = (targetDate = selectedDate, targetStart = '09:00', prePatientId = '') => {
    setEditingAppt(null);
    setDeskRequestId('');
    setPatientMode('existing');
    setPatientId(prePatientId || data?.patients[0]?.id || '');
    setNewPatientName('');
    setNewPatientPhone('');
    const defaultSrv = data?.services[0];
    setServiceId(defaultSrv?.id || '');
    setDentistId(member?.roleKey === 'dentist' ? member.id : data?.dentists[0]?.id || '');
    setChairId(data?.chairs[0]?.id || '');
    setDate(targetDate);
    setStartTime(targetStart);
    setEndTime(addMinutesToTime(targetStart, defaultSrv?.durationMinutes || 45));
    setStatus('pending');
    setNotes('');
    setIsFollowUp(false);
    setFormError('');
    setDrawerOpen(true);
  };

  const openEditDrawer = useCallback((appt: EnrichedAppointment) => {
    setEditingAppt(appt);
    setPatientMode('existing');
    setPatientId(appt.patientId);
    setServiceId(appt.serviceId);
    setDentistId(appt.dentistId);
    setChairId(appt.chairId);
    setDate(appt.date);
    setStartTime(appt.startTime);
    setEndTime(appt.endTime);
    setStatus(appt.status);
    setNotes(appt.notes || '');
    setIsFollowUp(Boolean(appt.isFollowUp));
    setFormError('');
    setDrawerOpen(true);
  }, []);

  useEffect(() => {
    if (!canView || !linkedAppointmentId) return;
    let active = true;

    const openLinkedAppointment = async () => {
      try {
        const result = await apiRequest<AppointmentsResponse>('/api/appointments');
        if (!active) return;
        const appointment = result.appointments.find(({ id }) => id === linkedAppointmentId);
        if (appointment) {
          setViewMode('day');
          setSelectedDate(appointment.date);
          openEditDrawer(appointment);
        } else {
          pushToast('info', 'Appointment not found');
        }
      } catch (err) {
        if (active) {
          pushToast('error', 'Unable to open appointment', err instanceof ApiError ? err.message : undefined);
        }
      } finally {
        if (active) {
          const remainingParams = new URLSearchParams(searchParams);
          remainingParams.delete('appointmentId');
          remainingParams.delete('date');
          setSearchParams(remainingParams, { replace: true });
        }
      }
    };

    void openLinkedAppointment();
    return () => {
      active = false;
    };
  }, [canView, linkedAppointmentId, openEditDrawer, pushToast, searchParams, setSearchParams]);

  const handleServiceChange = (nextServiceId: string) => {
    setServiceId(nextServiceId);
    const srv = data?.services.find((s) => s.id === nextServiceId);
    if (srv && startTime) {
      setEndTime(addMinutesToTime(startTime, srv.durationMinutes));
    }
  };

  const handleStartTimeChange = (nextStart: string) => {
    setStartTime(nextStart);
    const srv = data?.services.find((s) => s.id === serviceId);
    setEndTime(addMinutesToTime(nextStart, srv?.durationMinutes || 45));
  };

  const saveAppointment = async (overrideStatus?: AppointmentStatus) => {
    setFormError('');
    if (patientMode === 'existing' && !patientId) {
      setFormError('Please select a patient.');
      return;
    }
    if (patientMode === 'new' && (!newPatientName.trim() || !newPatientPhone.trim())) {
      setFormError('Please enter full name and phone number for the new patient.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        patientId: patientMode === 'existing' ? patientId : undefined,
        newPatient:
          patientMode === 'new'
            ? { fullName: newPatientName.trim(), phone: newPatientPhone.trim() }
            : undefined,
        serviceId,
        dentistId,
        chairId,
        date,
        startTime,
        endTime,
        status: overrideStatus || status,
        notes,
        isFollowUp,
        deskRequestId: editingAppt ? undefined : deskRequestId || undefined,
      };

      if (editingAppt) {
        await apiRequest(`/api/appointments/${editingAppt.id}`, {
          method: 'PUT',
          body: payload,
        });
        pushToast('success', 'Appointment updated');
      } else {
        await apiRequest('/api/appointments', {
          method: 'POST',
          body: payload,
        });
        pushToast(
          'success',
          overrideStatus === 'confirmed'
            ? 'Appointment saved and confirmed'
            : 'New appointment created'
        );
      }
      setDrawerOpen(false);
      if (deskRequestId && !editingAppt) setDeskRequestId('');
      loadAppointments();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to save appointment.';
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSoftCancel = async (appt: EnrichedAppointment) => {
    try {
      await apiRequest(`/api/appointments/${appt.id}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled from Appointments schedule' },
      });
      pushToast('info', 'Appointment cancelled', 'History is retained for audit reference.');
      setDrawerOpen(false);
      loadAppointments();
    } catch (err) {
      pushToast('error', 'Unable to cancel appointment', err instanceof ApiError ? err.message : undefined);
    }
  };

  const handleDropOnSlot = (targetDate: string, targetStart: string) => {
    if (!draggedAppt || !can('appointments', 'edit')) return;
    const duration = draggedAppt.serviceDuration || 45;
    setPendingDrop({
      appt: draggedAppt,
      targetDate,
      targetStartTime: targetStart,
      targetEndTime: addMinutesToTime(targetStart, duration),
    });
    setDraggedAppt(null);
  };

  const confirmDragReschedule = async () => {
    if (!pendingDrop) return;
    try {
      await apiRequest(`/api/appointments/${pendingDrop.appt.id}`, {
        method: 'PUT',
        body: {
          date: pendingDrop.targetDate,
          startTime: pendingDrop.targetStartTime,
          endTime: pendingDrop.targetEndTime,
          reason: 'Rescheduled via drag and drop on calendar',
        },
      });
      pushToast('success', 'Appointment rescheduled');
      setPendingDrop(null);
      loadAppointments();
    } catch (err) {
      pushToast(
        'error',
        'Scheduling conflict',
        err instanceof ApiError ? err.message : 'Unable to move appointment to this time slot.'
      );
      setPendingDrop(null);
    }
  };

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const monthDates = useMemo(() => getMonthGrid(selectedDate), [selectedDate]);

  if (!canView) {
    return <PermissionDenied moduleName="Appointments" />;
  }
  if (error) return <ErrorState message={error} onRetry={loadAppointments} />;

  const appointments = data?.appointments || [];
  const selectedPatientObj = data?.patients.find((p) => p.id === patientId);
  const today = getTodayISOInVN();

  const navigatePeriod = (dir: -1 | 1) => {
    if (viewMode === 'day') setSelectedDate(shiftISO(selectedDate, dir));
    else if (viewMode === 'week') setSelectedDate(shiftISO(selectedDate, dir * 7));
    else if (viewMode === 'month') setSelectedDate(shiftMonth(selectedDate, dir));
    else setSelectedDate(shiftISO(selectedDate, dir * 30));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Appointments"
        description="Manage multi-chair schedules across Day, Week, and Month views with automatic dentist and operatory conflict detection."
        actions={
          can('appointments', 'create') ? (
            <Button onClick={() => openCreateDrawer(selectedDate, '09:00')}>
              <Plus className="w-4 h-4" />
              New Appointment
            </Button>
          ) : undefined
        }
      />

      {/* Toolbar */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-border/65 bg-brand-tint/45 p-3 sm:px-4">
          <div className="flex items-center gap-2 flex-wrap">
            <Button size="sm" variant="secondary" onClick={() => setSelectedDate(getTodayISOInVN())}>
              Today
            </Button>
            <div className="inline-flex items-stretch overflow-hidden rounded-lg border border-brand-border bg-panel">
              <button
                type="button"
                aria-label="Previous period"
                onClick={() => navigatePeriod(-1)}
                className={`px-2.5 ${DATE_NAV_CONTROL}`}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                aria-label="Select schedule date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className={`min-h-9 border-x border-brand-border/75 bg-transparent px-2.5 py-1.5 text-xs font-semibold tabular-nums ${DATE_NAV_CONTROL}`}
              />
              <button
                type="button"
                aria-label="Next period"
                onClick={() => navigatePeriod(1)}
                className={`px-2.5 ${DATE_NAV_CONTROL}`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="ui-segmented w-full sm:w-auto" role="group" aria-label="Calendar view">
            {SCHEDULE_VIEWS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={viewMode === id}
                onClick={() => setViewMode(id)}
                className="ui-tab flex-1 justify-center sm:flex-initial"
              >
                <Icon className="hidden size-3.5 sm:block" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 sm:px-4 xl:grid-cols-[1.4fr_repeat(3,minmax(0,1fr))]">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search appointments by patient name or phone"
              placeholder="Search patient name or phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={`${inputClassName} pl-9`}
            />
          </div>
          <select
            aria-label="Filter by dentist"
            value={filterDentist}
            onChange={(e) => setFilterDentist(e.target.value)}
            className={inputClassName}
          >
            <option value="all">All Dentists</option>
            {(data?.dentists || []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by service"
            value={filterService}
            onChange={(e) => setFilterService(e.target.value)}
            className={inputClassName}
          >
            <option value="all">All Services</option>
            {(data?.services || []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className={inputClassName}
          >
            <option value="all">All Statuses</option>
            {(Object.keys(APPOINTMENT_STATUS_META) as AppointmentStatus[]).map((st) => (
              <option key={st} value={st}>
                {APPOINTMENT_STATUS_META[st].label}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {/* Calendar Views */}
      {loading ? (
        <Card>
          <TableSkeleton rows={6} />
        </Card>
      ) : (
        <>
          {/* DAY VIEW */}
          {viewMode === 'day' && (
            <Card className="ui-panel-enter overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-border/65 bg-brand-tint/40 px-4 py-3.5 sm:px-5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                  <CalendarIcon className="size-4 text-brand-ink" aria-hidden="true" />
                  Schedule for {formatDateVN(selectedDate)}
                </h2>
                <span className="text-xs text-slate-500">
                  Click an open slot to book · Drag and drop to reschedule
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {TIME_SLOTS.map((slot) => {
                  const slotAppts = appointments.filter(
                    (a) => a.date === selectedDate && a.startTime.slice(0, 5) === slot
                  );
                  return (
                    <div
                      key={slot}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleDropOnSlot(selectedDate, slot)}
                      className="flex min-h-16 items-stretch transition-colors hover:bg-brand-tint/25 focus-within:bg-brand-tint/25"
                    >
                      <div className="w-15 shrink-0 border-r border-slate-200/70 bg-brand-tint/25 px-2 py-3 text-center text-xs font-medium tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400 sm:w-20">
                        {slot}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 p-2">
                        {slotAppts.map((appt) => {
                          const meta = APPOINTMENT_STATUS_META[appt.status];
                          return (
                            <button
                              key={appt.id}
                              type="button"
                              draggable={can('appointments', 'edit')}
                              onDragStart={() => setDraggedAppt(appt)}
                              onClick={() => openEditDrawer(appt)}
                              className={`w-full cursor-pointer rounded-lg border px-3 py-2 text-left text-xs transition-shadow hover:shadow-sm sm:w-auto sm:min-w-[220px] ${meta.bgClass}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {appt.patientName}
                                </span>
                                <span className="shrink-0 tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                                  {appt.startTime}–{appt.endTime}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                {appt.serviceName} · {appt.dentistName} · {appt.chairCode}
                              </p>
                            </button>
                          );
                        })}
                        {can('appointments', 'create') && (
                          <button
                            type="button"
                            onClick={() => openCreateDrawer(selectedDate, slot)}
                            className="text-xs text-slate-400 hover:text-brand-ink px-2 py-1 rounded cursor-pointer"
                          >
                            + Book {slot}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* WEEK VIEW */}
          {viewMode === 'week' && (
            <Card className="ui-panel-enter overflow-x-auto">
              <div className="min-w-[810px]">
                <div className="grid grid-cols-[4.25rem_repeat(7,minmax(0,1fr))] border-b border-brand-border/65 bg-brand-tint/40">
                  <div className="p-3 text-xs font-medium text-slate-500 border-r border-slate-200 dark:border-slate-800">
                    Time
                  </div>
                  {weekDates.map((dISO, i) => {
                    const isToday = dISO === today;
                    const isSelected = dISO === selectedDate;
                    return (
                      <div
                        key={dISO}
                        aria-current={isToday ? 'date' : undefined}
                        className={`border-r border-brand-border/65 p-3 text-center last:border-r-0 ${
                          isSelected ? 'bg-brand-tint shadow-[inset_0_3px_0_var(--color-primary)]' : ''
                        }`}
                      >
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {WEEKDAY_SHORT[i]}
                        </p>
                        <p
                          className={`mt-1 inline-flex rounded-md px-2 py-0.5 text-xs tabular-nums ${
                            isToday ? 'bg-brand text-white font-bold' : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {formatDateVN(dISO).slice(0, 5)}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {['08:00', '09:00', '10:00', '11:00', '13:30', '14:00', '15:00', '16:00', '17:00', '18:00'].map(
                  (hourSlot) => {
                    const hourPrefix = hourSlot.slice(0, 2);
                    return (
                      <div
                        key={hourSlot}
                        className="grid min-h-[76px] grid-cols-[4.25rem_repeat(7,minmax(0,1fr))] border-b border-slate-100 last:border-b-0 dark:border-slate-800"
                      >
                        <div className="border-r border-slate-100 bg-brand-tint/20 px-2.5 py-3 text-xs tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          {hourSlot}
                        </div>
                        {weekDates.map((dISO) => {
                          const cellAppts = appointments.filter(
                            (a) => a.date === dISO && a.startTime.slice(0, 2) === hourPrefix
                          );
                          return (
                            <div
                              key={`${dISO}-${hourSlot}`}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={() => handleDropOnSlot(dISO, hourSlot)}
                              className={`group relative min-w-0 space-y-1.5 border-r border-slate-100 p-1.5 last:border-r-0 dark:border-slate-800 ${dISO === selectedDate ? 'bg-brand-tint/25' : ''}`}
                            >
                              {cellAppts.map((appt) => {
                                const meta = APPOINTMENT_STATUS_META[appt.status];
                                return (
                                  <button
                                    key={appt.id}
                                    type="button"
                                    draggable={can('appointments', 'edit')}
                                    onDragStart={() => setDraggedAppt(appt)}
                                    onClick={() => openEditDrawer(appt)}
                                    className={`w-full cursor-pointer rounded-lg border p-2 text-left text-[11px] leading-snug transition-shadow hover:shadow-sm ${meta.bgClass}`}
                                  >
                                    <p className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                                      <span className={`mr-1.5 inline-block size-1.5 rounded-full align-[0.12em] ${meta.dotClass}`} aria-hidden="true" />
                                      {appt.startTime} · {appt.chairCode}
                                    </p>
                                    <p className="font-semibold text-slate-900 dark:text-slate-50 truncate mt-0.5">
                                      {appt.patientName}
                                    </p>
                                    <p className="text-slate-600 dark:text-slate-300 truncate">
                                      {appt.serviceName}
                                    </p>
                                  </button>
                                );
                              })}
                              {cellAppts.length === 0 && can('appointments', 'create') && (
                                <button
                                  type="button"
                                  onClick={() => openCreateDrawer(dISO, hourSlot)}
                                  aria-label={`Book appointment on ${formatDateVN(dISO)} at ${hourSlot}`}
                                  className="h-full min-h-[52px] w-full cursor-pointer rounded-md text-[11px] text-brand-ink transition-opacity hover:bg-brand-tint/60 pointer-fine:opacity-0 pointer-fine:focus-visible:opacity-100 pointer-fine:group-hover:opacity-100"
                                >
                                  + Book
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  }
                )}
              </div>
            </Card>
          )}

          {/* MONTH VIEW */}
          {viewMode === 'month' && (
            <Card className="ui-panel-enter overflow-x-auto">
              <div className="min-w-[610px]">
                <div className="grid grid-cols-7 border-b border-brand-border/65 bg-brand-tint/40">
                  {WEEKDAY_SHORT.map((d) => (
                    <div key={d} className="p-2.5 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-slate-800">
                  {monthDates.map((dISO) => {
                    const dayAppts = appointments.filter((a) => a.date === dISO);
                    const isCurrentMonth = dISO.slice(0, 7) === selectedDate.slice(0, 7);
                    const isToday = dISO === today;
                    return (
                      <div
                        key={dISO}
                        className={`min-h-[108px] min-w-0 space-y-1 p-2 ${
                          !isCurrentMonth ? 'bg-slate-50/50 dark:bg-slate-900/40 text-slate-400' : ''
                        } ${dISO === selectedDate ? 'bg-brand-tint/40 shadow-[inset_0_2px_0_var(--color-primary)]' : ''}`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            aria-current={isToday ? 'date' : undefined}
                            className={`text-xs tabular-nums ${
                              isToday
                                ? 'px-1.5 py-0.5 rounded bg-brand text-white font-semibold'
                                : 'font-medium'
                            }`}
                          >
                            {dISO.slice(8, 10)}
                          </span>
                          {can('appointments', 'create') && (
                            <button
                              type="button"
                              onClick={() => openCreateDrawer(dISO, '09:00')}
                              aria-label={`Add appointment on ${formatDateVN(dISO)}`}
                              className="grid size-6 cursor-pointer place-items-center rounded-md text-sm text-brand-ink transition-colors hover:bg-brand-tint"
                            >
                              +
                            </button>
                          )}
                        </div>
                        <div className="space-y-1">
                          {dayAppts.slice(0, 3).map((appt) => {
                            const meta = APPOINTMENT_STATUS_META[appt.status];
                            return (
                              <button
                                key={appt.id}
                                type="button"
                                onClick={() => openEditDrawer(appt)}
                                className={`w-full text-left px-1.5 py-1 rounded border text-[11px] truncate cursor-pointer ${meta.bgClass}`}
                              >
                                <span className="tabular-nums">{appt.startTime}</span> {appt.patientName}
                              </button>
                            );
                          })}
                          {dayAppts.length > 3 && (
                            <p className="text-[11px] text-slate-500 pl-1">
                              +{dayAppts.length - 3} more
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Card>
          )}

          {/* LIST VIEW */}
          {viewMode === 'list' && (
            <Card className="ui-panel-enter overflow-hidden">
              {appointments.length === 0 ? (
                <EmptyState
                  icon={CalendarIcon}
                  title="No appointments match your filters"
                  description="Adjust the filters above or schedule a new appointment."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-brand-border/65 bg-brand-tint/40 text-xs text-brand-ink">
                        <th className="py-3 px-4 whitespace-nowrap">Date & Time</th>
                        <th className="py-3 px-4 whitespace-nowrap">Patient</th>
                        <th className="py-3 px-4 whitespace-nowrap">Service</th>
                        <th className="py-3 px-4 whitespace-nowrap">Dentist & Chair</th>
                        <th className="py-3 px-4 whitespace-nowrap">Status</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {appointments.map((appt) => {
                        const meta = APPOINTMENT_STATUS_META[appt.status];
                        return (
                          <tr key={appt.id} className="transition-colors hover:bg-brand-tint/30 focus-within:bg-brand-tint/30">
                            <td className="py-3 px-4 tabular-nums text-xs whitespace-nowrap">
                              <p className="font-semibold text-slate-900 dark:text-slate-100">
                                {formatDateVN(appt.date)}
                              </p>
                              <p className="text-slate-500">
                                {appt.startTime} – {appt.endTime}
                              </p>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <Link
                                to={`/patients/${appt.patientId}`}
                                className="font-medium text-slate-900 dark:text-slate-100 hover:text-brand-ink"
                              >
                                {appt.patientName}
                              </Link>
                              <p className="text-xs tabular-nums text-slate-500">{appt.patientPhone}</p>
                            </td>
                            <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                              {appt.serviceName}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              <p>{appt.dentistName}</p>
                              <p className="tabular-nums text-slate-400">
                                {appt.chairCode} · {appt.chairRoom}
                              </p>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <StatusIndicator
                                colorClass={meta.dotClass}
                                textClass={meta.textClass}
                                label={meta.label}
                              />
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {workflowAccess && <Link to={`/visits/${appt.id}`} className="mr-2 font-semibold text-brand-ink">Open visit</Link>}
                              <Button size="sm" variant="secondary" onClick={() => openEditDrawer(appt)}>
                                Details{frontDesk ? ' / Reschedule' : ''}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {/* Right-Side Create / Edit Appointment Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingAppt ? 'Appointment Details & Reschedule' : 'New Appointment'}
        description="Automatically validates dentist availability, operatory chair conflicts, and clinic hours."
      >
        <div className="space-y-5">
          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {!editingAppt && (
            <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setPatientMode('existing')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  patientMode === 'existing'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Existing Patient
              </button>
              <button
                type="button"
                onClick={() => setPatientMode('new')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  patientMode === 'new'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                New Patient
              </button>
            </div>
          )}

          {patientMode === 'existing' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Patient" htmlFor="ap-patient" required>
                <select
                  id="ap-patient"
                  disabled={Boolean(editingAppt)}
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className={inputClassName}
                >
                  <option value="">— Select patient —</option>
                  {(data?.patients || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.code})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Phone Number" htmlFor="ap-phone">
                <input
                  id="ap-phone"
                  type="text"
                  readOnly
                  value={selectedPatientObj?.phone || editingAppt?.patientPhone || '—'}
                  className={`${inputClassName} tabular-nums bg-slate-50 dark:bg-slate-800/60`}
                />
              </Field>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="New Patient Full Name" htmlFor="ap-new-name" required>
                <input
                  id="ap-new-name"
                  type="text"
                  placeholder="e.g. Liam Thompson"
                  value={newPatientName}
                  onChange={(e) => setNewPatientName(e.target.value)}
                  className={inputClassName}
                />
              </Field>
              <Field label="Phone Number" htmlFor="ap-new-phone" required>
                <input
                  id="ap-new-phone"
                  type="tel"
                  placeholder="(416) 555-0192"
                  value={newPatientPhone}
                  onChange={(e) => setNewPatientPhone(e.target.value)}
                  className={inputClassName}
                />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Service" htmlFor="ap-service" required>
              <select
                id="ap-service"
                value={serviceId}
                onChange={(e) => handleServiceChange(e.target.value)}
                className={inputClassName}
              >
                {(data?.services || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.durationMinutes} min)
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Assigned Dentist" htmlFor="ap-dentist" required>
              <select
                id="ap-dentist"
                value={dentistId}
                onChange={(e) => setDentistId(e.target.value)}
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Date" htmlFor="ap-date" required>
              <input
                id="ap-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Start Time" htmlFor="ap-start" required>
              <input
                id="ap-start"
                type="time"
                value={startTime}
                onChange={(e) => handleStartTimeChange(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="End Time" htmlFor="ap-end" required>
              <input
                id="ap-end"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Dental Chair / Operatory" htmlFor="ap-chair" required>
              <select
                id="ap-chair"
                value={chairId}
                onChange={(e) => setChairId(e.target.value)}
                className={inputClassName}
              >
                {(data?.chairs || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.roomName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Appointment Status" htmlFor="ap-status">
              <select
                id="ap-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as AppointmentStatus)}
                className={inputClassName}
              >
                {appointmentStatusOptions.map((st) => (
                  <option key={st} value={st}>
                    {APPOINTMENT_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isFollowUp}
              onChange={(e) => setIsFollowUp(e.target.checked)}
              className="rounded border-slate-300 text-brand-ink"
            />
            <span>Mark as recall / follow-up visit</span>
          </label>

          <Field label="Appointment Notes" htmlFor="ap-notes">
            <textarea
              id="ap-notes"
              rows={3}
              placeholder="Symptoms, operatory prep requirements, or notes for the dentist..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClassName}
            />
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              {editingAppt && workflowAccess && <Link className="text-sm font-semibold text-brand-ink" to={`/visits/${editingAppt.id}`}>Open visit</Link>}
              {editingAppt && !frontDesk && member?.roleKey === 'dentist' && <Link className="text-sm font-semibold text-brand-ink" to="/doctor-workspace#schedule-request">Request schedule change</Link>}
              {editingAppt && frontDesk && ['pending', 'confirmed', 'arrived'].includes(editingAppt.status) && can('appointments', 'edit') && (
                <Button variant="danger" size="sm" onClick={() => handleSoftCancel(editingAppt)}>
                  Cancel Appointment
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
                Close
              </Button>
              {!editingAppt && (
                <Button
                  variant="secondary"
                  disabled={saving}
                  onClick={() => saveAppointment('pending')}
                >
                  Save as Pending
                </Button>
              )}
              {(!editingAppt || frontDesk && !activeVisit) && <Button
                disabled={saving}
                onClick={() => saveAppointment(editingAppt ? undefined : 'confirmed')}
              >
                {saving
                  ? 'Saving...'
                  : editingAppt
                    ? 'Save Changes'
                    : 'Save & Confirm'}
              </Button>}
            </div>
          </div>

          {editingAppt && editingAppt.history.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <History className="w-3.5 h-3.5" />
                <span>Appointment Change History</span>
              </div>
              <div className="space-y-2">
                {editingAppt.history.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs space-y-0.5"
                  >
                    <p className="font-medium text-slate-800 dark:text-slate-200">{h.action}</p>
                    {h.previousValue && (
                      <p className="text-slate-500">Previous: {h.previousValue}</p>
                    )}
                    {h.newValue && (
                      <p className="text-slate-600 dark:text-slate-300">New: {h.newValue}</p>
                    )}
                    <p className="text-[11px] text-slate-400">
                      {h.changedByName} · {formatDateTimeVN(h.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Drawer>

      {/* Drag & Drop Confirmation Modal */}
      <Modal
        open={Boolean(pendingDrop)}
        onClose={() => setPendingDrop(null)}
        title="Confirm Reschedule"
        description="Please confirm moving this appointment to the new time slot."
      >
        {pendingDrop && (
          <div className="space-y-4 text-sm">
            <p className="text-slate-700 dark:text-slate-200">
              Move <strong>{pendingDrop.appt.patientName}</strong>&apos;s appointment from{' '}
              <span className="tabular-nums">
                {formatDateVN(pendingDrop.appt.date)} ({pendingDrop.appt.startTime})
              </span>{' '}
              to{' '}
              <span className="tabular-nums font-semibold text-brand-ink">
                {formatDateVN(pendingDrop.targetDate)} ({pendingDrop.targetStartTime} –{' '}
                {pendingDrop.targetEndTime})
              </span>
              ?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setPendingDrop(null)}>
                Cancel
              </Button>
              <Button onClick={confirmDragReschedule}>Confirm Reschedule</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
