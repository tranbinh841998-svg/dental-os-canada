import type { Request, RequestHandler, Router } from 'express';
import {
  emptyVisitDraft, visitServiceTotal, type ClinicalVisit, type DeskRequest, type DoctorWorkspace,
  type VisitDraft, type VisitService, type VisitView,
} from '../shared/doctorWorkflow.ts';
import type { Appointment, AppointmentStatus, Clinic, ClinicMember, ModuleKey, PermissionAction } from '../shared/types.ts';
import { findToothSpec } from '../shared/dentalChart.ts';
import { calculateInvoiceBalance } from '../shared/finance.ts';
import { hasPermission } from '../shared/rbac.ts';
import { getTodayISOInVN, validateAppointmentSchedule } from '../shared/scheduling.ts';
import { generateId } from './crypto.ts';
import { getStore, saveStore, type DatabaseState, type StoredProfile } from './store.ts';

export interface WorkflowActor {
  profile: StoredProfile;
  clinic: Clinic | null;
  member: ClinicMember | null;
  permissions: Record<ModuleKey, PermissionAction[]>;
}

type Actor = WorkflowActor & { clinic: Clinic; member: ClinicMember };
type WorkAudit = (actor: Actor, module: ModuleKey, action: string, entity: string, id: string, summary: string) => void;
type WorkNotify = (clinicId: string, category: 'internal' | 'follow_up_due', title: string, message: string, target: string, recipient: string) => void;
type WorkHandler = (actor: Actor, req: Request, store: DatabaseState) => unknown;

class WorkflowError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function ensure(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new WorkflowError(status, message);
}

function isClinician(actor: Actor) {
  return ['dentist', 'clinic_owner'].includes(actor.member.roleKey) && hasPermission(actor.permissions, 'treatments', 'edit');
}

function isFrontDesk(actor: Actor) {
  return ['receptionist', 'clinic_owner'].includes(actor.member.roleKey) && hasPermission(actor.permissions, 'appointments', 'edit');
}

export function canAccessPatient(store: DatabaseState, actor: WorkflowActor, patientId: string): boolean {
  const clinicId = actor.clinic?.id;
  const member = actor.member;
  if (!clinicId || !member) return false;
  const patient = store.patients.find((row) => row.id === patientId && row.clinicId === clinicId);
  if (!patient) return false;
  if (member.roleKey !== 'dentist') return true;
  return patient.assignedDentistId === member.id ||
    store.appointments.some((row) => row.clinicId === clinicId && row.patientId === patientId &&
      row.dentistId === member.id && !row.archivedAt && row.status !== 'cancelled' && row.status !== 'no_show') ||
    store.treatmentPlans.some((row) => row.clinicId === clinicId && row.patientId === patientId && row.dentistId === member.id);
}

function getAppointment(store: DatabaseState, actor: Actor, id: string): Appointment {
  const row = store.appointments.find((item) => item.clinicId === actor.clinic.id && item.id === id && !item.archivedAt);
  ensure(row && (actor.member.roleKey !== 'dentist' || row.dentistId === actor.member.id), 'Appointment not found.', 404);
  return row;
}

function canTreat(actor: Actor, appointment: Appointment) {
  return isClinician(actor) &&
    (actor.member.roleKey === 'clinic_owner' || actor.member.id === appointment.dentistId);
}

function canBill(actor: Actor) {
  return isFrontDesk(actor) && hasPermission(actor.permissions, 'finance', 'create');
}

function getVisit(store: DatabaseState, appointment: Pick<Appointment, 'id' | 'clinicId'>) {
  return store.clinicalVisits?.find((visit) => visit.appointmentId === appointment.id && visit.clinicId === appointment.clinicId);
}

function readString(value: unknown, max = 2500) {
  ensure(value === undefined || value === null || typeof value === 'string', 'Expected a text field.');
  const result = typeof value === 'string' ? value.trim() : '';
  ensure(result.length <= max, `Text is limited to ${max} characters.`);
  return result;
}

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dateField(value: unknown, minimum?: string) {
  const date = readString(value, 10);
  ensure(isDate(date) && (!minimum || date >= minimum), 'Choose a valid date.');
  return date;
}

function timeField(value: unknown) {
  const time = readString(value, 5);
  ensure(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time), 'Enter a valid start or end time.');
  return time;
}

function intoRecord(value: unknown): Record<string, unknown> {
  ensure(value && typeof value === 'object' && !Array.isArray(value), 'Expected an object.');
  return value as Record<string, unknown>;
}

