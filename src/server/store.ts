import fs from 'fs';
import path from 'path';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Readable } from 'node:stream';
import type {
  Appointment,
  AppointmentHistory,
  AuditLog,
  Clinic,
  ClinicInvitation,
  ClinicMember,
  ClinicSetting,
  DentalChair,
  DentalRecord,
  DentalService,
  Expense,
  Invoice,
  MedicalHistory,
  ModuleKey,
  NotificationItem,
  Patient,
  PatientAttachment,
  Payment,
  PermissionAction,
  Profile,
  RoleDefinition,
  RoleKey,
  RolePermissionRecord,
  TreatmentItem,
  TreatmentPlan,
  WorkingHour,
} from '../shared/types.ts';
import {
  ALL_MODULES,
  DEFAULT_PERMISSION_MATRIX,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
} from '../shared/rbac.ts';
import { getTodayISOInVN } from '../shared/scheduling.ts';
import type { CareFollowUp, ClinicalVisit, DeskRequest } from '../shared/doctorWorkflow.ts';
import { hashPassword } from './crypto.ts';

export interface StoredProfile extends Profile {
  passwordHash: string;
  verificationCode?: string;
  verificationExpiresAt?: string;
  verificationAttempts?: number;
  verificationSentAt?: string;
  resetRequestedAt?: string;
  googleSubject?: string;
  resetToken?: string;
  resetTokenExpiresAt?: string;
}

