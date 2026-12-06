import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { authLink, googleAuthorization, googleIdentity, googleSettings, mailConfigured, sendAuthMail } from './authProviders.ts';
import { canAccessPatient, checkDoctorAvailability, installDoctorWorkflow } from './doctorWorkflow.ts';
import type {
  Appointment,
  AppointmentStatus,
  AuditLog,
  Clinic,
  ClinicInvitation,
  ClinicMember,
  DentalChair,
  DentalRecord,
  DentalService,
  Expense,
  Invoice,
  InvoiceItem,
  MedicalHistory,
  ModuleKey,
  NotificationItem,
  Patient,
  PatientAttachment,
  Payment,
  PaymentMethod,
  PermissionAction,
  RoleKey,
  ToothCondition,
  TreatmentItem,
  TreatmentPlan,
  TreatmentStatus,
} from '../shared/types.ts';
import {
  ALL_MODULES,
  hasPermission,
  isAssignableStaffRole,
} from '../shared/rbac.ts';
import {
  APPOINTMENT_STATUS_META,
  addMinutesToTime,
  getTodayISOInVN,
  validateAppointmentSchedule,
} from '../shared/scheduling.ts';
import {
  calculateInvoiceBalance,
  calculateInvoicePaidAmount,
  canDirectlyDeleteVoucher,
  computeFinanceSummary,
  deriveInvoiceStatus,
} from '../shared/finance.ts';
import {
  generateId,
  generateToken,
  generateVerificationCode,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './crypto.ts';
import {
  DEMO_PASSWORD,
  PRESET_DENTAL_SERVICES,
  readAttachment,
  saveAttachment,
  buildDefaultRoleData,
  buildDefaultWorkingHours,
  getPermissionsForRole,
  getStore,
  sanitizeProfile,
  saveStore,
  withAppointmentLock,
  type StoredProfile,
} from './store.ts';

interface AuthContext {
  profile: StoredProfile;
  clinic: Clinic | null;
  member: ClinicMember | null;
  permissions: Record<ModuleKey, PermissionAction[]>;
}

interface AuthedRequest extends Request {
  auth?: AuthContext;
}

const router = express.Router();

function nowISO(): string {
  return new Date().toISOString();
}

function recordAudit(
  auth: AuthContext,
  module: ModuleKey | 'auth',
  action: string,
  entityType: string,
  entityId: string,
  summary: string
): void {
  if (!auth.clinic || !auth.member) return;
  const store = getStore();
  const entry: AuditLog = {
    id: generateId('aud'),
    clinicId: auth.clinic.id,
    actorProfileId: auth.profile.id,
    actorName: auth.profile.fullName,
    actorRole: auth.member.roleKey,
    module,
    action,
    entityType,
    entityId,
    summary,
    createdAt: nowISO(),
  };
  store.auditLogs.unshift(entry);
  if (store.auditLogs.length > 300) {
    store.auditLogs.length = 300;
  }
}

function createNotification(
  clinicId: string,
  type: NotificationItem['type'],
  title: string,
  message: string,
  targetPath: string,
  recipientProfileId?: string
): void {
  const store = getStore();
  store.notifications.unshift({
    id: generateId('noti'),
    clinicId,
    recipientProfileId,
    type,
    title,
    message,
    targetPath,
    isRead: false,
    createdAt: nowISO(),
  });
}

function buildAuthPayload(profile: StoredProfile, clinicId?: string | null) {
  const store = getStore();
  const member = store.clinicMembers.find((m) => m.profileId === profile.id && m.status === 'active' &&
    (!clinicId || m.clinicId === clinicId)) || null;
  const clinic = member ? store.clinics.find((c) => c.id === member.clinicId) || null : null;
  const permissions =
    clinic && member
      ? getPermissionsForRole(store, clinic.id, member.roleKey)
      : ({} as Record<ModuleKey, PermissionAction[]>);

  return {
    user: sanitizeProfile(profile),
    clinic,
    member,
    permissions,
    systemMode: 'local_demo' as const,
  };
}

const SESSION_COOKIE_NAME = 'dental_os_session';

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function setSessionCookie(req: Request, res: Response, token: string, ttlMs: number) {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAge = Math.max(60, Math.floor(ttlMs / 1000));
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
    isSecure ? 'SameSite=None; Secure' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isSecure ? 'SameSite=None; Secure' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  let token: string | null = null;
  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    token = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  }
  if (!token) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  const store = getStore();
  const profile = store.profiles.find((p) => p.id === payload.sub);
  if (!profile) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  if (!profile.isActive) {
    res.status(403).json({ error: 'Account has been deactivated. Please contact your clinic owner.' });
    return;
  }

  const member =
    store.clinicMembers.find(
      (m) => m.profileId === profile.id && (!payload.clinicId || m.clinicId === payload.clinicId)
    ) || null;
  if (member && member.status === 'disabled') {
    res.status(403).json({ error: 'Clinic access for this account has been disabled.' });
    return;
  }
  const clinic = member ? store.clinics.find((c) => c.id === member.clinicId) || null : null;
  const permissions =
    clinic && member
      ? getPermissionsForRole(store, clinic.id, member.roleKey)
      : ({} as Record<ModuleKey, PermissionAction[]>);

  req.auth = { profile, clinic, member, permissions };
  next();
}

function requireClinic(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.auth?.clinic || req.auth.member?.status !== 'active' || !req.auth.profile.emailVerified || !req.auth.clinic.onboardingCompleted) {
    res.status(403).json({ error: 'An active, verified clinic membership is required.' });
    return;
  }
  next();
}

function requirePermission(module: ModuleKey, action: PermissionAction) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.auth?.clinic || !req.auth?.member) {
      res.status(403).json({ error: 'You are not assigned to any clinic.' });
      return;
    }
    if (!hasPermission(req.auth.permissions, module, action)) {
      res.status(403).json({
        error: 'You do not have permission to perform this action. Please contact your clinic owner.',
      });
      return;
    }
    next();
  };
}

installDoctorWorkflow(router, requireAuth, recordAudit, createNotification);

// ---------- SYSTEM STATUS ----------
router.get('/system/status', (_req, res) => {
  res.json({
    mode: 'local_demo',
    googleOAuthConfigured: Boolean(googleSettings()),
    emailDeliveryConfigured: mailConfigured(),
    demoPasswordHint: DEMO_PASSWORD,
    demoAccounts: [
      { email: 'dr.vance@dentalos.ca', role: 'clinic_owner', label: 'Clinic Owner' },
      { email: 'dr.chen@dentalos.ca', role: 'dentist', label: 'Dentist' },
      { email: 'frontdesk@dentalos.ca', role: 'receptionist', label: 'Receptionist' },
      { email: 'assistant@dentalos.ca', role: 'dental_assistant', label: 'Dental Assistant' },
    ],
  });
});

// ---------- AUTHENTICATION ----------
router.post('/auth/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const rememberMe = Boolean(req.body?.rememberMe);

  if (!email || !password) {
    res.status(400).json({ error: 'Please enter both email and password.' });
    return;
  }

  const store = getStore();
  const profile = store.profiles.find((p) => p.email.toLowerCase() === email);
  if (!profile || !verifyPassword(password, profile.passwordHash)) {
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }

  if (!profile.isActive) {
    res.status(403).json({ error: 'Account has been deactivated. Please contact your clinic administrator.' });
    return;
  }

  const active = store.clinicMembers.find((m) => m.profileId === profile.id && m.status === 'active');
  if (!active && (store.clinicMembers.some((m) => m.profileId === profile.id && m.status === 'disabled') || profile.emailVerified && !profile.isOwnerAccount)) {
    res.status(403).json({ error: 'Staff access for this clinic has been disabled.' });
    return;
  }

  const ttlMs = rememberMe ? 1000 * 60 * 60 * 24 * 7 : 1000 * 60 * 60 * 12;
  const token = signSessionToken({ sub: profile.id, clinicId: active?.clinicId || null }, ttlMs);
  const session = buildAuthPayload(profile);
  setSessionCookie(req, res, token, ttlMs);

  res.json({
    token,
    ...session,
    demoVerificationCode: !mailConfigured() && !profile.emailVerified ? profile.verificationCode : undefined,
  });
});

router.post('/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

router.post('/auth/register', async (req, res) => {
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');
  const acceptTerms = Boolean(req.body?.acceptTerms);

  if (!fullName || !email || !phone || !password) {
    res.status(400).json({ error: 'Please complete full name, email, phone number, and password.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  if (!acceptTerms) {
    res.status(400).json({ error: 'Please accept the Terms of Service and Privacy Policy.' });
    return;
  }

  const store = getStore();
  if (store.profiles.some((p) => p.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'This email address is already registered.' });
    return;
  }

  const now = nowISO();
  const verificationCode = generateVerificationCode();
  const newProfile: StoredProfile = {
    id: generateId('usr'),
    email,
    fullName,
    phone,
    emailVerified: false,
    isActive: true,
    isOwnerAccount: true,
    passwordHash: hashPassword(password),
    verificationCode,
    verificationExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    verificationSentAt: now,
    verificationAttempts: 0,
    createdAt: now,
    updatedAt: now,
  };

  store.profiles.push(newProfile);
  saveStore();

  let verificationDeliveryFailed = false;
  try {
    await sendAuthMail(email, 'Verify your Dental OS email', `Your Dental OS verification code is ${verificationCode}. It expires in 15 minutes.`);
  } catch {
    verificationDeliveryFailed = true;
  }
  const ttlMs = 1000 * 60 * 60 * 12;
  const token = signSessionToken({ sub: newProfile.id, clinicId: null }, ttlMs);
  setSessionCookie(req, res, token, ttlMs);
  res.status(201).json({
    token,
    ...buildAuthPayload(newProfile),
    demoVerificationCode: mailConfigured() ? undefined : verificationCode,
    verificationDeliveryFailed,
  });
});

router.post('/auth/verify-email', requireAuth, (req: AuthedRequest, res) => {
  const code = String(req.body?.code || '').trim();
  const profile = req.auth!.profile;

  if (profile.emailVerified) {
    res.json({ ...buildAuthPayload(profile), message: 'Email is already verified.' });
    return;
  }

  if ((profile.verificationAttempts ?? 0) >= 5 ||
    (profile.verificationExpiresAt && Date.parse(profile.verificationExpiresAt) <= Date.now())) {
    res.status(429).json({ error: 'Request a new verification code to continue.' });
    return;
  }
  if (!code || code !== profile.verificationCode) {
    profile.verificationAttempts = (profile.verificationAttempts ?? 0) + 1;
    saveStore();
    res.status(400).json({ error: 'Invalid email verification code.' });
    return;
  }

  profile.emailVerified = true;
  profile.verificationCode = undefined;
  profile.verificationExpiresAt = undefined;
  profile.verificationAttempts = undefined;
  profile.updatedAt = nowISO();
  saveStore();

  res.json({
    ...buildAuthPayload(profile),
    message: 'Email verified successfully.',
  });
});

router.post('/auth/resend-verification', requireAuth, async (req: AuthedRequest, res) => {
  const profile = req.auth!.profile;
  if (profile.emailVerified) {
    res.json({ message: 'Email has already been verified.' });
    return;
  }
  if (mailConfigured() && profile.verificationSentAt && Date.now() - Date.parse(profile.verificationSentAt) < 60_000) {
    res.status(429).json({ error: 'Wait one minute before requesting a new code.' });
    return;
  }
  const code = generateVerificationCode();
  profile.verificationCode = code;
  profile.verificationSentAt = nowISO();
  profile.verificationExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  profile.verificationAttempts = 0;
  profile.updatedAt = nowISO();
  saveStore();
  try {
    const delivered = await sendAuthMail(profile.email, 'Verify your Dental OS email', `Your verification code is ${code}. It expires in 15 minutes.`);
    res.json({ message: delivered ? 'A new code was emailed.' : 'A demo code was generated.', demoVerificationCode: delivered ? undefined : code });
  } catch {
    res.status(502).json({ error: 'Email delivery is temporarily unavailable. Try again in a minute.' });
  }
});

router.post('/auth/forgot-password', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email) {
    res.status(400).json({ error: 'Please enter your email address.' });
    return;
  }
  const message = 'If the account supports email recovery, check its inbox for a password reset link.';
  const store = getStore();
  const profile = store.profiles.find((p) => p.email.toLowerCase() === email && p.isActive && p.emailVerified);
  const deliver = mailConfigured();
  // Test addresses are reserved for synthetic users in local and staging review.
  const demo = !deliver && email.endsWith('.test');
  if (!profile || (!deliver && !demo) || (deliver && profile.resetRequestedAt &&
    Date.now() - Date.parse(profile.resetRequestedAt) < 60_000)) {
    res.json({ message });
    return;
  }
  const resetToken = generateToken();
  profile.resetToken = resetToken;
  profile.resetTokenExpiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  profile.resetRequestedAt = nowISO();
  saveStore();

  if (demo) {
    res.json({ message: 'A reset link was generated for this synthetic test account.', demoResetToken: resetToken });
    return;
  }
  try {
    await sendAuthMail(profile.email, 'Reset your Dental OS password',
      `Reset your password within 30 minutes: ${authLink('/reset-password', resetToken)}`);
  } catch {
    // Keep the response independent of account existence.
    console.error('Dental OS reset email could not be delivered.');
  }
  res.json({ message });
});

