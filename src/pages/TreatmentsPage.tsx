import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ClipboardList, Columns3, List, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import { formatVND } from '../shared/finance';
import { formatDateVN } from '../shared/scheduling';
import type { TreatmentStatus } from '../shared/types';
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

export const TREATMENT_STATUS_META: Record<
  TreatmentStatus,
  { label: string; dot: string; text: string }
> = {
  consulting: { label: 'Consulting', dot: 'bg-slate-500', text: 'text-slate-600 dark:text-slate-300' },
  planned: { label: 'Planned', dot: 'bg-blue-600', text: 'text-blue-700 dark:text-blue-300' },
  in_progress: { label: 'In Progress', dot: 'bg-teal-600', text: 'text-teal-700 dark:text-teal-300' },
  follow_up: { label: 'Follow-Up', dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300' },
  completed: { label: 'Completed', dot: 'bg-green-600', text: 'text-green-700 dark:text-green-300' },
  paused: { label: 'Paused', dot: 'bg-red-600', text: 'text-red-700 dark:text-red-300' },
};

const KANBAN_STATUSES: TreatmentStatus[] = [
  'consulting',
  'planned',
  'in_progress',
  'follow_up',
  'completed',
  'paused',
];

interface TreatmentRow {
  id: string;
  code: string;
  patientId: string;
  patientName: string;
  patientCode: string;
  dentistId: string;
  dentistName: string;
  title: string;
  status: TreatmentStatus;
  estimatedCost: number;
  followUpDate?: string;
  totalSteps: number;
  completedSteps: number;
  progressPercent: number;
}

interface TreatmentsResponse {
  treatments: TreatmentRow[];
  patients: Array<{ id: string; code: string; fullName: string }>;
  dentists: Array<{ id: string; fullName: string }>;
}

export default function TreatmentsPage() {
  const { can, pushToast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list');
  const [statusFilter, setStatusFilter] = useState<'all' | TreatmentStatus>('all');
  const [data, setData] = useState<TreatmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [patientId, setPatientId] = useState('');
  const [dentistId, setDentistId] = useState('');
  const [title, setTitle] = useState('');
  const [examFindings, setExamFindings] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [planSummary, setPlanSummary] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('1250');
  const [followUpDate, setFollowUpDate] = useState('');
  const [saving, setSaving] = useState(false);

  const loadTreatments = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<TreatmentsResponse>('/api/treatments');
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load treatment plans.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (can('treatments', 'view')) loadTreatments();
    else setLoading(false);
  }, []);

  useEffect(() => {
    if (!data) return;
    if (searchParams.get('action') === 'create' && can('treatments', 'create')) {
      setPatientId(searchParams.get('patientId') || data.patients[0]?.id || '');
      setDentistId(data.dentists[0]?.id || '');
      setCreateOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [data, searchParams]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId || !dentistId || !title.trim()) {
      pushToast('error', 'Please select a patient, dentist, and enter a plan title');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/treatments', {
        method: 'POST',
        body: {
          patientId,
          dentistId,
          title: title.trim(),
          examFindings,
          diagnosis,
          planSummary,
          estimatedCost: Number(estimatedCost) || 0,
          followUpDate: followUpDate || undefined,
          status: 'planned',
        },
      });
      pushToast('success', 'Treatment plan created');
      setCreateOpen(false);
      setTitle('');
      setExamFindings('');
      setDiagnosis('');
      setPlanSummary('');
      loadTreatments();
    } catch (err) {
      pushToast('error', 'Unable to create plan', err instanceof ApiError ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: TreatmentStatus) => {
    try {
      await apiRequest(`/api/treatments/${id}`, {
        method: 'PUT',
        body: { status: nextStatus },
      });
      pushToast('success', 'Treatment status updated');
      loadTreatments();
    } catch (err) {
      pushToast('error', 'Update failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  if (!can('treatments', 'view')) {
    return <PermissionDenied moduleName="Treatments" />;
  }
  if (error) return <ErrorState message={error} onRetry={loadTreatments} />;

  const list = (data?.treatments || []).filter(
    (t) => statusFilter === 'all' || t.status === statusFilter
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Treatment Plans"
        description="Track patient treatment plans, FDI dental charts, and step-by-step clinical progress."
        actions={
          <>
            <div className="ui-segmented" role="group" aria-label="Treatment plan view">
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className="ui-tab"
              >
                <List className="size-3.5" aria-hidden="true" />
                List
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'kanban'}
                onClick={() => setViewMode('kanban')}
                className="ui-tab"
              >
                <Columns3 className="size-3.5" aria-hidden="true" />
                Kanban
              </button>
            </div>
            {can('treatments', 'create') && (
              <Button
                onClick={() => {
                  setPatientId(data?.patients[0]?.id || '');
                  setDentistId(data?.dentists[0]?.id || '');
                  setCreateOpen(true);
                }}
              >
                <Plus className="w-4 h-4" />
                New Treatment Plan
              </Button>
            )}
          </>
        }
      />

      {viewMode === 'list' && (
        <div className="ui-segmented max-w-full flex-wrap" role="group" aria-label="Filter treatment plans by status">
          <button
            type="button"
            aria-pressed={statusFilter === 'all'}
            onClick={() => setStatusFilter('all')}
            className="ui-tab"
          >
            All ({data?.treatments.length || 0})
          </button>
          {KANBAN_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={statusFilter === st}
              onClick={() => setStatusFilter(st)}
              className="ui-tab"
            >
              <span className={`size-1.5 rounded-full ${TREATMENT_STATUS_META[st].dot}`} aria-hidden="true" />
              {TREATMENT_STATUS_META[st].label}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <Card>
          <TableSkeleton rows={5} />
        </Card>
      ) : viewMode === 'list' ? (
        <Card className="ui-panel-enter overflow-hidden">
          {list.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No treatment plans found"
              description="Create a new treatment plan to document clinical findings, dental charts, and treatment visits."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-brand-border/65 bg-brand-tint/40 text-xs text-brand-ink">
                    <th className="py-3 px-4 whitespace-nowrap">Treatment Plan & Patient</th>
                    <th className="py-3 px-4 whitespace-nowrap">Plan ID</th>
                    <th className="py-3 px-4 whitespace-nowrap">Dentist</th>
                    <th className="py-3 px-4 whitespace-nowrap">Progress</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Est. Cost</th>
                    <th className="py-3 px-4 whitespace-nowrap">Follow-Up</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {list.map((tp) => {
                    const meta = TREATMENT_STATUS_META[tp.status];
                    return (
                      <tr key={tp.id} className="transition-colors hover:bg-brand-tint/30 focus-within:bg-brand-tint/30">
                        <td className="min-w-52 px-4 py-3">
                          <Link
                            to={`/treatments/${tp.id}`}
                            className="font-semibold text-slate-900 transition-colors hover:text-brand-ink dark:text-slate-100 dark:hover:text-brand-ink"
                          >
                            {tp.title}
                          </Link>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {tp.patientName} · {tp.patientCode}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium whitespace-nowrap tabular-nums text-brand-ink">
                          {tp.code}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {tp.dentistName}
                        </td>
                        <td className="py-3 px-4 min-w-[140px]">
                          <div className="flex items-center gap-2">
                            <div
                              className="h-1.5 flex-1 overflow-hidden rounded-full bg-brand-tint"
                              role="progressbar"
                              aria-label={`Progress for ${tp.title}`}
                              aria-valuenow={tp.progressPercent}
                            >
                              <div
                                className="h-full rounded-full bg-linear-to-r from-brand to-brand-ink motion-safe:transition-[width]"
                                style={{ width: `${tp.progressPercent}%` }}
                              />
                            </div>
                            <span className="tabular-nums text-xs text-slate-600 dark:text-slate-300">
                              {tp.completedSteps}/{tp.totalSteps}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-medium whitespace-nowrap">
                          {formatVND(tp.estimatedCost)}
                        </td>
                        <td className="py-3 px-4 tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatDateVN(tp.followUpDate)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusIndicator
                            colorClass={meta.dot}
                            textClass={meta.text}
                            label={meta.label}
                          />
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <Link
                            to={`/treatments/${tp.id}`}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-brand-ink transition-colors hover:bg-brand-tint focus-visible:outline-2 focus-visible:outline-brand"
                          >
                            Details & Chart
                            <ArrowUpRight className="size-3.5" aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        /* KANBAN VIEW */
        <div className="ui-panel-enter ui-stagger grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {KANBAN_STATUSES.map((st) => {
            const meta = TREATMENT_STATUS_META[st];
            const columnItems = (data?.treatments || []).filter((t) => t.status === st);
            return (
              <Card key={st} className="relative flex min-w-0 flex-col gap-3 overflow-hidden border-brand-border/65 bg-brand-tint/25 p-3">
                <div className={`absolute inset-x-0 top-0 h-0.5 ${meta.dot}`} aria-hidden="true" />
                <div className="flex items-center justify-between gap-2 px-1 pt-1">
                  <StatusIndicator colorClass={meta.dot} textClass={meta.text} label={meta.label} />
                  <span className="rounded-md border border-brand-border bg-panel px-2 py-0.5 text-xs font-semibold tabular-nums text-brand-ink">{columnItems.length}</span>
                </div>
                {columnItems.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-brand-border px-2 py-6 text-center text-xs text-slate-500 dark:text-slate-400">No plans</p>
                ) : (
                  <div className="space-y-3">
                    {columnItems.map((tp) => (
                      <div
                        key={tp.id}
                        className="space-y-2.5 rounded-xl border border-brand-border/65 bg-panel p-3.5 shadow-sm transition-shadow hover:shadow-md"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="tabular-nums text-[11px] text-brand-ink font-semibold">
                            {tp.code}
                          </span>
                          <span className="tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {formatVND(tp.estimatedCost)}
                          </span>
                        </div>
                        <Link
                          to={`/treatments/${tp.id}`}
                          className="block text-sm font-semibold text-slate-900 transition-colors hover:text-brand-ink dark:text-slate-100 dark:hover:text-brand-ink"
                        >
                          {tp.title}
                        </Link>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {tp.patientName} · {tp.dentistName}
                        </p>
                        {can('treatments', 'edit') && (
                          <select
                            aria-label={`Change status for ${tp.code}`}
                            value={tp.status}
                            onChange={(e) => handleStatusChange(tp.id, e.target.value as TreatmentStatus)}
                            className={`${inputClassName} text-xs`}
                          >
                            {KANBAN_STATUSES.map((opt) => (
                              <option key={opt} value={opt}>
                                {TREATMENT_STATUS_META[opt].label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Treatment Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Treatment Plan"
        description="Record examination findings, clinical diagnosis, and proposed treatment sequence."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Patient" htmlFor="tp-pat" required>
              <select
                id="tp-pat"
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
            <Field label="Treating Dentist" htmlFor="tp-doc" required>
              <select
                id="tp-doc"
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
          <Field label="Treatment Plan Title" htmlFor="tp-title" required>
            <input
              id="tp-title"
              type="text"
              placeholder="e.g. Endodontic therapy & Zirconia crown on Tooth #46"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <Field label="Clinical Examination Findings" htmlFor="tp-exam">
            <textarea
              id="tp-exam"
              rows={2}
              value={examFindings}
              onChange={(e) => setExamFindings(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <Field label="Clinical Diagnosis" htmlFor="tp-diag">
            <input
              id="tp-diag"
              type="text"
              value={diagnosis}
              onChange={(e) => setDiagnosis(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <Field label="Treatment Plan Summary" htmlFor="tp-sum">
            <textarea
              id="tp-sum"
              rows={2}
              value={planSummary}
              onChange={(e) => setPlanSummary(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Estimated Cost (CAD)" htmlFor="tp-cost">
              <input
                id="tp-cost"
                type="number"
                min={0}
                step={50}
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
            <Field label="Expected Follow-Up Date" htmlFor="tp-follow">
              <input
                id="tp-follow"
                type="date"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Creating...' : 'Save Treatment Plan'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
