import type { Appointment, DentalService, DentalRecord, Invoice, MedicalHistory, Patient, PatientAttachment, TreatmentPlan } from './types';

export type TreatmentDecision = 'prevention' | 'declined' | 'deferred' | 'later' | 'today';
export type ConsultationOutcome = 'ongoing' | 'completed';

export interface VisitService {
  serviceId: string;
  tooth?: string;
  quantity: number;
  unitPrice: number;
  result?: string;
}

export interface VisitDraft {
  reason: string;
  symptoms: string;
  findings: string;
  diagnosis: string;
  conclusion: string;
  testsNeeded: boolean;
  testOrder: string;
  testResult: string;
  resultAttachmentIds: string[];
  decision: TreatmentDecision | '';
  decisionNote: string;
  planTitle: string;
  planId: string;
  assistantId: string;
  sessionCount: number;
  planned: VisitService[];
  actual: VisitService[];
  outcome: ConsultationOutcome | '';
  instructions: string;
  prescription: string;
  followUp: { date: string; purpose: string } | null;
}

export interface ClinicalVisit extends VisitDraft {
  appointmentId: string;
  clinicId: string;
  patientId: string;
  dentistId: string;
  openedAt: string;
  updatedAt: string;
  treatmentStartedAt?: string;
  signedAt?: string;
  signedBy?: string;
  signedByName?: string;
  invoiceId?: string;
  dentalSnapshot?: DentalRecord[];
  checkoutAt?: string;
  amendments: Array<{
    at: string;
    by: string;
    reason: string;
    previous: Pick<VisitDraft, 'diagnosis' | 'conclusion' | 'instructions' | 'prescription'>;
  }>;
}

export interface DeskRequest {
  id: string;
  clinicId: string;
  dentistId: string;
  kind: 'book' | 'reschedule' | 'hours';
  patientId?: string;
  appointmentId?: string;
  visitId?: string;
  date: string;
  startTime?: string;
  endTime?: string;
  purpose: string;
  status: 'pending' | 'approved' | 'declined';
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolution?: string;
  bookedAppointmentId?: string;
}

export interface CareFollowUp {
  id: string;
  clinicId: string;
  patientId: string;
  dentistId: string;
  treatmentPlanId?: string;
  date: string;
  issue: string;
  guidance: string;
  status: 'pending' | 'done';
  createdAt: string;
  requestId?: string;
  remindedAt?: string;
}

export interface VisitView {
  appointment: Appointment;
  patient: Pick<Patient, 'id' | 'fullName' | 'code'>;
  history: MedicalHistory | null;
  visit: ClinicalVisit | null;
  services: DentalService[];
  plans: TreatmentPlan[];
  planServices: Record<string, VisitService[]>;
  attachments: PatientAttachment[];
  assistants: Array<{ id: string; name: string }>;
  dentalRecords: DentalRecord[];
  canTreat: boolean;
  canCheckout: boolean;
  invoice: (Pick<Invoice, 'id' | 'status' | 'finalAmount'> & { balance: number }) | null;
}

export interface DoctorWorkspace {
  today: string;
  appointments: Array<Appointment & { patientName: string; serviceName: string }>;
  patients: Array<Pick<Patient, 'id' | 'fullName' | 'code'>>;
  plans: Array<TreatmentPlan & { patientName: string }>;
  deskRequests: Array<DeskRequest & { patientName?: string; dentistName?: string }>;
  followUps: Array<CareFollowUp & { patientName: string }>;
  checkouts: Array<Pick<Appointment, 'id' | 'date' | 'startTime' | 'status'> & { patientName: string; balance: number }>;
  canManageDesk: boolean;
}

export function emptyVisitDraft(): VisitDraft {
  return {
    reason: '', symptoms: '', findings: '', diagnosis: '', conclusion: '',
    testsNeeded: false, testOrder: '', testResult: '', resultAttachmentIds: [],
    decision: '', decisionNote: '', planTitle: '', planId: '', assistantId: '', sessionCount: 1,
    planned: [], actual: [], outcome: '', instructions: '', prescription: '', followUp: null,
  };
}

export function visitServiceTotal(services: VisitService[]): number {
  return Math.round(services.reduce((sum, row) => sum + row.quantity * row.unitPrice, 0) * 100) / 100;
}