router.post('/auth/reset-password', (req, res) => {
  const token = String(req.body?.token || '').trim();
  const newPassword = String(req.body?.newPassword || '');

  if (!token || newPassword.length < 8) {
    res.status(400).json({ error: 'Invalid reset token or password shorter than 8 characters.' });
    return;
  }

  const store = getStore();
  const profile = store.profiles.find((p) => p.resetToken === token);
  if (
    !profile ||
    !profile.resetTokenExpiresAt ||
    new Date(profile.resetTokenExpiresAt).getTime() < Date.now()
  ) {
    res.status(400).json({ error: 'Password reset link is invalid or has expired.' });
    return;
  }

  profile.passwordHash = hashPassword(newPassword);
  profile.resetToken = undefined;
  profile.resetTokenExpiresAt = undefined;
  profile.updatedAt = nowISO();
  saveStore();

  res.json({ message: 'Password updated successfully. You can now sign in with your new password.' });
});

router.get('/auth/invitation/:token', (req, res) => {
  const token = String(req.params.token || '').trim();
  const store = getStore();
  const invite = store.clinicInvitations.find((inv) => inv.token === token);
  if (!invite || invite.status !== 'pending') {
    res.status(404).json({ error: 'Invitation not found or already used.' });
    return;
  }
  if (new Date(invite.expiresAt).getTime() < Date.now()) {
    invite.status = 'expired';
    saveStore();
    res.status(410).json({ error: 'Clinic invitation has expired.' });
    return;
  }
  const clinic = store.clinics.find((c) => c.id === invite.clinicId);
  res.json({
    invitation: {
      email: invite.email,
      fullName: invite.fullName,
      roleKey: invite.roleKey,
      title: invite.title,
      clinicName: clinic?.name || 'DENTAL OS Clinic',
    },
  });
});

