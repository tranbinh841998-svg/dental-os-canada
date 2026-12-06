import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, ErrorState, PageHeader, inputClassName } from '../components/ui/Primitives';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { DeskRequest, DoctorWorkspace } from '../shared/doctorWorkflow';
import { APPOINTMENT_STATUS_META, formatDateVN } from '../shared/scheduling';

const cad = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' });

function weekEnd(today: string) {
  const date = new Date(today + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + 6);
  return date.toISOString().slice(0, 10);
}

const requestTitle: Record<DeskRequest['kind'], string> = {
  book: 'Book follow-up',
  hours: 'Working hours change',
  reschedule: 'Reschedule appointment',
};

export default function DoctorWorkspacePage() {
  const { member } = useAuth();
  const clinician = member?.roleKey === 'dentist' || member?.roleKey === 'clinic_owner';
  const [data, setData] = useState<DoctorWorkspace | null>(null);
  const [when, setWhen] = useState('today');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'reschedule' | 'hours'>('reschedule');
  const [appointmentId, setAppointmentId] = useState('');
  const [patientId, setPatientId] = useState('');
  const [planId, setPlanId] = useState('');
  const [decline, setDecline] = useState('');
  const [early, setEarly] = useState(false);
  const [issueReported, setIssueReported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refresh = () => apiRequest<DoctorWorkspace>('/api/workflow').then(setData);
  useEffect(() => {
    refresh().catch((cause: Error) => setError(cause.message));
  }, []);

  async function change(path: string, body: unknown, success: string, reset?: () => void) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await apiRequest(path, { method: 'POST', body });
      reset?.();
      setMessage(success);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the workspace.');
    } finally { setBusy(false); }
  }

  function requestSchedule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    void change('/api/workflow/requests', { ...values, kind, appointmentId }, 'Request sent to front desk.', () => {
      form.reset();
      setAppointmentId('');
    });
  }

  function recordFollowUp(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    void change('/api/workflow/follow-ups', { ...values, patientId, treatmentPlanId: planId, early }, 'Follow-up recorded.', () => {
      form.reset();
      setIssueReported(false);
      setEarly(false);
    });
  }

  if (!data) return error ? <ErrorState message={error} onRetry={() => { setError(''); void refresh().catch((cause: Error) => setError(cause.message)); }} />
    : <p role="status">Loading doctor workspace…</p>;
  const appointments = data.appointments.filter((a) => when === 'today' ? a.date === data.today :
    a.date >= data.today && (when === 'upcoming' || a.date <= weekEnd(data.today)));
  const pendingAppointments = data.appointments.filter((a) => a.date >= data.today && ['pending', 'confirmed'].includes(a.status) &&
    (member?.roleKey === 'clinic_owner' || a.dentistId === member?.id));
  const results = query.trim() ? data.patients.filter((p) =>
    `${p.fullName} ${p.code}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 15) : [];
  return <div className="space-y-5 ui-panel-enter">
    <PageHeader title={clinician ? 'Doctor workspace' : 'Front desk queue'}
      description={clinician ? 'Manage assigned visits, treatment progress and follow-up care.' : 'Review bookings, change requests and clinical handovers.'} />
    {error && <p role="alert" className="rounded-xl border border-red-400 p-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-brand-tint p-3 text-sm text-brand-ink">{message}</p>}
    {data.canManageDesk && <Card className="space-y-3 p-5">
      <h2 className="text-lg font-bold">Ready for check-out</h2>
      {data.checkouts.length === 0 && <p className="text-sm">No signed visits waiting for check-out.</p>}
      {data.checkouts.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-tint/40 p-3 text-sm">
        <div><strong>{row.patientName}</strong> · {formatDateVN(row.date)} {row.startTime} · {cad.format(row.balance)} due</div>
        <Link className="font-semibold text-brand-ink" to={`/visits/${row.id}`}>Open check-out</Link>
      </div>)}
    </Card>}
    {clinician && <>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Schedule</h2>
            <select aria-label="Schedule range" className={`${inputClassName} max-w-40`} value={when} onChange={(e) => setWhen(e.target.value)}>
              <option value="today">Today</option><option value="week">Next 7 days</option><option value="upcoming">Upcoming</option>
            </select>
          </div>
          {!appointments.length && <p className="text-sm">No visits in this date range.</p>}
          {appointments.slice(0, 35).map((item) => <div key={item.id} className="rounded-xl border border-brand-border/60 p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p><strong>{item.patientName}</strong> · {item.serviceName}</p>
              <Link className="font-semibold text-brand-ink" to={`/visits/${item.id}`}>Open visit</Link>
            </div>
            <p>{formatDateVN(item.date)} · {item.startTime}–{item.endTime} · {APPOINTMENT_STATUS_META[item.status].label}</p>
          </div>)}
          <Link className="text-sm font-semibold text-brand-ink" to="/appointments">Full calendar</Link>
        </Card>
        <Card className="space-y-3 p-5">
          <h2 className="text-lg font-bold">Find a patient chart</h2>
          <input className={inputClassName} aria-label="Find a patient chart" placeholder="Patient name or chart number"
            value={query} onChange={(e) => setQuery(e.target.value)} />
          {query.trim() && results.length === 0 && <p className="text-sm">No assigned patients match.</p>}
          {results.map((p) => <div key={p.id} className="flex flex-wrap justify-between gap-2 rounded-xl bg-brand-tint/40 p-3 text-sm">
            <Link className="font-semibold text-brand-ink" to={`/patients/${p.id}`}>{p.fullName} · {p.code}</Link>
            <Link className="font-semibold text-brand-ink" to={`/appointments?action=create&patientId=${encodeURIComponent(p.id)}`}>Schedule new visit</Link>
          </div>)}
          <h2 className="mt-5 text-lg font-bold">Active treatment and recalls</h2>
          {data.plans.length === 0 && <p className="text-sm">No treatment plans to follow up.</p>}
          {data.plans.map((p) => <div key={p.id} className="flex flex-wrap justify-between gap-2 rounded-xl border border-brand-border/60 p-3 text-sm">
            <div><Link className="font-semibold text-brand-ink" to={`/treatments/${p.id}`}>{p.title}</Link>
              <p>{p.patientName}{p.followUpDate ? ` · Follow-up ${formatDateVN(p.followUpDate)}` : ''}</p></div>
            <Button size="sm" variant="secondary" onClick={() => { setPatientId(p.patientId); setPlanId(p.id); }}>Record follow-up</Button>
          </div>)}
        </Card>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="space-y-3 p-5">
          <h2 id="schedule-request" className="text-lg font-bold">Request a schedule change</h2>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={requestSchedule}>
            <label className="text-sm">Type<select className={inputClassName} value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="reschedule">Move an appointment</option><option value="hours">Change personal working hours</option>
            </select></label>
            {kind === 'reschedule' && <label className="text-sm">Appointment<select className={inputClassName} value={appointmentId}
              required onChange={(e) => setAppointmentId(e.target.value)}>
              <option value="">Select appointment</option>
              {pendingAppointments.map((a) => <option key={a.id} value={a.id}>{a.patientName} · {a.date} {a.startTime}</option>)}
            </select></label>}
            <label className="text-sm">Proposed date<input name="date" type="date" min={data.today} required className={inputClassName} /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-sm">Start<input name="startTime" required type="time" className={inputClassName} /></label>
              <label className="text-sm">End<input name="endTime" required type="time" className={inputClassName} /></label>
            </div>
            <label className="text-sm sm:col-span-2">Reason<input name="purpose" required className={inputClassName} /></label>
            <div className="sm:col-span-2"><Button type="submit" disabled={busy}>Send to front desk</Button></div>
          </form>
        </Card>
        <Card className="space-y-3 p-5">
          <h2 className="text-lg font-bold">Record follow-up</h2>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={recordFollowUp}>
            <label className="text-sm">Patient<select className={inputClassName} value={patientId}
              onChange={(e) => { setPatientId(e.target.value); setPlanId(''); }} required>
              <option value="">Select patient</option>
              {data.patients.map((p) => <option key={p.id} value={p.id}>{p.fullName} · {p.code}</option>)}
            </select></label>
            <label className="text-sm">Follow-up date<input name="date" type="date" min={data.today} required className={inputClassName} /></label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={issueReported} onChange={(e) => { setIssueReported(e.target.checked); setEarly(false); }} /> Patient reported a post-treatment issue
            </label>
            {issueReported && <label className="text-sm sm:col-span-2">Reported issue<textarea name="issue" rows={2} required className={inputClassName} /></label>}
            <label className="text-sm sm:col-span-2">Assessment, guidance or monitoring plan<textarea name="guidance" rows={2} required className={inputClassName} /></label>
            {issueReported && <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={early} onChange={(e) => setEarly(e.target.checked)} /> Ask front desk for an earlier visit
            </label>}
            <div className="sm:col-span-2"><Button type="submit" disabled={busy}>Save and set reminder</Button></div>
          </form>
        </Card>
      </div>
      <Card className="space-y-3 p-5">
        <h2 className="text-lg font-bold">Follow-up reminders</h2>
        {!data.followUps.length && <p className="text-sm">No follow-up reminders recorded.</p>}
        {data.followUps.map((f) => <div key={f.id} className="space-y-1 rounded-xl border border-brand-border/60 p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <Link className="font-semibold text-brand-ink" to={`/patients/${f.patientId}`}>{f.patientName}</Link>
            <span>{formatDateVN(f.date)} · {f.status === 'done' ? 'Done' : f.date <= data.today ? 'Due' : 'Scheduled'}</span>
          </div>
          {f.issue && <p><strong>Reported issue</strong> {f.issue}</p>}
          <p>{f.guidance}</p>
          {f.status === 'pending' && <Button size="sm" variant="secondary" disabled={busy}
            onClick={() => void change(`/api/workflow/follow-ups/${f.id}/complete`, {}, 'Follow-up completed.')}>Mark complete</Button>}
        </div>)}
      </Card>
    </>}
    <Card className="space-y-3 p-5">
      <h2 className="text-lg font-bold">{data.canManageDesk ? 'Front desk requests' : 'My requests'}</h2>
      {!data.deskRequests.length && <p className="text-sm">No booking or schedule change requests.</p>}
      {data.deskRequests.map((r) => <div key={r.id} className="space-y-2 rounded-xl border border-brand-border/60 p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{requestTitle[r.kind]}{r.patientName ? ` · ${r.patientName}` : ''}</strong>
          <span className="capitalize">{r.status}</span>
        </div>
        <p>{r.dentistName} · {formatDateVN(r.date)}{r.startTime ? ` · ${r.startTime}–${r.endTime}` : ''}</p>
        <p>{r.purpose}</p>
        {r.resolution && <p>{r.resolution}</p>}
        {r.bookedAppointmentId && <Link className="font-semibold text-brand-ink" to={`/appointments?appointmentId=${r.bookedAppointmentId}`}>Booked appointment</Link>}
        {data.canManageDesk && r.status === 'pending' && <div className="flex flex-wrap items-center gap-2">
          {r.kind === 'book' ? <Link className="font-semibold text-brand-ink"
            to={`/appointments?${new URLSearchParams({
              action: 'create', patientId: r.patientId || '', dentistId: r.dentistId, date: r.date, deskRequestId: r.id,
            })}`}>Book follow-up</Link> :
            <Button size="sm" disabled={busy} onClick={() => void change(`/api/workflow/requests/${r.id}`,
              { decision: 'approved' }, 'Schedule change approved.')}>Check and approve</Button>}
          <Button size="sm" variant="secondary" onClick={() => setDecline(decline === r.id ? '' : r.id)}>Decline</Button>
          {decline === r.id && <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void change(`/api/workflow/requests/${r.id}`, { decision: 'declined', resolution: form.get('resolution') },
              'Request declined.', () => setDecline(''));
          }}>
            <input name="resolution" className={inputClassName} required aria-label="Reason for declining" placeholder="Reason for declining" />
            <Button size="sm" type="submit" disabled={busy}>Confirm decline</Button>
          </form>}
        </div>}
      </div>)}
    </Card>
  </div>;
}