function serviceRows(store: DatabaseState, clinicId: string, rows: unknown, withResult: boolean): VisitService[] {
  ensure(Array.isArray(rows) && rows.length <= 30, 'Provide up to 30 service lines.');
  return rows.map((input: unknown) => {
    const row = intoRecord(input);
    const serviceId = readString(row.serviceId, 100);
    ensure(store.services.some((s) => s.clinicId === clinicId && s.id === serviceId), 'Select a clinic service.');
    const tooth = readString(row.tooth, 2);
    ensure(!tooth || findToothSpec(tooth), 'Select a valid FDI tooth number.');
    ensure(typeof row.quantity === 'number' && Number.isInteger(row.quantity) && row.quantity > 0 && row.quantity <= 100, 'Enter a valid service quantity.');
    ensure(typeof row.unitPrice === 'number' && Number.isFinite(row.unitPrice) && row.unitPrice >= 0 && row.unitPrice <= 1000000, 'Enter a valid service fee.');
    return {
      serviceId, tooth: tooth || undefined, quantity: row.quantity,
      unitPrice: Math.round(row.unitPrice * 100) / 100,
      result: withResult ? readString(row.result) : undefined,
    };
  });
}

function readDraft(store: DatabaseState, appointment: Appointment, input: unknown): VisitDraft {
  const body = intoRecord(input);
  const draft = emptyVisitDraft();
  const textKeys = ['reason', 'symptoms', 'findings', 'diagnosis', 'conclusion', 'testOrder', 'testResult',
    'decisionNote', 'planTitle', 'planId', 'assistantId', 'instructions', 'prescription'] as const;
  for (const key of textKeys) draft[key] = readString(body[key]);
  ensure(typeof body.testsNeeded === 'boolean', 'Select whether results are required.');
  draft.testsNeeded = body.testsNeeded;
  ensure(Array.isArray(body.resultAttachmentIds) && body.resultAttachmentIds.length <= 20, 'Select up to 20 result files.');
  draft.resultAttachmentIds = [...new Set(body.resultAttachmentIds.map((id: unknown) => {
    const attachmentId = readString(id, 100);
    ensure(store.patientAttachments.some((a) => a.id === attachmentId && a.patientId === appointment.patientId &&
      a.clinicId === appointment.clinicId), 'Select a file from this patient chart.');
    return attachmentId;
  }))];
  if (body.decision !== '') {
    ensure(body.decision === 'today' || body.decision === 'later' || body.decision === 'prevention' ||
      body.decision === 'declined' || body.decision === 'deferred', 'Select a consultation outcome.');
    draft.decision = body.decision;
  }
  if (body.outcome !== '') {
    ensure(body.outcome === 'completed' || body.outcome === 'ongoing', 'Select treatment progress.');
    draft.outcome = body.outcome;
  }
  ensure(typeof body.sessionCount === 'number' && Number.isInteger(body.sessionCount) &&
    body.sessionCount >= 1 && body.sessionCount <= 100, 'Set the number of treatment sessions.');
  draft.sessionCount = body.sessionCount;
  draft.planned = serviceRows(store, appointment.clinicId, body.planned, false);
  draft.actual = serviceRows(store, appointment.clinicId, body.actual, true);
  if (draft.planId) resolvePlan(store, appointment, draft.planId);
  if (draft.assistantId) ensure(store.clinicMembers.some((row) => row.id === draft.assistantId &&
    row.clinicId === appointment.clinicId && row.roleKey === 'dental_assistant' && row.status === 'active'), 'Select an available dental assistant.');
  if (body.followUp) {
    const follow = intoRecord(body.followUp);
    const date = follow.date ? dateField(follow.date, appointment.date) : '';
    const purpose = readString(follow.purpose);
    draft.followUp = { date, purpose };
  }
  return draft;
}

function resolvePlan(store: DatabaseState, appointment: Appointment, planId: string) {
  const plan = store.treatmentPlans.find((row) => row.id === planId && row.clinicId === appointment.clinicId &&
    row.patientId === appointment.patientId && row.dentistId === appointment.dentistId);
  ensure(plan, 'Select a treatment plan assigned to this dentist and patient.');
  return plan;
}

function recordAppointmentStatus(store: DatabaseState, actor: Actor, appointment: Appointment, status: AppointmentStatus, action: string) {
  store.appointmentHistory.push({
    id: generateId('ah'), clinicId: appointment.clinicId, appointmentId: appointment.id,
    action, previousValue: appointment.status, newValue: status,
    changedBy: actor.profile.id, changedByName: actor.profile.fullName, createdAt: new Date().toISOString(),
  });
  appointment.status = status;
  appointment.updatedAt = new Date().toISOString();
}