router.post('/auth/accept-invitation', (req, res) => {
  const token = String(req.body?.token || '').trim();
  const fullName = String(req.body?.fullName || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');

  if (!token || !fullName || !phone || password.length < 8) {
    res.status(400).json({ error: 'Please enter all required details and a password of at least 8 characters.' });
    return;
  }

  const store = getStore();
  const invite = store.clinicInvitations.find((inv) => inv.token === token && inv.status === 'pending');
  if (!invite) {
    res.status(404).json({ error: 'Invitation is invalid or no longer active.' });
    return;
  }
  if (new Date(invite.expiresAt).getTime() <= Date.now()) {
    invite.status = 'expired';
    saveStore();
    res.status(410).json({ error: 'Clinic invitation has expired.' });
    return;
  }
  if (!isAssignableStaffRole(invite.roleKey)) {
    res.status(403).json({ error: 'Staff invitations cannot grant Clinic Owner privileges.' });
    return;
  }

  const now = nowISO();
  let profile = store.profiles.find((p) => p.email.toLowerCase() === invite.email.toLowerCase());
  if (profile && (!profile.isActive || !verifyPassword(password, profile.passwordHash))) {
    res.status(403).json({ error: 'Use your existing account password to accept this invitation.' });
    return;
  }
  if (profile && store.clinicMembers.some((m) => m.clinicId === invite.clinicId && m.profileId === profile!.id && m.status === 'disabled')) {
    res.status(403).json({ error: 'Clinic access has been disabled. Contact the clinic owner.' });
    return;
  }
  if (!profile) {
    profile = {
      id: generateId('usr'),
      email: invite.email.toLowerCase(),
      fullName,
      phone,
      emailVerified: true,
      isActive: true,
      isOwnerAccount: false,
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
    };
    store.profiles.push(profile);
  } else {
    profile.fullName = fullName;
    profile.phone = phone;
    profile.emailVerified = true;
    profile.updatedAt = now;
  }

  const existingMember = store.clinicMembers.find(
    (m) => m.clinicId === invite.clinicId && m.profileId === profile!.id
  );
  if (!existingMember) {
    store.clinicMembers.push({
      id: generateId('mem'),
      clinicId: invite.clinicId,
      profileId: profile.id,
      roleKey: invite.roleKey,
      title: invite.title,
      workScheduleSummary: 'Mon – Sat (08:00 – 18:00)',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
  }

  invite.status = 'accepted';
  saveStore();

  const ttlMs = 1000 * 60 * 60 * 12;
  const sessionToken = signSessionToken({ sub: profile.id, clinicId: invite.clinicId }, ttlMs);
  setSessionCookie(req, res, sessionToken, ttlMs);
  res.json({
    token: sessionToken,
    ...buildAuthPayload(profile, invite.clinicId),
  });
});

const googleCookie = 'dental_google_handshake';

function startGoogle(res: Response, profileId?: string) {
  const settings = googleSettings();
  if (!settings) { res.status(503).json({ error: 'Google sign-in is not configured.' }); return; }
  const state = generateToken();
  const verifier = generateToken() + generateToken();
  const ttlMs = 10 * 60_000;
  res.cookie(googleCookie, signSessionToken({ sub: state, clinicId: profileId ? `${verifier}:${profileId}` : verifier }, ttlMs), {
    httpOnly: true, sameSite: 'lax', secure: settings.redirect.startsWith('https:'), path: '/api/auth/google/callback', maxAge: ttlMs,
  });
  res.redirect(googleAuthorization(settings, state, verifier));
}

router.get('/auth/google/start', (_req, res) => startGoogle(res));

router.get('/auth/google/link', requireAuth, requireClinic, (req: AuthedRequest, res) => {
  startGoogle(res, req.auth!.profile.id);
});

router.get('/auth/google/callback', async (req, res) => {
  const settings = googleSettings();
  const token = parseCookieValue(req.headers.cookie, googleCookie);
  const stored = token ? verifySessionToken(token) : null;
  res.clearCookie(googleCookie, { path: '/api/auth/google/callback' });
  if (!settings || !stored?.clinicId || req.query.state !== stored.sub || typeof req.query.code !== 'string') {
    res.redirect('/login?google=failed');
    return;
  }
  try {
    const [verifier, profileId] = stored.clinicId.split(':');
    const identity = await googleIdentity(settings, req.query.code, verifier, stored.sub);
    const store = getStore();
    if (profileId) {
      const sessionToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
      const session = sessionToken && verifySessionToken(sessionToken);
      const current = store.profiles.find((p) => p.id === profileId && p.isActive && p.emailVerified);
      if (!session || session.sub !== profileId || !current || store.profiles.some((p) =>
        p.id !== profileId && p.googleSubject === identity.subject)) {
        res.redirect('/profile?google=failed');
        return;
      }
      current.googleSubject = identity.subject;
      current.updatedAt = nowISO();
      saveStore();
      res.redirect('/profile?google=linked');
      return;
    }
    const profile = store.profiles.find((p) => p.googleSubject === identity.subject && p.isActive && p.emailVerified);
    const member = profile && store.clinicMembers.find((m) => m.profileId === profile.id && m.status === 'active');
    if (!profile || !member) { res.redirect('/login?google=not-linked'); return; }
    const ttlMs = 12 * 60 * 60_000;
    setSessionCookie(req, res, signSessionToken({ sub: profile.id, clinicId: member.clinicId }, ttlMs), ttlMs);
    res.redirect('/dashboard');
  } catch {
    res.redirect('/login?google=failed');
  }
});

router.get('/auth/session', (req, res) => {
  const header = req.headers.authorization;
  const token =
    header && header.startsWith('Bearer ')
      ? header.slice('Bearer '.length).trim()
      : parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (!token) {
    res.json({ authenticated: false });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.json({ authenticated: false });
    return;
  }
  const store = getStore();
  const profile = store.profiles.find((p) => p.id === payload.sub);
  if (!profile || !profile.isActive) {
    res.json({ authenticated: false });
    return;
  }
  const member = store.clinicMembers.find((m) => m.profileId === profile.id && (!payload.clinicId || m.clinicId === payload.clinicId));
  if (member && member.status === 'disabled') {
    res.json({ authenticated: false });
    return;
  }
  res.json({ authenticated: true, ...buildAuthPayload(profile, payload.clinicId) });
});

router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json(buildAuthPayload(req.auth!.profile, req.auth!.clinic?.id));
});

router.put('/auth/profile', requireAuth, (req: AuthedRequest, res) => {
  const profile = req.auth!.profile;
  const fullName = String(req.body?.fullName || '').trim();
  const phone = String(req.body?.phone || '').trim();
  if (!fullName || !phone) {
    res.status(400).json({ error: 'Full name and phone number are required.' });
    return;
  }
  profile.fullName = fullName;
  profile.phone = phone;
  profile.updatedAt = nowISO();
  saveStore();
  res.json(buildAuthPayload(profile));
});

router.post('/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
  const profile = req.auth!.profile;
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (!verifyPassword(currentPassword, profile.passwordHash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    return;
  }
  profile.passwordHash = hashPassword(newPassword);
  profile.updatedAt = nowISO();
  saveStore();
  res.json({ message: 'Password changed successfully.' });
});

// ---------- ONBOARDING (4-STEP CLINIC SETUP WIZARD) ----------
router.post('/onboarding/complete', requireAuth, async (req: AuthedRequest, res) => {
  const profile = req.auth!.profile;
  if (!profile.emailVerified) {
    res.status(403).json({ error: 'Please verify your email address before setting up your clinic.' });
    return;
  }
  if (!profile.isOwnerAccount) {
    res.status(403).json({ error: 'Only Clinic Owner accounts can initialize a new clinic.' });
    return;
  }

  const clinicInput = req.body?.clinic || {};
  const workingHoursInput = Array.isArray(req.body?.workingHours) ? req.body.workingHours : [];
  const defaultDuration = Number(req.body?.defaultAppointmentDuration) || 45;
  const servicesInput = Array.isArray(req.body?.services) ? req.body.services : [];
  const invitationsInput = Array.isArray(req.body?.invitations) ? req.body.invitations : [];

  if (!clinicInput.name || !clinicInput.address || !clinicInput.phone || !clinicInput.leadDoctorName) {
    res.status(400).json({ error: 'Please complete all required clinic information.' });
    return;
  }

  const store = getStore();
  const now = nowISO();
  const clinicId = generateId('clinic');

  const clinic: Clinic = {
    id: clinicId,
    name: String(clinicInput.name).trim(),
    logoUrl: clinicInput.logoUrl ? String(clinicInput.logoUrl) : undefined,
    address: String(clinicInput.address).trim(),
    phone: String(clinicInput.phone).trim(),
    email: String(clinicInput.email || profile.email).trim(),
    leadDoctorName: String(clinicInput.leadDoctorName).trim(),
    status: 'active',
    onboardingCompleted: true,
    createdAt: now,
    updatedAt: now,
    createdBy: profile.id,
  };
  store.clinics.push(clinic);

  store.clinicSettings.push({
    id: generateId('set'),
    clinicId,
    defaultAppointmentDuration: defaultDuration,
    timezone: 'America/Toronto',
    currency: 'CAD',
    holidays: [],
    updatedAt: now,
  });

  const ownerMember: ClinicMember = {
    id: generateId('mem'),
    clinicId,
    profileId: profile.id,
    roleKey: 'clinic_owner',
    title: 'Clinic Owner · Lead Dentist',
    workScheduleSummary: 'Mon – Sat (08:00 – 18:00)',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  store.clinicMembers.push(ownerMember);

  const roleData = buildDefaultRoleData(clinicId, now);
  store.roles.push(...roleData.roles);
  store.rolePermissions.push(...roleData.rolePermissions);

  const hours =
    workingHoursInput.length > 0
      ? workingHoursInput.map((wh: any) => ({
          id: generateId('wh'),
          clinicId,
          dayOfWeek: Number(wh.dayOfWeek),
          dayLabel: String(wh.dayLabel || ''),
          isOpen: Boolean(wh.isOpen),
          openTime: String(wh.openTime || '08:00'),
          closeTime: String(wh.closeTime || '19:00'),
          lunchStart: String(wh.lunchStart || '12:00'),
          lunchEnd: String(wh.lunchEnd || '13:30'),
          updatedAt: now,
        }))
      : buildDefaultWorkingHours(clinicId, now);
  store.workingHours.push(...hours);

  // Default 2 chairs so clinic can book immediately
  store.dentalChairs.push(
    {
      id: generateId('chair'),
      clinicId,
      code: 'CH-01',
      roomName: 'Operatory Suite 01',
      status: 'available',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateId('chair'),
      clinicId,
      code: 'CH-02',
      roomName: 'Operatory Suite 02',
      status: 'available',
      createdAt: now,
      updatedAt: now,
    }
  );

  const chosenServices = servicesInput.length > 0 ? servicesInput : PRESET_DENTAL_SERVICES;
  chosenServices.forEach((srv: any, index: number) => {
    store.services.push({
      id: generateId('srv'),
      clinicId,
      code: String(srv.code || `SRV-${String(index + 1).padStart(2, '0')}`),
      name: String(srv.name).trim(),
      category: String(srv.category || 'General Dentistry'),
      durationMinutes: Number(srv.durationMinutes) || defaultDuration,
      price: Math.max(0, Number(srv.price) || 0),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
  });

  const createdInvites: ClinicInvitation[] = [];
  for (const inv of invitationsInput) {
    const invEmail = String(inv.email || '').trim().toLowerCase();
    const roleKey = String(inv.roleKey || '');
    if (!invEmail || !isAssignableStaffRole(roleKey)) continue;
    const item: ClinicInvitation = {
      id: generateId('inv'),
      clinicId,
      email: invEmail,
      fullName: String(inv.fullName || invEmail.split('@')[0]),
      roleKey,
      title: String(inv.title || (roleKey === 'dentist' ? 'Dentist' : roleKey === 'receptionist' ? 'Receptionist' : 'Dental Assistant')),
      token: generateToken(),
      status: 'pending',
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString(),
      createdAt: now,
      createdBy: profile.id,
    };
    store.clinicInvitations.push(item);
    createdInvites.push(item);
  }

  createNotification(
    clinicId,
    'internal',
    'Welcome to DENTAL OS',
    `${clinic.name} setup is complete and ready for daily clinic operations.`,
    '/dashboard'
  );

  saveStore();

  if (mailConfigured()) {
    await Promise.all(createdInvites.map(async (invite) => {
      try {
        await sendAuthMail(invite.email, 'You have been invited to Dental OS',
          `Accept your clinic invitation: ${authLink('/accept-invitation', invite.token)}`);
      } catch {
        console.error('Dental OS onboarding invitation could not be delivered.');
      }
    }));
  }
  const ttlMs = 1000 * 60 * 60 * 12;
  const token = signSessionToken({ sub: profile.id, clinicId }, ttlMs);
  setSessionCookie(req, res, token, ttlMs);
  res.status(201).json({
    token,
    ...buildAuthPayload(profile),
    invitations: createdInvites,
  });
});

// ---------- DASHBOARD ----------
router.get('/dashboard', requireAuth, requireClinic, requirePermission('dashboard', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const member = req.auth!.member!;
  const permissions = req.auth!.permissions;
  const today = getTodayISOInVN();
  const range = String(req.query.range || '7d'); // 7d | 30d | month

  const allClinicAppointments = store.appointments.filter((a) => a.clinicId === clinicId && !a.archivedAt);
  // Dentists see their own appointments primarily on dashboard, others see clinic-wide
  const scopedAppointments =
    member.roleKey === 'dentist'
      ? allClinicAppointments.filter((a) => a.dentistId === member.id)
      : allClinicAppointments;

  const todayAppointments = scopedAppointments
    .filter((a) => a.date === today)
    .sort((a, b) => a.startTime.localeCompare(b.startTime))
    .map((a) => {
      const patient = store.patients.find((p) => p.id === a.patientId);
      const service = store.services.find((s) => s.id === a.serviceId);
      const dentistMem = store.clinicMembers.find((m) => m.id === a.dentistId);
      const dentistProf = dentistMem ? store.profiles.find((p) => p.id === dentistMem.profileId) : null;
      const chair = store.dentalChairs.find((c) => c.id === a.chairId);
      return {
        ...a,
        patientName: patient?.fullName || '—',
        patientPhone: patient?.phone || '',
        serviceName: service?.name || '—',
        dentistName: dentistProf?.fullName || '—',
        chairCode: chair?.code || '—',
      };
    });

  const upcomingAppointments = scopedAppointments
    .filter((a) => a.date > today && a.status !== 'cancelled' && a.status !== 'no_show')
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
    .slice(0, 6)
    .map((a) => {
      const patient = store.patients.find((p) => p.id === a.patientId);
      const service = store.services.find((s) => s.id === a.serviceId);
      const dentistMem = store.clinicMembers.find((m) => m.id === a.dentistId);
      const dentistProf = dentistMem ? store.profiles.find((p) => p.id === dentistMem.profileId) : null;
      return {
        ...a,
        patientName: patient?.fullName || '—',
        serviceName: service?.name || '—',
        dentistName: dentistProf?.fullName || '—',
      };
    });

  const waitingPatientsCount = todayAppointments.filter(
    (a) => a.status === 'arrived'
  ).length;

  const activeTreatments = store.treatmentPlans.filter(
    (tp) =>
      tp.clinicId === clinicId &&
      (tp.status === 'in_progress' || tp.status === 'follow_up') &&
      (member.roleKey !== 'dentist' || tp.dentistId === member.id)
  );

  const canViewFinance = hasPermission(permissions, 'finance', 'view');
  let todayRevenue = 0;
  let revenueSeries: Array<{ date: string; label: string; revenue: number; collected: number }> = [];

  if (canViewFinance) {
    const clinicPayments = store.payments.filter((p) => p.clinicId === clinicId);
    const clinicInvoices = store.invoices.filter((inv) => inv.clinicId === clinicId && inv.status !== 'draft');

    todayRevenue = clinicPayments
      .filter((p) => p.paidAt.slice(0, 10) === today)
      .reduce((sum, p) => sum + p.amount, 0);

    const daysCount = range === '30d' ? 30 : range === 'month' ? Number(today.slice(8, 10)) || 15 : 7;
    const [baseY, baseM, baseD] = today.split('-').map(Number);
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(baseY, baseM - 1, baseD - i));
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      const iso = `${y}-${m}-${day}`;
      const rev = clinicInvoices
        .filter((inv) => inv.issueDate === iso)
        .reduce((s, inv) => s + inv.finalAmount, 0);
      const col = clinicPayments
        .filter((p) => p.paidAt.slice(0, 10) === iso)
        .reduce((s, p) => s + p.amount, 0);
      revenueSeries.push({
        date: iso,
        label: `${m}/${day}`,
        revenue: rev,
        collected: col,
      });
    }
  }

  const activityFeed = store.auditLogs
    .filter((log) => log.clinicId === clinicId)
    .filter((log) => (canViewFinance ? true : log.module !== 'finance'))
    .slice(0, 10);

  res.json({
    today,
    kpis: {
      todayAppointmentsCount: todayAppointments.length,
      waitingPatientsCount,
      upcomingRecallsCount: scopedAppointments.filter((a) => a.date >= today && a.isFollowUp && ['pending', 'confirmed', 'arrived'].includes(a.status)).length,
      activeTreatmentsCount: activeTreatments.length,
      todayRevenue: canViewFinance ? todayRevenue : null,
    },
    canViewFinance,
    todayAppointments,
    upcomingAppointments,
    revenueSeries,
    activityFeed,
  });
});

// ---------- GLOBAL SEARCH (RBAC SCOPED) ----------
router.get('/search', requireAuth, requireClinic, (req: AuthedRequest, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q || q.length < 2) {
    res.json({ patients: [], appointments: [], treatments: [] });
    return;
  }
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const permissions = req.auth!.permissions;

  const patients = hasPermission(permissions, 'patients', 'view')
    ? store.patients
        .filter(
          (p) =>
            p.clinicId === clinicId &&
            canAccessPatient(store, req.auth!, p.id) &&
            p.status !== 'archived' &&
            (p.fullName.toLowerCase().includes(q) ||
              p.phone.replace(/\s+/g, '').includes(q.replace(/\s+/g, '')) ||
              p.code.toLowerCase().includes(q))
        )
        .slice(0, 5)
        .map((p) => ({ id: p.id, code: p.code, fullName: p.fullName, phone: p.phone }))
    : [];

  const treatments = hasPermission(permissions, 'treatments', 'view')
    ? store.treatmentPlans
        .filter(
          (tp) =>
            tp.clinicId === clinicId &&
            (req.auth!.member!.roleKey !== 'dentist' || tp.dentistId === req.auth!.member!.id) &&
            (tp.title.toLowerCase().includes(q) || tp.code.toLowerCase().includes(q))
        )
        .slice(0, 5)
        .map((tp) => ({ id: tp.id, code: tp.code, title: tp.title, status: tp.status }))
    : [];

  const appointments = hasPermission(permissions, 'appointments', 'view')
    ? store.appointments
        .filter((a) => {
          if (a.clinicId !== clinicId || a.archivedAt ||
              (req.auth!.member!.roleKey === 'dentist' && a.dentistId !== req.auth!.member!.id)) return false;
          const patient = store.patients.find((p) => p.id === a.patientId);
          return (
            patient?.fullName.toLowerCase().includes(q) ||
            patient?.phone.replace(/\s+/g, '').includes(q.replace(/\s+/g, '')) ||
            (a.notes || '').toLowerCase().includes(q)
          );
        })
        .slice(0, 5)
        .map((a) => {
          const patient = store.patients.find((p) => p.id === a.patientId);
          return {
            id: a.id,
            date: a.date,
            startTime: a.startTime,
            patientName: patient?.fullName || '—',
            status: a.status,
          };
        })
    : [];

  res.json({ patients, appointments, treatments });
});

// ---------- CLINIC MANAGEMENT ----------
router.get('/clinic', requireAuth, requireClinic, requirePermission('clinic', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const clinic = store.clinics.find((c) => c.id === clinicId)!;
  const settings = store.clinicSettings.find((s) => s.clinicId === clinicId) || null;
  const workingHours = store.workingHours
    .filter((wh) => wh.clinicId === clinicId)
    .sort((a, b) => (a.dayOfWeek === 0 ? 7 : a.dayOfWeek) - (b.dayOfWeek === 0 ? 7 : b.dayOfWeek));
  const services = store.services.filter((s) => s.clinicId === clinicId);
  const chairs = store.dentalChairs.filter((c) => c.clinicId === clinicId);

  res.json({ clinic, settings, workingHours, services, chairs });
});

router.put('/clinic', requireAuth, requireClinic, requirePermission('clinic', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const clinic = store.clinics.find((c) => c.id === clinicId)!;
  const { name, address, phone, email, leadDoctorName, status } = req.body || {};

  if (!name || !address || !phone) {
    res.status(400).json({ error: 'Clinic name, address, and phone number are required.' });
    return;
  }

  clinic.name = String(name).trim();
  clinic.address = String(address).trim();
  clinic.phone = String(phone).trim();
  if (email) clinic.email = String(email).trim();
  if (leadDoctorName) clinic.leadDoctorName = String(leadDoctorName).trim();
  if (status === 'active' || status === 'inactive') clinic.status = status;
  clinic.updatedAt = nowISO();

  recordAudit(req.auth!, 'clinic', 'UPDATE_CLINIC', 'clinic', clinic.id, `Updated clinic profile for ${clinic.name}.`);
  saveStore();
  res.json({ clinic });
});

router.put('/clinic/working-hours', requireAuth, requireClinic, requirePermission('clinic', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const incoming = Array.isArray(req.body?.workingHours) ? req.body.workingHours : [];
  const holidays = Array.isArray(req.body?.holidays) ? req.body.holidays.map(String) : undefined;
  const defaultAppointmentDuration = req.body?.defaultAppointmentDuration
    ? Number(req.body.defaultAppointmentDuration)
    : undefined;
  const now = nowISO();

  for (const row of incoming) {
    const existing = store.workingHours.find(
      (wh) => wh.clinicId === clinicId && wh.dayOfWeek === Number(row.dayOfWeek)
    );
    if (existing) {
      existing.isOpen = Boolean(row.isOpen);
      existing.openTime = String(row.openTime || existing.openTime);
      existing.closeTime = String(row.closeTime || existing.closeTime);
      existing.lunchStart = String(row.lunchStart || '');
      existing.lunchEnd = String(row.lunchEnd || '');
      existing.updatedAt = now;
    }
  }

  const setting = store.clinicSettings.find((s) => s.clinicId === clinicId);
  if (setting) {
    if (holidays) setting.holidays = holidays;
    if (defaultAppointmentDuration && defaultAppointmentDuration >= 10) {
      setting.defaultAppointmentDuration = defaultAppointmentDuration;
    }
    setting.updatedAt = now;
  }

  recordAudit(req.auth!, 'clinic', 'UPDATE_WORKING_HOURS', 'working_hours', clinicId, 'Updated clinic working hours and holidays.');
  saveStore();
  res.json({
    workingHours: store.workingHours.filter((wh) => wh.clinicId === clinicId),
    settings: setting,
  });
});

router.post('/clinic/services', requireAuth, requireClinic, requirePermission('clinic', 'create'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { code, name, category, durationMinutes, price } = req.body || {};

  if (!name || !category) {
    res.status(400).json({ error: 'Service name and category are required.' });
    return;
  }

  const clinicServices = store.services.filter((s) => s.clinicId === clinicId);
  const finalCode = String(code || `SRV-${String(clinicServices.length + 1).padStart(2, '0')}`).trim();
  const now = nowISO();
  const item: DentalService = {
    id: generateId('srv'),
    clinicId,
    code: finalCode,
    name: String(name).trim(),
    category: String(category).trim(),
    durationMinutes: Math.max(10, Number(durationMinutes) || 30),
    price: Math.max(0, Number(price) || 0),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  store.services.push(item);
  recordAudit(req.auth!, 'clinic', 'CREATE_SERVICE', 'service', item.id, `Added dental service ${item.name} (${item.code}).`);
  saveStore();
  res.status(201).json({ service: item });
});

router.put('/clinic/services/:id', requireAuth, requireClinic, requirePermission('clinic', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const service = store.services.find((s) => s.id === req.params.id && s.clinicId === clinicId);
  if (!service) {
    res.status(404).json({ error: 'Dental service not found.' });
    return;
  }
  const { code, name, category, durationMinutes, price, isActive } = req.body || {};
  if (code !== undefined) service.code = String(code).trim();
  if (name !== undefined) service.name = String(name).trim();
  if (category !== undefined) service.category = String(category).trim();
  if (durationMinutes !== undefined) service.durationMinutes = Math.max(10, Number(durationMinutes));
  if (price !== undefined) service.price = Math.max(0, Number(price));
  if (isActive !== undefined) service.isActive = Boolean(isActive);
  service.updatedAt = nowISO();

  recordAudit(req.auth!, 'clinic', 'UPDATE_SERVICE', 'service', service.id, `Updated dental service ${service.name}.`);
  saveStore();
  res.json({ service });
});

router.post('/clinic/chairs', requireAuth, requireClinic, requirePermission('clinic', 'create'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { code, roomName, status, notes } = req.body || {};
  if (!code || !roomName) {
    res.status(400).json({ error: 'Chair code and operatory room name are required.' });
    return;
  }
  const now = nowISO();
  const chair: DentalChair = {
    id: generateId('chair'),
    clinicId,
    code: String(code).trim(),
    roomName: String(roomName).trim(),
    status: status || 'available',
    notes: notes ? String(notes).trim() : undefined,
    createdAt: now,
    updatedAt: now,
  };
  store.dentalChairs.push(chair);
  recordAudit(req.auth!, 'clinic', 'CREATE_CHAIR', 'dental_chair', chair.id, `Added dental chair ${chair.code} (${chair.roomName}).`);
  saveStore();
  res.status(201).json({ chair });
});

router.put('/clinic/chairs/:id', requireAuth, requireClinic, requirePermission('clinic', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const chair = store.dentalChairs.find((c) => c.id === req.params.id && c.clinicId === clinicId);
  if (!chair) {
    res.status(404).json({ error: 'Dental chair not found.' });
    return;
  }
  const { code, roomName, status, notes } = req.body || {};
  if (code !== undefined) chair.code = String(code).trim();
  if (roomName !== undefined) chair.roomName = String(roomName).trim();
  if (status !== undefined) chair.status = status;
  if (notes !== undefined) chair.notes = String(notes).trim();
  chair.updatedAt = nowISO();

  recordAudit(req.auth!, 'clinic', 'UPDATE_CHAIR', 'dental_chair', chair.id, `Updated dental chair ${chair.code}.`);
  saveStore();
  res.json({ chair });
});

// ---------- APPOINTMENTS ----------
router.get('/appointments', requireAuth, requireClinic, requirePermission('appointments', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { dentistId, serviceId, status, search } = req.query;

  let list = store.appointments.filter((a) => a.clinicId === clinicId && !a.archivedAt &&
    (req.auth!.member!.roleKey !== 'dentist' || a.dentistId === req.auth!.member!.id));
  if (dentistId && dentistId !== 'all') list = list.filter((a) => a.dentistId === dentistId);
  if (serviceId && serviceId !== 'all') list = list.filter((a) => a.serviceId === serviceId);
  if (status && status !== 'all') list = list.filter((a) => a.status === status);

  const enriched = list
    .map((a) => {
      const patient = store.patients.find((p) => p.id === a.patientId);
      const service = store.services.find((s) => s.id === a.serviceId);
      const chair = store.dentalChairs.find((c) => c.id === a.chairId);
      const dentistMem = store.clinicMembers.find((m) => m.id === a.dentistId);
      const dentistProf = dentistMem ? store.profiles.find((p) => p.id === dentistMem.profileId) : null;
      const history = store.appointmentHistory
        .filter((h) => h.appointmentId === a.id && h.clinicId === clinicId)
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt));

      return {
        ...a,
        patientName: patient?.fullName || '—',
        patientPhone: patient?.phone || '',
        patientCode: patient?.code || '',
        serviceName: service?.name || '—',
        serviceDuration: service?.durationMinutes || 45,
        chairCode: chair?.code || '—',
        chairRoom: chair?.roomName || '—',
        dentistName: dentistProf?.fullName || '—',
        history,
      };
    })
    .filter((item) => {
      if (!search) return true;
      const q = String(search).trim().toLowerCase();
      return (
        item.patientName.toLowerCase().includes(q) ||
        item.patientPhone.replace(/\s+/g, '').includes(q.replace(/\s+/g, '')) ||
        item.serviceName.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

  const dentists = store.clinicMembers
    .filter((m) => m.clinicId === clinicId && m.status === 'active' && (m.roleKey === 'dentist' || m.roleKey === 'clinic_owner'))
    .map((m) => {
      const prof = store.profiles.find((p) => p.id === m.profileId);
      return { id: m.id, fullName: prof?.fullName || 'Dentist', title: m.title };
    });

  const services = store.services.filter((s) => s.clinicId === clinicId && s.isActive);
  const chairs = store.dentalChairs.filter((c) => c.clinicId === clinicId && c.status !== 'archived');
  const patients = store.patients
    .filter((p) => p.clinicId === clinicId && p.status !== 'archived' && canAccessPatient(store, req.auth!, p.id))
    .map((p) => ({ id: p.id, code: p.code, fullName: p.fullName, phone: p.phone }));
  const workingHours = store.workingHours.filter((wh) => wh.clinicId === clinicId);

  res.json({ appointments: enriched, dentists, services, chairs, patients, workingHours });
});

router.post('/appointments', requireAuth, requireClinic, requirePermission('appointments', 'create'), async (req: AuthedRequest, res) => {
  try {
    const result = await withAppointmentLock(() => {
      const store = getStore();
      const clinicId = req.auth!.clinic!.id;
      const body = req.body || {};

      let patientId = String(body.patientId || '').trim();
      let newPatient: Patient | undefined;
      if (!patientId && body.newPatient?.fullName && body.newPatient?.phone) {
        const now = nowISO();
        const existingCount = store.patients.filter((p) => p.clinicId === clinicId).length;
        newPatient = {
          id: generateId('pat'),
          clinicId,
          code: `PT-2026-${String(existingCount + 1).padStart(3, '0')}`,
          fullName: String(body.newPatient.fullName).trim(),
          phone: String(body.newPatient.phone).trim(),
          dateOfBirth: String(body.newPatient.dateOfBirth || '1995-01-01'),
          gender: body.newPatient.gender || 'other',
          assignedDentistId: body.dentistId || undefined,
          status: 'active',
          createdAt: now,
          updatedAt: now,
          createdBy: req.auth!.profile.id,
        };
        patientId = newPatient.id;
      }

      const dentistId = String(body.dentistId || '').trim();
      const serviceId = String(body.serviceId || '').trim();
      const chairId = String(body.chairId || '').trim();
      const date = String(body.date || '').trim();
      const startTime = String(body.startTime || '').trim();
      let endTime = String(body.endTime || '').trim();

      if (!patientId || !dentistId || !serviceId || !chairId || !date || !startTime) {
        return { status: 400, payload: { error: 'Please select a patient, service, dentist, chair, date, and time.' } };
      }

      const service = store.services.find((s) => s.id === serviceId && s.clinicId === clinicId);
      if (!endTime && service) {
        endTime = addMinutesToTime(startTime, service.durationMinutes);
      }

      const dentist = store.clinicMembers.find((m) => m.id === dentistId && m.clinicId === clinicId &&
        m.status === 'active' && ['dentist', 'clinic_owner'].includes(m.roleKey));
      const chair = store.dentalChairs.find((c) => c.id === chairId && c.clinicId === clinicId && c.status !== 'archived' && c.status !== 'maintenance');
      if (!service?.isActive || !dentist || !chair || (!newPatient && !canAccessPatient(store, req.auth!, patientId)) ||
        (req.auth!.member!.roleKey === 'dentist' && dentistId !== req.auth!.member!.id)) {
        return { status: 400, payload: { error: 'Select an available clinic service, chair and assigned patient and dentist.' } };
      }
      const availability = checkDoctorAvailability(store, clinicId, dentistId, date, startTime, endTime);
      if (availability) return { status: 409, payload: { error: availability } };
      const requested = body.deskRequestId ? store.deskRequests?.find((r) => r.id === body.deskRequestId && r.clinicId === clinicId &&
        r.kind === 'book' && r.status === 'pending' && r.patientId === patientId && r.dentistId === dentistId) : undefined;
      if (body.deskRequestId && (!requested || !['clinic_owner', 'receptionist'].includes(req.auth!.member!.roleKey))) {
        return { status: 409, payload: { error: 'This front desk booking request is no longer available.' } };
      }
      const workingHours = store.workingHours.filter((wh) => wh.clinicId === clinicId);
      const settings = store.clinicSettings.find((s) => s.clinicId === clinicId);
      const check = validateAppointmentSchedule(
        { clinicId, date, startTime, endTime, dentistId, chairId },
        store.appointments,
        workingHours,
        settings?.holidays || []
      );

      if (!check.ok) {
        return { status: 409, payload: { error: check.message, conflictCode: check.code } };
      }

      const now = nowISO();
      const status: AppointmentStatus = body.status || 'pending';
      if (status !== 'pending' && status !== 'confirmed') {
        return { status: 400, payload: { error: 'A new appointment must be pending or confirmed.' } };
      }
      const appt: Appointment = {
        id: generateId('appt'),
        clinicId,
        patientId,
        dentistId,
        serviceId,
        chairId,
        date,
        startTime,
        endTime,
        status,
        notes: body.notes ? String(body.notes).trim() : undefined,
        isFollowUp: Boolean(requested || body.isFollowUp),
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
        createdBy: req.auth!.profile.id,
      };
      if (newPatient) store.patients.push(newPatient);
      store.appointments.push(appt);
      if (requested) {
        Object.assign(requested, { status: 'approved', resolvedAt: now, resolvedBy: req.auth!.profile.id, bookedAppointmentId: appt.id });
        const recipient = store.clinicMembers.find((m) => m.id === requested.dentistId);
        if (recipient) createNotification(clinicId, 'internal', 'Follow-up booked', 'Front desk scheduled the follow-up visit.', '/doctor-workspace', recipient.profileId);
      }
      store.appointmentHistory.push({
        id: generateId('ah'),
        clinicId,
        appointmentId: appt.id,
        action: 'Created appointment',
        newValue: `${date} ${startTime} – ${endTime} (${APPOINTMENT_STATUS_META[status].label})`,
        changedBy: req.auth!.profile.id,
        changedByName: req.auth!.profile.fullName,
        createdAt: now,
      });

      const patient = store.patients.find((p) => p.id === patientId);
      createNotification(
        clinicId,
        'appointment_created',
        'New appointment booked',
        `${patient?.fullName || 'Patient'} scheduled ${service?.name || 'visit'} on ${date} (${startTime}).`,
        '/appointments'
      );
      recordAudit(
        req.auth!,
        'appointments',
        'CREATE_APPOINTMENT',
        'appointment',
        appt.id,
        `Booked appointment for ${patient?.fullName || patientId} at ${startTime} on ${date}.`
      );
      saveStore();
      return { status: 201, payload: { appointment: appt } };
    });

    res.status(result.status).json(result.payload);
  } catch {
    res.status(500).json({ error: 'Unable to create appointment. Please try again.' });
  }
});

router.put('/appointments/:id', requireAuth, requireClinic, requirePermission('appointments', 'edit'), async (req: AuthedRequest, res) => {
  try {
    const result = await withAppointmentLock(() => {
      const store = getStore();
      const clinicId = req.auth!.clinic!.id;
      const appt = store.appointments.find((a) => a.id === req.params.id && a.clinicId === clinicId);
      if (!appt || (req.auth!.member!.roleKey === 'dentist' && appt.dentistId !== req.auth!.member!.id)) {
        return { status: 404, payload: { error: 'Appointment not found.' } };
      }

      const body = req.body || {};
      const nextDate = body.date ? String(body.date) : appt.date;
      const nextStart = body.startTime ? String(body.startTime) : appt.startTime;
      const nextEnd = body.endTime ? String(body.endTime) : appt.endTime;
      const nextDentist = body.dentistId ? String(body.dentistId) : appt.dentistId;
      const nextChair = body.chairId ? String(body.chairId) : appt.chairId;
      const nextStatus: AppointmentStatus = body.status || appt.status;

      const moved = nextDate !== appt.date || nextStart !== appt.startTime || nextEnd !== appt.endTime ||
        nextDentist !== appt.dentistId || nextChair !== appt.chairId;
      const frontDesk = ['clinic_owner', 'receptionist'].includes(req.auth!.member!.roleKey);
      if (moved && !frontDesk) {
        return { status: 403, payload: { error: 'Submit a schedule change request for front desk approval.' } };
      }
      const visit = store.clinicalVisits?.find((v) => v.clinicId === clinicId && v.appointmentId === appt.id);
      if (visit && (moved || nextStatus !== appt.status || (body.serviceId && body.serviceId !== appt.serviceId))) {
        return { status: 409, payload: { error: 'Use the visit workflow after the examination starts.' } };
      }
      if (nextStatus !== appt.status && (!frontDesk || !['pending', 'confirmed', 'arrived', 'cancelled', 'no_show'].includes(nextStatus))) {
        return { status: 409, payload: { error: 'Use the clinical workflow to start or complete an examination.' } };
      }
      if (nextStatus === 'arrived' && appt.status !== 'arrived' && !['pending', 'confirmed'].includes(appt.status)) {
        return { status: 409, payload: { error: 'Only a pending or confirmed appointment can check in.' } };
      }
      if (moved) {
        const availability = checkDoctorAvailability(store, clinicId, nextDentist, nextDate, nextStart, nextEnd);
        if (availability) return { status: 409, payload: { error: availability } };
      }
      if (nextStatus !== 'cancelled' && nextStatus !== 'no_show') {
        const workingHours = store.workingHours.filter((wh) => wh.clinicId === clinicId);
        const settings = store.clinicSettings.find((s) => s.clinicId === clinicId);
        const check = validateAppointmentSchedule(
          {
            clinicId,
            date: nextDate,
            startTime: nextStart,
            endTime: nextEnd,
            dentistId: nextDentist,
            chairId: nextChair,
            excludeAppointmentId: appt.id,
          },
          store.appointments,
          workingHours,
          settings?.holidays || []
        );
        if (!check.ok) {
          return { status: 409, payload: { error: check.message, conflictCode: check.code } };
        }
      }

      const prevSummary = `${appt.date} ${appt.startTime}–${appt.endTime} (${APPOINTMENT_STATUS_META[appt.status].label})`;
      appt.date = nextDate;
      appt.startTime = nextStart;
      appt.endTime = nextEnd;
      appt.dentistId = nextDentist;
      appt.chairId = nextChair;
      if (body.serviceId) appt.serviceId = String(body.serviceId);
      if (body.notes !== undefined) appt.notes = String(body.notes);
      if (body.isFollowUp !== undefined) appt.isFollowUp = Boolean(body.isFollowUp);
      appt.status = nextStatus;
      appt.updatedAt = nowISO();

      const nextSummary = `${appt.date} ${appt.startTime}–${appt.endTime} (${APPOINTMENT_STATUS_META[appt.status].label})`;
      store.appointmentHistory.push({
        id: generateId('ah'),
        clinicId,
        appointmentId: appt.id,
        action: body.reason ? String(body.reason) : 'Updated appointment',
        previousValue: prevSummary,
        newValue: nextSummary,
        changedBy: req.auth!.profile.id,
        changedByName: req.auth!.profile.fullName,
        createdAt: nowISO(),
      });

      const patient = store.patients.find((p) => p.id === appt.patientId);
      createNotification(
        clinicId,
        'appointment_changed',
        'Appointment updated',
        `${patient?.fullName || 'Patient'}'s appointment moved to ${nextSummary}.`,
        '/appointments'
      );
      recordAudit(
        req.auth!,
        'appointments',
        'UPDATE_APPOINTMENT',
        'appointment',
        appt.id,
        `Updated appointment for ${patient?.fullName || appt.patientId}: ${nextSummary}.`
      );
      saveStore();
      return { status: 200, payload: { appointment: appt } };
    });

    res.status(result.status).json(result.payload);
  } catch {
    res.status(500).json({ error: 'Unable to update appointment.' });
  }
});

// Soft-cancel only: never permanently delete appointments
router.post('/appointments/:id/cancel', requireAuth, requireClinic, requirePermission('appointments', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const appt = store.appointments.find((a) => a.id === req.params.id && a.clinicId === clinicId);
  if (!appt || (req.auth!.member!.roleKey === 'dentist' && appt.dentistId !== req.auth!.member!.id)) {
    res.status(404).json({ error: 'Appointment not found.' });
    return;
  }
  if (!['clinic_owner', 'receptionist'].includes(req.auth!.member!.roleKey) ||
    !['pending', 'confirmed', 'arrived', 'cancelled'].includes(appt.status)) {
    res.status(409).json({ error: 'Front desk can cancel only a visit that has not started.' });
    return;
  }
  const prevLabel = APPOINTMENT_STATUS_META[appt.status].label;
  appt.status = 'cancelled';
  appt.updatedAt = nowISO();
  store.appointmentHistory.push({
    id: generateId('ah'),
    clinicId,
    appointmentId: appt.id,
    action: 'Cancelled appointment (history retained)',
    previousValue: prevLabel,
    newValue: `Cancelled${req.body?.reason ? ` — ${String(req.body.reason)}` : ''}`,
    changedBy: req.auth!.profile.id,
    changedByName: req.auth!.profile.fullName,
    createdAt: nowISO(),
  });
  recordAudit(req.auth!, 'appointments', 'CANCEL_APPOINTMENT', 'appointment', appt.id, `Cancelled appointment ${appt.id} (history preserved).`);
  saveStore();
  res.json({ appointment: appt });
});

// ---------- PATIENTS ----------
router.get('/patients', requireAuth, requireClinic, requirePermission('patients', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const today = getTodayISOInVN();

  const list = store.patients
    .filter((p) => p.clinicId === clinicId && p.status !== 'archived' && canAccessPatient(store, req.auth!, p.id))
    .map((p) => {
      const dentistMem = store.clinicMembers.find((m) => m.id === p.assignedDentistId);
      const dentistProf = dentistMem ? store.profiles.find((pr) => pr.id === dentistMem.profileId) : null;
      const pAppts = store.appointments
        .filter((a) => a.clinicId === clinicId && a.patientId === p.id && a.status !== 'cancelled')
        .sort((a, b) => a.date.localeCompare(b.date));
      const lastVisit = [...pAppts].reverse().find((a) => a.date <= today && a.status === 'completed')?.date || null;
      const nextVisit = pAppts.find((a) => a.date >= today && a.status !== 'completed')?.date || null;
      const mh = store.medicalHistories.find((m) => m.patientId === p.id && m.clinicId === clinicId);

      return {
        ...p,
        assignedDentistName: dentistProf?.fullName || 'Unassigned',
        lastVisitDate: lastVisit,
        nextAppointmentDate: nextVisit,
        hasAllergyAlert: Boolean(mh && (mh.allergies.length > 0 || mh.clinicalWarning)),
      };
    });

  const dentists = store.clinicMembers
    .filter((m) => m.clinicId === clinicId && m.status === 'active' && (m.roleKey === 'dentist' || m.roleKey === 'clinic_owner'))
    .map((m) => {
      const prof = store.profiles.find((pr) => pr.id === m.profileId);
      return { id: m.id, fullName: prof?.fullName || 'Dentist' };
    });

  res.json({ patients: list, dentists });
});

router.post('/patients', requireAuth, requireClinic, requirePermission('patients', 'create'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { fullName, phone, email, dateOfBirth, gender, address, assignedDentistId, notes, allergies, systemicConditions } =
    req.body || {};

  if (!fullName || !phone || !dateOfBirth) {
    res.status(400).json({ error: 'Please enter patient full name, phone number, and date of birth.' });
    return;
  }

  const now = nowISO();
  const count = store.patients.filter((p) => p.clinicId === clinicId).length;
  const patient: Patient = {
    id: generateId('pat'),
    clinicId,
    code: `PT-2026-${String(count + 1).padStart(3, '0')}`,
    fullName: String(fullName).trim(),
    phone: String(phone).trim(),
    email: email ? String(email).trim() : undefined,
    dateOfBirth: String(dateOfBirth),
    gender: gender || 'other',
    address: address ? String(address).trim() : undefined,
    assignedDentistId: assignedDentistId || undefined,
    status: 'active',
    notes: notes ? String(notes).trim() : undefined,
    createdAt: now,
    updatedAt: now,
    createdBy: req.auth!.profile.id,
  };
  store.patients.push(patient);

  if ((Array.isArray(allergies) && allergies.length > 0) || (Array.isArray(systemicConditions) && systemicConditions.length > 0)) {
    store.medicalHistories.push({
      id: generateId('mh'),
      clinicId,
      patientId: patient.id,
      systemicConditions: Array.isArray(systemicConditions) ? systemicConditions : [],
      allergies: Array.isArray(allergies) ? allergies : [],
      currentMedications: [],
      updatedAt: now,
      updatedBy: req.auth!.profile.id,
    });
  }

  recordAudit(req.auth!, 'patients', 'CREATE_PATIENT', 'patient', patient.id, `Created patient chart ${patient.code} (${patient.fullName}).`);
  saveStore();
  res.status(201).json({ patient });
});

router.get('/patients/:id', requireAuth, requireClinic, requirePermission('patients', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const patient = store.patients.find((p) => p.id === req.params.id && p.clinicId === clinicId);
  if (!patient || !canAccessPatient(store, req.auth!, patient.id)) {
    res.status(404).json({ error: 'Patient record not found in this clinic.' });
    return;
  }

  const medicalHistory =
    store.medicalHistories.find((m) => m.patientId === patient.id && m.clinicId === clinicId) || {
      id: `mh-empty-${patient.id}`,
      clinicId,
      patientId: patient.id,
      systemicConditions: [],
      allergies: [],
      currentMedications: [],
      bloodPressureNote: '',
      bleedingRiskNote: '',
      clinicalWarning: '',
      updatedAt: patient.updatedAt,
      updatedBy: patient.createdBy,
    };

  const appointments = store.appointments
    .filter((a) => a.clinicId === clinicId && a.patientId === patient.id &&
      (req.auth!.member!.roleKey !== 'dentist' || a.dentistId === req.auth!.member!.id))
    .map((a) => {
      const srv = store.services.find((s) => s.id === a.serviceId);
      const dm = store.clinicMembers.find((m) => m.id === a.dentistId);
      const dp = dm ? store.profiles.find((pr) => pr.id === dm.profileId) : null;
      return { ...a, serviceName: srv?.name || '—', dentistName: dp?.fullName || '—' };
    })
    .sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));

  const treatments = store.treatmentPlans
    .filter((tp) => tp.clinicId === clinicId && tp.patientId === patient.id &&
      (req.auth!.member!.roleKey !== 'dentist' || tp.dentistId === req.auth!.member!.id))
    .map((tp) => {
      const dm = store.clinicMembers.find((m) => m.id === tp.dentistId);
      const dp = dm ? store.profiles.find((pr) => pr.id === dm.profileId) : null;
      const items = store.treatmentItems.filter((ti) => ti.treatmentPlanId === tp.id);
      return { ...tp, dentistName: dp?.fullName || '—', items };
    });

  const attachments = store.patientAttachments.filter(
    (att) => att.clinicId === clinicId && att.patientId === patient.id
  );

  const canViewFinance = hasPermission(req.auth!.permissions, 'finance', 'view');
  const invoices = canViewFinance
    ? store.invoices
        .filter((inv) => inv.clinicId === clinicId && inv.patientId === patient.id)
        .map((inv) => ({
          ...inv,
          paidAmount: calculateInvoicePaidAmount(inv.id, store.payments),
          balanceAmount: calculateInvoiceBalance(inv, store.payments),
        }))
    : [];

  const payments = canViewFinance
    ? store.payments.filter((p) => p.clinicId === clinicId && p.patientId === patient.id)
    : [];

  const dentists = store.clinicMembers
    .filter((m) => m.clinicId === clinicId && m.status === 'active' && (m.roleKey === 'dentist' || m.roleKey === 'clinic_owner'))
    .map((m) => {
      const prof = store.profiles.find((pr) => pr.id === m.profileId);
      return { id: m.id, fullName: prof?.fullName || 'Dentist' };
    });

  res.json({
    patient,
    medicalHistory,
    appointments,
    treatments,
    attachments,
    invoices,
    payments,
    canViewFinance,
    dentists,
  });
});

router.put('/patients/:id', requireAuth, requireClinic, requirePermission('patients', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const patient = store.patients.find((p) => p.id === req.params.id && p.clinicId === clinicId);
  if (!patient || !canAccessPatient(store, req.auth!, patient.id)) {
    res.status(404).json({ error: 'Patient record not found.' });
    return;
  }

  const { fullName, phone, email, dateOfBirth, gender, address, assignedDentistId, status, notes } = req.body || {};
  if (fullName !== undefined) patient.fullName = String(fullName).trim();
  if (phone !== undefined) patient.phone = String(phone).trim();
  if (email !== undefined) patient.email = String(email).trim();
  if (dateOfBirth !== undefined) patient.dateOfBirth = String(dateOfBirth);
  if (gender !== undefined) patient.gender = gender;
  if (address !== undefined) patient.address = String(address).trim();
  if (assignedDentistId !== undefined && req.auth!.member!.roleKey !== 'dentist') patient.assignedDentistId = assignedDentistId || undefined;
  if (status !== undefined) patient.status = status;
  if (notes !== undefined) patient.notes = String(notes);
  patient.updatedAt = nowISO();

  recordAudit(req.auth!, 'patients', 'UPDATE_PATIENT', 'patient', patient.id, `Updated patient profile ${patient.code}.`);
  saveStore();
  res.json({ patient });
});

router.put('/patients/:id/medical-history', requireAuth, requireClinic, requirePermission('patients', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const patient = store.patients.find((p) => p.id === req.params.id && p.clinicId === clinicId);
  if (!patient || !canAccessPatient(store, req.auth!, patient.id)) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }

  const now = nowISO();
  let mh = store.medicalHistories.find((m) => m.patientId === patient.id && m.clinicId === clinicId);
  if (!mh) {
    mh = {
      id: generateId('mh'),
      clinicId,
      patientId: patient.id,
      systemicConditions: [],
      allergies: [],
      currentMedications: [],
      updatedAt: now,
      updatedBy: req.auth!.profile.id,
    };
    store.medicalHistories.push(mh);
  }

  const body = req.body || {};
  if (Array.isArray(body.systemicConditions)) mh.systemicConditions = body.systemicConditions.map(String).filter(Boolean);
  if (Array.isArray(body.allergies)) mh.allergies = body.allergies.map(String).filter(Boolean);
  if (Array.isArray(body.currentMedications)) mh.currentMedications = body.currentMedications.map(String).filter(Boolean);
  if (body.bloodPressureNote !== undefined) mh.bloodPressureNote = String(body.bloodPressureNote);
  if (body.bleedingRiskNote !== undefined) mh.bleedingRiskNote = String(body.bleedingRiskNote);
  if (body.clinicalWarning !== undefined) mh.clinicalWarning = String(body.clinicalWarning);
  mh.updatedAt = now;
  mh.updatedBy = req.auth!.profile.id;

  recordAudit(req.auth!, 'patients', 'UPDATE_MEDICAL_HISTORY', 'medical_history', mh.id, `Updated medical history & allergies for ${patient.code}.`);
  saveStore();
  res.json({ medicalHistory: mh });
});