export interface DatabaseState {
  profiles: StoredProfile[];
  clinics: Clinic[];
  clinicSettings: ClinicSetting[];
  clinicMembers: ClinicMember[];
  roles: RoleDefinition[];
  rolePermissions: RolePermissionRecord[];
  clinicInvitations: ClinicInvitation[];
  workingHours: WorkingHour[];
  dentalChairs: DentalChair[];
  services: DentalService[];
  patients: Patient[];
  medicalHistories: MedicalHistory[];
  appointments: Appointment[];
  appointmentHistory: AppointmentHistory[];
  treatmentPlans: TreatmentPlan[];
  treatmentItems: TreatmentItem[];
  dentalRecords: DentalRecord[];
  patientAttachments: PatientAttachment[];
  invoices: Invoice[];
  payments: Payment[];
  expenses: Expense[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  clinicalVisits?: ClinicalVisit[];
  deskRequests?: DeskRequest[];
  careFollowUps?: CareFollowUp[];
}

export interface StoreBackend {
  readState(): DatabaseState | undefined;
  writeState(state: DatabaseState): void;
  readAttachment(key: string): Uint8Array | undefined;
  writeAttachment(key: string, data: Uint8Array): void;
}

export interface StoreContext {
  backend: StoreBackend;
  state?: DatabaseState;
}

const storeContext = new AsyncLocalStorage<StoreContext>();

export function withStoreContext<T>(context: StoreContext, run: () => T): T {
  return storeContext.run(context, run);
}

export const DATA_DIR = path.resolve(process.cwd(), '.data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_FILE = path.resolve(DATA_DIR, 'dental-os-store.json');

export const DEMO_PASSWORD = 'DentalOS@2026';

export const PRESET_DENTAL_SERVICES: Array<{
  code: string;
  name: string;
  category: string;
  durationMinutes: number;
  price: number;
}> = [
  { code: 'SRV-01', name: 'General Consultation', category: 'Diagnostics', durationMinutes: 30, price: 110 },
  { code: 'SRV-02', name: 'Scaling & Polishing', category: 'Preventive Hygiene', durationMinutes: 45, price: 210 },
  { code: 'SRV-03', name: 'Composite Restoration', category: 'General Dentistry', durationMinutes: 45, price: 240 },
  { code: 'SRV-04', name: 'Simple Extraction', category: 'Oral Surgery', durationMinutes: 45, price: 290 },
  { code: 'SRV-05', name: 'Root Canal Therapy', category: 'Endodontics', durationMinutes: 60, price: 950 },
  { code: 'SRV-06', name: 'Orthodontic Braces', category: 'Orthodontics', durationMinutes: 60, price: 5400 },
  { code: 'SRV-07', name: 'Porcelain Crown', category: 'Prosthodontics', durationMinutes: 60, price: 1350 },
  { code: 'SRV-08', name: 'Dental Implant', category: 'Implantology', durationMinutes: 90, price: 3200 },
  { code: 'SRV-09', name: 'In-Office Whitening', category: 'Cosmetic Dentistry', durationMinutes: 60, price: 420 },
];

export function buildDefaultWorkingHours(clinicId: string, nowIso: string): WorkingHour[] {
  const days = [
    { dayOfWeek: 1, dayLabel: 'Monday', isOpen: true },
    { dayOfWeek: 2, dayLabel: 'Tuesday', isOpen: true },
    { dayOfWeek: 3, dayLabel: 'Wednesday', isOpen: true },
    { dayOfWeek: 4, dayLabel: 'Thursday', isOpen: true },
    { dayOfWeek: 5, dayLabel: 'Friday', isOpen: true },
    { dayOfWeek: 6, dayLabel: 'Saturday', isOpen: true },
    { dayOfWeek: 0, dayLabel: 'Sunday', isOpen: false },
  ];
  return days.map((d) => ({
    id: `wh-${clinicId}-${d.dayOfWeek}`,
    clinicId,
    dayOfWeek: d.dayOfWeek,
    dayLabel: d.dayLabel,
    isOpen: d.isOpen,
    openTime: '08:00',
    closeTime: '19:00',
    lunchStart: '12:00',
    lunchEnd: '13:30',
    updatedAt: nowIso,
  }));
}

export function buildDefaultRoleData(clinicId: string, nowIso: string): {
  roles: RoleDefinition[];
  rolePermissions: RolePermissionRecord[];
} {
  const roleKeys: RoleKey[] = ['clinic_owner', 'dentist', 'receptionist', 'dental_assistant'];
  const roles: RoleDefinition[] = roleKeys.map((key) => ({
    id: `role-${clinicId}-${key}`,
    clinicId,
    key,
    label: ROLE_LABELS[key],
    description: ROLE_DESCRIPTIONS[key],
  }));

  const rolePermissions: RolePermissionRecord[] = [];
  for (const roleKey of roleKeys) {
    for (const mod of ALL_MODULES) {
      rolePermissions.push({
        id: `rp-${clinicId}-${roleKey}-${mod}`,
        clinicId,
        roleKey,
        module: mod,
        actions: [...DEFAULT_PERMISSION_MATRIX[roleKey][mod]],
        updatedAt: nowIso,
      });
    }
  }
  return { roles, rolePermissions };
}

function offsetDateISO(baseISO: string, deltaDays: number): string {
  const [year, month, dayNum] = baseISO.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, dayNum + deltaDays));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function createSeedState(): DatabaseState {
  const nowIso = new Date().toISOString();
  const today = getTodayISOInVN();
  const demoPassHash = hashPassword(DEMO_PASSWORD);
  const clinicId = 'clinic-apex-01';
  const clinic2Id = 'clinic-isolated-02';

  const roleData1 = buildDefaultRoleData(clinicId, nowIso);
  const roleData2 = buildDefaultRoleData(clinic2Id, nowIso);

  const profiles: StoredProfile[] = [
    {
      id: 'usr-owner-01',
      email: 'dr.vance@dentalos.ca',
      fullName: 'Dr. Marcus Vance',
      phone: '(416) 555-0148',
      avatarUrl: '/src/assets/images/avatar_dr_vance_1796480402089.jpg',
      emailVerified: true,
      isActive: true,
      isOwnerAccount: true,
      passwordHash: demoPassHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'usr-dentist-02',
      email: 'dr.chen@dentalos.ca',
      fullName: 'Dr. Claire Chen',
      phone: '(416) 555-0162',
      avatarUrl: '/src/assets/images/avatar_dr_chen_1796480402690.jpg',
      emailVerified: true,
      isActive: true,
      isOwnerAccount: false,
      passwordHash: demoPassHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'usr-reception-03',
      email: 'frontdesk@dentalos.ca',
      fullName: 'Hannah Brooks',
      phone: '(416) 555-0175',
      emailVerified: true,
      isActive: true,
      isOwnerAccount: false,
      passwordHash: demoPassHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'usr-assistant-04',
      email: 'assistant@dentalos.ca',
      fullName: 'Lucas Patel',
      phone: '(416) 555-0189',
      emailVerified: true,
      isActive: true,
      isOwnerAccount: false,
      passwordHash: demoPassHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'usr-other-clinic',
      email: 'other.owner@dentalos.ca',
      fullName: 'Dr. Owen Foster',
      phone: '(604) 555-0199',
      emailVerified: true,
      isActive: true,
      isOwnerAccount: true,
      passwordHash: demoPassHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const clinics: Clinic[] = [
    {
      id: clinicId,
      name: 'Apex Dental Studio',
      address: '240 King St W, Suite 400, Toronto, ON M5H 1K4',
      phone: '(416) 555-0100',
      email: 'care@apexdental.ca',
      leadDoctorName: 'Dr. Marcus Vance',
      status: 'active',
      onboardingCompleted: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-owner-01',
    },
    {
      id: clinic2Id,
      name: 'Harbourview Dental Care (Isolated Clinic)',
      address: '1155 Robson St, Vancouver, BC V6E 1B5',
      phone: '(604) 555-0112',
      email: 'info@harbourviewdental.ca',
      leadDoctorName: 'Dr. Owen Foster',
      status: 'active',
      onboardingCompleted: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-other-clinic',
    },
  ];

  const clinicSettings: ClinicSetting[] = [
    {
      id: 'set-01',
      clinicId,
      defaultAppointmentDuration: 45,
      timezone: 'America/Toronto',
      currency: 'CAD',
      holidays: ['2026-01-01', '2026-07-01', '2026-09-07', '2026-12-25'],
      updatedAt: nowIso,
    },
    {
      id: 'set-02',
      clinicId: clinic2Id,
      defaultAppointmentDuration: 30,
      timezone: 'America/Toronto',
      currency: 'CAD',
      holidays: [],
      updatedAt: nowIso,
    },
  ];

  const clinicMembers: ClinicMember[] = [
    {
      id: 'mem-owner-01',
      clinicId,
      profileId: 'usr-owner-01',
      roleKey: 'clinic_owner',
      title: 'Clinical Director · Implantologist',
      workScheduleSummary: 'Mon – Sat (08:00 – 18:00)',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'mem-dentist-02',
      clinicId,
      profileId: 'usr-dentist-02',
      roleKey: 'dentist',
      title: 'Orthodontist & Cosmetic Dentist',
      workScheduleSummary: 'Mon – Sat (08:30 – 19:00)',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'mem-reception-03',
      clinicId,
      profileId: 'usr-reception-03',
      roleKey: 'receptionist',
      title: 'Lead Patient Coordinator',
      workScheduleSummary: 'Mon – Sat (07:45 – 18:30)',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'mem-assistant-04',
      clinicId,
      profileId: 'usr-assistant-04',
      roleKey: 'dental_assistant',
      title: 'Certified Dental Assistant (Level II)',
      workScheduleSummary: 'Mon – Sat (08:00 – 18:30)',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'mem-other-01',
      clinicId: clinic2Id,
      profileId: 'usr-other-clinic',
      roleKey: 'clinic_owner',
      title: 'Clinic Owner',
      workScheduleSummary: 'Mon – Fri (08:00 – 17:30)',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const dentalChairs: DentalChair[] = [
    {
      id: 'chair-01',
      clinicId,
      code: 'CH-01',
      roomName: 'General Operatory 01',
      status: 'in_use',
      notes: 'A-dec 500 unit with integrated LED curing light',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'chair-02',
      clinicId,
      code: 'CH-02',
      roomName: 'Ortho & Cosmetic Suite 02',
      status: 'available',
      notes: 'Equipped with 3D intraoral scanner',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'chair-03',
      clinicId,
      code: 'CH-03',
      roomName: 'Surgical & Implant Suite 03',
      status: 'available',
      notes: 'Sterile surgical unit with implant motor system',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const services: DentalService[] = PRESET_DENTAL_SERVICES.map((srv, idx) => ({
    id: `srv-0${idx + 1}`,
    clinicId,
    code: srv.code,
    name: srv.name,
    category: srv.category,
    durationMinutes: srv.durationMinutes,
    price: srv.price,
    isActive: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  const patients: Patient[] = [
    {
      id: 'pat-01',
      clinicId,
      code: 'PT-2026-001',
      fullName: 'Evelyn Carter',
      phone: '(647) 555-0134',
      email: 'evelyn.carter@example.ca',
      dateOfBirth: '1992-05-14',
      gender: 'female',
      address: '88 Blue Jays Way, Toronto, ON M5V 0L7',
      assignedDentistId: 'mem-owner-01',
      status: 'active',
      notes: 'Prefers morning appointments; mild cold sensitivity on upper right.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'pat-02',
      clinicId,
      code: 'PT-2026-002',
      fullName: 'David Mitchell',
      phone: '(416) 555-0181',
      email: 'david.mitchell@example.ca',
      dateOfBirth: '1984-11-22',
      gender: 'male',
      address: '412 St Clair Ave W, Toronto, ON M5P 1N6',
      assignedDentistId: 'mem-owner-01',
      status: 'active',
      notes: 'Monitoring osseointegration for single implant at Tooth #36.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'pat-03',
      clinicId,
      code: 'PT-2026-003',
      fullName: 'Sophia Morales',
      phone: '(647) 555-0156',
      email: 'sophia.morales@example.ca',
      dateOfBirth: '1998-08-03',
      gender: 'female',
      address: '155 Yorkville Ave, Toronto, ON M5R 1C4',
      assignedDentistId: 'mem-dentist-02',
      status: 'active',
      notes: 'Month 6 of ceramic braces; 4-week orthodontic adjustment cadence.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'pat-04',
      clinicId,
      code: 'PT-2026-004',
      fullName: 'Arthur Bennett',
      phone: '(416) 555-0142',
      dateOfBirth: '1976-02-19',
      gender: 'male',
      address: '702 Danforth Ave, Toronto, ON M4J 1L1',
      assignedDentistId: 'mem-owner-01',
      status: 'active',
      notes: 'Check blood pressure prior to local anaesthesia or surgical procedures.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'pat-05',
      clinicId,
      code: 'PT-2026-005',
      fullName: 'Chloe Parker',
      phone: '(647) 555-0129',
      dateOfBirth: '2018-09-10',
      gender: 'female',
      address: '29 Rosedale Rd, Toronto, ON M4W 2P5',
      assignedDentistId: 'mem-dentist-02',
      status: 'active',
      notes: 'Pediatric patient accompanied by parent (Rachel Parker). Semi-annual checkup.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'pat-06',
      clinicId,
      code: 'PT-2026-006',
      fullName: 'Nathan Reed',
      phone: '(416) 555-0195',
      dateOfBirth: '1990-12-01',
      gender: 'male',
      address: '620 Queen St W, Toronto, ON M6J 1E4',
      assignedDentistId: 'mem-dentist-02',
      status: 'active',
      notes: 'Interested in in-office whitening and routine hygiene.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'pat-other-clinic',
      clinicId: clinic2Id,
      code: 'PT-BC-001',
      fullName: 'Isolated Clinic Patient Record',
      phone: '(604) 555-0190',
      dateOfBirth: '1990-01-01',
      gender: 'male',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-other-clinic',
    },
  ];

  const medicalHistories: MedicalHistory[] = [
    {
      id: 'mh-01',
      clinicId,
      patientId: 'pat-01',
      systemicConditions: ['Mild Acid Reflux (GERD)'],
      allergies: ['Penicillin', 'Amoxicillin'],
      currentMedications: ['Omeprazole 20mg'],
      bloodPressureNote: '116/74 mmHg',
      bleedingRiskNote: 'Normal',
      clinicalWarning: 'Beta-lactam antibiotic allergy (Penicillin). Avoid prescribing amoxicillin.',
      updatedAt: nowIso,
      updatedBy: 'usr-owner-01',
    },
    {
      id: 'mh-02',
      clinicId,
      patientId: 'pat-02',
      systemicConditions: ['No significant systemic conditions'],
      allergies: [],
      currentMedications: [],
      bloodPressureNote: '122/80 mmHg',
      bleedingRiskNote: 'Normal',
      updatedAt: nowIso,
      updatedBy: 'usr-owner-01',
    },
    {
      id: 'mh-03',
      clinicId,
      patientId: 'pat-03',
      systemicConditions: [],
      allergies: ['Latex'],
      currentMedications: [],
      clinicalWarning: 'Use latex-free nitrile gloves and non-latex elastics for all visits.',
      updatedAt: nowIso,
      updatedBy: 'usr-dentist-02',
    },
    {
      id: 'mh-04',
      clinicId,
      patientId: 'pat-04',
      systemicConditions: ['Controlled Hypertension', 'Type 2 Diabetes'],
      allergies: ['Ibuprofen'],
      currentMedications: ['Amlodipine 5mg', 'Metformin 500mg'],
      bloodPressureNote: '138/86 mmHg — recheck prior to procedure',
      bleedingRiskNote: 'Monitor hemostasis post-extraction',
      clinicalWarning: 'Hypertension & Type 2 Diabetes; NSAID allergy (Ibuprofen).',
      updatedAt: nowIso,
      updatedBy: 'usr-owner-01',
    },
  ];

  const appointments: Appointment[] = [
    {
      id: 'appt-01',
      clinicId,
      patientId: 'pat-01',
      dentistId: 'mem-owner-01',
      serviceId: 'srv-07',
      chairId: 'chair-01',
      date: today,
      startTime: '08:30',
      endTime: '09:30',
      status: 'completed',
      notes: 'Zirconia crown framework try-in for Tooth #16 and occlusion check.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'appt-02',
      clinicId,
      patientId: 'pat-02',
      dentistId: 'mem-owner-01',
      serviceId: 'srv-08',
      chairId: 'chair-03',
      date: today,
      startTime: '10:00',
      endTime: '11:30',
      status: 'in_progress',
      notes: 'Implant osseointegration review at Tooth #36 and prosthetic impression.',
      isFollowUp: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'appt-03',
      clinicId,
      patientId: 'pat-03',
      dentistId: 'mem-dentist-02',
      serviceId: 'srv-06',
      chairId: 'chair-02',
      date: today,
      startTime: '10:30',
      endTime: '11:30',
      status: 'arrived',
      notes: 'Month 6 archwire change and ceramic bracket adjustment.',
      isFollowUp: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'appt-04',
      clinicId,
      patientId: 'pat-04',
      dentistId: 'mem-owner-01',
      serviceId: 'srv-05',
      chairId: 'chair-01',
      date: today,
      startTime: '14:00',
      endTime: '15:00',
      status: 'confirmed',
      notes: 'Root canal therapy visit #2 on Tooth #46. Record BP before seating.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'appt-05',
      clinicId,
      patientId: 'pat-05',
      dentistId: 'mem-dentist-02',
      serviceId: 'srv-01',
      chairId: 'chair-02',
      date: today,
      startTime: '15:30',
      endTime: '16:00',
      status: 'pending',
      notes: 'Routine pediatric dental exam; inspect primary molars #54 and #64.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'appt-06',
      clinicId,
      patientId: 'pat-06',
      dentistId: 'mem-dentist-02',
      serviceId: 'srv-09',
      chairId: 'chair-02',
      date: offsetDateISO(today, 1),
      startTime: '09:00',
      endTime: '10:00',
      status: 'confirmed',
      notes: 'Scaling, polishing, and in-office LED whitening session.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'appt-07',
      clinicId,
      patientId: 'pat-01',
      dentistId: 'mem-owner-01',
      serviceId: 'srv-07',
      chairId: 'chair-01',
      date: offsetDateISO(today, 2),
      startTime: '09:30',
      endTime: '10:30',
      status: 'confirmed',
      notes: 'Final cementation of Zirconia crown on Tooth #16.',
      isFollowUp: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'appt-08',
      clinicId,
      patientId: 'pat-03',
      dentistId: 'mem-dentist-02',
      serviceId: 'srv-06',
      chairId: 'chair-02',
      date: offsetDateISO(today, 4),
      startTime: '16:00',
      endTime: '17:00',
      status: 'pending',
      notes: 'Check inter-arch elastics and oral hygiene instruction.',
      isFollowUp: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
  ];

  const appointmentHistory: AppointmentHistory[] = [
    {
      id: 'ah-01',
      clinicId,
      appointmentId: 'appt-01',
      action: 'Created & confirmed appointment',
      newValue: `${today} 08:30 – 09:30`,
      changedBy: 'usr-reception-03',
      changedByName: 'Hannah Brooks',
      createdAt: nowIso,
    },
    {
      id: 'ah-02',
      clinicId,
      appointmentId: 'appt-01',
      action: 'Status updated',
      previousValue: 'In Chair',
      newValue: 'Completed',
      changedBy: 'usr-owner-01',
      changedByName: 'Dr. Marcus Vance',
      createdAt: nowIso,
    },
  ];

  const treatmentPlans: TreatmentPlan[] = [
    {
      id: 'tp-01',
      clinicId,
      code: 'TR-2026-001',
      patientId: 'pat-01',
      dentistId: 'mem-owner-01',
      title: 'Zirconia Crown on Tooth #16 & Composite Restoration #25',
      status: 'in_progress',
      examFindings: 'Large occlusal fracture on previously endodontically treated #16; moderate dentinal caries on #25.',
      diagnosis: 'Coronal fracture Tooth #16 post-RCT; Class II caries Tooth #25.',
      planSummary: 'Composite restoration on #25; crown preparation, digital scan, and Zirconia crown delivery on #16.',
      estimatedCost: 1590,
      followUpDate: offsetDateISO(today, 2),
      clinicalNotes: 'Penicillin allergy noted. Framework try-in fit verified; cementation scheduled in 2 days.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-owner-01',
    },
    {
      id: 'tp-02',
      clinicId,
      code: 'TR-2026-002',
      patientId: 'pat-02',
      dentistId: 'mem-owner-01',
      title: 'Single Dental Implant Placement — Tooth #36',
      status: 'follow_up',
      examFindings: 'Edentulous #36 site with adequate mandibular bone volume confirmed on CBCT.',
      diagnosis: 'Missing mandibular left first molar (#36) with mild ridge resorption.',
      planSummary: 'Place Straumann titanium implant at #36, 12-week osseointegration, followed by custom abutment and crown.',
      estimatedCost: 3200,
      followUpDate: offsetDateISO(today, 14),
      clinicalNotes: 'Radiograph confirms stable osseointegration; proceeding with prosthetic impression.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-owner-01',
    },
    {
      id: 'tp-03',
      clinicId,
      code: 'TR-2026-003',
      patientId: 'pat-03',
      dentistId: 'mem-dentist-02',
      title: 'Full-Arch Ceramic Orthodontic Treatment (18 Months)',
      status: 'in_progress',
      examFindings: 'Mild anterior mandibular crowding with moderate deep overbite.',
      diagnosis: 'Class I malocclusion with lower anterior crowding.',
      planSummary: 'Non-extraction ceramic bracket therapy upper & lower arches; monthly wire adjustments.',
      estimatedCost: 5400,
      followUpDate: offsetDateISO(today, 4),
      clinicalNotes: 'Latex-free protocol strictly observed. Alignment ~40% complete.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-dentist-02',
    },
    {
      id: 'tp-04',
      clinicId,
      code: 'TR-2026-004',
      patientId: 'pat-04',
      dentistId: 'mem-owner-01',
      title: 'Endodontic Root Canal Therapy — Tooth #46',
      status: 'planned',
      examFindings: 'Nocturnal throbbing pain lower right quadrant; positive percussion sensitivity.',
      diagnosis: 'Irreversible pulpitis on Tooth #46.',
      planSummary: 'Two-visit endodontic instrumentation and obturation, followed by cuspal coverage evaluation.',
      estimatedCost: 950,
      followUpDate: today,
      clinicalNotes: 'Monitor BP prior to each appointment; do not prescribe Ibuprofen.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-owner-01',
    },
    {
      id: 'tp-05',
      clinicId,
      code: 'TR-2026-005',
      patientId: 'pat-06',
      dentistId: 'mem-dentist-02',
      title: 'Hygiene Scaling & In-Office Whitening',
      status: 'consulting',
      examFindings: 'Mild supragingival calculus lower lingual anteriors; extrinsic coffee staining.',
      diagnosis: 'Mild plaque-induced gingivitis and extrinsic tooth discoloration.',
      planSummary: 'Ultrasonic scaling and polishing followed by 60-minute LED in-office whitening.',
      estimatedCost: 630,
      followUpDate: offsetDateISO(today, 1),
      clinicalNotes: 'Patient approved treatment plan for tomorrow morning.',
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: 'usr-dentist-02',
    },
  ];

  const treatmentItems: TreatmentItem[] = [
    {
      id: 'ti-01',
      clinicId,
      treatmentPlanId: 'tp-01',
      toothNumber: '25',
      serviceId: 'srv-03',
      title: 'Composite restoration on Tooth #25',
      scheduledDate: offsetDateISO(today, -5),
      performedById: 'mem-owner-01',
      cost: 240,
      status: 'completed',
      completedAt: offsetDateISO(today, -5),
      notes: 'Polished and verified balanced occlusion.',
      orderIndex: 1,
    },
    {
      id: 'ti-02',
      clinicId,
      treatmentPlanId: 'tp-01',
      toothNumber: '16',
      serviceId: 'srv-07',
      title: 'Crown preparation, 3D scan & provisional #16',
      scheduledDate: offsetDateISO(today, -3),
      performedById: 'mem-owner-01',
      cost: 650,
      status: 'completed',
      completedAt: offsetDateISO(today, -3),
      notes: 'Digital STL sent to Toronto Ceramic Lab (Shade A2).',
      orderIndex: 2,
    },
    {
      id: 'ti-03',
      clinicId,
      treatmentPlanId: 'tp-01',
      toothNumber: '16',
      serviceId: 'srv-07',
      title: 'Zirconia crown try-in & final cementation #16',
      scheduledDate: offsetDateISO(today, 2),
      performedById: 'mem-owner-01',
      cost: 700,
      status: 'in_progress',
      notes: 'Marginal fit confirmed; final bonding scheduled.',
      orderIndex: 3,
    },
    {
      id: 'ti-04',
      clinicId,
      treatmentPlanId: 'tp-02',
      toothNumber: '36',
      serviceId: 'srv-08',
      title: 'Surgical titanium implant placement #36',
      scheduledDate: offsetDateISO(today, -60),
      performedById: 'mem-owner-01',
      cost: 2100,
      status: 'completed',
      completedAt: offsetDateISO(today, -60),
      orderIndex: 1,
    },
    {
      id: 'ti-05',
      clinicId,
      treatmentPlanId: 'tp-02',
      toothNumber: '36',
      serviceId: 'srv-08',
      title: 'Custom abutment & implant crown delivery #36',
      scheduledDate: today,
      performedById: 'mem-owner-01',
      cost: 1100,
      status: 'in_progress',
      orderIndex: 2,
    },
    {
      id: 'ti-06',
      clinicId,
      treatmentPlanId: 'tp-03',
      serviceId: 'srv-06',
      title: 'Records, cephalometric X-ray & ceramic bonding',
      scheduledDate: offsetDateISO(today, -150),
      performedById: 'mem-dentist-02',
      cost: 2700,
      status: 'completed',
      completedAt: offsetDateISO(today, -150),
      orderIndex: 1,
    },
    {
      id: 'ti-07',
      clinicId,
      treatmentPlanId: 'tp-03',
      serviceId: 'srv-06',
      title: 'Active alignment & archwire progression phase',
      scheduledDate: today,
      performedById: 'mem-dentist-02',
      cost: 2700,
      status: 'in_progress',
      orderIndex: 2,
    },
  ];

  const dentalRecords: DentalRecord[] = [
    {
      id: 'dr-01',
      clinicId,
      patientId: 'pat-01',
      treatmentPlanId: 'tp-01',
      dentition: 'permanent',
      toothNumber: '16',
      condition: 'crown',
      serviceId: 'srv-07',
      notes: 'Zirconia full-coverage crown planned post-endodontics.',
      updatedAt: nowIso,
      updatedBy: 'usr-owner-01',
    },
    {
      id: 'dr-02',
      clinicId,
      patientId: 'pat-01',
      treatmentPlanId: 'tp-01',
      dentition: 'permanent',
      toothNumber: '25',
      condition: 'filled',
      serviceId: 'srv-03',
      notes: 'Composite restoration completed.',
      updatedAt: nowIso,
      updatedBy: 'usr-owner-01',
    },
    {
      id: 'dr-03',
      clinicId,
      patientId: 'pat-01',
      treatmentPlanId: 'tp-01',
      dentition: 'permanent',
      toothNumber: '38',
      condition: 'monitor',
      notes: 'Slightly mesioangular wisdom tooth; monitor annually.',
      updatedAt: nowIso,
      updatedBy: 'usr-owner-01',
    },
    {
      id: 'dr-04',
      clinicId,
      patientId: 'pat-02',
      treatmentPlanId: 'tp-02',
      dentition: 'permanent',
      toothNumber: '36',
      condition: 'implant',
      serviceId: 'srv-08',
      notes: 'Implant osseointegrated; ready for final crown.',
      updatedAt: nowIso,
      updatedBy: 'usr-owner-01',
    },
    {
      id: 'dr-05',
      clinicId,
      patientId: 'pat-02',
      treatmentPlanId: 'tp-02',
      dentition: 'permanent',
      toothNumber: '47',
      condition: 'root_canal',
      serviceId: 'srv-05',
      notes: 'Previous RCT stable with no periapical pathology.',
      updatedAt: nowIso,
      updatedBy: 'usr-owner-01',
    },
    {
      id: 'dr-06',
      clinicId,
      patientId: 'pat-04',
      treatmentPlanId: 'tp-04',
      dentition: 'permanent',
      toothNumber: '46',
      condition: 'caries',
      serviceId: 'srv-05',
      notes: 'Deep carious lesion into pulp; endodontic therapy underway.',
      updatedAt: nowIso,
      updatedBy: 'usr-owner-01',
    },
    {
      id: 'dr-07',
      clinicId,
      patientId: 'pat-05',
      dentition: 'primary',
      toothNumber: '54',
      condition: 'caries',
      serviceId: 'srv-03',
      notes: 'Incipient enamel caries on upper right primary molar.',
      updatedAt: nowIso,
      updatedBy: 'usr-dentist-02',
    },
  ];

  const patientAttachments: PatientAttachment[] = [];

  const invoices: Invoice[] = [
    {
      id: 'inv-01',
      clinicId,
      code: 'INV-2026-001',
      patientId: 'pat-01',
      dentistId: 'mem-owner-01',
      treatmentPlanId: 'tp-01',
      items: [
        { id: 'ii-01', serviceId: 'srv-03', description: 'Composite Restoration (#25)', quantity: 1, unitPrice: 240, total: 240 },
        { id: 'ii-02', serviceId: 'srv-07', description: 'Zirconia Porcelain Crown (#16)', quantity: 1, unitPrice: 1350, total: 1350 },
      ],
      totalAmount: 1590,
      discountAmount: 0,
      finalAmount: 1590,
      status: 'partial',
      isConfirmed: true,
      issueDate: offsetDateISO(today, -3),
      notes: 'First installment paid at preparation; balance due at crown seating.',
      createdAt: offsetDateISO(today, -3) + 'T10:00:00-05:00',
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'inv-02',
      clinicId,
      code: 'INV-2026-002',
      patientId: 'pat-02',
      dentistId: 'mem-owner-01',
      treatmentPlanId: 'tp-02',
      items: [
        { id: 'ii-03', serviceId: 'srv-08', description: 'Single Dental Implant Package (#36)', quantity: 1, unitPrice: 3200, total: 3200 },
      ],
      totalAmount: 3200,
      discountAmount: 200,
      finalAmount: 3000,
      status: 'partial',
      isConfirmed: true,
      issueDate: offsetDateISO(today, -12),
      notes: '$200 returning patient courtesy adjustment.',
      createdAt: offsetDateISO(today, -12) + 'T11:30:00-05:00',
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'inv-03',
      clinicId,
      code: 'INV-2026-003',
      patientId: 'pat-03',
      dentistId: 'mem-dentist-02',
      treatmentPlanId: 'tp-03',
      items: [
        { id: 'ii-04', serviceId: 'srv-06', description: 'Orthodontic Braces — Phase 2 Installment', quantity: 1, unitPrice: 1400, total: 1400 },
      ],
      totalAmount: 1400,
      discountAmount: 0,
      finalAmount: 1400,
      status: 'paid',
      isConfirmed: true,
      issueDate: today,
      notes: 'Paid in full via Interac e-Transfer.',
      createdAt: today + 'T09:40:00-05:00',
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'inv-04',
      clinicId,
      code: 'INV-2026-004',
      patientId: 'pat-04',
      dentistId: 'mem-owner-01',
      treatmentPlanId: 'tp-04',
      items: [
        { id: 'ii-05', serviceId: 'srv-05', description: 'Endodontic Root Canal Therapy (#46)', quantity: 1, unitPrice: 950, total: 950 },
      ],
      totalAmount: 950,
      discountAmount: 0,
      finalAmount: 950,
      status: 'unpaid',
      isConfirmed: true,
      issueDate: today,
      notes: 'Collect upon completion of afternoon visit.',
      createdAt: today + 'T08:15:00-05:00',
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
    {
      id: 'inv-05',
      clinicId,
      code: 'INV-2026-005',
      patientId: 'pat-06',
      dentistId: 'mem-dentist-02',
      items: [
        { id: 'ii-06', serviceId: 'srv-02', description: 'Scaling & Polishing', quantity: 1, unitPrice: 210, total: 210 },
        { id: 'ii-07', serviceId: 'srv-09', description: 'In-Office LED Whitening', quantity: 1, unitPrice: 420, total: 420 },
      ],
      totalAmount: 630,
      discountAmount: 0,
      finalAmount: 630,
      status: 'paid',
      isConfirmed: true,
      issueDate: offsetDateISO(today, -1),
      notes: 'Prepaid by credit card.',
      createdAt: offsetDateISO(today, -1) + 'T16:10:00-05:00',
      updatedAt: nowIso,
      createdBy: 'usr-reception-03',
    },
  ];

  const payments: Payment[] = [
    {
      id: 'pay-01',
      clinicId,
      code: 'PAY-2026-001',
      invoiceId: 'inv-01',
      patientId: 'pat-01',
      amount: 790,
      type: 'payment',
      method: 'transfer',
      paidAt: offsetDateISO(today, -3) + 'T10:15:00-05:00',
      referenceCode: 'ETR-992817',
      notes: 'Phase 1 deposit (50%)',
      isConfirmed: true,
      createdAt: offsetDateISO(today, -3) + 'T10:15:00-05:00',
      createdBy: 'usr-reception-03',
      createdByName: 'Hannah Brooks',
    },
    {
      id: 'pay-02',
      clinicId,
      code: 'PAY-2026-002',
      invoiceId: 'inv-02',
      patientId: 'pat-02',
      amount: 2200,
      type: 'payment',
      method: 'transfer',
      paidAt: offsetDateISO(today, -12) + 'T11:45:00-05:00',
      referenceCode: 'ETR-881203',
      notes: 'Implant placement stage payment',
      isConfirmed: true,
      createdAt: offsetDateISO(today, -12) + 'T11:45:00-05:00',
      createdBy: 'usr-reception-03',
      createdByName: 'Hannah Brooks',
    },
    {
      id: 'pay-03',
      clinicId,
      code: 'PAY-2026-003',
      invoiceId: 'inv-05',
      patientId: 'pat-06',
      amount: 630,
      type: 'payment',
      method: 'card',
      paidAt: offsetDateISO(today, -1) + 'T16:20:00-05:00',
      referenceCode: 'POS-44102',
      notes: 'Paid in full via terminal',
      isConfirmed: true,
      createdAt: offsetDateISO(today, -1) + 'T16:20:00-05:00',
      createdBy: 'usr-reception-03',
      createdByName: 'Hannah Brooks',
    },
    {
      id: 'pay-04',
      clinicId,
      code: 'PAY-2026-004',
      invoiceId: 'inv-03',
      patientId: 'pat-03',
      amount: 1400,
      type: 'payment',
      method: 'transfer',
      paidAt: today + 'T09:45:00-05:00',
      referenceCode: 'ETR-552190',
      notes: 'Orthodontic Phase 2 installment',
      isConfirmed: true,
      createdAt: today + 'T09:45:00-05:00',
      createdBy: 'usr-reception-03',
      createdByName: 'Hannah Brooks',
    },
  ];

  const expenses: Expense[] = [
    {
      id: 'exp-01',
      clinicId,
      code: 'EXP-2026-001',
      category: 'Lab Fees',
      description: 'Zirconia crown & custom titanium abutment fabrication',
      amount: 540,
      method: 'transfer',
      expenseDate: offsetDateISO(today, -4),
      vendor: 'Toronto Ceramic Dental Lab',
      isConfirmed: true,
      createdAt: offsetDateISO(today, -4) + 'T15:00:00-05:00',
      createdBy: 'usr-owner-01',
      createdByName: 'Dr. Marcus Vance',
    },
    {
      id: 'exp-02',
      clinicId,
      code: 'EXP-2026-002',
      category: 'Dental Supplies',
      description: 'Composite resin, nitrile gloves, and autoclave sterilization pouches',
      amount: 780,
      method: 'transfer',
      expenseDate: offsetDateISO(today, -2),
      vendor: 'Henry Schein Canada',
      isConfirmed: true,
      createdAt: offsetDateISO(today, -2) + 'T10:30:00-05:00',
      createdBy: 'usr-owner-01',
      createdByName: 'Dr. Marcus Vance',
    },
    {
      id: 'exp-03',
      clinicId,
      code: 'EXP-2026-003',
      category: 'Clinic Operations',
      description: 'Preventive maintenance for central air compressor and vacuum pump',
      amount: 260,
      method: 'card',
      expenseDate: today,
      vendor: 'Ontario Dental Equipment Service',
      isConfirmed: true,
      createdAt: today + 'T08:45:00-05:00',
      createdBy: 'usr-owner-01',
      createdByName: 'Dr. Marcus Vance',
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'noti-01',
      clinicId,
      type: 'appointment_created',
      title: 'New appointment booked today',
      message: 'Chloe Parker is scheduled for General Consultation at 15:30 with Dr. Claire Chen.',
      targetPath: '/appointments',
      isRead: false,
      createdAt: today + 'T08:05:00-05:00',
    },
    {
      id: 'noti-02',
      clinicId,
      type: 'follow_up_due',
      title: 'Upcoming crown delivery recall',
      message: 'Evelyn Carter is due for Tooth #16 crown cementation on ' + offsetDateISO(today, 2) + '.',
      targetPath: '/patients/pat-01',
      isRead: false,
      createdAt: today + 'T08:30:00-05:00',
    },
    {
      id: 'noti-03',
      clinicId,
      type: 'unpaid_invoice',
      title: 'Outstanding patient balance',
      message: 'Invoice INV-2026-001 (Evelyn Carter) has an open balance of $800 CAD.',
      targetPath: '/finance',
      isRead: false,
      createdAt: today + 'T09:10:00-05:00',
    },
    {
      id: 'noti-04',
      clinicId,
      type: 'internal',
      title: 'Patient medical alert reminder',
      message: 'Arthur Bennett (14:00 visit) has hypertension and a documented Ibuprofen allergy.',
      targetPath: '/patients/pat-04',
      isRead: true,
      createdAt: today + 'T09:30:00-05:00',
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 'aud-01',
      clinicId,
      actorProfileId: 'usr-reception-03',
      actorName: 'Hannah Brooks',
      actorRole: 'receptionist',
      module: 'finance',
      action: 'RECORD_PAYMENT',
      entityType: 'payment',
      entityId: 'pay-04',
      summary: 'Recorded $1,400 payment for invoice INV-2026-003 (Interac e-Transfer).',
      createdAt: today + 'T09:45:00-05:00',
    },
    {
      id: 'aud-02',
      clinicId,
      actorProfileId: 'usr-owner-01',
      actorName: 'Dr. Marcus Vance',
      actorRole: 'clinic_owner',
      module: 'appointments',
      action: 'COMPLETE_APPOINTMENT',
      entityType: 'appointment',
      entityId: 'appt-01',
      summary: 'Completed Zirconia crown try-in appointment for Evelyn Carter.',
      createdAt: today + 'T09:32:00-05:00',
    },
    {
      id: 'aud-03',
      clinicId,
      actorProfileId: 'usr-owner-01',
      actorName: 'Dr. Marcus Vance',
      actorRole: 'clinic_owner',
      module: 'treatments',
      action: 'UPDATE_DENTAL_CHART',
      entityType: 'dental_record',
      entityId: 'dr-01',
      summary: 'Updated FDI dental chart Tooth #16 (Crown) for plan TR-2026-001.',
      createdAt: today + 'T09:20:00-05:00',
    },
    {
      id: 'aud-04',
      clinicId,
      actorProfileId: 'usr-reception-03',
      actorName: 'Hannah Brooks',
      actorRole: 'receptionist',
      module: 'patients',
      action: 'CREATE_PATIENT',
      entityType: 'patient',
      entityId: 'pat-06',
      summary: 'Created patient chart PT-2026-006 (Nathan Reed).',
      createdAt: offsetDateISO(today, -1) + 'T15:40:00-05:00',
    },
  ];

  return {
    profiles,
    clinics,
    clinicSettings,
    clinicMembers,
    roles: [...roleData1.roles, ...roleData2.roles],
    rolePermissions: [...roleData1.rolePermissions, ...roleData2.rolePermissions],
    clinicInvitations: [],
    workingHours: [
      ...buildDefaultWorkingHours(clinicId, nowIso),
      ...buildDefaultWorkingHours(clinic2Id, nowIso),
    ],
    dentalChairs,
    services,
    patients,
    medicalHistories,
    appointments,
    appointmentHistory,
    treatmentPlans,
    treatmentItems,
    dentalRecords,
    patientAttachments,
    invoices,
    payments,
    expenses,
    notifications,
    auditLogs,
  };
}

let cachedState: DatabaseState | null = null;
let appointmentMutexChain: Promise<unknown> = Promise.resolve();

export function ensureDataDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

export function getStore(): DatabaseState {
  const context = storeContext.getStore();
  if (context) {
    if (!context.state) {
      const stored = context.backend.readState();
      context.state = stored ?? createSeedState();
      if (!stored) context.backend.writeState(context.state);
    }
    return context.state;
  }
  if (cachedState) return cachedState;
  ensureDataDirs();
  if (fs.existsSync(STORE_FILE)) {
    try {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      cachedState = JSON.parse(raw) as DatabaseState;
      return cachedState;
    } catch {
      // Fallback to fresh seed if local JSON corrupted
    }
  }
  cachedState = createSeedState();
  saveStore();
  return cachedState;
}

export function saveStore(): void {
  const context = storeContext.getStore();
  if (context) {
    if (context.state) context.backend.writeState(context.state);
    return;
  }
  if (!cachedState) return;
  ensureDataDirs();
  const tmpFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(cachedState, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}

function resolveAttachment(clinicId: string, fileName: string): string | undefined {
  const directory = path.resolve(UPLOADS_DIR, clinicId);
  const file = path.resolve(directory, fileName);
  if (directory.startsWith(UPLOADS_DIR + path.sep) && file.startsWith(directory + path.sep)) return file;
  return undefined;
}

export function saveAttachment(clinicId: string, fileName: string, data: Buffer): void {
  const file = resolveAttachment(clinicId, fileName);
  if (!file) throw new Error('Invalid attachment path.');
  const context = storeContext.getStore();
  if (context) {
    context.backend.writeAttachment(`${clinicId}/${fileName}`, data);
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

export function readAttachment(clinicId: string, fileName: string): Readable | Buffer | undefined {
  const file = resolveAttachment(clinicId, fileName);
  if (!file) return undefined;
  const context = storeContext.getStore();
  if (context) {
    const result = context.backend.readAttachment(`${clinicId}/${fileName}`);
    return result && Buffer.from(result);
  }
  return fs.existsSync(file) ? fs.createReadStream(file) : undefined;
}

export function withAppointmentLock<T>(task: () => Promise<T> | T): Promise<T> {
  const next = appointmentMutexChain.then(task, task);
  appointmentMutexChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function sanitizeProfile(profile: StoredProfile): Profile {
  const {
    passwordHash, verificationCode, verificationExpiresAt, verificationAttempts, verificationSentAt,
    resetToken, resetTokenExpiresAt, resetRequestedAt, googleSubject, ...safe
  } = profile;
  return safe;
}

export function getPermissionsForRole(
  store: DatabaseState,
  clinicId: string,
  roleKey: RoleKey
): Record<ModuleKey, PermissionAction[]> {
  const result = {} as Record<ModuleKey, PermissionAction[]>;
  for (const mod of ALL_MODULES) {
    const rec = store.rolePermissions.find(
      (rp) => rp.clinicId === clinicId && rp.roleKey === roleKey && rp.module === mod
    );
    result[mod] = rec ? [...rec.actions] : [...DEFAULT_PERMISSION_MATRIX[roleKey][mod]];
  }
  return result;
}
