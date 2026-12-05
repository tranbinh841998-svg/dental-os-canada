import React, { useEffect, useRef, useState } from 'react';
import { Armchair, Building2, CalendarDays, Clock3, Edit3, Plus, Search, Stethoscope, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import type { Clinic, ClinicSetting, DentalChair, DentalService, WorkingHour } from '../shared/types';
import { formatVND } from '../shared/finance';
import { formatDateVN } from '../shared/scheduling';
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

interface ClinicResponse {
  clinic: Clinic;
  settings: ClinicSetting | null;
  workingHours: WorkingHour[];
  services: DentalService[];
  chairs: DentalChair[];
}

export default function ClinicPage() {
  const { can, pushToast, refreshSession } = useAuth();
  const [tab, setTab] = useState<'overview' | 'hours' | 'services' | 'chairs'>('overview');
  const [data, setData] = useState<ClinicResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Overview form
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [leadDoctorName, setLeadDoctorName] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');

  // Hours form
  const [hours, setHours] = useState<WorkingHour[]>([]);
  const [holidays, setHolidays] = useState<string[]>([]);
  const [newHoliday, setNewHoliday] = useState('');
  const [defaultDuration, setDefaultDuration] = useState(45);

  // Services
  const [serviceSearch, setServiceSearch] = useState('');
  const serviceSearchInput = useRef<HTMLInputElement>(null);
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<DentalService | null>(null);
  const [srvCode, setSrvCode] = useState('');
  const [srvName, setSrvName] = useState('');
  const [srvCategory, setSrvCategory] = useState('Restorative');
  const [srvDuration, setSrvDuration] = useState('45');
  const [srvPrice, setSrvPrice] = useState('250');

  // Chairs
  const [chairModalOpen, setChairModalOpen] = useState(false);
  const [editingChair, setEditingChair] = useState<DentalChair | null>(null);
  const [chairCode, setChairCode] = useState('');
  const [chairRoom, setChairRoom] = useState('');
  const [chairStatus, setChairStatus] = useState<DentalChair['status']>('available');
  const [chairNotes, setChairNotes] = useState('');

  const loadClinic = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<ClinicResponse>('/api/clinic');
      setData(res);
      setName(res.clinic.name);
      setAddress(res.clinic.address);
      setPhone(res.clinic.phone);
      setEmail(res.clinic.email);
      setLeadDoctorName(res.clinic.leadDoctorName);
      setStatus(res.clinic.status);
      setHours(res.workingHours);
      setHolidays(res.settings?.holidays || []);
      setDefaultDuration(res.settings?.defaultAppointmentDuration || 45);
    } catch (err: any) {
      setError(err?.message || 'Unable to load clinic profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (can('clinic', 'view')) loadClinic();
    else setLoading(false);
  }, []);

  if (!can('clinic', 'view')) {
    return <PermissionDenied moduleName="Clinic Management" />;
  }

  if (error) return <ErrorState message={error} onRetry={loadClinic} />;

  const canEdit = can('clinic', 'edit');
  const canCreate = can('clinic', 'create');

  const handleSaveOverview = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/clinic', {
        method: 'PUT',
        body: { name, address, phone, email, leadDoctorName, status },
      });
      pushToast('success', 'Clinic profile saved');
      await refreshSession();
      loadClinic();
    } catch (err) {
      pushToast('error', 'Save failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  const handleSaveHours = async () => {
    try {
      await apiRequest('/api/clinic/working-hours', {
        method: 'PUT',
        body: { workingHours: hours, holidays, defaultAppointmentDuration: defaultDuration },
      });
      pushToast('success', 'Operating hours and holidays updated');
      loadClinic();
    } catch (err) {
      pushToast('error', 'Save failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  const openServiceModal = (srv?: DentalService) => {
    if (srv) {
      setEditingService(srv);
      setSrvCode(srv.code);
      setSrvName(srv.name);
      setSrvCategory(srv.category);
      setSrvDuration(String(srv.durationMinutes));
      setSrvPrice(String(srv.price));
    } else {
      setEditingService(null);
      setSrvCode('');
      setSrvName('');
      setSrvCategory('Restorative');
      setSrvDuration('45');
      setSrvPrice('250');
    }
    setServiceModalOpen(true);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srvName.trim()) {
      pushToast('error', 'Please enter a procedure name');
      return;
    }
    try {
      if (editingService) {
        await apiRequest(`/api/clinic/services/${editingService.id}`, {
          method: 'PUT',
          body: {
            code: srvCode,
            name: srvName,
            category: srvCategory,
            durationMinutes: Number(srvDuration),
            price: Number(srvPrice),
          },
        });
        pushToast('success', 'Procedure updated');
      } else {
        await apiRequest('/api/clinic/services', {
          method: 'POST',
          body: {
            code: srvCode,
            name: srvName,
            category: srvCategory,
            durationMinutes: Number(srvDuration),
            price: Number(srvPrice),
          },
        });
        pushToast('success', 'New procedure added');
      }
      setServiceModalOpen(false);
      loadClinic();
    } catch (err) {
      pushToast('error', 'Unable to save procedure', err instanceof ApiError ? err.message : undefined);
    }
  };

  const toggleServiceActive = async (srv: DentalService) => {
    try {
      await apiRequest(`/api/clinic/services/${srv.id}`, {
        method: 'PUT',
        body: { isActive: !srv.isActive },
      });
      pushToast('info', srv.isActive ? 'Procedure archived' : 'Procedure reactivated');
      loadClinic();
    } catch (err) {
      pushToast('error', 'Action failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  const openChairModal = (chair?: DentalChair) => {
    if (chair) {
      setEditingChair(chair);
      setChairCode(chair.code);
      setChairRoom(chair.roomName);
      setChairStatus(chair.status);
      setChairNotes(chair.notes || '');
    } else {
      setEditingChair(null);
      setChairCode('');
      setChairRoom('');
      setChairStatus('available');
      setChairNotes('');
    }
    setChairModalOpen(true);
  };

  const handleSaveChair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chairCode.trim() || !chairRoom.trim()) {
      pushToast('error', 'Please enter both chair code and operatory room name');
      return;
    }
    try {
      if (editingChair) {
        await apiRequest(`/api/clinic/chairs/${editingChair.id}`, {
          method: 'PUT',
          body: { code: chairCode, roomName: chairRoom, status: chairStatus, notes: chairNotes },
        });
        pushToast('success', 'Operatory chair updated');
      } else {
        await apiRequest('/api/clinic/chairs', {
          method: 'POST',
          body: { code: chairCode, roomName: chairRoom, status: chairStatus, notes: chairNotes },
        });
        pushToast('success', 'New operatory chair added');
      }
      setChairModalOpen(false);
      loadClinic();
    } catch (err) {
      pushToast('error', 'Unable to save chair', err instanceof ApiError ? err.message : undefined);
    }
  };

  const filteredServices = (data?.services || []).filter((s) => {
    if (!serviceSearch.trim()) return true;
    const q = serviceSearch.toLowerCase();
    return (
      s.name.toLowerCase().includes(q) ||
      s.code.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q)
    );
  });
  const chairs = data?.chairs ?? [];
  const availableChairs = chairs.filter((chair) => chair.status === 'available').length;

  const chairStatusMeta: Record<DentalChair['status'], { label: string; dot: string; text: string }> = {
    available: { label: 'Available', dot: 'bg-green-600', text: 'text-green-700 dark:text-green-300' },
    in_use: { label: 'In Use', dot: 'bg-teal-600', text: 'text-teal-700 dark:text-teal-300' },
    maintenance: { label: 'Maintenance', dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300' },
    archived: { label: 'Retired', dot: 'bg-slate-400', text: 'text-slate-500 dark:text-slate-400' },
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clinic Management"
        description="Configure clinic details, operating hours, CAD procedure fee guide, and operatory chairs."
      />

      <div role="group" aria-label="Clinic sections" className="ui-segmented w-fit">
        {(
          [
            { id: 'overview', label: 'Clinic Profile', icon: Building2 },
            { id: 'hours', label: 'Operating Hours', icon: Clock3 },
            { id: 'services', label: 'Fee Guide & Services', icon: Stethoscope },
            { id: 'chairs', label: 'Operatories & Chairs', icon: Armchair },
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

      {loading ? (
        <Card>
          <TableSkeleton rows={5} />
        </Card>
      ) : (
        <>
          {tab === 'overview' && (
            <Card className="ui-panel-enter p-5 sm:p-6 max-w-4xl">
              <form onSubmit={handleSaveOverview} className="space-y-5">
                <div className="ui-detail-hero flex flex-wrap items-center gap-4 rounded-xl p-4 sm:p-5">
                  <div aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-2xl border border-brand-border bg-panel font-heading text-lg font-bold text-brand-ink">
                    {name.trim().slice(0, 2).toUpperCase() || 'DO'}
                  </div>
                  <div className="min-w-0 grow">
                    <h2 className="break-words text-xl font-bold text-slate-900 dark:text-slate-50">{name}</h2>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{leadDoctorName}</p>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">America/Toronto · CAD ($)</p>
                  </div>
                  <StatusIndicator
                    colorClass={status === 'active' ? 'bg-green-600' : 'bg-amber-500'}
                    textClass={status === 'active' ? 'text-green-700 dark:text-green-300' : 'text-amber-700 dark:text-amber-300'}
                    label={status === 'active' ? 'Active' : 'Temporarily Closed'}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Clinic Name" htmlFor="cl-name" required>
                    <input
                      id="cl-name"
                      type="text"
                      disabled={!canEdit}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className={inputClassName}
                    />
                  </Field>
                  <Field label="Principal Dentist" htmlFor="cl-lead" required>
                    <input
                      id="cl-lead"
                      type="text"
                      disabled={!canEdit}
                      value={leadDoctorName}
                      onChange={(e) => setLeadDoctorName(e.target.value)}
                      className={inputClassName}
                    />
                  </Field>
                  <Field label="Phone Number" htmlFor="cl-phone" required>
                    <input
                      id="cl-phone"
                      type="tel"
                      disabled={!canEdit}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className={inputClassName}
                    />
                  </Field>
                  <Field label="Contact Email" htmlFor="cl-email" required>
                    <input
                      id="cl-email"
                      type="email"
                      disabled={!canEdit}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={inputClassName}
                    />
                  </Field>
                </div>

                <Field label="Clinic Address" htmlFor="cl-addr" required>
                  <input
                    id="cl-addr"
                    type="text"
                    disabled={!canEdit}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className={inputClassName}
                  />
                </Field>

                <Field label="Operating Status" htmlFor="cl-status">
                  <select
                    id="cl-status"
                    disabled={!canEdit}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                    className={`${inputClassName} max-w-xs`}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Temporarily Closed</option>
                  </select>
                </Field>

                {canEdit && (
                  <div className="pt-2">
                    <Button type="submit">Save Clinic Profile</Button>
                  </div>
                )}
              </form>
            </Card>
          )}

          {tab === 'hours' && (
            <div className="ui-panel-enter grid grid-cols-1 items-start gap-6 2xl:grid-cols-12">
              <Card className="min-w-0 p-4 sm:p-6 space-y-5 2xl:col-span-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-ink">
                      <Clock3 aria-hidden="true" className="size-5" />
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Weekly Schedule</h2>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        Bookings are blocked outside clinic hours and during lunch breaks.
                      </p>
                    </div>
                  </div>
                  <div className="w-40 shrink-0">
                    <Field label="Default Slot" htmlFor="wh-dur">
                      <select
                        id="wh-dur"
                        disabled={!canEdit}
                        value={defaultDuration}
                        onChange={(e) => setDefaultDuration(Number(e.target.value))}
                        className={inputClassName}
                      >
                        <option value={30}>30 minutes</option>
                        <option value={45}>45 minutes</option>
                        <option value={60}>60 minutes</option>
                      </select>
                    </Field>
                  </div>
                </div>

                <div className="@container divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {hours.map((wh, index) => (
                    <div
                      key={wh.id}
                      className={`grid items-center gap-3 px-3 py-3 text-sm @min-[38rem]:grid-cols-[minmax(0,0.75fr)_minmax(0,1.4fr)_minmax(0,1.6fr)] ${wh.isOpen ? 'bg-panel' : 'bg-slate-50 dark:bg-slate-800/40'}`}
                    >
                      <label className="flex w-fit items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={wh.isOpen}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setHours((prev) =>
                              prev.map((row, idx) => (idx === index ? { ...row, isOpen: checked } : row))
                            );
                          }}
                          className="size-4 accent-brand focus-visible:outline-2 focus-visible:outline-brand"
                        />
                        <span>{wh.dayLabel}</span>
                      </label>
                      {wh.isOpen ? (
                        <>
                          <div className="flex min-w-0 items-center gap-1.5">
                            <input
                              type="time"
                              aria-label={`${wh.dayLabel} opening time`}
                              disabled={!canEdit}
                              value={wh.openTime}
                              onChange={(e) =>
                                setHours((prev) =>
                                  prev.map((row, idx) =>
                                    idx === index ? { ...row, openTime: e.target.value } : row
                                  )
                                )
                              }
                              className={`${inputClassName} min-w-0 px-1.5 tabular-nums`}
                            />
                            <span aria-hidden="true" className="text-slate-400">–</span>
                            <input
                              type="time"
                              aria-label={`${wh.dayLabel} closing time`}
                              disabled={!canEdit}
                              value={wh.closeTime}
                              onChange={(e) =>
                                setHours((prev) =>
                                  prev.map((row, idx) =>
                                    idx === index ? { ...row, closeTime: e.target.value } : row
                                  )
                                )
                              }
                              className={`${inputClassName} min-w-0 px-1.5 tabular-nums`}
                            />
                          </div>
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="whitespace-nowrap text-xs text-slate-600 dark:text-slate-400">Break</span>
                            <input
                              type="time"
                              aria-label={`${wh.dayLabel} lunch break start`}
                              disabled={!canEdit}
                              value={wh.lunchStart}
                              onChange={(e) =>
                                setHours((prev) =>
                                  prev.map((row, idx) =>
                                    idx === index ? { ...row, lunchStart: e.target.value } : row
                                  )
                                )
                              }
                              className={`${inputClassName} min-w-0 px-1.5 tabular-nums`}
                            />
                            <span aria-hidden="true" className="text-slate-400">–</span>
                            <input
                              type="time"
                              aria-label={`${wh.dayLabel} lunch break end`}
                              disabled={!canEdit}
                              value={wh.lunchEnd}
                              onChange={(e) =>
                                setHours((prev) =>
                                  prev.map((row, idx) =>
                                    idx === index ? { ...row, lunchEnd: e.target.value } : row
                                  )
                                )
                              }
                              className={`${inputClassName} min-w-0 px-1.5 tabular-nums`}
                            />
                          </div>
                        </>
                      ) : (
                        <span className="w-fit rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">Closed</span>
                      )}
                    </div>
                  ))}
                </div>

                {canEdit && (
                  <div className="pt-2">
                    <Button onClick={handleSaveHours}>Save Operating Hours</Button>
                  </div>
                )}
              </Card>

              <Card className="ui-accent-card min-w-0 p-4 sm:p-6 space-y-4 2xl:col-span-4">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    <CalendarDays aria-hidden="true" className="size-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Statutory Holidays</h2>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      Canadian public holidays and clinic closure dates.
                    </p>
                  </div>
                </div>

                {canEdit && (
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      aria-label="Select holiday date"
                      value={newHoliday}
                      onChange={(e) => setNewHoliday(e.target.value)}
                      className={`${inputClassName} min-w-0 tabular-nums`}
                    />
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (newHoliday && !holidays.includes(newHoliday)) {
                          setHolidays((prev) => [...prev, newHoliday].sort());
                          setNewHoliday('');
                        }
                      }}
                    >
                      Add
                    </Button>
                  </div>
                )}

                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {holidays.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500 text-center">No holidays configured.</p>
                  ) : (
                    holidays.map((h) => (
                      <div key={h} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                        <span className="tabular-nums text-slate-800 dark:text-slate-200">
                          {formatDateVN(h)}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setHolidays((prev) => prev.filter((item) => item !== h))}
                            aria-label={`Remove holiday ${formatDateVN(h)}`}
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </Card>
            </div>
          )}

          {tab === 'services' && (
            <Card className="ui-panel-enter overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-ink">
                    <Stethoscope aria-hidden="true" className="size-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold">Procedure Catalog</h2>
                    <p className="text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {filteredServices.length} of {data?.services.length ?? 0} procedures
                    </p>
                  </div>
                </div>
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <div className="relative w-full sm:w-64">
                    <Search aria-hidden="true" className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      ref={serviceSearchInput}
                      aria-label="Search procedures"
                      placeholder="Name, code, or category"
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                      className={`${inputClassName} pl-9`}
                    />
                  </div>
                  {canCreate && (
                    <Button onClick={() => openServiceModal()}>
                      <Plus className="w-4 h-4" />
                      Add Procedure
                    </Button>
                  )}
                </div>
              </div>

              {filteredServices.length === 0 ? (
                <EmptyState
                  icon={Stethoscope}
                  title={serviceSearch.trim() ? 'No matching procedures' : 'No procedures configured'}
                  description={serviceSearch.trim() ? 'Try a different name, code, or category.' : 'The clinic fee guide will appear here when procedures are added.'}
                  action={serviceSearch.trim() ? (
                    <Button variant="secondary" onClick={() => {
                      setServiceSearch('');
                      serviceSearchInput.current?.focus();
                    }}>
                      Clear Search
                    </Button>
                  ) : undefined}
                />
              ) : (
                <div role="region" aria-label="Procedure catalog" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                        <th className="py-3 px-4 whitespace-nowrap">Code</th>
                        <th className="py-3 px-4 whitespace-nowrap">Procedure Name</th>
                        <th className="py-3 px-4 whitespace-nowrap">Category</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Duration</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Fee (CAD)</th>
                        <th className="py-3 px-4 whitespace-nowrap">Status</th>
                        {canEdit && <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {filteredServices.map((srv) => (
                        <tr key={srv.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 tabular-nums text-xs text-slate-500 whitespace-nowrap">{srv.code}</td>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                            {srv.name}
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">{srv.category}</td>
                          <td className="py-3 px-4 text-right tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {srv.durationMinutes} min
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {formatVND(srv.price)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <StatusIndicator
                              colorClass={srv.isActive ? 'bg-green-600' : 'bg-slate-400'}
                              textClass={
                                srv.isActive
                                  ? 'text-green-700 dark:text-green-300'
                                  : 'text-slate-500 dark:text-slate-400'
                              }
                              label={srv.isActive ? 'Active' : 'Archived'}
                            />
                          </td>
                          {canEdit && (
                            <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                              <Button size="sm" variant="ghost" onClick={() => openServiceModal(srv)}>
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => toggleServiceActive(srv)}
                              >
                                {srv.isActive ? 'Disable' : 'Enable'}
                              </Button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'chairs' && (
            <div className="ui-panel-enter space-y-4">
              <div className="ui-detail-hero flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-brand-border bg-panel text-brand-ink">
                    <Armchair aria-hidden="true" className="size-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold">Operatory Availability</h2>
                    <p className="text-xs tabular-nums text-slate-600 dark:text-slate-300">{availableChairs} of {chairs.length} chairs available</p>
                  </div>
                </div>
                {canCreate && (
                  <Button onClick={() => openChairModal()}>
                    <Plus className="w-4 h-4" />
                    Add Operatory Chair
                  </Button>
                )}
              </div>

              {chairs.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={Building2}
                    title="No operatory chairs configured"
                    description="Add treatment rooms and chairs to track utilization and prevent double-booking."
                  />
                </Card>
              ) : (
                <div className="ui-stagger grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {chairs.map((chair) => {
                    const meta = chairStatusMeta[chair.status];
                    return (
                      <Card key={chair.id} className="ui-accent-card p-5 flex flex-col justify-between gap-4">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-tint px-2.5 py-1.5 tabular-nums text-xs font-semibold text-brand-ink">
                              <Armchair aria-hidden="true" className="size-4" />
                              {chair.code}
                            </span>
                            <StatusIndicator
                              colorClass={meta.dot}
                              textClass={meta.text}
                              label={meta.label}
                            />
                          </div>
                          <h3 className="mt-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                            {chair.roomName}
                          </h3>
                          {chair.notes && (
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                              {chair.notes}
                            </p>
                          )}
                        </div>
                        {canEdit && (
                          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                            <Button size="sm" variant="secondary" onClick={() => openChairModal(chair)}>
                              Update Status
                            </Button>
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Service Modal */}
      <Modal
        open={serviceModalOpen}
        onClose={() => setServiceModalOpen(false)}
        title={editingService ? 'Edit Dental Procedure' : 'Add Dental Procedure'}
      >
        <form onSubmit={handleSaveService} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Procedure Code" htmlFor="srv-code">
              <input
                id="srv-code"
                type="text"
                placeholder="e.g., SRV-10"
                value={srvCode}
                onChange={(e) => setSrvCode(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Category" htmlFor="srv-cat" required>
              <input
                id="srv-cat"
                type="text"
                value={srvCategory}
                onChange={(e) => setSrvCategory(e.target.value)}
                className={inputClassName}
              />
            </Field>
          </div>
          <Field label="Procedure Name" htmlFor="srv-name" required>
            <input
              id="srv-name"
              type="text"
              placeholder="e.g., Ceramic Veneer (Per Tooth)"
              value={srvName}
              onChange={(e) => setSrvName(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Duration (minutes)" htmlFor="srv-dur" required>
              <input
                id="srv-dur"
                type="number"
                min={10}
                value={srvDuration}
                onChange={(e) => setSrvDuration(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Standard Fee (CAD)" htmlFor="srv-price" required>
              <input
                id="srv-price"
                type="number"
                min={0}
                step={25}
                value={srvPrice}
                onChange={(e) => setSrvPrice(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setServiceModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Procedure</Button>
          </div>
        </form>
      </Modal>

      {/* Chair Modal */}
      <Modal
        open={chairModalOpen}
        onClose={() => setChairModalOpen(false)}
        title={editingChair ? 'Update Operatory Chair' : 'Add Operatory Chair'}
      >
        <form onSubmit={handleSaveChair} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Chair Code" htmlFor="ch-code" required>
              <input
                id="ch-code"
                type="text"
                placeholder="e.g., CH-05"
                value={chairCode}
                onChange={(e) => setChairCode(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Status" htmlFor="ch-status">
              <select
                id="ch-status"
                value={chairStatus}
                onChange={(e) => setChairStatus(e.target.value as DentalChair['status'])}
                className={inputClassName}
              >
                <option value="available">Available</option>
                <option value="in_use">In Use</option>
                <option value="maintenance">Maintenance</option>
                <option value="archived">Retired</option>
              </select>
            </Field>
          </div>
          <Field label="Operatory Room Name" htmlFor="ch-room" required>
            <input
              id="ch-room"
              type="text"
              placeholder="e.g., Operatory 05 — Hygiene Suite"
              value={chairRoom}
              onChange={(e) => setChairRoom(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <Field label="Equipment Notes" htmlFor="ch-notes">
            <textarea
              id="ch-notes"
              rows={2}
              value={chairNotes}
              onChange={(e) => setChairNotes(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setChairModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Chair</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
