import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, Download, Plus, Search, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import { buildCSV } from '../shared/finance';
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
  UserAvatar,
  inputClassName,
} from '../components/ui/Primitives';

interface PatientRow {
  id: string;
  code: string;
  fullName: string;
  phone: string;
  email?: string;
  dateOfBirth: string;
  gender: 'male' | 'female' | 'other';
  assignedDentistId?: string;
  assignedDentistName: string;
  lastVisitDate: string | null;
  nextAppointmentDate: string | null;
  status: 'active' | 'inactive' | 'archived';
  hasAllergyAlert: boolean;
}

interface PatientsResponse {
  patients: PatientRow[];
  dentists: Array<{ id: string; fullName: string }>;
}

const PAGE_SIZE = 8;

export default function PatientsPage() {
  const { can, pushToast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [data, setData] = useState<PatientsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [dentistFilter, setDentistFilter] = useState('all');
  const [sortField, setSortField] = useState<'code' | 'fullName' | 'nextAppointmentDate'>('code');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('1994-01-01');
  const [gender, setGender] = useState<'male' | 'female' | 'other'>('female');
  const [address, setAddress] = useState('');
  const [assignedDentistId, setAssignedDentistId] = useState('');
  const [allergiesText, setAllergiesText] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadPatients = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<PatientsResponse>('/api/patients');
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load patient directory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (can('patients', 'view')) loadPatients();
    else setLoading(false);
  }, []);

  useEffect(() => {
    if (searchParams.get('action') === 'create' && can('patients', 'create')) {
      setCreateOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams]);

  const filtered = useMemo(() => {
    const list = data?.patients || [];
    const query = search.trim().toLowerCase();
    const phoneQuery = /^[+\d\s().-]+$/.test(query) ? query.replace(/[^\d]/g, '') : '';
    return list
      .filter((p) => {
        if (dentistFilter !== 'all' && p.assignedDentistId !== dentistFilter) return false;
        if (!query) return true;
        return (
          p.fullName.toLowerCase().includes(query) ||
          p.code.toLowerCase().includes(query) ||
          (phoneQuery.length > 0 && p.phone.replace(/[^\d]/g, '').includes(phoneQuery))
        );
      })
      .sort((a, b) => {
        if (sortField === 'fullName') return a.fullName.localeCompare(b.fullName, 'en-CA');
        if (sortField === 'nextAppointmentDate') {
          return (a.nextAppointmentDate || '9999').localeCompare(b.nextAppointmentDate || '9999');
        }
        return a.code.localeCompare(b.code);
      });
  }, [data, dentistFilter, search, sortField]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pagedRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim() || !dob) {
      pushToast('error', 'Please enter full name, phone number, and date of birth');
      return;
    }
    setSaving(true);
    try {
      const allergies = allergiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiRequest('/api/patients', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          dateOfBirth: dob,
          gender,
          address: address.trim() || undefined,
          assignedDentistId: assignedDentistId || undefined,
          notes: notes.trim() || undefined,
          allergies,
        },
      });
      pushToast('success', 'New patient record created');
      setCreateOpen(false);
      setFullName('');
      setPhone('');
      setEmail('');
      setAddress('');
      setAllergiesText('');
      setNotes('');
      loadPatients();
    } catch (err) {
      pushToast('error', 'Unable to add patient', err instanceof ApiError ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleExportCSV = () => {
    const csv = buildCSV(
      ['Chart ID', 'Full Name', 'Phone', 'Date of Birth', 'Assigned Dentist', 'Last Visit', 'Next Appointment'],
      filtered.map((p) => [
        p.code,
        p.fullName,
        p.phone,
        formatDateVN(p.dateOfBirth),
        p.assignedDentistName,
        formatDateVN(p.lastVisitDate),
        formatDateVN(p.nextAppointmentDate),
      ])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dental-os-patients.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'Patient list exported to CSV');
  };

  if (!can('patients', 'view')) {
    return <PermissionDenied moduleName="Patients" />;
  }
  if (error) return <ErrorState message={error} onRetry={loadPatients} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Patients"
        description="Manage patient charts, medical alerts, visit history, and active treatment plans."
        actions={
          <>
            {can('patients', 'export') && (
              <Button variant="secondary" onClick={handleExportCSV}>
                <Download className="w-4 h-4" />
                Export CSV
              </Button>
            )}
            {can('patients', 'create') && (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="w-4 h-4" />
                Add Patient
              </Button>
            )}
          </>
        }
      />

      <Card className="ui-accent-card overflow-hidden">
        {/* Filters */}
        <div className="grid grid-cols-1 gap-3 border-b border-brand-border/65 bg-brand-tint/40 p-4 sm:grid-cols-2 xl:grid-cols-[1.5fr_1fr_1fr]">
          <div className="relative sm:col-span-2 xl:col-span-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-brand-ink/75" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search patients by name, chart ID, or phone"
              placeholder="Search by name, chart ID, or phone..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className={`${inputClassName} pl-9`}
            />
          </div>
          <select
            aria-label="Filter by assigned dentist"
            value={dentistFilter}
            onChange={(e) => {
              setDentistFilter(e.target.value);
              setPage(1);
            }}
            className={inputClassName}
          >
            <option value="all">All Assigned Dentists</option>
            {(data?.dentists || []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort patients"
            value={sortField}
            onChange={(e) => {
              setSortField(e.target.value as typeof sortField);
              setPage(1);
            }}
            className={inputClassName}
          >
            <option value="code">Sort by Chart ID</option>
            <option value="fullName">Sort by Name (A–Z)</option>
            <option value="nextAppointmentDate">Sort by Next Appointment</option>
          </select>
        </div>

        {loading ? (
          <TableSkeleton rows={6} />
        ) : pagedRows.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No matching patients"
            description="Try a different search filter or create a new patient chart."
          />
        ) : (
          <>
            <div className="ui-panel-enter overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/55 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
                    <th className="py-3 px-4 whitespace-nowrap">Patient</th>
                    <th className="py-3 px-4 whitespace-nowrap">Chart ID</th>
                    <th className="py-3 px-4 whitespace-nowrap">Phone</th>
                    <th className="py-3 px-4 whitespace-nowrap">Date of Birth</th>
                    <th className="py-3 px-4 whitespace-nowrap">Last Visit</th>
                    <th className="py-3 px-4 whitespace-nowrap">Dentist</th>
                    <th className="py-3 px-4 whitespace-nowrap">Next Visit</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {pagedRows.map((p) => (
                    <tr key={p.id} className="transition-colors hover:bg-brand-tint/30 focus-within:bg-brand-tint/30">
                      <td className="min-w-48 px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <UserAvatar name={p.fullName} size="sm" />
                          <div className="flex min-w-0 flex-col items-start gap-0.5">
                            <Link
                              to={`/patients/${p.id}`}
                              className="font-semibold text-slate-900 transition-colors hover:text-brand-ink dark:text-slate-100 dark:hover:text-brand-ink"
                            >
                              {p.fullName}
                            </Link>
                            {p.hasAllergyAlert && (
                              <span
                                title="Medical allergy or systemic condition alert"
                                className="inline-flex items-center gap-1 rounded-full bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700 whitespace-nowrap dark:bg-red-950/45 dark:text-red-300"
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>Medical Alert</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="rounded-md bg-brand-tint/60 px-2 py-1 text-xs font-medium tabular-nums text-brand-ink">
                          {p.code}
                        </span>
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {p.phone}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateVN(p.dateOfBirth)}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateVN(p.lastVisitDate)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {p.assignedDentistName}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs text-brand-ink font-medium whitespace-nowrap">
                        {formatDateVN(p.nextAppointmentDate)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusIndicator
                          colorClass={p.status === 'active' ? 'bg-green-600' : 'bg-slate-400'}
                          textClass={
                            p.status === 'active'
                              ? 'text-green-700 dark:text-green-300'
                              : 'text-slate-500'
                          }
                          label={p.status === 'active' ? 'Active' : 'Inactive'}
                        />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <Link
                          to={`/patients/${p.id}`}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-brand-ink transition-colors hover:bg-brand-tint focus-visible:outline-2 focus-visible:outline-brand"
                        >
                          Open Chart
                          <ArrowUpRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/45 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/25 dark:text-slate-400">
              <span>
                Showing {pagedRows.length} of {filtered.length} patients
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span className="tabular-nums">
                  {page} / {totalPages}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Create Patient Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Register New Patient"
        description="Patient demographics and initial medical allergy flags."
      >
        <form onSubmit={handleCreatePatient} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Full Name" htmlFor="pt-name" required>
              <input
                id="pt-name"
                type="text"
                placeholder="e.g., Claire Tremblay"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="Phone Number" htmlFor="pt-phone" required>
              <input
                id="pt-phone"
                type="tel"
                placeholder="(416) 555-0192"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputClassName}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Date of Birth" htmlFor="pt-dob" required>
              <input
                id="pt-dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Gender" htmlFor="pt-gender">
              <select
                id="pt-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as any)}
                className={inputClassName}
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Assigned Dentist" htmlFor="pt-doc">
              <select
                id="pt-doc"
                value={assignedDentistId}
                onChange={(e) => setAssignedDentistId(e.target.value)}
                className={inputClassName}
              >
                <option value="">Unassigned</option>
                {(data?.dentists || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Email" htmlFor="pt-email">
              <input
                id="pt-email"
                type="email"
                placeholder="patient@example.ca"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="Known Allergies (if any)" htmlFor="pt-allergy" hint="Comma-separated">
              <input
                id="pt-allergy"
                type="text"
                placeholder="e.g., Penicillin, Latex"
                value={allergiesText}
                onChange={(e) => setAllergiesText(e.target.value)}
                className={inputClassName}
              />
            </Field>
          </div>
          <Field label="Address" htmlFor="pt-addr">
            <input
              id="pt-addr"
              type="text"
              placeholder="Street address, City, Province, Postal Code"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <Field label="Administrative Notes" htmlFor="pt-notes">
            <textarea
              id="pt-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Create Patient Chart'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