router.post('/patients/:id/attachments', requireAuth, requireClinic, requirePermission('patients', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const patient = store.patients.find((p) => p.id === req.params.id && p.clinicId === clinicId);
  if (!patient || !canAccessPatient(store, req.auth!, patient.id)) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }

  const { title, category, fileName, mimeType, base64Data } = req.body || {};
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (!title || !fileName || !mimeType || !base64Data || !allowedMimes.includes(String(mimeType))) {
    res.status(400).json({ error: 'Invalid file format. Only JPG, PNG, WEBP, or PDF files are accepted.' });
    return;
  }

  const rawBase64 = String(base64Data).includes(',') ? String(base64Data).split(',')[1] : String(base64Data);
  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length > 8 * 1024 * 1024) {
    res.status(400).json({ error: 'File size exceeds the 8MB limit.' });
    return;
  }

  const safeExt = path.extname(String(fileName)).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
  const attachmentId = generateId('att');
  const storedFileName = `${attachmentId}${safeExt}`;
  saveAttachment(clinicId, storedFileName, buffer);

  const attachment: PatientAttachment = {
    id: attachmentId,
    clinicId,
    patientId: patient.id,
    title: String(title).trim(),
    category: category || 'xray',
    fileName: String(fileName).trim(),
    mimeType: String(mimeType),
    fileUrl: `/api/attachments/${attachmentId}/file`,
    sizeBytes: buffer.length,
    uploadedAt: nowISO(),
    uploadedBy: req.auth!.profile.id,
    uploadedByName: req.auth!.profile.fullName,
  };
  store.patientAttachments.unshift(attachment);
  recordAudit(req.auth!, 'patients', 'UPLOAD_ATTACHMENT', 'patient_attachment', attachment.id, `Uploaded attachment "${attachment.title}" for patient ${patient.code}.`);
  saveStore();
  res.status(201).json({ attachment });
});