function validatePlan(draft: VisitDraft) {
  ensure(draft.planTitle && draft.planned.length, 'Enter the proposed services and treatment plan title.');
  ensure(draft.decisionNote, 'Record the options and the patient’s decision.');
}

function validateSign(visit: ClinicalVisit) {
  ensure(visit.reason && visit.findings && visit.diagnosis && visit.conclusion && visit.instructions,
    'Complete the visit reason, examination findings, diagnosis, conclusion and patient instructions.');
  ensure(!visit.testsNeeded || (visit.testOrder && (visit.testResult || visit.resultAttachmentIds.length)),
    'Record the test order and result or save the visit as a draft.');
  ensure(visit.decision, 'Record the consultation outcome.');
  if (visit.decision === 'today' || visit.decision === 'later') validatePlan(visit);
  if (visit.decision === 'declined' || visit.decision === 'deferred' || visit.decision === 'prevention') {
    ensure(visit.decisionNote, 'Document the reason or preventive advice.');
  }
  if (visit.decision === 'today') {
    ensure(visit.treatmentStartedAt, 'Start treatment before signing.');
    ensure(visit.actual.length && visit.actual.every((line) => line.result) && visit.outcome,
      'Record each procedure and its result, then select treatment progress.');
  } else {
    ensure(!visit.actual.length && !visit.treatmentStartedAt, 'Only accepted same-day treatment can include performed procedures.');
  }
  if (visit.decision === 'later' || visit.outcome === 'ongoing' || visit.followUp) {
    ensure(visit.followUp?.date && visit.followUp.purpose, 'Add a proposed date and purpose for the next session.');
  }
}

function savePlan(store: DatabaseState, actor: Actor, appointment: Appointment, visit: ClinicalVisit, now: string) {
  if (visit.decision !== 'today' && visit.decision !== 'later') return;
  const existing = visit.planId ? resolvePlan(store, appointment, visit.planId) : undefined;
  ensure(!existing || existing.status !== 'completed', 'Choose an active plan or start a new one.');
  const previousVisits = existing ? (store.clinicalVisits ?? []).filter((row) =>
    row.planId === existing.id && row.appointmentId !== visit.appointmentId && row.signedAt && row.actual.length) : [];
  const sessions = previousVisits.length + Number(visit.decision === 'today');
  const completedServices = new Map<string, number>();
  const proposedServices = new Map<string, number>();
  const key = (row: VisitService) => `${row.serviceId}:${row.tooth || ''}`;
  for (const line of [...previousVisits.flatMap((row) => row.actual), ...visit.actual]) {
    completedServices.set(key(line), (completedServices.get(key(line)) ?? 0) + line.quantity);
  }
  for (const line of visit.planned) {
    proposedServices.set(key(line), (proposedServices.get(key(line)) ?? 0) + line.quantity);
  }
  if (visit.decision === 'today' && visit.outcome === 'completed') {
    ensure(sessions >= visit.sessionCount && [...proposedServices].every(([id, quantity]) =>
      (completedServices.get(id) ?? 0) >= quantity),
      'Complete the planned sessions and services before marking the plan complete.');
  }
  const fields = {
    title: visit.planTitle,
    status: (visit.decision === 'later' ? 'planned' : visit.outcome === 'completed' ? 'completed' : 'in_progress') as
      'planned' | 'completed' | 'in_progress',
    examFindings: visit.findings, diagnosis: visit.diagnosis, planSummary: visit.decisionNote,
    estimatedCost: visitServiceTotal(visit.planned), followUpDate: visit.followUp?.date, updatedAt: now,
    plannedSessions: visit.sessionCount,
  };
  const planId = existing?.id ?? generateId('tp');
  if (existing) Object.assign(existing, fields);
  else {
    store.treatmentPlans.unshift({
      ...fields, id: planId, clinicId: appointment.clinicId,
      code: `TP-W-${planId.slice(-8).toUpperCase()}`,
      patientId: appointment.patientId, dentistId: appointment.dentistId, createdAt: now, createdBy: actor.profile.id,
    });
  }
  visit.planId = planId;
  const existingItems = store.treatmentItems.filter((item) => item.treatmentPlanId === planId);
  const remaining = new Map(completedServices);
  visit.planned.forEach((line, orderIndex) => {
    const service = store.services.find((row) => row.id === line.serviceId)!;
    const left = remaining.get(key(line)) || 0;
    const completed = left >= line.quantity;
    remaining.set(key(line), Math.max(0, left - line.quantity));
    const item = existingItems.find((row) => row.orderIndex === orderIndex && row.serviceId === line.serviceId && row.toothNumber === line.tooth);
    const values = {
      clinicId: appointment.clinicId, treatmentPlanId: planId, title: service.name,
      toothNumber: line.tooth, serviceId: line.serviceId, cost: line.quantity * line.unitPrice,
      status: completed ? 'completed' as const : 'pending' as const, orderIndex,
      completedAt: completed ? item?.completedAt ?? now : undefined,
      scheduledDate: completed ? item?.scheduledDate ?? appointment.date : visit.followUp?.date,
    };
    if (item) Object.assign(item, values);
    else store.treatmentItems.push({ ...values, id: generateId('ti') });
  });

}

