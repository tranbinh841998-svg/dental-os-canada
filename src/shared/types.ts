export type RoleKey = 'clinic_owner' | 'dentist' | 'receptionist' | 'dental_assistant';

export type ModuleKey =
  | 'dashboard'
  | 'clinic'
  | 'appointments'
  | 'patients'
  | 'treatments'
  | 'finance'
  | 'staff'
  | 'notifications'
  | 'settings';

export type PermissionAction = 'view' | 'create' | 'edit' | 'archive' | 'export' | 'manage';

export type PermissionMatrix = Record<RoleKey, Record<ModuleKey, PermissionAction[]>>;

export type AppointmentStatus =
  | 'pending'
  | 'confirmed'
  | 'arrived'
  | 'in_progress'
  | 'awaiting_checkout'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type TreatmentStatus =
  | 'consulting'
  | 'planned'
  | 'in_progress'
  | 'follow_up'
  | 'completed'
  | 'paused';

export type ToothCondition =
  | 'normal'
  | 'caries'
  | 'missing'
  | 'filled'
  | 'root_canal'
  | 'crown'
  | 'implant'
  | 'monitor';

export type PaymentMethod = 'cash' | 'transfer' | 'card' | 'other';

export type InvoiceStatus = 'draft' | 'unpaid' | 'partial' | 'paid' | 'refunded' | 'adjusted';