router.get('/attachments/:id/file', requireAuth, requireClinic, requirePermission('patients', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const att = store.patientAttachments.find((a) => a.id === req.params.id && a.clinicId === clinicId);
  if (!att || !canAccessPatient(store, req.auth!, att.patientId)) {
    res.status(404).json({ error: 'Attachment not found or access denied.' });
    return;
  }
  const safeExt = path.extname(att.fileName).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
  const file = readAttachment(clinicId, `${att.id}${safeExt}`);
  if (!file) {
    res.status(404).json({ error: 'File not found in protected storage.' });
    return;
  }
  res.setHeader('Content-Type', att.mimeType);
  res.setHeader('Cache-Control', 'private, max-age=300');
  if (Buffer.isBuffer(file)) res.send(file);
  else file.pipe(res);
});

// ---------- TREATMENTS & FDI DENTAL CHART ----------
router.get('/treatments', requireAuth, requireClinic, requirePermission('treatments', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;

  const list = store.treatmentPlans
    .filter((tp) => tp.clinicId === clinicId &&
      (req.auth!.member!.roleKey !== 'dentist' || tp.dentistId === req.auth!.member!.id))
    .map((tp) => {
      const patient = store.patients.find((p) => p.id === tp.patientId);
      const dm = store.clinicMembers.find((m) => m.id === tp.dentistId);
      const dp = dm ? store.profiles.find((pr) => pr.id === dm.profileId) : null;
      const items = store.treatmentItems.filter((ti) => ti.treatmentPlanId === tp.id);
      const completedCount = items.filter((i) => i.status === 'completed').length;
      return {
        ...tp,
        patientName: patient?.fullName || '—',
        patientCode: patient?.code || '',
        dentistName: dp?.fullName || '—',
        totalSteps: items.length,
        completedSteps: completedCount,
        progressPercent: items.length > 0 ? Math.round((completedCount / items.length) * 100) : 0,
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const patients = store.patients
    .filter((p) => p.clinicId === clinicId && p.status !== 'archived' && canAccessPatient(store, req.auth!, p.id))
    .map((p) => ({ id: p.id, code: p.code, fullName: p.fullName }));
  const dentists = store.clinicMembers
    .filter((m) => m.clinicId === clinicId && m.status === 'active' && (m.roleKey === 'dentist' || m.roleKey === 'clinic_owner'))
    .map((m) => {
      const prof = store.profiles.find((pr) => pr.id === m.profileId);
      return { id: m.id, fullName: prof?.fullName || 'Dentist' };
    });

  res.json({ treatments: list, patients, dentists });
});

router.post('/treatments', requireAuth, requireClinic, requirePermission('treatments', 'create'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { patientId, dentistId, title, examFindings, diagnosis, planSummary, estimatedCost, followUpDate, clinicalNotes, status } =
    req.body || {};

  if (!patientId || !dentistId || !title || !canAccessPatient(store, req.auth!, String(patientId)) ||
    (req.auth!.member!.roleKey === 'dentist' && dentistId !== req.auth!.member!.id)) {
    res.status(400).json({ error: 'Please select a patient, assigned dentist, and treatment plan title.' });
    return;
  }

  const now = nowISO();
  const count = store.treatmentPlans.filter((tp) => tp.clinicId === clinicId).length;
  const plan: TreatmentPlan = {
    id: generateId('tp'),
    clinicId,
    code: `TR-2026-${String(count + 1).padStart(3, '0')}`,
    patientId: String(patientId),
    dentistId: String(dentistId),
    title: String(title).trim(),
    status: (status as TreatmentStatus) || 'planned',
    examFindings: String(examFindings || '').trim(),
    diagnosis: String(diagnosis || '').trim(),
    planSummary: String(planSummary || '').trim(),
    estimatedCost: Math.max(0, Number(estimatedCost) || 0),
    followUpDate: followUpDate ? String(followUpDate) : undefined,
    clinicalNotes: clinicalNotes ? String(clinicalNotes).trim() : undefined,
    createdAt: now,
    updatedAt: now,
    createdBy: req.auth!.profile.id,
  };
  store.treatmentPlans.unshift(plan);
  recordAudit(req.auth!, 'treatments', 'CREATE_TREATMENT_PLAN', 'treatment_plan', plan.id, `Created treatment plan ${plan.code}: ${plan.title}.`);
  saveStore();
  res.status(201).json({ treatment: plan });
});

router.get('/treatments/:id', requireAuth, requireClinic, requirePermission('treatments', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const plan = store.treatmentPlans.find((tp) => tp.id === req.params.id && tp.clinicId === clinicId);
  if (!plan || (req.auth!.member!.roleKey === 'dentist' && plan.dentistId !== req.auth!.member!.id)) {
    res.status(404).json({ error: 'Treatment plan not found.' });
    return;
  }

  const patient = store.patients.find((p) => p.id === plan.patientId) || null;
  const medicalHistory = store.medicalHistories.find((m) => m.patientId === plan.patientId && m.clinicId === clinicId) || null;
  const dm = store.clinicMembers.find((m) => m.id === plan.dentistId);
  const dp = dm ? store.profiles.find((pr) => pr.id === dm.profileId) : null;
  const items = store.treatmentItems
    .filter((ti) => ti.treatmentPlanId === plan.id && ti.clinicId === clinicId)
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((ti) => {
      const perf = store.clinicMembers.find((m) => m.id === ti.performedById);
      const perfProf = perf ? store.profiles.find((pr) => pr.id === perf.profileId) : null;
      return { ...ti, performedByName: perfProf?.fullName || 'Unassigned' };
    });

  const dentalRecords = store.dentalRecords.filter(
    (dr) => dr.clinicId === clinicId && dr.patientId === plan.patientId
  );
  const services = store.services.filter((s) => s.clinicId === clinicId && s.isActive);
  const staff = store.clinicMembers
    .filter((m) => m.clinicId === clinicId && m.status === 'active')
    .map((m) => {
      const prof = store.profiles.find((pr) => pr.id === m.profileId);
      return { id: m.id, fullName: prof?.fullName || 'Staff Member', roleKey: m.roleKey };
    });

  res.json({
    treatment: { ...plan, dentistName: dp?.fullName || '—' },
    patient,
    medicalHistory,
    items,
    dentalRecords,
    services,
    staff,
  });
});

router.put('/treatments/:id', requireAuth, requireClinic, requirePermission('treatments', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const plan = store.treatmentPlans.find((tp) => tp.id === req.params.id && tp.clinicId === clinicId);
  if (!plan || (req.auth!.member!.roleKey === 'dentist' && plan.dentistId !== req.auth!.member!.id)) {
    res.status(404).json({ error: 'Treatment plan not found.' });
    return;
  }

  const body = req.body || {};
  if (body.title !== undefined) plan.title = String(body.title).trim();
  if (plan.plannedSessions !== undefined && body.status !== undefined && body.status !== plan.status) {
    res.status(409).json({ error: 'Update progress when you sign the clinical visit.' });
    return;
  }
  if (body.status !== undefined) plan.status = body.status as TreatmentStatus;
  if (body.examFindings !== undefined) plan.examFindings = String(body.examFindings);
  if (body.diagnosis !== undefined) plan.diagnosis = String(body.diagnosis);
  if (body.planSummary !== undefined) plan.planSummary = String(body.planSummary);
  if (body.estimatedCost !== undefined) plan.estimatedCost = Math.max(0, Number(body.estimatedCost) || 0);
  if (body.followUpDate !== undefined) plan.followUpDate = body.followUpDate ? String(body.followUpDate) : undefined;
  if (body.clinicalNotes !== undefined) plan.clinicalNotes = String(body.clinicalNotes);
  plan.updatedAt = nowISO();

  recordAudit(req.auth!, 'treatments', 'UPDATE_TREATMENT_PLAN', 'treatment_plan', plan.id, `Updated treatment plan ${plan.code} (${plan.status}).`);
  saveStore();
  res.json({ treatment: plan });
});

router.post('/treatments/:id/items', requireAuth, requireClinic, requirePermission('treatments', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const plan = store.treatmentPlans.find((tp) => tp.id === req.params.id && tp.clinicId === clinicId);
  if (!plan || (req.auth!.member!.roleKey === 'dentist' && plan.dentistId !== req.auth!.member!.id)) {
    res.status(404).json({ error: 'Treatment plan not found.' });
    return;
  }
  const { title, toothNumber, serviceId, scheduledDate, performedById, cost, notes } = req.body || {};
  if (!title) {
    res.status(400).json({ error: 'Please enter a procedure step title.' });
    return;
  }
  const existing = store.treatmentItems.filter((ti) => ti.treatmentPlanId === plan.id);
  const item: TreatmentItem = {
    id: generateId('ti'),
    clinicId,
    treatmentPlanId: plan.id,
    toothNumber: toothNumber ? String(toothNumber) : undefined,
    serviceId: serviceId ? String(serviceId) : undefined,
    title: String(title).trim(),
    scheduledDate: scheduledDate ? String(scheduledDate) : undefined,
    performedById: performedById ? String(performedById) : plan.dentistId,
    cost: Math.max(0, Number(cost) || 0),
    status: 'pending',
    notes: notes ? String(notes).trim() : undefined,
    orderIndex: existing.length + 1,
  };
  store.treatmentItems.push(item);
  plan.updatedAt = nowISO();
  recordAudit(req.auth!, 'treatments', 'ADD_TREATMENT_STEP', 'treatment_item', item.id, `Added procedure step "${item.title}" to ${plan.code}.`);
  saveStore();
  res.status(201).json({ item });
});

router.put('/treatments/:id/items/:itemId', requireAuth, requireClinic, requirePermission('treatments', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const item = store.treatmentItems.find(
    (ti) => ti.id === req.params.itemId && ti.treatmentPlanId === req.params.id && ti.clinicId === clinicId
  );
  if (!item || (req.auth!.member!.roleKey === 'dentist' && !store.treatmentPlans.some((plan) =>
    plan.id === item.treatmentPlanId && plan.clinicId === clinicId && plan.dentistId === req.auth!.member!.id))) {
    res.status(404).json({ error: 'Procedure step not found.' });
    return;
  }
  const body = req.body || {};
  if (body.status !== undefined) {
    item.status = body.status;
    item.completedAt = body.status === 'completed' ? nowISO() : undefined;
  }
  if (body.title !== undefined) item.title = String(body.title).trim();
  if (body.scheduledDate !== undefined) item.scheduledDate = String(body.scheduledDate);
  if (body.performedById !== undefined) item.performedById = String(body.performedById);
  if (body.notes !== undefined) item.notes = String(body.notes);

  const plan = store.treatmentPlans.find((tp) => tp.id === item.treatmentPlanId);
  if (plan) plan.updatedAt = nowISO();
  recordAudit(req.auth!, 'treatments', 'UPDATE_TREATMENT_STEP', 'treatment_item', item.id, `Updated step "${item.title}" -> ${item.status}.`);
  saveStore();
  res.json({ item });
});

router.put('/patients/:patientId/dental-records', requireAuth, requireClinic, requirePermission('treatments', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const patient = store.patients.find((p) => p.id === req.params.patientId && p.clinicId === clinicId);
  if (!patient || !canAccessPatient(store, req.auth!, patient.id)) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }

  const { dentition, toothNumber, condition, serviceId, notes, treatmentPlanId } = req.body || {};
  if (!dentition || !toothNumber || !condition) {
    res.status(400).json({ error: 'Tooth position and clinical condition are required.' });
    return;
  }

  const now = nowISO();
  let rec = store.dentalRecords.find(
    (dr) =>
      dr.clinicId === clinicId &&
      dr.patientId === patient.id &&
      dr.dentition === dentition &&
      dr.toothNumber === String(toothNumber)
  );
  if (!rec) {
    rec = {
      id: generateId('dr'),
      clinicId,
      patientId: patient.id,
      treatmentPlanId: treatmentPlanId ? String(treatmentPlanId) : undefined,
      dentition: dentition === 'primary' ? 'primary' : 'permanent',
      toothNumber: String(toothNumber),
      condition: condition as ToothCondition,
      serviceId: serviceId ? String(serviceId) : undefined,
      notes: notes ? String(notes).trim() : undefined,
      updatedAt: now,
      updatedBy: req.auth!.profile.id,
    };
    store.dentalRecords.push(rec);
  } else {
    rec.condition = condition as ToothCondition;
    rec.serviceId = serviceId ? String(serviceId) : undefined;
    rec.notes = notes !== undefined ? String(notes).trim() : rec.notes;
    if (treatmentPlanId) rec.treatmentPlanId = String(treatmentPlanId);
    rec.updatedAt = now;
    rec.updatedBy = req.auth!.profile.id;
  }

  recordAudit(
    req.auth!,
    'treatments',
    'UPDATE_DENTAL_CHART',
    'dental_record',
    rec.id,
    `Updated FDI dental chart tooth ${rec.toothNumber} (${rec.condition}) for patient ${patient.code}.`
  );
  saveStore();
  res.json({ record: rec });
});

// ---------- FINANCE MANAGEMENT ----------
router.get('/finance', requireAuth, requireClinic, requirePermission('finance', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const fromDate = req.query.from ? String(req.query.from) : '';
  const toDate = req.query.to ? String(req.query.to) : '';

  const allInvoices = store.invoices.filter((inv) => inv.clinicId === clinicId);
  const allPayments = store.payments.filter((p) => p.clinicId === clinicId);
  const allExpenses = store.expenses.filter((e) => e.clinicId === clinicId);

  const inRange = (d: string) => {
    const day = d.slice(0, 10);
    if (fromDate && day < fromDate) return false;
    if (toDate && day > toDate) return false;
    return true;
  };

  const filteredInvoices = allInvoices.filter((inv) => inRange(inv.issueDate));
  const filteredPayments = allPayments.filter((p) => inRange(p.paidAt));
  const filteredExpenses = allExpenses.filter((e) => inRange(e.expenseDate));

  const summary = computeFinanceSummary(filteredInvoices, filteredPayments, filteredExpenses);

  const invoices = filteredInvoices
    .map((inv) => {
      const patient = store.patients.find((p) => p.id === inv.patientId);
      const dm = store.clinicMembers.find((m) => m.id === inv.dentistId);
      const dp = dm ? store.profiles.find((pr) => pr.id === dm.profileId) : null;
      const paidAmount = calculateInvoicePaidAmount(inv.id, allPayments);
      const balanceAmount = calculateInvoiceBalance(inv, allPayments);
      return {
        ...inv,
        patientName: patient?.fullName || '—',
        patientCode: patient?.code || '',
        patientPhone: patient?.phone || '',
        dentistName: dp?.fullName || '—',
        paidAmount,
        balanceAmount,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const payments = filteredPayments
    .map((p) => {
      const patient = store.patients.find((pt) => pt.id === p.patientId);
      const invoice = allInvoices.find((inv) => inv.id === p.invoiceId);
      return {
        ...p,
        patientName: patient?.fullName || '—',
        invoiceCode: invoice?.code || '—',
      };
    })
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt));

  const expenses = filteredExpenses.sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));

  // Reports: revenue by service, by dentist, by day
  const byServiceMap = new Map<string, number>();
  const byDentistMap = new Map<string, number>();
  const byDayMap = new Map<string, { date: string; revenue: number; collected: number; expense: number }>();

  for (const inv of filteredInvoices) {
    if (inv.status === 'draft') continue;
    const dayKey = inv.issueDate;
    const entry = byDayMap.get(dayKey) || { date: dayKey, revenue: 0, collected: 0, expense: 0 };
    entry.revenue += inv.finalAmount;
    byDayMap.set(dayKey, entry);

    const dm = store.clinicMembers.find((m) => m.id === inv.dentistId);
    const dp = dm ? store.profiles.find((pr) => pr.id === dm.profileId) : null;
    const docName = dp?.fullName || 'Unassigned Dentist';
    byDentistMap.set(docName, (byDentistMap.get(docName) || 0) + inv.finalAmount);

    for (const item of inv.items) {
      const srv = store.services.find((s) => s.id === item.serviceId);
      const srvLabel = srv?.name || item.description;
      byServiceMap.set(srvLabel, (byServiceMap.get(srvLabel) || 0) + item.total);
    }
  }

  for (const pay of filteredPayments) {
    const dayKey = pay.paidAt.slice(0, 10);
    const entry = byDayMap.get(dayKey) || { date: dayKey, revenue: 0, collected: 0, expense: 0 };
    entry.collected += pay.amount;
    byDayMap.set(dayKey, entry);
  }

  for (const exp of filteredExpenses) {
    const dayKey = exp.expenseDate;
    const entry = byDayMap.get(dayKey) || { date: dayKey, revenue: 0, collected: 0, expense: 0 };
    entry.expense += exp.amount;
    byDayMap.set(dayKey, entry);
  }

  const patients = store.patients
    .filter((p) => p.clinicId === clinicId && p.status !== 'archived')
    .map((p) => ({ id: p.id, code: p.code, fullName: p.fullName, phone: p.phone }));
  const services = store.services.filter((s) => s.clinicId === clinicId && s.isActive);
  const dentists = store.clinicMembers
    .filter((m) => m.clinicId === clinicId && m.status === 'active' && (m.roleKey === 'dentist' || m.roleKey === 'clinic_owner'))
    .map((m) => {
      const prof = store.profiles.find((pr) => pr.id === m.profileId);
      return { id: m.id, fullName: prof?.fullName || 'Dentist' };
    });

  res.json({
    summary,
    invoices,
    payments,
    expenses,
    reports: {
      byDay: Array.from(byDayMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      byService: Array.from(byServiceMap.entries())
        .map(([name, amount]) => ({ name, amount }))
        .sort((a, b) => b.amount - a.amount),
      byDentist: Array.from(byDentistMap.entries())
        .map(([name, amount]) => ({ name, amount }))
        .sort((a, b) => b.amount - a.amount),
    },
    patients,
    services,
    dentists,
  });
});

router.post('/finance/invoices', requireAuth, requireClinic, requirePermission('finance', 'create'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { patientId, dentistId, treatmentPlanId, items, discountAmount, issueDate, notes } = req.body || {};

  if (!patientId || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Please select a patient and at least one service line item.' });
    return;
  }

  const normalizedItems: InvoiceItem[] = items.map((it: any) => {
    const qty = Math.max(1, Number(it.quantity) || 1);
    const unitPrice = Math.max(0, Number(it.unitPrice) || 0);
    return {
      id: generateId('ii'),
      serviceId: it.serviceId ? String(it.serviceId) : undefined,
      description: String(it.description || 'Dental Service').trim(),
      quantity: qty,
      unitPrice,
      total: qty * unitPrice,
    };
  });

  const totalAmount = normalizedItems.reduce((s, i) => s + i.total, 0);
  const discount = Math.max(0, Math.min(totalAmount, Number(discountAmount) || 0));
  const finalAmount = totalAmount - discount;
  const count = store.invoices.filter((i) => i.clinicId === clinicId).length;
  const now = nowISO();

  const invoice: Invoice = {
    id: generateId('inv'),
    clinicId,
    code: `INV-2026-${String(count + 1).padStart(3, '0')}`,
    patientId: String(patientId),
    dentistId: dentistId ? String(dentistId) : undefined,
    treatmentPlanId: treatmentPlanId ? String(treatmentPlanId) : undefined,
    items: normalizedItems,
    totalAmount,
    discountAmount: discount,
    finalAmount,
    status: 'unpaid',
    isConfirmed: true,
    issueDate: issueDate ? String(issueDate) : getTodayISOInVN(),
    notes: notes ? String(notes).trim() : undefined,
    createdAt: now,
    updatedAt: now,
    createdBy: req.auth!.profile.id,
  };
  store.invoices.unshift(invoice);

  recordAudit(req.auth!, 'finance', 'CREATE_INVOICE', 'invoice', invoice.id, `Created invoice ${invoice.code} for $${finalAmount.toLocaleString('en-CA')} CAD.`);
  saveStore();
  res.status(201).json({ invoice });
});

router.delete('/finance/invoices/:id', requireAuth, requireClinic, requirePermission('finance', 'archive'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const invoice = store.invoices.find((i) => i.id === req.params.id && i.clinicId === clinicId);
  if (!invoice) {
    res.status(404).json({ error: 'Invoice not found.' });
    return;
  }
  if (!canDirectlyDeleteVoucher(invoice.isConfirmed)) {
    res.status(409).json({
      error: 'Confirmed financial vouchers cannot be deleted directly. Please issue a refund or adjustment to preserve the audit trail.',
    });
    return;
  }
  store.invoices = store.invoices.filter((i) => i.id !== invoice.id);
  saveStore();
  res.json({ message: 'Draft invoice deleted.' });
});

router.post('/finance/payments', requireAuth, requireClinic, requirePermission('finance', 'create'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { invoiceId, amount, method, type, referenceCode, notes } = req.body || {};

  const invoice = store.invoices.find((i) => i.id === invoiceId && i.clinicId === clinicId);
  if (!invoice) {
    res.status(404).json({ error: 'Invoice not found for payment.' });
    return;
  }

  const txType: Payment['type'] = type === 'refund' || type === 'adjustment' ? type : 'payment';
  const rawAmount = Number(amount);
  if (!Number.isFinite(rawAmount) || rawAmount === 0) {
    res.status(400).json({ error: 'Please enter a valid transaction amount.' });
    return;
  }

  const paidSoFar = calculateInvoicePaidAmount(invoice.id, store.payments);
  let signedAmount = Math.abs(rawAmount);
  if (txType === 'refund') {
    if (signedAmount > paidSoFar) {
      res.status(400).json({ error: 'Refund amount cannot exceed the total amount collected on this invoice.' });
      return;
    }
    signedAmount = -signedAmount;
  } else if (txType === 'adjustment') {
    signedAmount = rawAmount;
  } else {
    const remaining = calculateInvoiceBalance(invoice, store.payments);
    if (signedAmount > remaining) {
      res.status(400).json({ error: `Payment amount exceeds the remaining balance ($${remaining.toLocaleString('en-CA')} CAD).` });
      return;
    }
  }

  const now = nowISO();
  const count = store.payments.filter((p) => p.clinicId === clinicId).length;
  const payment: Payment = {
    id: generateId('pay'),
    clinicId,
    code: `${txType === 'refund' ? 'REF' : txType === 'adjustment' ? 'ADJ' : 'PAY'}-2026-${String(count + 1).padStart(3, '0')}`,
    invoiceId: invoice.id,
    patientId: invoice.patientId,
    amount: signedAmount,
    type: txType,
    method: (method as PaymentMethod) || 'cash',
    paidAt: now,
    referenceCode: referenceCode ? String(referenceCode).trim() : undefined,
    notes: notes ? String(notes).trim() : undefined,
    isConfirmed: true,
    createdAt: now,
    createdBy: req.auth!.profile.id,
    createdByName: req.auth!.profile.fullName,
  };
  store.payments.unshift(payment);

  invoice.status = deriveInvoiceStatus(invoice, store.payments);
  invoice.updatedAt = now;

  recordAudit(
    req.auth!,
    'finance',
    txType === 'refund' ? 'RECORD_REFUND' : txType === 'adjustment' ? 'RECORD_ADJUSTMENT' : 'RECORD_PAYMENT',
    'payment',
    payment.id,
    `${txType === 'refund' ? 'Refunded' : txType === 'adjustment' ? 'Adjusted' : 'Recorded payment of'} $${Math.abs(signedAmount).toLocaleString('en-CA')} CAD for invoice ${invoice.code}.`
  );
  saveStore();
  res.status(201).json({ payment, invoice });
});

router.post('/finance/expenses', requireAuth, requireClinic, requirePermission('finance', 'create'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { category, description, amount, method, expenseDate, vendor } = req.body || {};
  const numericAmount = Number(amount);

  if (!category || !description || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    res.status(400).json({ error: 'Please enter a valid expense category, description, and amount.' });
    return;
  }

  const now = nowISO();
  const count = store.expenses.filter((e) => e.clinicId === clinicId).length;
  const expense: Expense = {
    id: generateId('exp'),
    clinicId,
    code: `EXP-2026-${String(count + 1).padStart(3, '0')}`,
    category: String(category).trim(),
    description: String(description).trim(),
    amount: numericAmount,
    method: (method as PaymentMethod) || 'transfer',
    expenseDate: expenseDate ? String(expenseDate) : getTodayISOInVN(),
    vendor: vendor ? String(vendor).trim() : undefined,
    isConfirmed: true,
    createdAt: now,
    createdBy: req.auth!.profile.id,
    createdByName: req.auth!.profile.fullName,
  };
  store.expenses.unshift(expense);
  recordAudit(req.auth!, 'finance', 'CREATE_EXPENSE', 'expense', expense.id, `Recorded expense ${expense.code}: ${expense.description} ($${numericAmount.toLocaleString('en-CA')} CAD).`);
  saveStore();
  res.status(201).json({ expense });
});

// ---------- STAFF & RBAC MANAGEMENT ----------
router.get('/staff', requireAuth, requireClinic, requirePermission('staff', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;

  const members = store.clinicMembers
    .filter((m) => m.clinicId === clinicId)
    .map((m) => {
      const prof = store.profiles.find((p) => p.id === m.profileId);
      return {
        ...m,
        fullName: prof?.fullName || '—',
        email: prof?.email || '—',
        phone: prof?.phone || '—',
        avatarUrl: prof?.avatarUrl,
      };
    });

  const invitations = store.clinicInvitations
    .filter((inv) => inv.clinicId === clinicId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const roles = store.roles.filter((r) => r.clinicId === clinicId);
  const rolePermissions = store.rolePermissions.filter((rp) => rp.clinicId === clinicId);
  const auditLogs = store.auditLogs.filter((l) => l.clinicId === clinicId).slice(0, 40);

  res.json({ members, invitations, roles, rolePermissions, auditLogs });
});

router.post('/staff/invitations', requireAuth, requireClinic, requirePermission('staff', 'create'), async (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { email, fullName, roleKey, title } = req.body || {};

  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !fullName || !isAssignableStaffRole(String(roleKey))) {
    res.status(400).json({ error: 'Please enter a full name, valid email, and staff role (Dentist, Receptionist, or Dental Assistant).' });
    return;
  }

  const now = nowISO();
  const invitation: ClinicInvitation = {
    id: generateId('inv'),
    clinicId,
    email: cleanEmail,
    fullName: String(fullName).trim(),
    roleKey: roleKey as Exclude<RoleKey, 'clinic_owner'>,
    title: String(title || 'Clinic Staff').trim(),
    token: generateToken(),
    status: 'pending',
    expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString(),
    createdAt: now,
    createdBy: req.auth!.profile.id,
  };
  store.clinicInvitations.unshift(invitation);

  createNotification(
    clinicId,
    'staff_invitation',
    'New staff invitation created',
    `Clinic invitation created for ${invitation.fullName} (${invitation.email}).`,
    '/staff'
  );
  recordAudit(req.auth!, 'staff', 'INVITE_STAFF', 'clinic_invitation', invitation.id, `Invited staff member ${invitation.fullName} (${invitation.roleKey}).`);
  saveStore();
  let delivered = false;
  if (mailConfigured()) {
    try {
      delivered = await sendAuthMail(invitation.email, 'You have been invited to Dental OS',
        `Accept your clinic invitation: ${authLink('/accept-invitation', invitation.token)}`);
    } catch {
      console.error('Dental OS invitation email could not be delivered.');
    }
  }
  res.status(201).json({ invitation, delivered, emailConfigured: mailConfigured() });
});

router.put('/staff/members/:id', requireAuth, requireClinic, requirePermission('staff', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const member = store.clinicMembers.find((m) => m.id === req.params.id && m.clinicId === clinicId);
  if (!member) {
    res.status(404).json({ error: 'Staff member not found.' });
    return;
  }

  const { title, roleKey, workScheduleSummary, status } = req.body || {};
  if (member.roleKey === 'clinic_owner' && status === 'disabled') {
    res.status(400).json({ error: 'The primary Clinic Owner account cannot be deactivated.' });
    return;
  }
  if (title !== undefined) member.title = String(title).trim();
  if (workScheduleSummary !== undefined) member.workScheduleSummary = String(workScheduleSummary).trim();
  if (roleKey && member.roleKey !== 'clinic_owner' && isAssignableStaffRole(String(roleKey))) {
    member.roleKey = roleKey;
  }
  if (status === 'active' || status === 'disabled') {
    member.status = status;
  }
  member.updatedAt = nowISO();

  recordAudit(req.auth!, 'staff', 'UPDATE_STAFF_MEMBER', 'clinic_member', member.id, `Updated staff member ${member.id} (${member.roleKey}, ${member.status}).`);
  saveStore();
  res.json({ member });
});

router.put('/staff/permissions', requireAuth, requireClinic, requirePermission('staff', 'manage'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const { roleKey, module, actions } = req.body || {};

  if (!roleKey || !ALL_MODULES.includes(module) || !Array.isArray(actions)) {
    res.status(400).json({ error: 'Invalid role permission payload.' });
    return;
  }
  if (roleKey === 'clinic_owner') {
    res.status(400).json({ error: 'Clinic Owner administrative privileges cannot be revoked.' });
    return;
  }

  let rec = store.rolePermissions.find(
    (rp) => rp.clinicId === clinicId && rp.roleKey === roleKey && rp.module === module
  );
  const now = nowISO();
  if (!rec) {
    rec = {
      id: generateId('rp'),
      clinicId,
      roleKey,
      module,
      actions: actions as PermissionAction[],
      updatedAt: now,
    };
    store.rolePermissions.push(rec);
  } else {
    rec.actions = actions as PermissionAction[];
    rec.updatedAt = now;
  }

  recordAudit(req.auth!, 'staff', 'UPDATE_ROLE_PERMISSIONS', 'role_permission', rec.id, `Updated permissions for role ${roleKey} on module ${module}.`);
  saveStore();
  res.json({ rolePermission: rec });
});

// ---------- NOTIFICATIONS ----------
router.get('/notifications', requireAuth, requireClinic, requirePermission('notifications', 'view'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const profileId = req.auth!.profile.id;
  const canViewFinance = hasPermission(req.auth!.permissions, 'finance', 'view');

  const today = getTodayISOInVN();
  const memberId = req.auth!.member!.id;
  const due = (store.careFollowUps ?? []).filter((row) => row.clinicId === clinicId && row.dentistId === memberId &&
    row.status === 'pending' && !row.remindedAt && row.date <= today);
  for (const item of due) {
    createNotification(clinicId, 'follow_up_due', 'Patient follow-up due', `A follow-up was due on ${item.date}.`, '/doctor-workspace', profileId);
    item.remindedAt = nowISO();
  }
  if (due.length) saveStore();

  const items = store.notifications
    .filter(
      (n) =>
        n.clinicId === clinicId &&
        (!n.recipientProfileId || n.recipientProfileId === profileId) &&
        (canViewFinance || n.type !== 'unpaid_invoice')
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({
    notifications: items,
    unreadCount: items.filter((n) => !n.isRead).length,
  });
});

router.put('/notifications/:id/read', requireAuth, requireClinic, requirePermission('notifications', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  const item = store.notifications.find((n) => n.id === req.params.id && n.clinicId === clinicId);
  if (!item) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  item.isRead = true;
  saveStore();
  res.json({ notification: item });
});

router.put('/notifications/read-all', requireAuth, requireClinic, requirePermission('notifications', 'edit'), (req: AuthedRequest, res) => {
  const store = getStore();
  const clinicId = req.auth!.clinic!.id;
  for (const n of store.notifications) {
    if (n.clinicId === clinicId) n.isRead = true;
  }
  saveStore();
  res.json({ message: 'All notifications marked as read.' });
});

export default router;