function makeInvoice(store: DatabaseState, actor: Actor, appointment: Appointment, visit: ClinicalVisit, now: string) {
  const total = visitServiceTotal(visit.actual);
  if (!total) return;
  const invoiceId = generateId('inv');
  store.invoices.unshift({
    id: invoiceId, clinicId: appointment.clinicId, code: `INV-W-${invoiceId.slice(-8).toUpperCase()}`,
    patientId: appointment.patientId, dentistId: appointment.dentistId, treatmentPlanId: visit.planId || undefined,
    items: visit.actual.map((line) => ({
      id: generateId('ii'), serviceId: line.serviceId,
      description: store.services.find((row) => row.id === line.serviceId)!.name + (line.tooth ? ` · FDI ${line.tooth}` : ''),
      quantity: line.quantity, unitPrice: line.unitPrice, total: Math.round(line.quantity * line.unitPrice * 100) / 100,
    })),
    totalAmount: total, discountAmount: 0, finalAmount: total, status: 'unpaid', isConfirmed: true,
    issueDate: getTodayISOInVN(), createdAt: now, updatedAt: now, createdBy: actor.profile.id,
  });
  visit.invoiceId = invoiceId;
}

function notifyDesk(store: DatabaseState, clinicId: string, notify: WorkNotify, title: string, message: string) {
  store.clinicMembers.filter((m) => m.clinicId === clinicId &&
    m.status === 'active' && (m.roleKey === 'receptionist' || m.roleKey === 'clinic_owner'))
    .forEach((m) => notify(clinicId, 'internal', title, message, '/doctor-workspace', m.profileId));
}

function createDeskRequest(store: DatabaseState, data: Omit<DeskRequest, 'id' | 'status' | 'createdAt'>) {
  const request: DeskRequest = { ...data, id: generateId('desk'), status: 'pending', createdAt: new Date().toISOString() };
  (store.deskRequests ??= []).unshift(request);
  return request;
}

export function checkDoctorAvailability(store: DatabaseState, clinicId: string, dentistId: string, date: string, start: string, end: string): string | undefined {
  const approved = store.deskRequests?.find((row) => row.kind === 'hours' && row.status === 'approved' &&
    row.clinicId === clinicId && row.dentistId === dentistId && row.date === date);
  if (approved && (start < approved.startTime! || end > approved.endTime!)) {
    return `Dentist is available ${approved.startTime}–${approved.endTime} on that date.`;
  }
}

function viewVisit(store: DatabaseState, actor: Actor, appointment: Appointment): VisitView {
  const patient = store.patients.find((p) => p.id === appointment.patientId && p.clinicId === appointment.clinicId);
  ensure(patient, 'Patient chart not found.', 404);
  const treating = canTreat(actor, appointment);
  const allowed = treating || isFrontDesk(actor);
  ensure(allowed, 'Visit access is restricted to the assigned dentist and front desk.', 403);
  const visit = getVisit(store, appointment);
  const invoice = visit?.invoiceId && store.invoices.find((row) => row.id === visit.invoiceId && row.clinicId === appointment.clinicId);
  return {
    appointment, patient: { id: patient.id, fullName: patient.fullName, code: patient.code },
    history: treating ? store.medicalHistories.find((h) => h.patientId === patient.id && h.clinicId === appointment.clinicId) ?? null : null,
    visit: visit && treating ? visit : null,
    plans: treating ? store.treatmentPlans.filter((p) => p.clinicId === appointment.clinicId &&
      p.patientId === patient.id && p.dentistId === appointment.dentistId) : [],
    planServices: treating ? Object.fromEntries(store.treatmentPlans.filter((p) => p.clinicId === appointment.clinicId &&
      p.patientId === patient.id && p.dentistId === appointment.dentistId).map((plan) => [
        plan.id,
        [...(store.clinicalVisits ?? [])].reverse().find((row) => row.planId === plan.id && row.signedAt)?.planned ??
        store.treatmentItems.filter((row) => row.treatmentPlanId === plan.id && row.clinicId === appointment.clinicId && row.serviceId)
          .map((row) => ({ serviceId: row.serviceId!, tooth: row.toothNumber, quantity: 1, unitPrice: row.cost })),
      ])) : {},
    assistants: treating ? store.clinicMembers.filter((row) => row.clinicId === appointment.clinicId &&
      row.status === 'active' && row.roleKey === 'dental_assistant').map((row) => ({
        id: row.id, name: store.profiles.find((p) => p.id === row.profileId)?.fullName ?? 'Dental assistant',
      })) : [],
    attachments: treating ? store.patientAttachments.filter((row) => row.clinicId === appointment.clinicId && row.patientId === patient.id) : [],
    dentalRecords: treating ? store.dentalRecords.filter((row) => row.clinicId === appointment.clinicId && row.patientId === patient.id) : [],
    services: treating ? store.services.filter((s) => s.clinicId === appointment.clinicId) : [],
    canTreat: treating, canCheckout: isFrontDesk(actor),
    invoice: invoice && (treating || canBill(actor)) ? {
      id: invoice.id, status: invoice.status, finalAmount: invoice.finalAmount, balance: calculateInvoiceBalance(invoice, store.payments),
    } : null,
  };
}

