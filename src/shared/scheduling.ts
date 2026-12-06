import type { Appointment, AppointmentStatus, RoleKey, WorkingHour } from './types';

export const CLINIC_TIMEZONE = 'America/Toronto';

export const APPOINTMENT_STATUS_META: Record<
  AppointmentStatus,
  { label: string; color: string; dotClass: string; textClass: string; bgClass: string }
> = {
  pending: {
    label: 'Pending',
    color: '#D97706',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-300',
    bgClass: 'bg-amber-50/80 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-800/70',
  },
  confirmed: {
    label: 'Confirmed',
    color: '#2563EB',
    dotClass: 'bg-blue-600',
    textClass: 'text-blue-700 dark:text-blue-300',
    bgClass: 'bg-blue-50/80 dark:bg-blue-950/50 border-blue-200/80 dark:border-blue-800/70',
  },
  arrived: {
    label: 'Checked In',
    color: '#7C3AED',
    dotClass: 'bg-violet-600',
    textClass: 'text-violet-700 dark:text-violet-300',
    bgClass: 'bg-violet-50/80 dark:bg-violet-950/50 border-violet-200/80 dark:border-violet-800/70',
  },
  in_progress: {
    label: 'In Chair',
    color: '#0D9488',
    dotClass: 'bg-teal-600',
    textClass: 'text-teal-700 dark:text-teal-300',
    bgClass: 'bg-teal-50/80 dark:bg-teal-950/50 border-teal-200/80 dark:border-teal-800/70',
  },
  awaiting_checkout: {
    label: 'Awaiting Check-out',
    color: '#B45309',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-300',
    bgClass: 'bg-amber-50/80 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-800/70',
  },
  completed: {
    label: 'Completed',
    color: '#16A34A',
    dotClass: 'bg-green-600',
    textClass: 'text-green-700 dark:text-green-300',
    bgClass: 'bg-green-50/80 dark:bg-green-950/50 border-green-200/80 dark:border-green-800/70',
  },
  cancelled: {
    label: 'Cancelled',
    color: '#DC2626',
    dotClass: 'bg-red-600',
    textClass: 'text-red-700 dark:text-red-300',
    bgClass: 'bg-red-50/80 dark:bg-red-950/50 border-red-200/80 dark:border-red-800/70',
  },
  no_show: {
    label: 'No Show',
    color: '#64748B',
    dotClass: 'bg-slate-500',
    textClass: 'text-slate-600 dark:text-slate-300',
    bgClass: 'bg-slate-100/80 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700',
  },
};

