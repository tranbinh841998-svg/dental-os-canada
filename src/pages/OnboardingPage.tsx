import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  LoaderCircle,
  Plus,
  Trash2,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import type { AuthSessionPayload } from '../shared/types';
import { formatVND } from '../shared/finance';
import { Button, DentalLogo, Field, inputClassName } from '../components/ui/Primitives';

interface ServiceDraft {
  code: string;
  name: string;
  category: string;
  durationMinutes: number;
  price: number;
  selected: boolean;
}

interface InviteDraft {
  fullName: string;
  email: string;
  roleKey: 'dentist' | 'receptionist' | 'dental_assistant';
  title: string;
}

const DEFAULT_SERVICES: ServiceDraft[] = [
  { code: 'SRV-01', name: 'Comprehensive Oral Exam', category: 'Diagnostics', durationMinutes: 30, price: 110, selected: true },
  { code: 'SRV-02', name: 'Scaling & Polishing', category: 'Preventive Hygiene', durationMinutes: 45, price: 215, selected: true },
  { code: 'SRV-03', name: 'Composite Restoration', category: 'Restorative', durationMinutes: 45, price: 280, selected: true },
  { code: 'SRV-04', name: 'Simple Tooth Extraction', category: 'Oral Surgery', durationMinutes: 45, price: 320, selected: true },
  { code: 'SRV-05', name: 'Root Canal Therapy', category: 'Endodontics', durationMinutes: 60, price: 1150, selected: true },
  { code: 'SRV-06', name: 'Clear Aligner Orthodontics', category: 'Orthodontics', durationMinutes: 60, price: 5400, selected: true },
  { code: 'SRV-07', name: 'Porcelain Crown (Zirconia)', category: 'Prosthodontics', durationMinutes: 60, price: 1450, selected: true },
  { code: 'SRV-08', name: 'Dental Implant Placement', category: 'Implantology', durationMinutes: 90, price: 3200, selected: true },
  { code: 'SRV-09', name: 'In-Office Teeth Whitening', category: 'Cosmetic', durationMinutes: 60, price: 550, selected: true },
];

const DEFAULT_HOURS = [
  { dayOfWeek: 1, dayLabel: 'Monday', isOpen: true, openTime: '08:00', closeTime: '18:00', lunchStart: '12:00', lunchEnd: '13:00' },
  { dayOfWeek: 2, dayLabel: 'Tuesday', isOpen: true, openTime: '08:00', closeTime: '18:00', lunchStart: '12:00', lunchEnd: '13:00' },
  { dayOfWeek: 3, dayLabel: 'Wednesday', isOpen: true, openTime: '08:00', closeTime: '18:00', lunchStart: '12:00', lunchEnd: '13:00' },
  { dayOfWeek: 4, dayLabel: 'Thursday', isOpen: true, openTime: '08:00', closeTime: '19:00', lunchStart: '12:00', lunchEnd: '13:00' },
  { dayOfWeek: 5, dayLabel: 'Friday', isOpen: true, openTime: '08:00', closeTime: '17:00', lunchStart: '12:00', lunchEnd: '13:00' },
  { dayOfWeek: 6, dayLabel: 'Saturday', isOpen: true, openTime: '09:00', closeTime: '15:00', lunchStart: '12:00', lunchEnd: '12:30' },
  { dayOfWeek: 0, dayLabel: 'Sunday', isOpen: false, openTime: '09:00', closeTime: '15:00', lunchStart: '12:00', lunchEnd: '12:30' },
];

const SETUP_STEPS = [
  {
    title: 'Clinic details',
    description: 'These details appear on treatment plans, payment receipts, and workspace headers.',
    icon: Building2,
  },
  {
    title: 'Operating hours',
    description: 'Set the hours when patients can be booked and block off breaks.',
    icon: CalendarClock,
  },
  {
    title: 'Fee guide & procedures',
    description: 'Select standard procedures or add custom items with chair duration and CAD fees.',
    icon: ClipboardList,
  },
  {
    title: 'Invite your team',
    description: 'Assign a role to each staff member you invite. You can also send invitations later.',
    icon: UsersRound,
  },
] as const;

