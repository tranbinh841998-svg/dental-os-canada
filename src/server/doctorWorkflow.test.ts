import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import apiRouter from './routes.ts';
import { DEMO_PASSWORD, getStore, withStoreContext, type StoreContext } from './store.ts';
import { emptyVisitDraft, type DeskRequest, type DoctorWorkspace, type VisitDraft, type VisitView } from '../shared/doctorWorkflow.ts';
import { getTodayISOInVN } from '../shared/scheduling.ts';
import type { Appointment } from '../shared/types.ts';

test('Doctor and front desk complete the five Lucidchart workflows through the API', async (t) => {
  const context: StoreContext = {
    backend: {
      readState: () => undefined,
      writeState: () => undefined,
      readAttachment: () => undefined,
      writeAttachment: () => undefined,
    },
  };
  const state = withStoreContext(context, getStore);
  const seed = state.appointments.find((row) => row.id === 'appt-03')!;
  const monday = new Date(getTodayISOInVN() + 'T00:00:00Z');
  monday.setUTCDate(monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7 || 7) + 7);
  const date = monday.toISOString().slice(0, 10);
  const tomorrow = new Date(monday);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const next = tomorrow.toISOString().slice(0, 10);
  seed.date = date;
  seed.status = 'confirmed';
  const second: Appointment = { ...seed, id: 'visit-next', date: next, status: 'arrived' };
  state.appointments.push(second);

  const app = express();
  app.use(express.json());
  app.use((_req, _res, nextHandler) => withStoreContext(context, nextHandler));
  app.use('/api', apiRouter);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api`;

  async function call<T>(
    path: string, token = '', body?: unknown, expected = 200, method = body === undefined ? 'GET' : 'POST',
  ): Promise<T> {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(json)}`);
    return json as T;
  }
  const login = async (email: string) => (await call<{ token: string }>('/auth/login', '', { email, password: DEMO_PASSWORD })).token;
  const dentist = await login('dr.chen@dentalos.ca');
  const frontDesk = await login('frontdesk@dentalos.ca');
  const owner = await login('dr.vance@dentalos.ca');
  const assistant = await login('assistant@dentalos.ca');
  const withDraft = (view: VisitView, draft: VisitDraft) => ({ draft, version: view.visit!.updatedAt });
  const service = state.services.find((row) => row.id === seed.serviceId)!;
  const proposed = { serviceId: service.id, tooth: '16', quantity: 1, unitPrice: 125 };
  const initialDraft: VisitDraft = {
    ...emptyVisitDraft(),
    reason: 'Review requested by patient', symptoms: 'Synthetic symptom', findings: 'Synthetic finding',
    diagnosis: 'Synthetic diagnosis', conclusion: 'Visit documented', instructions: 'Discussed return instructions',
    decisionNote: 'Discussed the options and recorded the patient’s decision.', prescription: '',
  };
  let planId = '';

  await t.test('verifies membership, limits patient charts and lists only assigned visits', async () => {
    const dashboard = await call<{ kpis: { upcomingRecallsCount: number } }>('/dashboard', dentist);
    assert(dashboard.kpis.upcomingRecallsCount >= 1);
    const workspace = await call<DoctorWorkspace>('/workflow', dentist);
    assert(workspace.appointments.every((row) => row.dentistId === seed.dentistId));
    assert(!workspace.patients.some((row) => row.id === 'pat-01'));
    assert.equal((await call<{ patient: { id: string } }>('/patients/pat-03', dentist)).patient.id, seed.patientId);

    const { invitation } = await call<{ invitation: { token: string } }>('/staff/invitations', owner,
      { email: 'dentist-review@example.test', fullName: 'Review Dentist', roleKey: 'dentist' }, 201);
    const { token } = await call<{ token: string }>('/auth/accept-invitation', '', {
      token: invitation.token, fullName: 'Review Dentist', phone: '5550100', password: 'reviewPassword2026',
    });
    assert.equal((await call<DoctorWorkspace>('/workflow', token)).patients.length, 0);
    const reset = await call<{ demoResetToken: string }>('/auth/forgot-password', '', { email: 'dentist-review@example.test' });
    await call('/auth/reset-password', '', { token: reset.demoResetToken, newPassword: 'newReviewPassword2026' });
    const profile = state.profiles.find((row) => row.email === 'dentist-review@example.test')!;
    profile.isActive = false;
    await call('/auth/login', '', { email: profile.email, password: 'newReviewPassword2026' }, 403);
  });

  await t.test('saves a draft awaiting diagnostics, records FDI and verifies treatment and sign-off', async () => {
    const path = '/workflow/visits/' + seed.id;
    await call(path + '/start', dentist, {}, 409);
    await call('/appointments/' + seed.id, frontDesk, { status: 'arrived' }, 200, 'PUT');
    let view = await call<VisitView>(path + '/start', dentist, {});
    assert.equal(view.appointment.status, 'in_progress');
    assert(view.history);
    const draft: VisitDraft = {
      ...initialDraft, testsNeeded: true, testOrder: 'Review the radiograph',
      decision: 'today', planTitle: 'Two scheduled sessions', sessionCount: 2,
      planned: [{ ...proposed, quantity: 2 }], assistantId: 'mem-assistant-04',
    };
    const assistantMember = state.clinicMembers.find((m) => m.roleKey === 'dental_assistant')!;
    draft.assistantId = assistantMember.id;
    view = await call<VisitView>(path + '/save', dentist, withDraft(view, draft));
    assert.equal((await call<VisitView>(path, dentist)).visit?.testOrder, draft.testOrder);
    await call(path + '/sign', dentist, withDraft(view, draft), 400);
    await call(`/patients/${seed.patientId}/dental-records`, dentist,
      { dentition: 'permanent', toothNumber: '16', condition: 'monitor', notes: 'Synthetic FDI entry' }, 200, 'PUT');
    const { attachment } = await call<{ attachment: { id: string } }>(`/patients/${seed.patientId}/attachments`, dentist,
      { title: 'Synthetic X-ray placeholder', category: 'xray', fileName: 'placeholder.pdf', mimeType: 'application/pdf', base64Data: 'JVBERi0xLjQ=' }, 201);
    draft.resultAttachmentIds = [attachment.id];
    view = await call<VisitView>(path + '/start-treatment', dentist, withDraft(view, draft));
    assert(view.visit?.treatmentStartedAt);
    draft.actual = [{ ...proposed, result: 'Synthetic completed step' }];
    draft.followUp = { date: next, purpose: 'Complete second session' };
    draft.outcome = 'completed';
    await call(path + '/sign', dentist, withDraft(view, draft), 400);
    draft.outcome = 'ongoing';
    view = await call<VisitView>(path + '/sign', dentist, withDraft(view, draft));
    assert.equal(view.appointment.status, 'awaiting_checkout');
    assert.equal(view.invoice?.balance, 125);
    assert(view.visit?.signedByName);
    assert(view.visit?.dentalSnapshot?.some((row) => row.toothNumber === '16'));
    planId = view.visit!.planId;
    const repeated = await call<VisitView>(path + '/sign', dentist, withDraft(view, draft));
    assert.equal(repeated.invoice?.id, view.invoice?.id);
    assert.equal(state.deskRequests?.filter((row) => row.visitId === seed.id).length, 1);
    await call(path + '/checkout', frontDesk, {}, 409);
    await call('/finance/payments', frontDesk, { invoiceId: view.invoice!.id, amount: 125, method: 'card' }, 201);
    const checkout = await call<VisitView>(path + '/checkout', frontDesk, {});
    assert.equal(checkout.appointment.status, 'completed');
    assert.equal(checkout.visit, null);
    const signed = await call<VisitView>(path + '/amend', dentist, {
      reason: 'Spelling correction', diagnosis: initialDraft.diagnosis, conclusion: 'Corrected entry',
      instructions: initialDraft.instructions, prescription: '',
    });
    assert.equal(signed.visit?.amendments[0].previous.conclusion, initialDraft.conclusion);
    assert.equal(signed.visit?.invoiceId, view.invoice?.id);
    await call(path + '/amend', assistant, {}, 403);

    const secondPath = '/workflow/visits/' + second.id;
    let secondView = await call<VisitView>(secondPath + '/start', dentist, {});
    const secondDraft = { ...draft, planId, outcome: 'completed' as const, followUp: null, testsNeeded: false, resultAttachmentIds: [] };
    secondView = await call<VisitView>(secondPath + '/start-treatment', dentist, withDraft(secondView, secondDraft));
    const final = await call<VisitView>(secondPath + '/sign', dentist, withDraft(secondView, secondDraft));
    assert.equal(final.plans.find((p) => p.id === planId)?.status, 'completed');
  });

  await t.test('records prevention, refusal, deferral and treatment scheduled for another visit', async () => {
    const outcomes = ['prevention', 'declined', 'deferred', 'later'] as const;
    for (const decision of outcomes) {
      const appointment: Appointment = { ...seed, id: 'branch-' + decision, date: next, status: 'arrived' };
      state.appointments.push(appointment);
      const path = '/workflow/visits/' + appointment.id;
      const view = await call<VisitView>(path + '/start', dentist, {});
      const draft: VisitDraft = {
        ...initialDraft, decision,
        ...(decision === 'later' ? { planTitle: 'Book the treatment', planned: [proposed], followUp: { date: next, purpose: 'Start treatment' } } : {}),
      };
      const final = await call<VisitView>(path + '/sign', dentist, withDraft(view, draft));
      assert.equal(final.visit?.decision, decision);
      assert.equal(final.invoice, null);
      assert.equal((await call<VisitView>(path + '/checkout', frontDesk, {})).appointment.status, 'completed');
    }
  });

  await t.test('routes reschedules, hours and early follow-up to front desk with conflict checks', async () => {
    const upcoming = state.appointments.find((row) => row.id === 'appt-08')!;
    const { request: invalidHours } = await call<{ request: DeskRequest }>('/workflow/requests', dentist,
      { kind: 'hours', date: upcoming.date, startTime: '08:30', endTime: '15:00', purpose: 'Proposed shorter shift' });
    await call('/workflow/requests/' + invalidHours.id, frontDesk, { decision: 'approved' }, 409);
    await call('/workflow/requests/' + invalidHours.id, frontDesk, { decision: 'declined', resolution: 'Existing appointment' });
    const { request } = await call<{ request: DeskRequest }>('/workflow/requests', dentist,
      { kind: 'reschedule', appointmentId: upcoming.id, date: next, startTime: '15:00', endTime: '16:00', purpose: 'Patient requests another time' });
    await call('/workflow/requests/' + request.id, frontDesk, { decision: 'approved' });
    assert.equal(upcoming.date, next);
    assert.equal(upcoming.startTime, '15:00');
    const { request: hours } = await call<{ request: DeskRequest }>('/workflow/requests', dentist,
      { kind: 'hours', date: next, startTime: '09:00', endTime: '17:00', purpose: 'Proposed shift' });
    await call('/workflow/requests/' + hours.id, frontDesk, { decision: 'approved' });
    await call('/appointments', frontDesk, {
      date: next, startTime: '08:15', endTime: '08:45', patientId: seed.patientId,
      dentistId: seed.dentistId, serviceId: seed.serviceId, chairId: seed.chairId,
    }, 409);
    const { followUp } = await call<{ followUp: { id: string; requestId: string } }>('/workflow/follow-ups', dentist, {
      patientId: seed.patientId, treatmentPlanId: planId, date: next, issue: 'Patient reports a concern',
      guidance: 'Assessment recorded and earlier visit requested', early: true,
    });
    const { appointment } = await call<{ appointment: Appointment }>('/appointments', frontDesk, {
      deskRequestId: followUp.requestId, patientId: seed.patientId, dentistId: seed.dentistId,
      serviceId: seed.serviceId, chairId: seed.chairId, date: next, startTime: '14:00', endTime: '14:30',
    }, 201);
    assert.equal(appointment.isFollowUp, true);
    assert.equal(state.deskRequests?.find((r) => r.id === followUp.requestId)?.bookedAppointmentId, appointment.id);
    await call('/workflow/follow-ups/' + followUp.id + '/complete', dentist, {});
    const routine = await call<{ followUp: { id: string; requestId?: string } }>('/workflow/follow-ups', dentist, {
      patientId: seed.patientId, date: getTodayISOInVN(), guidance: 'Routine follow-up', early: false,
    });
    assert.equal(routine.followUp.requestId, undefined);
    const reminders = async () => (await call<{ notifications: Array<{ id: string; type: string }> }>('/notifications', dentist))
      .notifications.filter((row) => row.type === 'follow_up_due').map((row) => row.id);
    const first = await reminders();
    assert(first.length > 0);
    assert.deepEqual(await reminders(), first);
  });
});