export interface Profile {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  avatarUrl?: string;
  emailVerified: boolean;
  isActive: boolean;
  isOwnerAccount: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Clinic {
  id: string;
  name: string;
  logoUrl?: string;
  address: string;
  phone: string;
  email: string;
  leadDoctorName: string;
  status: 'active' | 'inactive';
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface ClinicSetting {
  id: string;
  clinicId: string;
  defaultAppointmentDuration: number;
  timezone: string;
  currency: string;
  holidays: string[];
  updatedAt: string;
}

export interface ClinicMember {
  id: string;
  clinicId: string;
  profileId: string;
  roleKey: RoleKey;
  title: string;
  workScheduleSummary: string;
  status: 'active' | 'disabled';
  createdAt: string;
  updatedAt: string;
}

export interface RoleDefinition {
  id: string;
  clinicId: string;
  key: RoleKey;
  label: string;
  description: string;
}

export interface RolePermissionRecord {
  id: string;
  clinicId: string;
  roleKey: RoleKey;
  module: ModuleKey;
  actions: PermissionAction[];
  updatedAt: string;
}

export interface ClinicInvitation {
  id: string;
  clinicId: string;
  email: string;
  fullName: string;
  roleKey: Exclude<RoleKey, 'clinic_owner'>;
  title: string;
  token: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  createdAt: string;
  createdBy: string;
}

export interface WorkingHour {
  id: string;
  clinicId: string;
  dayOfWeek: number; // 0 = Sunday, 1 = Monday ... 6 = Saturday
  dayLabel: string;
  isOpen: boolean;
  openTime: string; // HH:mm
  closeTime: string; // HH:mm
  lunchStart: string; // HH:mm
  lunchEnd: string; // HH:mm
  updatedAt: string;
}

export interface DentalChair {
  id: string;
  clinicId: string;
  code: string;
  roomName: string;
  status: 'available' | 'in_use' | 'maintenance' | 'archived';
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DentalService {
  id: string;
  clinicId: string;
  code: string;
  name: string;
  category: string;
  durationMinutes: number;
  price: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Patient {
  id: string;
  clinicId: string;
  code: string;
  fullName: string;
  phone: string;
  email?: string;
  dateOfBirth: string; // YYYY-MM-DD
  gender: 'male' | 'female' | 'other';
  address?: string;
  assignedDentistId?: string;
  status: 'active' | 'inactive' | 'archived';
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface MedicalHistory {
  id: string;
  clinicId: string;
  patientId: string;
  systemicConditions: string[];
  allergies: string[];
  currentMedications: string[];
  bloodPressureNote?: string;
  bleedingRiskNote?: string;
  clinicalWarning?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface Appointment {
  id: string;
  clinicId: string;
  patientId: string;
  dentistId: string;
  serviceId: string;
  chairId: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  status: AppointmentStatus;
  notes?: string;
  isFollowUp?: boolean;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface AppointmentHistory {
  id: string;
  clinicId: string;
  appointmentId: string;
  action: string;
  previousValue?: string;
  newValue?: string;
  changedBy: string;
  changedByName: string;
  createdAt: string;
}

export interface TreatmentPlan {
  id: string;
  clinicId: string;
  code: string;
  patientId: string;
  dentistId: string;
  title: string;
  status: TreatmentStatus;
  examFindings: string;
  diagnosis: string;
  planSummary: string;
  estimatedCost: number;
  plannedSessions?: number;
  followUpDate?: string;
  clinicalNotes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface TreatmentItem {
  id: string;
  clinicId: string;
  treatmentPlanId: string;
  toothNumber?: string;
  serviceId?: string;
  title: string;
  scheduledDate?: string;
  performedById?: string;
  cost: number;
  status: 'pending' | 'in_progress' | 'completed';
  completedAt?: string;
  notes?: string;
  orderIndex: number;
}

export interface DentalRecord {
  id: string;
  clinicId: string;
  patientId: string;
  treatmentPlanId?: string;
  dentition: 'permanent' | 'primary';
  toothNumber: string;
  condition: ToothCondition;
  serviceId?: string;
  notes?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface PatientAttachment {
  id: string;
  clinicId: string;
  patientId: string;
  title: string;
  category: 'xray' | 'intraoral' | 'document';
  fileName: string;
  mimeType: string;
  fileUrl: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  uploadedByName: string;
}

export interface InvoiceItem {
  id: string;
  serviceId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface Invoice {
  id: string;
  clinicId: string;
  code: string;
  patientId: string;
  dentistId?: string;
  treatmentPlanId?: string;
  items: InvoiceItem[];
  totalAmount: number;
  discountAmount: number;
  finalAmount: number;
  status: InvoiceStatus;
  isConfirmed: boolean;
  issueDate: string; // YYYY-MM-DD
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface Payment {
  id: string;
  clinicId: string;
  code: string;
  invoiceId: string;
  patientId: string;
  amount: number; // positive for collection, negative for refund/adjustment
  type: 'payment' | 'refund' | 'adjustment';
  method: PaymentMethod;
  paidAt: string; // ISO string
  referenceCode?: string;
  notes?: string;
  isConfirmed: boolean;
  createdAt: string;
  createdBy: string;
  createdByName: string;
}

export interface Expense {
  id: string;
  clinicId: string;
  code: string;
  category: string;
  description: string;
  amount: number;
  method: PaymentMethod;
  expenseDate: string; // YYYY-MM-DD
  vendor?: string;
  isConfirmed: boolean;
  createdAt: string;
  createdBy: string;
  createdByName: string;
}

export interface NotificationItem {
  id: string;
  clinicId: string;
  recipientProfileId?: string; // undefined means clinic-wide
  type:
    | 'appointment_created'
    | 'appointment_changed'
    | 'follow_up_due'
    | 'unpaid_invoice'
    | 'staff_invitation'
    | 'internal';
  title: string;
  message: string;
  targetPath: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  clinicId: string;
  actorProfileId: string;
  actorName: string;
  actorRole: RoleKey;
  module: ModuleKey | 'auth';
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export interface StaffMemberView extends ClinicMember {
  fullName: string;
  email: string;
  phone: string;
  avatarUrl?: string;
}

export interface AuthSessionPayload {
  user: Profile;
  clinic: Clinic | null;
  member: ClinicMember | null;
  permissions: Record<ModuleKey, PermissionAction[]>;
  systemMode: 'local_demo';
}