export default function OnboardingPage() {
  const { user, completeSession, pushToast } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [clinicName, setClinicName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState(user?.phone || '');
  const [email, setEmail] = useState(user?.email || '');
  const [leadDoctorName, setLeadDoctorName] = useState(user?.fullName || '');

  const [workingHours, setWorkingHours] = useState(DEFAULT_HOURS);
  const [defaultDuration, setDefaultDuration] = useState(45);

  const [services, setServices] = useState<ServiceDraft[]>(DEFAULT_SERVICES);
  const [customServiceName, setCustomServiceName] = useState('');
  const [customServicePrice, setCustomServicePrice] = useState('250');
  const [customServiceDuration, setCustomServiceDuration] = useState('45');

  const [invitations, setInvitations] = useState<InviteDraft[]>([]);
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<'dentist' | 'receptionist' | 'dental_assistant'>('dentist');

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const currentStep = step === 5 ? undefined : SETUP_STEPS[step - 1];
  const CurrentIcon = currentStep?.icon;

  useEffect(() => {
    if (previousStep.current !== step) {
      previousStep.current = step;
      stepHeadingRef.current?.focus();
    }
  }, [step]);

  const handleNextFromStep1 = () => {
    setError('');
    if (!clinicName.trim() || !address.trim() || !phone.trim() || !leadDoctorName.trim()) {
      setError('Please complete the clinic name, address, phone number, and principal dentist.');
      return;
    }
    setStep(2);
  };

  const addCustomService = () => {
    if (!customServiceName.trim()) return;
    setServices((prev) => [
      ...prev,
      {
        code: `SRV-${String(prev.length + 1).padStart(2, '0')}`,
        name: customServiceName.trim(),
        category: 'Additional Procedure',
        durationMinutes: Math.max(15, Number(customServiceDuration) || 45),
        price: Math.max(0, Number(customServicePrice) || 0),
        selected: true,
      },
    ]);
    setCustomServiceName('');
  };

  const addInvitation = () => {
    setError('');
    if (!invName.trim() || !invEmail.trim() || !invEmail.includes('@')) {
      setError('Please enter a valid staff name and email address.');
      return;
    }
    setInvitations((prev) => [
      ...prev,
      {
        fullName: invName.trim(),
        email: invEmail.trim().toLowerCase(),
        roleKey: invRole,
        title:
          invRole === 'dentist'
            ? 'Associate Dentist'
            : invRole === 'receptionist'
              ? 'Front Desk Coordinator'
              : 'Certified Dental Assistant',
      },
    ]);
    setInvName('');
    setInvEmail('');
  };

  const handleFinish = async (skipInvites = false) => {
    setError('');
    setSubmitting(true);
    try {
      const selectedServices = services.filter((s) => s.selected);
      const res = await apiRequest<AuthSessionPayload & { token: string }>(
        '/api/onboarding/complete',
        {
          method: 'POST',
          body: {
            clinic: {
              name: clinicName.trim(),
              address: address.trim(),
              phone: phone.trim(),
              email: email.trim(),
              leadDoctorName: leadDoctorName.trim(),
            },
            workingHours,
            defaultAppointmentDuration: defaultDuration,
            services: selectedServices,
            invitations: skipInvites ? [] : invitations,
          },
        }
      );
      completeSession(res.token, res);
      setStep(5);
      pushToast('success', 'Clinic setup completed');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete clinic setup.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="ui-auth-page min-h-screen px-4 py-6 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-[66rem] space-y-5 sm:space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 px-1">
          <DentalLogo />
          <p className="text-sm text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">Clinic setup</span>
            {user?.fullName && <span className="ml-2 border-l border-brand-border pl-2">{user.fullName}</span>}
          </p>
        </header>

        {currentStep && (
          <section aria-label="Setup progress" className="rounded-2xl border border-brand-border/65 bg-panel p-3 sm:p-4">
            <div className="mb-3 flex items-center gap-3 px-1">
              <span id="setup-progress-label" className="shrink-0 text-xs font-semibold text-brand-ink">
                Step {step} of {SETUP_STEPS.length}
              </span>
              <div
                role="progressbar"
                aria-labelledby="setup-progress-label"
                aria-valuemin={0}
                aria-valuemax={SETUP_STEPS.length}
                aria-valuenow={step}
                className="h-1.5 w-full overflow-hidden rounded-full bg-brand-tint"
              >
                <div
                  className="h-full rounded-full bg-brand motion-safe:transition-[width] motion-safe:duration-400 motion-safe:ease-out"
                  style={{ width: `${(step / SETUP_STEPS.length) * 100}%` }}
                />
              </div>
            </div>
            <ol aria-label="Setup steps" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SETUP_STEPS.map(({ title, icon: StepIcon }, idx) => {
                const isActive = step === idx + 1;
                const isDone = step > idx + 1;
                return (
                  <li
                    key={title}
                    aria-current={isActive ? 'step' : undefined}
                    className={`flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors sm:px-3 ${
                      isActive
                        ? 'border-brand-border bg-brand-tint text-brand-ink'
                        : 'border-transparent text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`grid size-7 shrink-0 place-items-center rounded-lg transition-colors ${
                        isDone
                          ? 'bg-brand-tint text-brand-ink'
                          : isActive
                            ? 'bg-brand text-white'
                            : 'bg-canvas text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isDone ? <Check className="size-4" /> : <StepIcon className="size-4" />}
                    </span>
                    <span className="text-xs font-semibold leading-snug">
                      {title}
                      {isDone && <span className="sr-only">, completed</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        <section key={step} aria-labelledby="setup-stage-title" className="ui-auth-card ui-panel-enter space-y-5 rounded-[1.75rem] p-4 sm:p-7">
          {currentStep && CurrentIcon && (
            <div className="ui-detail-hero flex flex-wrap items-center gap-3 rounded-2xl border border-brand-border/60 p-4 sm:flex-nowrap sm:gap-4 sm:p-5">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-brand-border bg-panel text-brand-ink">
                <CurrentIcon aria-hidden="true" className="size-5" />
              </span>
              <div>
                <h1 id="setup-stage-title" ref={stepHeadingRef} tabIndex={-1} className="display-title text-[1.85rem] text-slate-900 focus:outline-none sm:text-[2.15rem] dark:text-slate-50">
                  {currentStep.title}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {currentStep.description}
                </p>
              </div>
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="ui-panel-enter rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Clinic name" htmlFor="ob-name" required>
                  <input
                    id="ob-name"
                    type="text"
                    autoComplete="organization"
                    placeholder="e.g., Maple Leaf Dental Studio"
                    value={clinicName}
                    onChange={(e) => setClinicName(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
                <Field label="Principal dentist" htmlFor="ob-doc" required>
                  <input
                    id="ob-doc"
                    type="text"
                    placeholder="Dr. Jordan Miller, DDS"
                    value={leadDoctorName}
                    onChange={(e) => setLeadDoctorName(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
                <Field label="Clinic phone" htmlFor="ob-phone" required>
                  <input
                    id="ob-phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="(416) 555-0190"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
                <Field label="Contact email" htmlFor="ob-email" required>
                  <input
                    id="ob-email"
                    type="email"
                    autoComplete="email"
                    placeholder="care@mapleleafdental.ca"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
              </div>
              <Field label="Street address" htmlFor="ob-address" required>
                <input
                  id="ob-address"
                  type="text"
                  autoComplete="street-address"
                  placeholder="450 Bay St, Suite 800, Toronto, ON M5H 2R2"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className={inputClassName}
                />
              </Field>
              <div className="flex justify-end border-t border-brand-border/60 pt-4">
                <Button onClick={handleNextFromStep1}>
                  Continue to hours
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-slate-50">Weekly schedule</h2>
                <div className="w-full sm:w-48">
                  <Field label="Default slot length" htmlFor="ob-duration">
                    <select
                      id="ob-duration"
                      value={defaultDuration}
                      onChange={(e) => setDefaultDuration(Number(e.target.value))}
                      className={inputClassName}
                    >
                      <option value={30}>30 minutes</option>
                      <option value={45}>45 minutes</option>
                      <option value={60}>60 minutes</option>
                    </select>
                  </Field>
                </div>
              </div>

              <div className="divide-y divide-brand-border/65 overflow-hidden rounded-xl border border-brand-border/65">
                <div aria-hidden="true" className="hidden grid-cols-[minmax(7rem,0.55fr)_minmax(0,1fr)_minmax(0,1fr)] gap-4 bg-brand-tint/45 px-4 py-2.5 text-xs font-semibold text-brand-ink md:grid">
                  <span>Open days</span>
                  <span>Office hours</span>
                  <span>Break</span>
                </div>
                {workingHours.map((wh, index) => (
                  <div
                    key={wh.dayOfWeek}
                    className={`grid items-center gap-3 px-3 py-3 text-sm sm:px-4 md:grid-cols-[minmax(7rem,0.55fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-4 ${wh.isOpen ? '' : 'bg-brand-tint/20'}`}
                  >
                    <label className="flex cursor-pointer items-center gap-2.5 font-semibold text-slate-800 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={wh.isOpen}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setWorkingHours((prev) =>
                            prev.map((row, idx) => (idx === index ? { ...row, isOpen: checked } : row))
                          );
                        }}
                        className="size-4 accent-brand"
                      />
                      <span>{wh.dayLabel}</span>
                    </label>
                    {wh.isOpen ? (
                      <>
                        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 sm:gap-2">
                          <span aria-hidden="true" className="col-span-3 text-xs font-medium text-slate-500 md:hidden dark:text-slate-400">Office hours</span>
                          <input
                            type="time"
                            aria-label={`${wh.dayLabel} opening time`}
                            value={wh.openTime}
                            onChange={(e) =>
                              setWorkingHours((prev) =>
                                prev.map((row, idx) =>
                                  idx === index ? { ...row, openTime: e.target.value } : row
                                )
                              )
                            }
                            className={`${inputClassName} min-w-0 px-2! tabular-nums`}
                          />
                          <span className="text-slate-400">–</span>
                          <input
                            type="time"
                            aria-label={`${wh.dayLabel} closing time`}
                            value={wh.closeTime}
                            onChange={(e) =>
                              setWorkingHours((prev) =>
                                prev.map((row, idx) =>
                                  idx === index ? { ...row, closeTime: e.target.value } : row
                                )
                              )
                            }
                            className={`${inputClassName} min-w-0 px-2! tabular-nums`}
                          />
                        </div>
                        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 sm:gap-2">
                          <span aria-hidden="true" className="col-span-3 text-xs font-medium text-slate-500 md:hidden dark:text-slate-400">Break</span>
                          <input
                            type="time"
                            aria-label={`${wh.dayLabel} lunch start`}
                            value={wh.lunchStart}
                            onChange={(e) =>
                              setWorkingHours((prev) =>
                                prev.map((row, idx) =>
                                  idx === index ? { ...row, lunchStart: e.target.value } : row
                                )
                              )
                            }
                            className={`${inputClassName} min-w-0 px-2! tabular-nums`}
                          />
                          <span className="text-slate-400">–</span>
                          <input
                            type="time"
                            aria-label={`${wh.dayLabel} lunch end`}
                            value={wh.lunchEnd}
                            onChange={(e) =>
                              setWorkingHours((prev) =>
                                prev.map((row, idx) =>
                                  idx === index ? { ...row, lunchEnd: e.target.value } : row
                                )
                              )
                            }
                            className={`${inputClassName} min-w-0 px-2! tabular-nums`}
                          />
                        </div>
                      </>
                    ) : (
                      <p className="text-xs font-medium text-slate-500 md:col-span-2 dark:text-slate-400">Closed</p>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-brand-border/60 pt-4">
                <Button variant="secondary" onClick={() => setStep(1)}>
                  <ArrowLeft aria-hidden="true" className="size-4" />
                  Back
                </Button>
                <Button onClick={() => setStep(3)}>
                  Continue to fees
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-slate-50">Clinic procedures</h2>
                <p role="status" className="rounded-full bg-brand-tint px-3 py-1 text-xs font-semibold text-brand-ink">
                  {services.filter((service) => service.selected).length} selected
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {services.map((srv, idx) => (
                  <label
                    key={srv.code}
                    className={`flex min-w-0 cursor-pointer items-start justify-between gap-3 rounded-xl border p-3.5 transition-colors focus-within:ring-2 focus-within:ring-brand/45 ${
                      srv.selected
                        ? 'border-brand-border bg-brand-tint/50'
                        : 'border-slate-200 hover:border-brand-border dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={srv.selected}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setServices((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, selected: checked } : item))
                          );
                        }}
                        className="mt-0.5 size-4 shrink-0 accent-brand"
                      />
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {srv.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {srv.category} · {srv.durationMinutes} min
                        </p>
                      </div>
                    </div>
                    <span className="text-xs tabular-nums font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {formatVND(srv.price)}
                    </span>
                  </label>
                ))}
              </div>

              <div className="grid gap-3 rounded-xl border border-brand-border/60 bg-brand-tint/25 p-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,0.5fr)_minmax(0,0.6fr)_auto] sm:items-end sm:p-4">
                <Field label="Custom procedure" htmlFor="ob-custom-procedure">
                  <input
                    id="ob-custom-procedure"
                    type="text"
                    placeholder="e.g., Night Guard"
                    value={customServiceName}
                    onChange={(e) => setCustomServiceName(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
                <Field label="Minutes" htmlFor="ob-custom-duration">
                  <input
                    id="ob-custom-duration"
                    type="number"
                    min={15}
                    value={customServiceDuration}
                    onChange={(e) => setCustomServiceDuration(e.target.value)}
                    className={`${inputClassName} tabular-nums`}
                  />
                </Field>
                <Field label="Fee (CAD)" htmlFor="ob-custom-fee">
                  <input
                    id="ob-custom-fee"
                    type="number"
                    min={0}
                    step={25}
                    value={customServicePrice}
                    onChange={(e) => setCustomServicePrice(e.target.value)}
                    className={`${inputClassName} tabular-nums`}
                  />
                </Field>
                <Button variant="secondary" onClick={addCustomService}>
                  <Plus aria-hidden="true" className="size-4" />
                  Add procedure
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-brand-border/60 pt-4">
                <Button variant="secondary" onClick={() => setStep(2)}>
                  <ArrowLeft aria-hidden="true" className="size-4" />
                  Back
                </Button>
                <Button onClick={() => setStep(4)}>
                  Continue to team
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div className="grid gap-3 rounded-xl border border-brand-border/60 bg-brand-tint/25 p-3 sm:grid-cols-2 sm:items-end sm:p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,0.75fr)_auto]">
                <Field label="Staff full name" htmlFor="setup-staff-name">
                  <input
                    id="setup-staff-name"
                    type="text"
                    placeholder="e.g., Jamie Chen"
                    value={invName}
                    onChange={(e) => setInvName(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
                <Field label="Invitation email" htmlFor="setup-staff-email">
                  <input
                    id="setup-staff-email"
                    type="email"
                    placeholder="jamie@clinic.ca"
                    value={invEmail}
                    onChange={(e) => setInvEmail(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
                <Field label="Clinic role" htmlFor="setup-staff-role">
                  <select
                    id="setup-staff-role"
                    value={invRole}
                    onChange={(e) => setInvRole(e.target.value as InviteDraft['roleKey'])}
                    className={inputClassName}
                  >
                    <option value="dentist">Dentist</option>
                    <option value="receptionist">Receptionist</option>
                    <option value="dental_assistant">Assistant</option>
                  </select>
                </Field>
                <Button variant="secondary" onClick={addInvitation}>
                  <Plus aria-hidden="true" className="size-4" />
                  Add invitation
                </Button>
              </div>

              {invitations.length > 0 && (
                <div className="space-y-2">
                  <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-slate-50">
                    Pending invitations
                  </h2>
                  <ul className="divide-y divide-brand-border/65 rounded-xl border border-brand-border/65">
                    {invitations.map((inv, idx) => (
                      <li key={`${inv.email}-${idx}`} className="ui-panel-enter flex items-center justify-between gap-3 px-3 py-2.5 text-sm sm:px-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-tint text-brand-ink">
                            <UsersRound aria-hidden="true" className="size-4" />
                          </span>
                          <div className="min-w-0 break-words">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{inv.fullName}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{inv.email} · {inv.title}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setInvitations((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label={`Remove invitation for ${inv.fullName}`}
                          className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-brand dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-brand-border/60 pt-4">
                <Button variant="secondary" onClick={() => setStep(3)}>
                  <ArrowLeft aria-hidden="true" className="size-4" />
                  Back
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="ghost" onClick={() => handleFinish(true)} disabled={submitting}>
                    Skip & finish
                  </Button>
                  <Button onClick={() => handleFinish(false)} disabled={submitting} aria-busy={submitting}>
                    {submitting ? 'Setting up...' : 'Complete setup'}
                    {submitting ? (
                      <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                    ) : (
                      <ArrowRight aria-hidden="true" className="size-4" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="ui-detail-hero ui-stagger space-y-4 rounded-2xl border border-brand-border/60 px-5 py-12 text-center">
              <div className="mx-auto grid size-14 place-items-center rounded-2xl border border-brand-border bg-panel text-brand-ink">
                <CheckCircle2 aria-hidden="true" className="size-7" />
              </div>
              <h1 id="setup-stage-title" ref={stepHeadingRef} tabIndex={-1} className="display-title text-[2rem] text-slate-900 focus:outline-none dark:text-slate-50">
                Your clinic workspace is ready!
              </h1>
              <p className="mx-auto max-w-sm break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-800 dark:text-slate-200">{clinicName}</span> has
                been configured with operating hours, a fee guide in CAD, and team permissions.
              </p>
              <div className="pt-3">
                <Button size="lg" onClick={() => navigate('/dashboard', { replace: true })}>
                  Open dashboard
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
