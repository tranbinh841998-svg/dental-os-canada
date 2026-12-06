import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ClipboardCheck, CreditCard } from 'lucide-react';
import DentalChart from '../components/dental/DentalChart';
import { Button, Card, ErrorState, Field, PageHeader, inputClassName } from '../components/ui/Primitives';
import { apiRequest } from '../lib/api';
import { emptyVisitDraft, visitServiceTotal, type VisitDraft, type VisitService, type VisitView } from '../shared/doctorWorkflow';
import { APPOINTMENT_STATUS_META, formatDateVN } from '../shared/scheduling';
import type { DentalService, PaymentMethod } from '../shared/types';

const cad = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' });

const decisions = [
  ['', 'Select a consultation outcome'],
  ['prevention', 'Preventive advice only'],
  ['declined', 'Patient declined treatment'],
  ['deferred', 'Patient deferred a decision'],
  ['later', 'Patient accepted — book another visit'],
  ['today', 'Patient accepted — treat today'],
] as const;

function Notes({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = label.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');
  return <Field label={label} htmlFor={id}>
    <textarea id={id} className={inputClassName} rows={2} maxLength={2500} value={value}
      onChange={(e) => onChange(e.target.value)} />
  </Field>;
}

function Services({ actual, services, rows, onChange }: {
  actual?: boolean; services: DentalService[]; rows: VisitService[]; onChange: (lines: VisitService[]) => void;
}) {
  function update(index: number, changes: Partial<VisitService>) {
    onChange(rows.map((row, i) => i === index ? { ...row, ...changes } : row));
  }
  const title = actual ? 'Performed services' : 'Proposed services';
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">{title} · {cad.format(visitServiceTotal(rows))}</h3>
      <Button size="sm" variant="secondary" type="button" disabled={rows.length >= 30} onClick={() =>
        onChange([...rows, { serviceId: '', quantity: 1, unitPrice: 0, result: '' }])}>
        Add service
      </Button>
    </div>
    {rows.map((row, index) => <div key={index} className="grid gap-3 rounded-xl border border-brand-border/60 p-3 md:grid-cols-2 xl:grid-cols-4">
      <label className="text-sm">Service<select className={inputClassName} value={row.serviceId}
        onChange={(e) => update(index, { serviceId: e.target.value, unitPrice: services.find((s) => s.id === e.target.value)?.price ?? 0 })}>
        <option value="">Select service</option>
        {services.filter((s) => s.isActive || s.id === row.serviceId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>
      <label className="text-sm">FDI tooth<input className={inputClassName} maxLength={2} inputMode="numeric" value={row.tooth || ''}
        onChange={(e) => update(index, { tooth: e.target.value })} /></label>
      <label className="text-sm">Quantity<input className={inputClassName} type="number" min={1} max={100} value={row.quantity}
        onChange={(e) => update(index, { quantity: Number(e.target.value) })} /></label>
      <label className="text-sm">Fee per service (CAD)<input className={inputClassName} type="number" min={0} step="0.01" value={row.unitPrice}
        onChange={(e) => update(index, { unitPrice: Number(e.target.value) })} /></label>
      {actual && <label className="text-sm md:col-span-2 xl:col-span-3">Result
        <input className={inputClassName} maxLength={2500} value={row.result || ''}
          onChange={(e) => update(index, { result: e.target.value })} /></label>}
      <div className="self-end"><Button type="button" variant="secondary" size="sm"
        onClick={() => onChange(rows.filter((_, i) => i !== index))}>Remove service {index + 1}</Button></div>
    </div>)}
  </div>;
}

export default function ClinicalVisitPage() {
  const { id } = useParams();
  const [data, setData] = useState<VisitView | null>(null);
  const [draft, setDraft] = useState<VisitDraft>(emptyVisitDraft);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [payment, setPayment] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('card');
  const endpoint = `/api/workflow/visits/${id}`;

  function apply(result: VisitView) {
    setData(result);
    setDraft(result.visit ?? emptyVisitDraft());
    setPayment(result.invoice?.balance ? result.invoice.balance.toFixed(2) : '');
  }

  useEffect(() => {
    let current = true;
    setData(null);
    setError('');
    apiRequest<VisitView>(endpoint).then((result) => { if (current) apply(result); })
      .catch((cause: Error) => { if (current) setError(cause.message); });
    return () => { current = false; };
  }, [endpoint]);

  function field<K extends keyof VisitDraft>(key: K, value: VisitDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function act(action: string, body: unknown = { draft, version: data?.visit?.updatedAt }) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      apply(await apiRequest<VisitView>(`${endpoint}/${action}`, { method: 'POST', body }));
      setMessage({
        start: 'Examination started.', save: 'Visit draft saved.', 'start-treatment': 'Treatment started.',
        sign: 'Clinical visit signed and handed to front desk.', amend: 'Amendment recorded.', checkout: 'Visit checked out.',
      }[action] || '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the visit.');
    } finally {
      setBusy(false);
    }
  }

  async function collect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data?.invoice) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest('/api/finance/payments', { method: 'POST', body: {
        invoiceId: data.invoice.id, amount: Number(payment), method, type: 'payment',
      } });
      apply(await apiRequest<VisitView>(endpoint));
      setMessage('Payment recorded.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not record payment.');
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <ErrorState message={error} /> : <p role="status">Loading visit…</p>;
  const { appointment, visit, patient, history, canTreat, canCheckout } = data;
  const planned = draft.decision === 'today' || draft.decision === 'later';
  const checkout = canCheckout && appointment.status === 'awaiting_checkout';
  return <div className="space-y-5 ui-panel-enter">
    <Link to="/doctor-workspace" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-ink">
      <ArrowLeft className="size-4" /> Doctor workspace
    </Link>
    <PageHeader title={patient.fullName} description={`${patient.code} · ${formatDateVN(appointment.date)} at ${appointment.startTime}`} />
    <div className="flex flex-wrap gap-3 text-sm">
      <strong>{APPOINTMENT_STATUS_META[appointment.status].label}</strong>
      <Link className="font-semibold text-brand-ink" to={`/patients/${patient.id}`}>Open patient chart</Link>
    </div>
    {error && <div role="alert" className="rounded-xl border border-red-400 p-3 text-sm text-red-700 dark:text-red-300">{error}</div>}
    {message && <p role="status" className="rounded-xl bg-brand-tint p-3 text-sm text-brand-ink">{message}</p>}
    {canTreat && history && <Card className="p-4">
      <h2 className="font-semibold">Medical history</h2>
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
        <div><dt className="font-semibold">Conditions</dt><dd>{history.systemicConditions.join(', ') || 'None recorded'}</dd></div>
        <div><dt className="font-semibold">Allergies</dt><dd>{history.allergies.join(', ') || 'None recorded'}</dd></div>
        <div><dt className="font-semibold">Medication</dt><dd>{history.currentMedications.join(', ') || 'None recorded'}</dd></div>
      </dl>
      {history.clinicalWarning && <p className="mt-2 text-sm font-semibold text-amber-700 dark:text-amber-300">{history.clinicalWarning}</p>}
    </Card>}
    {canTreat && !visit && <Card className="space-y-3 p-5">
      {appointment.status === 'arrived' || appointment.status === 'in_progress'
        ? <Button disabled={busy} onClick={() => void act('start')}>Start examination</Button>
        : <p className="text-sm">{appointment.status === 'completed' ? 'This appointment was completed before clinical visit records were added.' : 'Front desk must check in the patient before the examination.'}</p>}
    </Card>}
    {visit && canTreat && !visit.signedAt && <>
      <Card className="space-y-4 p-5">
        <h2 className="text-lg font-bold">Examination</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Notes label="Visit reason" value={draft.reason} onChange={(v) => field('reason', v)} />
          <Notes label="Reported symptoms" value={draft.symptoms} onChange={(v) => field('symptoms', v)} />
          <Notes label="Examination findings" value={draft.findings} onChange={(v) => field('findings', v)} />
          <Notes label="Diagnosis" value={draft.diagnosis} onChange={(v) => field('diagnosis', v)} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-brand" checked={draft.testsNeeded} onChange={(e) => field('testsNeeded', e.target.checked)} />
          Diagnostic testing required
        </label>
        {draft.testsNeeded && <div className="grid gap-3 sm:grid-cols-2">
          <Notes label="Test order" value={draft.testOrder} onChange={(v) => field('testOrder', v)} />
          <Notes label="Test result" value={draft.testResult} onChange={(v) => field('testResult', v)} />
          <div className="space-y-2 sm:col-span-2">
            <p className="text-sm font-semibold">Link result files from the patient chart</p>
            {data.attachments.map((a) => <label key={a.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.resultAttachmentIds.includes(a.id)} onChange={(e) =>
                field('resultAttachmentIds', e.target.checked ? [...draft.resultAttachmentIds, a.id] : draft.resultAttachmentIds.filter((id) => id !== a.id))} />
              {a.title}
            </label>)}
            <Link to={`/patients/${patient.id}`} target="_blank" rel="noreferrer" className="text-sm font-semibold text-brand-ink">Upload X-ray or result in patient chart ↗</Link>
            <button type="button" className="ml-3 text-sm font-semibold text-brand-ink" onClick={async () => {
              try {
                const result = await apiRequest<VisitView>(endpoint);
                setData((current) => current ? { ...current, attachments: result.attachments } : current);
              } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not reload files.'); }
            }}>Refresh files</button>
          </div>
        </div>}
        <details>
          <summary className="cursor-pointer font-semibold text-brand-ink">FDI dental chart</summary>
          <DentalChart records={data.dentalRecords} services={data.services} canEdit
            onSaveTooth={async (payload) => {
              const result = await apiRequest<{ record: VisitView['dentalRecords'][number] }>(
                `/api/patients/${patient.id}/dental-records`, { method: 'PUT', body: payload });
              setData((current) => current ? { ...current, dentalRecords: [
                ...current.dentalRecords.filter((r) => r.id !== result.record.id), result.record,
              ] } : current);
            }} />
        </details>
        <Button variant="secondary" disabled={busy} onClick={() => void act('save')}>Save examination draft</Button>
      </Card>
      <Card className="space-y-4 p-5">
        <h2 className="text-lg font-bold">Consultation and treatment</h2>
        <label className="block text-sm">Patient decision<select className={inputClassName} value={draft.decision} disabled={Boolean(visit.treatmentStartedAt)}
          onChange={(e) => field('decision', e.target.value as VisitDraft['decision'])}>
          {decisions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <Notes label="Options, discussion and patient decision" value={draft.decisionNote} onChange={(v) => field('decisionNote', v)} />
        {planned && <>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">Treatment plan<select className={inputClassName} value={draft.planId} onChange={(e) => {
              const plan = data.plans.find((p) => p.id === e.target.value);
              setDraft((current) => ({ ...current, planId: plan?.id || '', planTitle: plan?.title || '',
                sessionCount: plan?.plannedSessions || 1, planned: plan ? data.planServices[plan.id] || [] : [] }));
            }}>
              <option value="">New treatment plan</option>
              {data.plans.filter((p) => p.status !== 'completed').map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select></label>
            <label className="text-sm">Plan title<input className={inputClassName} value={draft.planTitle}
              onChange={(e) => field('planTitle', e.target.value)} /></label>
            <label className="text-sm">Number of sessions<input className={inputClassName} type="number" min={1} max={100}
              value={draft.sessionCount} onChange={(e) => field('sessionCount', Number(e.target.value))} /></label>
          </div>
          <Services rows={draft.planned} services={data.services} onChange={(v) => field('planned', v)} />
        </>}
        {draft.decision === 'today' && <label className="block text-sm">Chairside assistant<select className={inputClassName}
          value={draft.assistantId || ''} onChange={(e) => field('assistantId', e.target.value)}>
          <option value="">No assistant recorded</option>
          {data.assistants.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select></label>}
        {draft.decision === 'today' && (visit.treatmentStartedAt ? <>
          <Services actual rows={draft.actual} services={data.services} onChange={(v) => field('actual', v)} />
          <label className="block text-sm">Treatment progress<select className={inputClassName} value={draft.outcome}
            onChange={(e) => field('outcome', e.target.value as VisitDraft['outcome'])}>
            <option value="">Select progress</option><option value="ongoing">More sessions required</option><option value="completed">Plan completed</option>
          </select></label>
        </> : <Button disabled={busy} onClick={() => void act('start-treatment')}>Start treatment</Button>)}
        <Button variant="secondary" disabled={busy} onClick={() => void act('save')}>Save treatment draft</Button>
      </Card>
    </>}
    {visit?.signedAt && canTreat && <Card className="space-y-3 p-5">
      <h2 className="text-lg font-bold">Signed visit record</h2>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="font-semibold">Visit reason</dt><dd>{visit.reason}</dd></div>
        <div><dt className="font-semibold">Symptoms</dt><dd>{visit.symptoms || 'None recorded'}</dd></div>
        <div><dt className="font-semibold">Findings</dt><dd>{visit.findings}</dd></div>
        <div><dt className="font-semibold">Consultation outcome</dt><dd>{decisions.find(([value]) => value === visit.decision)?.[1]}</dd></div>
        <div><dt className="font-semibold">Discussion</dt><dd>{visit.decisionNote}</dd></div>
        {visit.testsNeeded && <div><dt className="font-semibold">Diagnostic order and results</dt>
          <dd>{visit.testOrder} · {visit.testResult || `${visit.resultAttachmentIds.length} result files`}</dd></div>}
        {visit.assistantId && <div><dt className="font-semibold">Chairside assistant</dt>
          <dd>{data.assistants.find((row) => row.id === visit.assistantId)?.name || 'Former team member'}</dd></div>}
        {visit.followUp && <div><dt className="font-semibold">Follow-up requested</dt>
          <dd>{formatDateVN(visit.followUp.date)} · {visit.followUp.purpose}</dd></div>}
      </dl>
      {visit.dentalSnapshot && visit.dentalSnapshot.length > 0 && <details>
        <summary className="cursor-pointer text-sm font-semibold text-brand-ink">FDI chart at sign-off</summary>
        <DentalChart records={visit.dentalSnapshot} services={data.services} canEdit={false} onSaveTooth={async () => {}} />
      </details>}
      {visit.actual.map((item, index) => <p key={index} className="rounded-lg bg-brand-tint/50 p-2 text-sm">
        <strong>{data.services.find((service) => service.id === item.serviceId)?.name}</strong>
        {item.tooth ? ` · FDI ${item.tooth}` : ''} · {item.result}
      </p>)}
    </Card>}
    {visit && canTreat && <Card className="space-y-4 p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold"><ClipboardCheck className="size-5" /> Clinical sign-off</h2>
      {visit.signedAt && <p className="text-sm">Signed by {visit.signedByName} · {new Date(visit.signedAt).toLocaleString('en-CA')}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {visit.signedAt && <Notes label="Corrected diagnosis" value={draft.diagnosis} onChange={(v) => field('diagnosis', v)} />}
        <Notes label="Clinical conclusion" value={draft.conclusion} onChange={(v) => field('conclusion', v)} />
        <Notes label="Patient instructions" value={draft.instructions} onChange={(v) => field('instructions', v)} />
        <Notes label="Prescription if applicable" value={draft.prescription} onChange={(v) => field('prescription', v)} />
      </div>
      {visit.signedAt ? <>
        <Notes label="Amendment reason" value={amendReason} onChange={setAmendReason} />
        <Button variant="secondary" disabled={busy || !amendReason.trim()} onClick={() => void act('amend', {
          reason: amendReason, diagnosis: draft.diagnosis, conclusion: draft.conclusion,
          instructions: draft.instructions, prescription: draft.prescription,
        })}>Record amendment</Button>
        {visit.amendments.length > 0 && <details className="space-y-2 text-sm">
          <summary className="cursor-pointer font-semibold">Amendment history</summary>
          {visit.amendments.map((entry, index) => <div key={index} className="rounded-xl bg-brand-tint/50 p-3">
            <p><strong>{entry.by}</strong> · {new Date(entry.at).toLocaleString('en-CA')}</p>
            <p>{entry.reason}</p>
            <p>Previous diagnosis: {entry.previous.diagnosis}</p>
            <p>Previous conclusion: {entry.previous.conclusion}</p>
            <p>Previous instructions: {entry.previous.instructions}</p>
            {entry.previous.prescription && <p>Previous prescription: {entry.previous.prescription}</p>}
          </div>)}
        </details>}
      </> : <>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={Boolean(draft.followUp)} onChange={(e) => field('followUp', e.target.checked ? { date: '', purpose: '' } : null)} />
          Request a follow-up or next session
        </label>
        {draft.followUp && <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Proposed date<input type="date" min={appointment.date} value={draft.followUp.date} className={inputClassName}
            onChange={(e) => field('followUp', { ...draft.followUp!, date: e.target.value })} /></label>
          <label className="text-sm">Purpose<input className={inputClassName} value={draft.followUp.purpose}
            onChange={(e) => field('followUp', { ...draft.followUp!, purpose: e.target.value })} /></label>
        </div>}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => void act('save')}>Save draft</Button>
          <Button disabled={busy} onClick={() => void act('sign')}>Confirm and hand over</Button>
        </div>
      </>}
    </Card>}
    {checkout && <Card className="space-y-4 p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold"><CreditCard className="size-5" /> Front desk check-out</h2>
      {data.invoice && <p className="text-sm">Amount due <strong>{cad.format(data.invoice.balance)}</strong> of {cad.format(data.invoice.finalAmount)}</p>}
      {data.invoice && data.invoice.balance > 0 && <form onSubmit={collect} className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Payment amount<input className={inputClassName} type="number" min="0.01" step="0.01"
          max={data.invoice.balance} value={payment} onChange={(e) => setPayment(e.target.value)} required /></label>
        <label className="text-sm">Method<select className={inputClassName} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          <option value="card">Card</option><option value="cash">Cash</option><option value="transfer">Transfer</option><option value="other">Other</option>
        </select></label>
        <Button disabled={busy} type="submit">Record payment</Button>
      </form>}
      <Button disabled={busy || Boolean(data.invoice?.balance)} onClick={() => void act('checkout')}>Complete check-out</Button>
    </Card>}
  </div>;
}
