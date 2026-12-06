import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  ClipboardList,
  Image as ImageIcon,
  Phone,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError, fetchProtectedBlobUrl } from '../lib/api';
import {
  APPOINTMENT_STATUS_META,
  calculateAge,
  formatDateTimeVN,
  formatDateVN,
} from '../shared/scheduling';
import { formatVND, INVOICE_STATUS_LABELS, PAYMENT_METHOD_LABELS } from '../shared/finance';
import type {
  AppointmentStatus,
  MedicalHistory,
  Patient,
  PatientAttachment,
  Payment,
} from '../shared/types';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PermissionDenied,
  StatusIndicator,
  TableSkeleton,
  inputClassName,
} from '../components/ui/Primitives';

interface PatientDetailResponse {
  patient: Patient;
  medicalHistory: MedicalHistory;
  appointments: Array<{
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    serviceName: string;
    dentistName: string;
    status: AppointmentStatus;
    notes?: string;
  }>;
  treatments: Array<{
    id: string;
    code: string;
    title: string;
    status: string;
    dentistName: string;
    estimatedCost: number;
    followUpDate?: string;
  }>;
  attachments: PatientAttachment[];
  invoices: Array<{
    id: string;
    code: string;
    issueDate: string;
    finalAmount: number;
    paidAmount: number;
    balanceAmount: number;
    status: keyof typeof INVOICE_STATUS_LABELS;
  }>;
  payments: Payment[];
  canViewFinance: boolean;
  dentists: Array<{ id: string; fullName: string }>;
}

type TabKey =
  | 'info'
  | 'history'
  | 'allergies'
  | 'visits'
  | 'treatments'
  | 'images'
  | 'finance'
  | 'notes';

