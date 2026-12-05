import type { ModuleKey, PermissionAction, PermissionMatrix, RoleKey } from './types';

export const ROLE_LABELS: Record<RoleKey, string> = {
  clinic_owner: 'Clinic Owner',
  dentist: 'Dentist',
  receptionist: 'Receptionist',
  dental_assistant: 'Dental Assistant',
};

export const ROLE_DESCRIPTIONS: Record<RoleKey, string> = {
  clinic_owner: 'Full clinic administration, staff management, RBAC controls, and financial reporting.',
  dentist: 'Manage personal schedule, assigned patient charts, FDI odontograms, and treatment plans.',
  receptionist: 'Patient intake, appointment scheduling, recall management, and payment collection.',
  dental_assistant: 'View daily chair schedules, assist with operatory readiness, and update treatment steps.',
};

export const MODULE_LABELS: Record<ModuleKey, string> = {
  dashboard: 'Dashboard',
  clinic: 'Clinic',
  appointments: 'Appointments',
  patients: 'Patients',
  treatments: 'Treatments',
  finance: 'Finance & Billing',
  staff: 'Staff & RBAC',
  notifications: 'Notifications',
  settings: 'Settings',
};

export const ALL_MODULES: ModuleKey[] = [
  'dashboard',
  'clinic',
  'appointments',
  'patients',
  'treatments',
  'finance',
  'staff',
  'notifications',
  'settings',
];

export const ALL_ACTIONS: PermissionAction[] = [
  'view',
  'create',
  'edit',
  'archive',
  'export',
  'manage',
];

export const ACTION_LABELS: Record<PermissionAction, string> = {
  view: 'View',
  create: 'Create',
  edit: 'Edit',
  archive: 'Archive',
  export: 'Export',
  manage: 'Manage',
};

export const DEFAULT_PERMISSION_MATRIX: PermissionMatrix = {
  clinic_owner: {
    dashboard: ['view', 'export', 'manage'],
    clinic: ['view', 'create', 'edit', 'archive', 'manage'],
    appointments: ['view', 'create', 'edit', 'archive', 'export', 'manage'],
    patients: ['view', 'create', 'edit', 'archive', 'export', 'manage'],
    treatments: ['view', 'create', 'edit', 'archive', 'export', 'manage'],
    finance: ['view', 'create', 'edit', 'archive', 'export', 'manage'],
    staff: ['view', 'create', 'edit', 'archive', 'manage'],
    notifications: ['view', 'create', 'edit', 'manage'],
    settings: ['view', 'edit', 'manage'],
  },
  dentist: {
    dashboard: ['view'],
    clinic: ['view'],
    appointments: ['view', 'create', 'edit'],
    patients: ['view', 'edit'],
    treatments: ['view', 'create', 'edit'],
    finance: [],
    staff: [],
    notifications: ['view', 'edit'],
    settings: ['view'],
  },
  receptionist: {
    dashboard: ['view'],
    clinic: ['view'],
    appointments: ['view', 'create', 'edit', 'archive'],
    patients: ['view', 'create', 'edit', 'export'],
    treatments: ['view'],
    finance: ['view', 'create', 'export'],
    staff: [],
    notifications: ['view', 'edit'],
    settings: ['view'],
  },
  dental_assistant: {
    dashboard: ['view'],
    clinic: ['view'],
    appointments: ['view', 'edit'],
    patients: ['view'],
    treatments: ['view', 'edit'],
    finance: [],
    staff: [],
    notifications: ['view', 'edit'],
    settings: ['view'],
  },
};

export function cloneDefaultPermissionMatrix(): PermissionMatrix {
  const clone = {} as PermissionMatrix;
  (Object.keys(DEFAULT_PERMISSION_MATRIX) as RoleKey[]).forEach((role) => {
    clone[role] = {} as Record<ModuleKey, PermissionAction[]>;
    ALL_MODULES.forEach((mod) => {
      clone[role][mod] = [...DEFAULT_PERMISSION_MATRIX[role][mod]];
    });
  });
  return clone;
}

export function hasPermission(
  permissions: Record<ModuleKey, PermissionAction[]> | undefined,
  module: ModuleKey,
  action: PermissionAction
): boolean {
  if (!permissions) return false;
  const actions = permissions[module];
  if (!actions) return false;
  return actions.includes(action) || actions.includes('manage');
}

export function isAssignableStaffRole(role: string): role is Exclude<RoleKey, 'clinic_owner'> {
  return role === 'dentist' || role === 'receptionist' || role === 'dental_assistant';
}