export function installDoctorWorkflow(router: Router, authenticated: RequestHandler, audit: WorkAudit, notify: WorkNotify) {
  function handler(run: WorkHandler): RequestHandler {
    return (req, res, next) => {
      try {
        const actor = (req as Request & { auth?: WorkflowActor }).auth;
        ensure(actor?.clinic && actor.member?.status === 'active' && actor.profile.emailVerified,
          'An active verified clinic membership is required.', 403);
        res.json(run(actor as Actor, req, getStore()));
      } catch (error) {
        if (error instanceof WorkflowError) res.status(error.status).json({ error: error.message });
        else next(error);
      }
    };
  }

  router.get('/workflow', authenticated, handler((actor, _req, store): DoctorWorkspace => {
    const clinicId = actor.clinic.id;
    const desk = isFrontDesk(actor);
    ensure(desk || isClinician(actor), 'Doctor workspace is restricted.', 403);
    const today = getTodayISOInVN();
    const patientName = (id?: string) => store.patients.find((p) => p.id === id && p.clinicId === clinicId)?.fullName ?? 'Patient';
    const scoped = store.appointments.filter((a) => a.clinicId === clinicId && !a.archivedAt &&
      (desk || a.dentistId === actor.member.id));
    return {
      today,
      appointments: scoped.filter((a) => a.status !== 'cancelled' && a.status !== 'no_show')
        .map((a) => ({ ...a, patientName: patientName(a.patientId), serviceName: store.services.find((s) => s.id === a.serviceId)?.name ?? 'Visit' }))
        .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime)),
      patients: store.patients.filter((p) => p.clinicId === clinicId && p.status === 'active' &&
        canAccessPatient(store, actor, p.id)).map(({ id, fullName, code }) => ({ id, fullName, code })),
      plans: store.treatmentPlans.filter((p) => p.clinicId === clinicId &&
        (desk || p.dentistId === actor.member.id) && (p.status === 'in_progress' || p.status === 'follow_up' || Boolean(p.followUpDate)))
        .map((p) => ({ ...p, patientName: patientName(p.patientId) })),
      deskRequests: (store.deskRequests ?? []).filter((r) => r.clinicId === clinicId && (desk || r.dentistId === actor.member.id))
        .map((r) => ({ ...r, patientName: r.patientId ? patientName(r.patientId) : undefined,
          dentistName: store.profiles.find((p) => p.id === store.clinicMembers.find((m) => m.id === r.dentistId)?.profileId)?.fullName })),
      followUps: (store.careFollowUps ?? []).filter((f) => f.clinicId === clinicId && (desk || f.dentistId === actor.member.id))
        .map((f) => ({ ...f, patientName: patientName(f.patientId) })),
      checkouts: desk ? scoped.filter((a) => a.status === 'awaiting_checkout').map(({ id, date, startTime, status, patientId }) => {
        const invoice = store.invoices.find((i) => i.id === getVisit(store, { id, clinicId })?.invoiceId);
        return { id, date, startTime, status, patientName: patientName(patientId), balance: invoice ? calculateInvoiceBalance(invoice, store.payments) : 0 };
      }) : [],
      canManageDesk: desk,
    };
  }));

  router.get('/workflow/visits/:id', authenticated, handler((actor, req, store) =>
    viewVisit(store, actor, getAppointment(store, actor, String(req.params.id)))));

  router.post('/workflow/visits/:id/:action', authenticated, handler((actor, req, store) => {
    const appointment = getAppointment(store, actor, String(req.params.id));
    const action = String(req.params.action);
    const existing = getVisit(store, appointment);
    const now = new Date().toISOString();
    if (action === 'checkout') {
      ensure(isFrontDesk(actor), 'Only front desk can check out a visit.', 403);
      ensure(existing?.signedAt, 'The dentist must sign the visit first.', 409);
      if (existing.checkoutAt) return viewVisit(store, actor, appointment);
      ensure(appointment.status === 'awaiting_checkout', 'This visit is not in the check-out queue.', 409);
      const invoice = store.invoices.find((i) => i.id === existing.invoiceId && i.clinicId === appointment.clinicId);
      ensure(!existing.invoiceId || (invoice && canBill(actor)), 'Billing access is required to check out this visit.', 403);
      ensure(!invoice || calculateInvoiceBalance(invoice, store.payments) === 0, 'Collect the balance before check-out.', 409);
      existing.checkoutAt = now;
      recordAppointmentStatus(store, actor, appointment, 'completed', 'Front desk checked out visit');
      audit(actor, 'appointments', 'CHECK_OUT_VISIT', 'appointment', appointment.id, 'Front desk completed check-out.');
    } else {
      ensure(canTreat(actor, appointment), 'Only the assigned dentist can document this visit.', 403);
      if (action === 'start') {
        ensure(appointment.status === 'arrived' || (appointment.status === 'in_progress' && !existing) ||
          (Boolean(existing) && appointment.status === 'in_progress'), 'Ask front desk to check in this patient first.', 409);
        if (!existing) {
          (store.clinicalVisits ??= []).push({
            ...emptyVisitDraft(), appointmentId: appointment.id, clinicId: appointment.clinicId,
            dentistId: appointment.dentistId, patientId: appointment.patientId, openedAt: now, updatedAt: now, amendments: [],
          });
          recordAppointmentStatus(store, actor, appointment, 'in_progress', 'Dentist started examination');
          audit(actor, 'treatments', 'START_EXAM', 'clinical_visit', appointment.id, 'Examination started.');
        }
      } else {
        ensure(existing, 'Start the examination first.', 409);
        if (action === 'amend') {
          ensure(existing.signedAt, 'Save a draft until the visit is signed.', 409);
          const body = intoRecord(req.body);
          const reason = readString(body.reason);
          const diagnosis = readString(body.diagnosis), conclusion = readString(body.conclusion);
          const instructions = readString(body.instructions), prescription = readString(body.prescription);
          ensure(reason && diagnosis && conclusion && instructions, 'Enter an amendment reason and complete the clinical fields.');
          existing.amendments.push({ at: now, by: actor.profile.fullName, reason, previous: {
            diagnosis: existing.diagnosis, conclusion: existing.conclusion,
            instructions: existing.instructions, prescription: existing.prescription,
          } });
          Object.assign(existing, { diagnosis, conclusion, instructions, prescription, updatedAt: now });
          audit(actor, 'treatments', 'AMEND_VISIT', 'clinical_visit', appointment.id, 'Signed clinical documentation amended.');
        } else {
          if (action === 'sign' && existing.signedAt) return viewVisit(store, actor, appointment);
          ensure(!existing.signedAt && appointment.status === 'in_progress', 'This visit has been signed or is closed.', 409);
          const body = intoRecord(req.body);
          ensure(body.version === existing.updatedAt, 'The visit has changed. Reload before saving.', 409);
          const draft = readDraft(store, appointment, body.draft);
          const updated: ClinicalVisit = { ...existing, ...draft, updatedAt: now };
          if (action === 'start-treatment') {
            ensure(draft.decision === 'today', 'Record acceptance of same-day treatment first.');
            validatePlan(draft);
            ensure(draft.diagnosis && (!draft.testsNeeded || (draft.testOrder && (draft.testResult || draft.resultAttachmentIds.length))),
              'Record the diagnosis and any required test results first.');
            updated.treatmentStartedAt = existing.treatmentStartedAt ?? now;
          } else if (action === 'sign') {
            validateSign(updated);
            savePlan(store, actor, appointment, updated, now);
            makeInvoice(store, actor, appointment, updated, now);
            updated.signedAt = now;
            updated.signedBy = actor.profile.id;
            updated.signedByName = actor.profile.fullName;
            updated.dentalSnapshot = store.dentalRecords
              .filter((row) => row.clinicId === appointment.clinicId && row.patientId === appointment.patientId)
              .map((row) => ({ ...row }));
            if (updated.followUp) createDeskRequest(store, {
              clinicId: appointment.clinicId, dentistId: appointment.dentistId, patientId: appointment.patientId,
              visitId: appointment.id, kind: 'book', ...updated.followUp,
            });
            recordAppointmentStatus(store, actor, appointment, 'awaiting_checkout', 'Clinical sign-off and front desk handover');
            notifyDesk(store, appointment.clinicId, notify, 'Visit ready for check-out', 'Review the signed visit, charges and any booking request.');
            audit(actor, 'treatments', 'SIGN_VISIT', 'clinical_visit', appointment.id, 'Clinical visit signed and handed to front desk.');
          } else ensure(action === 'save', 'Unknown visit action.', 404);
          Object.assign(existing, updated);
        }
      }
    }
    saveStore();
    return viewVisit(store, actor, appointment);
  }));

  router.post('/workflow/requests', authenticated, handler((actor, req, store) => {
    ensure(isClinician(actor), 'Only a dentist can submit a schedule request.', 403);
    const body = intoRecord(req.body);
    const kind = body.kind;
    ensure(kind === 'reschedule' || kind === 'hours', 'Select a schedule request type.');
    const purpose = readString(body.purpose);
    ensure(purpose, 'Enter a reason for the request.');
    const date = dateField(body.date, getTodayISOInVN());
    const startTime = timeField(body.startTime);
    const endTime = timeField(body.endTime);
    ensure(startTime < endTime, 'End time must come after start time.');
    const appointment = kind === 'reschedule' ? getAppointment(store, actor, readString(body.appointmentId, 100)) : null;
    ensure(!appointment || appointment.status === 'pending' || appointment.status === 'confirmed', 'Only upcoming, unchecked-in visits can be moved.', 409);
    if (kind === 'reschedule') ensure(appointment, 'Select an appointment.');
    const dentistId = appointment?.dentistId ?? actor.member.id;
    ensure(!(store.deskRequests ?? []).some((r) => r.clinicId === actor.clinic.id && r.dentistId === dentistId &&
      r.status === 'pending' && r.kind === kind && (appointment ? r.appointmentId === appointment.id : r.date === date)),
      'A request is already pending.', 409);
    const request = createDeskRequest(store, {
      clinicId: actor.clinic.id, dentistId, kind, appointmentId: appointment?.id, patientId: appointment?.patientId,
      date, startTime, endTime, purpose,
    });
    notifyDesk(store, actor.clinic.id, notify, 'Schedule change requested', 'Review the date, availability and reason in the front desk queue.');
    saveStore();
    return { request };
  }));

  router.post('/workflow/requests/:id', authenticated, handler((actor, req, store) => {
    ensure(isFrontDesk(actor), 'Only front desk can review schedule requests.', 403);
    const request = store.deskRequests?.find((r) => r.id === req.params.id && r.clinicId === actor.clinic.id);
    ensure(request, 'Schedule request not found.', 404);
    const body = intoRecord(req.body);
    ensure(body.decision === 'approved' || body.decision === 'declined', 'Select a decision.');
    if (request.status === body.decision) return { request };
    ensure(request.status === 'pending', 'This request was already reviewed.', 409);
    const resolution = readString(body.resolution);
    if (body.decision === 'declined') ensure(resolution, 'Enter the reason for declining.');
    else if (request.kind === 'book') {
      const booked = getAppointment(store, actor, readString(body.appointmentId, 100));
      ensure(booked.patientId === request.patientId && booked.dentistId === request.dentistId &&
        booked.isFollowUp && (!request.visitId || booked.id !== request.visitId) && booked.date >= getTodayISOInVN() &&
        ['pending', 'confirmed'].includes(booked.status), 'Link an upcoming follow-up appointment for this patient and dentist.');
      request.bookedAppointmentId = booked.id;
    } else if (request.kind === 'reschedule') {
      const appointment = getAppointment(store, actor, request.appointmentId!);
      ensure(appointment.dentistId === request.dentistId && ['pending', 'confirmed'].includes(appointment.status), 'This appointment can no longer be moved.', 409);
      ensure(request.date >= getTodayISOInVN(), 'This requested date has passed.', 409);
      const conflict = checkDoctorAvailability(store, actor.clinic.id, request.dentistId, request.date, request.startTime!, request.endTime!);
      ensure(!conflict, conflict || '', 409);
      const check = validateAppointmentSchedule({
        clinicId: actor.clinic.id, date: request.date, startTime: request.startTime!, endTime: request.endTime!,
        dentistId: request.dentistId, chairId: appointment.chairId, excludeAppointmentId: appointment.id,
      }, store.appointments, store.workingHours.filter((w) => w.clinicId === actor.clinic.id),
        store.clinicSettings.find((s) => s.clinicId === actor.clinic.id)?.holidays ?? []);
      ensure(check.ok, check.message ?? 'The time slot is unavailable.', 409);
      const old = `${appointment.date} ${appointment.startTime}–${appointment.endTime}`;
      const next = `${request.date} ${request.startTime}–${request.endTime}`;
      Object.assign(appointment, { date: request.date, startTime: request.startTime, endTime: request.endTime, updatedAt: new Date().toISOString() });
      store.appointmentHistory.push({
        id: generateId('ah'), clinicId: request.clinicId, appointmentId: appointment.id,
        action: 'Front desk approved requested reschedule', previousValue: old, newValue: next,
        changedBy: actor.profile.id, changedByName: actor.profile.fullName, createdAt: new Date().toISOString(),
      });
    } else {
      ensure(request.date >= getTodayISOInVN(), 'This requested date has passed.', 409);
      ensure(!store.appointments.some((a) => a.clinicId === request.clinicId && a.dentistId === request.dentistId &&
        a.date === request.date && !a.archivedAt && !['cancelled', 'no_show'].includes(a.status) &&
        (a.startTime < request.startTime! || a.endTime > request.endTime!)),
        'Reschedule appointments outside the proposed working hours first.', 409);
    }
    Object.assign(request, { status: body.decision, resolvedAt: new Date().toISOString(), resolvedBy: actor.profile.id, resolution });
    const dentist = store.clinicMembers.find((m) => m.id === request.dentistId);
    if (dentist) notify(request.clinicId, 'internal', 'Schedule request reviewed',
      `Front desk ${request.status} the request.`, '/doctor-workspace', dentist.profileId);
    audit(actor, 'appointments', 'REVIEW_SCHEDULE_REQUEST', 'desk_request', request.id, `Front desk ${request.status} request.`);
    saveStore();
    return { request };
  }));

  router.post('/workflow/follow-ups', authenticated, handler((actor, req, store) => {
    ensure(isClinician(actor), 'Only a dentist can record follow-up care.', 403);
    const body = intoRecord(req.body);
    const patientId = readString(body.patientId, 100);
    ensure(canAccessPatient(store, actor, patientId), 'Patient not found.', 404);
    const issue = readString(body.issue), guidance = readString(body.guidance);
    ensure(guidance, 'Record the monitoring plan or patient guidance.');
    const date = dateField(body.date, getTodayISOInVN());
    const planId = readString(body.treatmentPlanId, 100);
    const plan = planId ? store.treatmentPlans.find((p) => p.id === planId && p.patientId === patientId &&
      p.clinicId === actor.clinic.id && (actor.member.roleKey === 'clinic_owner' || p.dentistId === actor.member.id)) : undefined;
    ensure(!planId || plan, 'Select an assigned treatment plan.');
    const dentistId = plan?.dentistId ?? actor.member.id;
    let requestId: string | undefined;
    if (body.early === true) {
      ensure(issue, 'Record the reported issue before requesting an earlier appointment.');
      requestId = createDeskRequest(store, {
        clinicId: actor.clinic.id, dentistId, patientId, date, kind: 'book', purpose: 'Earlier follow-up requested by dentist',
      }).id;
      notifyDesk(store, actor.clinic.id, notify, 'Earlier follow-up requested', 'Review the new booking request.');
    }
    const followUp = {
      id: generateId('follow'), clinicId: actor.clinic.id, dentistId, patientId, treatmentPlanId: planId || undefined,
      date, issue, guidance, status: 'pending' as const, createdAt: new Date().toISOString(), requestId,
    };
    (store.careFollowUps ??= []).unshift(followUp);
    saveStore();
    return { followUp };
  }));

  router.post('/workflow/follow-ups/:id/complete', authenticated, handler((actor, req, store) => {
    ensure(isClinician(actor), 'Only a dentist can complete follow-up care.', 403);
    const followUp = store.careFollowUps?.find((row) => row.id === req.params.id && row.clinicId === actor.clinic.id &&
      (actor.member.roleKey === 'clinic_owner' || row.dentistId === actor.member.id));
    ensure(followUp, 'Follow-up not found.', 404);
    followUp.status = 'done';
    saveStore();
    return { followUp };
  }));
}