export function timeToMinutes(time: string): number {
  const parts = time.split(':').map(Number);
  if (parts.length !== 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
    return -1;
  }
  return parts[0] * 60 + parts[1];
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutesToTime(startTime: string, minutes: number): string {
  const start = timeToMinutes(startTime);
  if (start < 0) return startTime;
  return minutesToTime(start + minutes);
}

export function intervalsOverlap(
  startA: number,
  endA: number,
  startB: number,
  endB: number
): boolean {
  return startA < endB && startB < endA;
}

export interface ConflictCheckInput {
  clinicId: string;
  date: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  dentistId: string;
  chairId: string;
  excludeAppointmentId?: string;
}

export interface ConflictCheckResult {
  ok: boolean;
  code?:
    | 'INVALID_TIME_RANGE'
    | 'HOLIDAY'
    | 'CLINIC_CLOSED'
    | 'OUTSIDE_WORKING_HOURS'
    | 'LUNCH_BREAK'
    | 'DENTIST_CONFLICT'
    | 'CHAIR_CONFLICT';
  message?: string;
  conflictingAppointment?: Appointment;
}

export function validateAppointmentSchedule(
  input: ConflictCheckInput,
  existingAppointments: Appointment[],
  workingHours: WorkingHour[],
  holidays: string[] = []
): ConflictCheckResult {
  const startMin = timeToMinutes(input.startTime);
  const endMin = timeToMinutes(input.endTime);

  if (startMin < 0 || endMin < 0 || endMin <= startMin) {
    return {
      ok: false,
      code: 'INVALID_TIME_RANGE',
      message: 'End time must be after start time.',
    };
  }

  if (holidays.includes(input.date)) {
    return {
      ok: false,
      code: 'HOLIDAY',
      message: `${formatDateVN(input.date)} is a clinic statutory holiday.`,
    };
  }

  const [year, month, day] = input.date.split('-').map(Number);
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const daySchedule = workingHours.find((wh) => wh.dayOfWeek === dayOfWeek);

  if (daySchedule) {
    if (!daySchedule.isOpen) {
      return {
        ok: false,
        code: 'CLINIC_CLOSED',
        message: `Clinic is closed on ${daySchedule.dayLabel}.`,
      };
    }

    const openMin = timeToMinutes(daySchedule.openTime);
    const closeMin = timeToMinutes(daySchedule.closeTime);
    if (startMin < openMin || endMin > closeMin) {
      return {
        ok: false,
        code: 'OUTSIDE_WORKING_HOURS',
        message: `Time slot falls outside clinic hours (${daySchedule.openTime} – ${daySchedule.closeTime}).`,
      };
    }

    if (daySchedule.lunchStart && daySchedule.lunchEnd) {
      const lunchStartMin = timeToMinutes(daySchedule.lunchStart);
      const lunchEndMin = timeToMinutes(daySchedule.lunchEnd);
      if (
        lunchStartMin >= 0 &&
        lunchEndMin > lunchStartMin &&
        intervalsOverlap(startMin, endMin, lunchStartMin, lunchEndMin)
      ) {
        return {
          ok: false,
          code: 'LUNCH_BREAK',
          message: `Time slot overlaps with clinic lunch break (${daySchedule.lunchStart} – ${daySchedule.lunchEnd}).`,
        };
      }
    }
  }

  const activeSameDay = existingAppointments.filter(
    (appt) =>
      appt.clinicId === input.clinicId &&
      appt.date === input.date &&
      appt.id !== input.excludeAppointmentId &&
      !appt.archivedAt &&
      appt.status !== 'cancelled' &&
      appt.status !== 'no_show'
  );

  for (const appt of activeSameDay) {
    const apptStart = timeToMinutes(appt.startTime);
    const apptEnd = timeToMinutes(appt.endTime);
    if (!intervalsOverlap(startMin, endMin, apptStart, apptEnd)) {
      continue;
    }

    if (appt.dentistId === input.dentistId) {
      return {
        ok: false,
        code: 'DENTIST_CONFLICT',
        message: `Assigned dentist already has an appointment from ${appt.startTime} to ${appt.endTime}.`,
        conflictingAppointment: appt,
      };
    }

    if (appt.chairId === input.chairId) {
      return {
        ok: false,
        code: 'CHAIR_CONFLICT',
        message: `Operatory chair is already booked from ${appt.startTime} to ${appt.endTime}.`,
        conflictingAppointment: appt,
      };
    }
  }

  return { ok: true };
}

export function formatDateVN(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const raw = isoDate.slice(0, 10);
  const parts = raw.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[1]}/${parts[2]}/${parts[0]}`;
}

export function formatDateTimeVN(isoDateTime?: string | null): string {
  if (!isoDateTime) return '—';
  const date = new Date(isoDateTime);
  if (Number.isNaN(date.getTime())) return isoDateTime;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: CLINIC_TIMEZONE,
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return formatter.format(date);
}

export function getTodayISOInVN(now = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: CLINIC_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

export function getCurrentHourInVN(now = new Date()): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: CLINIC_TIMEZONE,
    hour: '2-digit',
    hour12: false,
  });
  return Number(formatter.format(now));
}

export function getVietnameseGreeting(
  fullName: string,
  roleKey?: RoleKey,
  hour = getCurrentHourInVN()
): string {
  const timeGreeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const trimmed = fullName.trim();
  if (!trimmed) return timeGreeting;
  if ((roleKey === 'clinic_owner' || roleKey === 'dentist') && !/^Dr\./i.test(trimmed)) {
    return `${timeGreeting}, Dr. ${trimmed}`;
  }
  return `${timeGreeting}, ${trimmed}`;
}

export function calculateAge(dateOfBirth: string, now = new Date()): number {
  const dob = new Date(`${dateOfBirth}T00:00:00`);
  if (Number.isNaN(dob.getTime())) return 0;
  let age = now.getFullYear() - dob.getFullYear();
  const monthDiff = now.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < dob.getDate())) {
    age--;
  }
  return Math.max(0, age);
}
