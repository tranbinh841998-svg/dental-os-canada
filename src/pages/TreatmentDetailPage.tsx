import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, Circle, ClipboardList, ListChecks, Plus, Stethoscope } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import { formatVND } from '../shared/finance';
import { formatDateVN } from '../shared/scheduling';
import type {
  DentalRecord,
  DentalService,
  MedicalHistory,
  Patient,
  ToothCondition,
  TreatmentItem,
  TreatmentPlan,
  TreatmentStatus,
} from '../shared/types';
import { TREATMENT_STATUS_META } from './TreatmentsPage';
import DentalChart from '../components/dental/DentalChart';
import {
  Button,
  Card,
  ErrorState,
  Field,
  Modal,
  PermissionDenied,
  StatusIndicator,
  TableSkeleton,
  inputClassName,
} from '../components/ui/Primitives';

interface TreatmentDetailResponse {
  treatment: TreatmentPlan & { dentistName: string };
  patient: Patient | null;
  medicalHistory: MedicalHistory | null;
  items: Array<TreatmentItem & { performedByName: string }>;
  dentalRecords: DentalRecord[];
  services: DentalService[];
  staff: Array<{ id: string; fullName: string; roleKey: string }>;
}

export default function TreatmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can, pushToast } = useAuth();

  const [data, setData] = useState<TreatmentDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Editable clinical fields
  const [status, setStatus] = useState<TreatmentStatus>('planned');
  const [examFindings, setExamFindings] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [planSummary, setPlanSummary] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('0');
  const [followUpDate, setFollowUpDate] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [savingClinical, setSavingClinical] = useState(false);

  // Add step modal
  const [stepModalOpen, setStepModalOpen] = useState(false);
  const [stepTitle, setStepTitle] = useState('');
  const [stepTooth, setStepTooth] = useState('');
  const [stepDate, setStepDate] = useState('');
  const [stepPerformer, setStepPerformer] = useState('');
  const [stepCost, setStepCost] = useState('280');

  const loadDetail = async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<TreatmentDetailResponse>(`/api/treatments/${id}`);
      setData(res);
      setStatus(res.treatment.status);
      setExamFindings(res.treatment.examFindings);
      setDiagnosis(res.treatment.diagnosis);
      setPlanSummary(res.treatment.planSummary);
      setEstimatedCost(String(res.treatment.estimatedCost));
      setFollowUpDate(res.treatment.followUpDate || '');
      setClinicalNotes(res.treatment.clinicalNotes || '');
    } catch (err: any) {
      setError(err?.message || 'Unable to load treatment details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (can('treatments', 'view')) loadDetail();
    else setLoading(false);
  }, [id]);

  if (!can('treatments', 'view')) {
    return <PermissionDenied moduleName="Treatment Details" />;
  }
  if (loading) {
    return (
      <Card>
        <TableSkeleton rows={6} />
      </Card>
    );
  }
  if (error || !data) {
    return <ErrorState message={error || 'Treatment plan not found.'} onRetry={loadDetail} />;
  }

  const canEdit = can('treatments', 'edit');
  const completedCount = data.items.filter((i) => i.status === 'completed').length;
  const progress = data.items.length > 0 ? Math.round((completedCount / data.items.length) * 100) : 0;
  const statusMeta = TREATMENT_STATUS_META[data.treatment.status];

  const handleSaveClinical = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingClinical(true);
    try {
      await apiRequest(`/api/treatments/${data.treatment.id}`, {
        method: 'PUT',
        body: {
          status,
          examFindings,
          diagnosis,
          planSummary,
          estimatedCost: Number(estimatedCost) || 0,
          followUpDate: followUpDate || undefined,
          clinicalNotes,
        },
      });
      pushToast('success', 'Clinical record saved');
      loadDetail();
    } catch (err) {
      pushToast('error', 'Save failed', err instanceof ApiError ? err.message : undefined);
    } finally {
      setSavingClinical(false);
    }
  };

  const handleSaveTooth = async (payload: {
    dentition: 'permanent' | 'primary';
    toothNumber: string;
    condition: ToothCondition;
    serviceId?: string;
    notes?: string;
  }) => {
    if (!data.patient) return;
    try {
      await apiRequest(`/api/patients/${data.patient.id}/dental-records`, {
        method: 'PUT',
        body: { ...payload, treatmentPlanId: data.treatment.id },
      });
      pushToast('success', `Saved FDI chart entry for Tooth #${payload.toothNumber}`);
      loadDetail();
    } catch (err) {
      pushToast('error', 'Unable to update tooth record', err instanceof ApiError ? err.message : undefined);
    }
  };

  const handleToggleStep = async (item: TreatmentItem) => {
    if (!canEdit) return;
    const nextStatus = item.status === 'completed' ? 'in_progress' : 'completed';
    try {
      await apiRequest(`/api/treatments/${data.treatment.id}/items/${item.id}`, {
        method: 'PUT',
        body: { status: nextStatus },
      });
      pushToast(
        'success',
        nextStatus === 'completed' ? 'Marked treatment step completed' : 'Reopened treatment step'
      );
      loadDetail();
    } catch (err) {
      pushToast('error', 'Update failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  const handleAddStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stepTitle.trim()) {
      pushToast('error', 'Please enter a treatment step description');
      return;
    }
    try {
      await apiRequest(`/api/treatments/${data.treatment.id}/items`, {
        method: 'POST',
        body: {
          title: stepTitle.trim(),
          toothNumber: stepTooth.trim() || undefined,
          scheduledDate: stepDate || undefined,
          performedById: stepPerformer || data.treatment.dentistId,
          cost: Number(stepCost) || 0,
        },
      });
      pushToast('success', 'Treatment step added');
      setStepModalOpen(false);
      setStepTitle('');
      setStepTooth('');
      loadDetail();
    } catch (err) {
      pushToast('error', 'Failed to add step', err instanceof ApiError ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <Link
        to="/treatments"
        className="inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-brand-ink transition-colors hover:text-brand-ink-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Treatment Plans
      </Link>

      {/* Header Summary */}
      <Card className="ui-detail-hero space-y-5 p-4 sm:p-6 lg:p-7">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-brand-border bg-panel/65 px-2 py-1 text-xs font-semibold tabular-nums text-brand-ink">
                <ClipboardList className="size-3.5" aria-hidden="true" />
                {data.treatment.code}
              </span>
              <StatusIndicator
                colorClass={statusMeta.dot}
                textClass={statusMeta.text}
                label={statusMeta.label}
              />
            </div>
            <h1 className="display-title mt-2 text-2xl text-slate-900 dark:text-slate-50 sm:text-3xl">
              {data.treatment.title}
            </h1>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
              <p>
                Patient:{' '}
                {data.patient ? (
                  <Link
                    to={`/patients/${data.patient.id}`}
                    className="font-semibold text-slate-900 transition-colors hover:text-brand-ink dark:text-slate-100 dark:hover:text-brand-ink"
                  >
                    {data.patient.fullName} ({data.patient.code})
                  </Link>
                ) : (
                  '—'
                )}
              </p>
              <p>
                Dentist:{' '}
                <strong className="font-semibold text-slate-800 dark:text-slate-200">{data.treatment.dentistName}</strong>
              </p>
            </div>
          </div>
          <div className="shrink-0 rounded-xl border border-brand-border bg-panel/70 px-4 py-3 lg:min-w-44">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Estimated Cost</p>
            <p className="font-heading text-2xl font-bold tabular-nums text-brand-ink">
              {formatVND(data.treatment.estimatedCost)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Follow-Up: <span className="tabular-nums">{formatDateVN(data.treatment.followUpDate)}</span>
            </p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-2 border-t border-brand-border/65 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold">Treatment Progress</span>
            <span className="tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {completedCount}/{data.items.length} steps ({progress}%)
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-brand-border/65" role="progressbar" aria-label="Treatment progress" aria-valuenow={progress}>
            <div
              className="h-full rounded-full bg-linear-to-r from-brand to-brand-ink motion-safe:transition-[width] motion-safe:duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Clinical Allergy Alert if Patient Has Allergies */}
        {data.medicalHistory &&
          (data.medicalHistory.allergies.length > 0 || data.medicalHistory.clinicalWarning) && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-l-4 border-red-200 border-l-red-500 bg-red-50/90 px-4 py-2.5 text-xs text-red-800 dark:border-red-900 dark:border-l-red-500 dark:bg-red-950/35 dark:text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>
                <strong>Medical Alert:</strong>{' '}
                {data.medicalHistory.allergies.length > 0 &&
                  `Allergies: ${data.medicalHistory.allergies.join(', ')}. `}
                {data.medicalHistory.clinicalWarning}
              </span>
            </div>
          )}
      </Card>

      {/* Interactive FDI Dental Chart */}
      <Card className="ui-accent-card min-w-0 p-4 sm:p-6">
        <DentalChart
          records={data.dentalRecords}
          services={data.services}
          canEdit={canEdit}
          onSaveTooth={handleSaveTooth}
        />
      </Card>

      {/* Two Columns: Treatment Steps & Clinical Notes */}
      <div className="ui-stagger grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Steps Checklist */}
        <Card className="min-w-0 space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-50">
                <ListChecks className="size-4 text-brand-ink" aria-hidden="true" />
                Treatment Steps
              </h2>
              <p className="text-xs text-slate-500">
                Track scheduled visit dates, assigned providers, and step completion
              </p>
            </div>
            {canEdit && (
              <Button
                size="sm"
                onClick={() => {
                  setStepPerformer(data.treatment.dentistId);
                  setStepModalOpen(true);
                }}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Step
              </Button>
            )}
          </div>

          <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {data.items.length === 0 ? (
              <p className="p-6 text-xs text-center text-slate-500">
                No treatment steps yet. Click &ldquo;Add Step&rdquo; to build the clinical sequence.
              </p>
            ) : (
              data.items.map((item) => {
                const isDone = item.status === 'completed';
                return (
                  <div key={item.id} className="flex items-start gap-2 p-3 transition-colors hover:bg-brand-tint/30 focus-within:bg-brand-tint/30 sm:gap-3">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => handleToggleStep(item)}
                      aria-label={`Toggle step ${item.title}`}
                      aria-pressed={isDone}
                      className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg bg-brand-tint/55 text-brand-ink transition-colors hover:bg-brand-tint focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default disabled:opacity-50"
                    >
                      {isDone ? (
                        <CheckCircle2 className="size-4 text-green-600 dark:text-green-400" aria-hidden="true" />
                      ) : (
                        <Circle className="size-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      )}
                    </button>
                    <div className="flex-1 min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          isDone
                            ? 'line-through text-slate-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {item.title}
                        {item.toothNumber && (
                          <span className="ml-2 tabular-nums text-xs text-brand-ink">
                            (Tooth #{item.toothNumber})
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Date: {formatDateVN(item.scheduledDate)} · Provider: {item.performedByName}
                      </p>
                      {item.notes && (
                        <p className="text-xs text-slate-400 mt-0.5">{item.notes}</p>
                      )}
                    </div>
                    <span className="tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {formatVND(item.cost)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        {/* Clinical Assessment & Doctor Notes */}
        <Card className="min-w-0 p-4 sm:p-6">
          <form onSubmit={handleSaveClinical} className="space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-50">
                <Stethoscope className="size-4 text-brand-ink" aria-hidden="true" />
                Clinical Record & Dentist Notes
              </h2>
              <span className="text-[11px] text-slate-400">
                Clinical documentation only; does not replace dentist authorization
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Treatment Status" htmlFor="td-status">
                <select
                  id="td-status"
                  disabled={!canEdit}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TreatmentStatus)}
                  className={inputClassName}
                >
                  {(Object.keys(TREATMENT_STATUS_META) as TreatmentStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {TREATMENT_STATUS_META[st].label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Estimated Cost (CAD)" htmlFor="td-cost">
                <input
                  id="td-cost"
                  type="number"
                  step={25}
                  disabled={!canEdit}
                  value={estimatedCost}
                  onChange={(e) => setEstimatedCost(e.target.value)}
                  className={`${inputClassName} tabular-nums`}
                />
              </Field>
              <Field label="Follow-Up Date" htmlFor="td-follow">
                <input
                  id="td-follow"
                  type="date"
                  disabled={!canEdit}
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className={`${inputClassName} tabular-nums`}
                />
              </Field>
            </div>

            <Field label="Clinical Examination Findings" htmlFor="td-exam">
              <textarea
                id="td-exam"
                rows={2}
                disabled={!canEdit}
                value={examFindings}
                onChange={(e) => setExamFindings(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="Clinical Diagnosis" htmlFor="td-diag">
              <input
                id="td-diag"
                disabled={!canEdit}
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="Detailed Treatment Plan" htmlFor="td-plan">
              <textarea
                id="td-plan"
                rows={2}
                disabled={!canEdit}
                value={planSummary}
                onChange={(e) => setPlanSummary(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="Clinical Notes" htmlFor="td-notes">
              <textarea
                id="td-notes"
                rows={2}
                disabled={!canEdit}
                value={clinicalNotes}
                onChange={(e) => setClinicalNotes(e.target.value)}
                className={inputClassName}
              />
            </Field>

            {canEdit && (
              <div className="pt-1">
                <Button type="submit" disabled={savingClinical}>
                  {savingClinical ? 'Saving...' : 'Save Clinical Record'}
                </Button>
              </div>
            )}
          </form>
        </Card>
      </div>

      {/* Add Treatment Step Modal */}
      <Modal
        open={stepModalOpen}
        onClose={() => setStepModalOpen(false)}
        title="Add Treatment Step"
      >
        <form onSubmit={handleAddStep} className="space-y-4">
          <Field label="Step Description" htmlFor="st-title" required>
            <input
              id="st-title"
              placeholder="e.g. Final cementation of Zirconia crown"
              value={stepTitle}
              onChange={(e) => setStepTitle(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="FDI Tooth # (optional)" htmlFor="st-tooth">
              <input
                id="st-tooth"
                placeholder="e.g. 16"
                value={stepTooth}
                onChange={(e) => setStepTooth(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Scheduled Date" htmlFor="st-date">
              <input
                id="st-date"
                type="date"
                value={stepDate}
                onChange={(e) => setStepDate(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Provider" htmlFor="st-perf">
              <select
                id="st-perf"
                value={stepPerformer}
                onChange={(e) => setStepPerformer(e.target.value)}
                className={inputClassName}
              >
                {data.staff.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Step Cost (CAD)" htmlFor="st-cost">
              <input
                id="st-cost"
                type="number"
                min={0}
                step={25}
                value={stepCost}
                onChange={(e) => setStepCost(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setStepModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Step</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