export default function PatientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can, member, pushToast } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState<PatientDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<TabKey>('info');

  // Personal info form
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | 'other'>('female');
  const [address, setAddress] = useState('');
  const [assignedDentistId, setAssignedDentistId] = useState('');
  const [notes, setNotes] = useState('');

  // Medical history form
  const [systemicText, setSystemicText] = useState('');
  const [allergiesText, setAllergiesText] = useState('');
  const [medsText, setMedsText] = useState('');
  const [bpNote, setBpNote] = useState('');
  const [bleedingNote, setBleedingNote] = useState('');
  const [clinicalWarning, setClinicalWarning] = useState('');

  // Attachments upload + preview
  const [uploadOpen, setUploadOpen] = useState(false);
  const [attTitle, setAttTitle] = useState('');
  const [attCategory, setAttCategory] = useState<'xray' | 'intraoral' | 'document'>('xray');
  const [attFile, setAttFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState('');

  const loadDetail = async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<PatientDetailResponse>(`/api/patients/${id}`);
      setData(res);
      setFullName(res.patient.fullName);
      setPhone(res.patient.phone);
      setEmail(res.patient.email || '');
      setDob(res.patient.dateOfBirth);
      setGender(res.patient.gender);
      setAddress(res.patient.address || '');
      setAssignedDentistId(res.patient.assignedDentistId || '');
      setNotes(res.patient.notes || '');

      setSystemicText(res.medicalHistory.systemicConditions.join(', '));
      setAllergiesText(res.medicalHistory.allergies.join(', '));
      setMedsText(res.medicalHistory.currentMedications.join(', '));
      setBpNote(res.medicalHistory.bloodPressureNote || '');
      setBleedingNote(res.medicalHistory.bleedingRiskNote || '');
      setClinicalWarning(res.medicalHistory.clinicalWarning || '');
    } catch (err: any) {
      setError(err?.message || 'Unable to load patient chart.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (can('patients', 'view')) loadDetail();
    else setLoading(false);
  }, [id]);

  if (!can('patients', 'view')) {
    return <PermissionDenied moduleName="Patient Chart" />;
  }
  if (loading) {
    return (
      <Card>
        <TableSkeleton rows={6} />
      </Card>
    );
  }
  if (error || !data) {
    return <ErrorState message={error || 'Patient not found.'} onRetry={loadDetail} />;
  }

  const canEdit = can('patients', 'edit');
  const mh = data.medicalHistory;
  const hasClinicalAlert =
    mh.allergies.length > 0 || mh.systemicConditions.length > 0 || Boolean(mh.clinicalWarning);

  const savePatientInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/patients/${data.patient.id}`, {
        method: 'PUT',
        body: { fullName, phone, email, dateOfBirth: dob, gender, address, assignedDentistId, notes },
      });
      pushToast('success', 'Patient demographics saved');
      loadDetail();
    } catch (err) {
      pushToast('error', 'Save failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  const saveMedicalHistory = async (e: React.FormEvent) => {
    e.preventDefault();
    const splitList = (raw: string) =>
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    try {
      await apiRequest(`/api/patients/${data.patient.id}/medical-history`, {
        method: 'PUT',
        body: {
          systemicConditions: splitList(systemicText),
          allergies: splitList(allergiesText),
          currentMedications: splitList(medsText),
          bloodPressureNote: bpNote,
          bleedingRiskNote: bleedingNote,
          clinicalWarning,
        },
      });
      pushToast('success', 'Medical history and allergies updated');
      loadDetail();
    } catch (err) {
      pushToast('error', 'Save failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  const handleUploadAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attTitle.trim() || !attFile) {
      pushToast('error', 'Please enter a title and select an image or PDF file');
      return;
    }
    setUploading(true);
    try {
      const reader = new FileReader();
      const base64Data = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Unable to read file'));
        reader.readAsDataURL(attFile);
      });
      await apiRequest(`/api/patients/${data.patient.id}/attachments`, {
        method: 'POST',
        body: {
          title: attTitle.trim(),
          category: attCategory,
          fileName: attFile.name,
          mimeType: attFile.type,
          base64Data,
        },
      });
      pushToast('success', 'Radiograph / attachment uploaded');
      setUploadOpen(false);
      setAttTitle('');
      setAttFile(null);
      loadDetail();
    } catch (err) {
      pushToast('error', 'Upload failed', err instanceof ApiError ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const openAttachmentPreview = async (att: PatientAttachment) => {
    try {
      const url = await fetchProtectedBlobUrl(att.fileUrl);
      setPreviewTitle(att.title);
      setPreviewUrl(url);
    } catch {
      pushToast('error', 'Unable to open protected file');
    }
  };

  const tabs: Array<{ id: TabKey; label: string }> = [
    { id: 'info', label: 'Demographics' },
    { id: 'history', label: 'Medical History' },
    { id: 'allergies', label: 'Allergies & Meds' },
    { id: 'visits', label: `Visit History (${data.appointments.length})` },
    { id: 'treatments', label: `Treatment Plans (${data.treatments.length})` },
    { id: 'images', label: `Radiographs & Photos (${data.attachments.length})` },
    ...(data.canViewFinance ? [{ id: 'finance' as TabKey, label: 'Billing' }] : []),
    { id: 'notes', label: 'Notes' },
  ];

  return (
    <div className="space-y-6">
      <Link
        to="/patients"
        className="inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-brand-ink transition-colors hover:text-brand-ink-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Patients
      </Link>

      {/* Profile Header */}
      <Card className="ui-detail-hero p-4 sm:p-6 lg:p-7">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className="grid size-14 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-brand to-brand-hover font-heading text-lg font-bold text-white shadow-md shadow-brand/20 sm:size-[4.5rem] sm:text-2xl"
              aria-hidden="true"
            >
              {data.patient.fullName
                .split(' ')
                .slice(-2)
                .map((w) => w[0])
                .join('')
                .toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="mb-1 inline-flex rounded-md border border-brand-border bg-panel/65 px-2 py-1 text-xs font-semibold tabular-nums text-brand-ink">
                {data.patient.code}
              </p>
              <h1 className="display-title text-2xl text-slate-900 dark:text-slate-50 sm:text-3xl">
                {data.patient.fullName}
              </h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                <span>{calculateAge(data.patient.dateOfBirth)} yrs</span>
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="size-3.5 text-brand-ink" aria-hidden="true" />
                  {data.patient.phone}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {can('appointments', 'create') && (
              <Button
                variant="secondary"
                onClick={() => navigate(`/appointments?action=create&patientId=${data.patient.id}`)}
              >
                <Calendar className="w-4 h-4" />
                Book Appointment
              </Button>
            )}
            {can('treatments', 'create') && (
              <Button
                onClick={() => navigate(`/treatments?action=create&patientId=${data.patient.id}`)}
              >
                <ClipboardList className="w-4 h-4" />
                New Treatment Plan
              </Button>
            )}
          </div>
        </div>

        {/* Clinical Allergy / Systemic Alert Banner */}
        {hasClinicalAlert && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-3 rounded-xl border border-l-4 border-red-200 border-l-red-500 bg-red-50/90 px-4 py-3.5 dark:border-red-900 dark:border-l-red-500 dark:bg-red-950/35"
          >
            <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
            <div className="text-xs space-y-1 text-red-900 dark:text-red-200">
              <p className="font-semibold text-sm">
                Medical Alert — Review Before Clinical Treatment
              </p>
              {mh.allergies.length > 0 && (
                <p>
                  <strong>Allergies:</strong> {mh.allergies.join(', ')}
                </p>
              )}
              {mh.systemicConditions.length > 0 && (
                <p>
                  <strong>Medical Conditions:</strong> {mh.systemicConditions.join(', ')}
                </p>
              )}
              {mh.clinicalWarning && <p>{mh.clinicalWarning}</p>}
            </div>
          </div>
        )}
      </Card>

      {/* Tabs */}
      <div className="ui-segmented max-w-full overflow-x-auto lg:flex-wrap" role="group" aria-label="Patient chart sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={activeTab === t.id}
            onClick={() => setActiveTab(t.id)}
            className="ui-tab shrink-0"
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'info' && (
        <Card className="ui-panel-enter ui-accent-card max-w-4xl p-4 sm:p-6">
          <form onSubmit={savePatientInfo} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Full Name" htmlFor="pd-name" required>
                <input
                  id="pd-name"
                  disabled={!canEdit}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputClassName}
                />
              </Field>
              <Field label="Phone Number" htmlFor="pd-phone" required>
                <input
                  id="pd-phone"
                  disabled={!canEdit}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`${inputClassName} tabular-nums`}
                />
              </Field>
              <Field label="Date of Birth" htmlFor="pd-dob" required>
                <input
                  id="pd-dob"
                  type="date"
                  disabled={!canEdit}
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className={`${inputClassName} tabular-nums`}
                />
              </Field>
              <Field label="Gender" htmlFor="pd-gender">
                <select
                  id="pd-gender"
                  disabled={!canEdit}
                  value={gender}
                  onChange={(e) => setGender(e.target.value as any)}
                  className={inputClassName}
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
              </Field>
              <Field label="Email" htmlFor="pd-email">
                <input
                  id="pd-email"
                  type="email"
                  disabled={!canEdit}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClassName}
                />
              </Field>
              <Field label="Assigned Dentist" htmlFor="pd-doc">
                <select
                  id="pd-doc"
                  disabled={!canEdit}
                  value={assignedDentistId}
                  onChange={(e) => setAssignedDentistId(e.target.value)}
                  className={inputClassName}
                >
                  <option value="">Unassigned</option>
                  {data.dentists.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Address" htmlFor="pd-addr">
              <input
                id="pd-addr"
                disabled={!canEdit}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className={inputClassName}
              />
            </Field>
            {canEdit && (
              <div className="pt-2">
                <Button type="submit">Save Demographics</Button>
              </div>
            )}
          </form>
        </Card>
      )}

      {(activeTab === 'history' || activeTab === 'allergies') && (
        <Card key={activeTab} className="ui-panel-enter ui-accent-card max-w-4xl p-4 sm:p-6">
          <form onSubmit={saveMedicalHistory} className="space-y-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Medical history is stored verbatim as recorded by your clinical team without automated
              diagnostic inference.
            </p>
            <Field
              label="Systemic Medical Conditions"
              htmlFor="mh-sys"
              hint="Comma-separated (e.g., Hypertension, Type 2 Diabetes)"
            >
              <input
                id="mh-sys"
                disabled={!canEdit}
                value={systemicText}
                onChange={(e) => setSystemicText(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field
              label="Drug & Dental Material Allergies"
              htmlFor="mh-all"
              hint="Comma-separated (e.g., Penicillin, Lidocaine, Latex)"
            >
              <input
                id="mh-all"
                disabled={!canEdit}
                value={allergiesText}
                onChange={(e) => setAllergiesText(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="Current Medications" htmlFor="mh-meds">
              <input
                id="mh-meds"
                disabled={!canEdit}
                value={medsText}
                onChange={(e) => setMedsText(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Blood Pressure Notes" htmlFor="mh-bp">
                <input
                  id="mh-bp"
                  disabled={!canEdit}
                  value={bpNote}
                  onChange={(e) => setBpNote(e.target.value)}
                  className={inputClassName}
                />
              </Field>
              <Field label="Bleeding / Coagulation Notes" htmlFor="mh-bleed">
                <input
                  id="mh-bleed"
                  disabled={!canEdit}
                  value={bleedingNote}
                  onChange={(e) => setBleedingNote(e.target.value)}
                  className={inputClassName}
                />
              </Field>
            </div>
            <Field label="Highlighted Clinical Warning" htmlFor="mh-warn">
              <textarea
                id="mh-warn"
                rows={2}
                disabled={!canEdit}
                value={clinicalWarning}
                onChange={(e) => setClinicalWarning(e.target.value)}
                className={inputClassName}
              />
            </Field>
            {canEdit && (
              <div className="pt-2">
                <Button type="submit">Save Medical History</Button>
              </div>
            )}
          </form>
        </Card>
      )}

      {activeTab === 'visits' && (
        <Card className="ui-panel-enter overflow-hidden">
          {data.appointments.length === 0 ? (
            <EmptyState
              icon={Calendar}
              title="No visit history yet"
              description="No appointments have been recorded for this patient."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 bg-slate-50/70 dark:bg-slate-800/40">
                    <th className="py-3 px-4 whitespace-nowrap">Date &amp; Time</th>
                    <th className="py-3 px-4 whitespace-nowrap">Procedure</th>
                    <th className="py-3 px-4 whitespace-nowrap">Dentist</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 whitespace-nowrap">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {data.appointments.map((a) => {
                    const meta = APPOINTMENT_STATUS_META[a.status];
                    return (
                      <tr key={a.id}>
                        <td className="py-3 px-4 tabular-nums text-xs whitespace-nowrap">
                          {formatDateVN(a.date)} · {a.startTime}–{a.endTime}
                        </td>
                        <td className="py-3 px-4 font-medium">{a.serviceName}</td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {a.dentistName}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusIndicator
                            colorClass={meta.dotClass}
                            textClass={meta.textClass}
                            label={meta.label}
                          />
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">
                          <p>{a.notes || '—'}</p>
                          {member?.roleKey !== 'dental_assistant' && <Link to={`/visits/${a.id}`} className="mt-1 inline-block font-semibold text-brand-ink">Open visit</Link>}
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

      {activeTab === 'treatments' && (
        <div className="ui-panel-enter ui-stagger space-y-3">
          {data.treatments.length === 0 ? (
            <Card>
              <EmptyState
                icon={ClipboardList}
                title="No treatment plans yet"
                description="Create a treatment plan and update the FDI dental chart for this patient."
              />
            </Card>
          ) : (
            data.treatments.map((tp) => (
              <Card key={tp.id} className="ui-accent-card flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
                <div>
                  <p className="text-xs tabular-nums text-brand-ink font-semibold">{tp.code}</p>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {tp.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Dentist: {tp.dentistName} · Estimated Fee:{' '}
                    <span className="tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {formatVND(tp.estimatedCost)}
                    </span>
                  </p>
                </div>
                <Link to={`/treatments/${tp.id}`}>
                  <Button variant="secondary">Open Plan &amp; Dental Chart</Button>
                </Link>
              </Card>
            ))
          )}
        </div>
      )}

      {activeTab === 'images' && (
        <div className="ui-panel-enter space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs text-slate-500">
              Radiographs and intraoral photos are protected by clinic-scoped access controls.
            </p>
            {canEdit && (
              <Button onClick={() => setUploadOpen(true)}>
                <Upload className="w-4 h-4" />
                Upload Radiograph / Photo
              </Button>
            )}
          </div>

          {data.attachments.length === 0 ? (
            <Card>
              <EmptyState
                icon={ImageIcon}
                title="No radiographs or photos uploaded"
                description="Upload panoramic X-rays, periapicals, or intraoral photos to keep imaging centralized."
              />
            </Card>
          ) : (
            <div className="ui-stagger grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {data.attachments.map((att) => (
                <Card key={att.id} className="overflow-hidden flex flex-col">
                  <div className="flex h-44 items-center justify-center overflow-hidden bg-linear-to-br from-slate-800 to-slate-950">
                    {att.fileUrl.startsWith('/src/assets/') ? (
                      <img
                        src={att.fileUrl}
                        alt={att.title}
                        referrerPolicy="no-referrer"
                        className="size-full object-contain"
                      />
                    ) : (
                      <div className="text-center text-slate-400 p-4">
                        <ImageIcon className="w-8 h-8 mx-auto mb-2" />
                        <p className="text-xs">{att.fileName}</p>
                      </div>
                    )}
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {att.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {att.uploadedByName} · {formatDateTimeVN(att.uploadedAt)}
                      </p>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => openAttachmentPreview(att)}>
                      View File
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'finance' && data.canViewFinance && (
        <div className="ui-panel-enter space-y-4">
          <Card className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Patient Invoices &amp; Balances</h2>
              <Link to="/finance" className="text-xs font-medium text-brand-ink">
                Open Finance
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 bg-slate-50/70 dark:bg-slate-800/40">
                    <th className="py-3 px-4 whitespace-nowrap">Invoice #</th>
                    <th className="py-3 px-4 whitespace-nowrap">Issue Date</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Total (CAD)</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Paid</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Balance</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3 px-4 tabular-nums text-xs font-semibold whitespace-nowrap">{inv.code}</td>
                      <td className="py-3 px-4 tabular-nums text-xs whitespace-nowrap">{formatDateVN(inv.issueDate)}</td>
                      <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">{formatVND(inv.finalAmount)}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-green-700 dark:text-green-400 whitespace-nowrap">
                        {formatVND(inv.paidAmount)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                        {formatVND(inv.balanceAmount)}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">{INVOICE_STATUS_LABELS[inv.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {data.payments.length > 0 && (
            <Card className="p-5 space-y-2">
              <h3 className="text-sm font-semibold">Payment History</h3>
              {data.payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between text-xs py-2 border-b last:border-b-0 border-slate-100 dark:border-slate-800">
                  <div>
                    <span className="tabular-nums font-semibold">{p.code}</span> ·{' '}
                    {PAYMENT_METHOD_LABELS[p.method]} · {formatDateTimeVN(p.paidAt)}
                  </div>
                  <span className="tabular-nums font-semibold">{formatVND(p.amount)}</span>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}

      {activeTab === 'notes' && (
        <Card className="ui-panel-enter ui-accent-card max-w-4xl p-4 sm:p-6">
          <form onSubmit={savePatientInfo} className="space-y-4">
            <Field label="Patient Follow-Up Notes" htmlFor="pd-notes">
              <textarea
                id="pd-notes"
                rows={5}
                disabled={!canEdit}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={inputClassName}
              />
            </Field>
            {canEdit && <Button type="submit">Save Notes</Button>}
          </form>
        </Card>
      )}

      {/* Upload Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Upload Radiograph or Clinical Photo"
        description="Supports JPG, PNG, WEBP, or PDF files (up to 8 MB)."
      >
        <form onSubmit={handleUploadAttachment} className="space-y-4">
          <Field label="Document Title" htmlFor="att-title" required>
            <input
              id="att-title"
              type="text"
              placeholder="e.g., Periapical X-Ray — Tooth #46"
              value={attTitle}
              onChange={(e) => setAttTitle(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <Field label="Category" htmlFor="att-cat">
            <select
              id="att-cat"
              value={attCategory}
              onChange={(e) => setAttCategory(e.target.value as any)}
              className={inputClassName}
            >
              <option value="xray">Radiograph (X-Ray)</option>
              <option value="intraoral">Intraoral Photo</option>
              <option value="document">Consent / Clinical Document</option>
            </select>
          </Field>
          <Field label="Select File" htmlFor="att-file" required>
            <input
              id="att-file"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => setAttFile(e.target.files?.[0] || null)}
              className={inputClassName}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={uploading}>
              {uploading ? 'Uploading...' : 'Save Secure File'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Preview Lightbox Modal */}
      <Modal
        open={Boolean(previewUrl)}
        onClose={() => setPreviewUrl(null)}
        title={previewTitle}
        maxWidth="max-w-3xl"
      >
        {previewUrl && (
          <div className="bg-slate-950 rounded-lg overflow-hidden flex items-center justify-center min-h-[320px]">
            <img
              src={previewUrl}
              alt={previewTitle}
              referrerPolicy="no-referrer"
              className="max-h-[65vh] object-contain"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
