import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MailCheck,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, ApiError } from '../../lib/api';
import { ROLE_LABELS } from '../../shared/rbac';
import type { AuthSessionPayload, RoleKey } from '../../shared/types';
import { Button, DentalLogo, Field, inputClassName } from '../../components/ui/Primitives';

function AuthFrame({
  children,
  showSignIn = true,
}: {
  children: React.ReactNode;
  showSignIn?: boolean;
}) {
  return (
    <main className="ui-auth-page flex min-h-screen items-center justify-center px-4 py-8 sm:px-6">
      <div className="w-full max-w-[30rem]">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-4 px-1">
          <DentalLogo />
          {showSignIn && (
            <Link to="/login" className="group inline-flex items-center gap-2 text-sm font-semibold text-brand-ink hover:text-brand-ink-hover hover:underline">
              <ArrowLeft aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:-translate-x-0.5" />
              Back to sign in
            </Link>
          )}
        </header>
        <div className="ui-auth-card ui-panel-enter space-y-6 rounded-[1.75rem] p-5 sm:p-8">
          {children}
        </div>
      </div>
    </main>
  );
}

function AuthHeading({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="ui-detail-hero rounded-2xl border border-brand-border/55 p-4 sm:p-5">
      <span className="mb-3 grid size-10 place-items-center rounded-xl border border-brand-border bg-panel text-brand-ink">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <h1 className="display-title break-words text-[1.9rem] text-slate-900 sm:text-[2.15rem] dark:text-slate-50">{title}</h1>
      {children && <p className="mt-2 break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300">{children}</p>}
    </div>
  );
}

function AuthError({ children }: { children: string }) {
  return (
    <div role="alert" className="ui-panel-enter rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
      {children}
    </div>
  );
}

function AuthSubmit({ busy, children }: { busy: boolean; children: string }) {
  return (
    <Button type="submit" size="lg" className="group w-full" disabled={busy} aria-busy={busy}>
      {children}
      {busy ? (
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
      ) : (
        <ArrowRight aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
      )}
    </Button>
  );
}

export function VerifyEmailPage() {
  const { user, demoVerificationCode, verifyEmail, resendVerification, pushToast } = useAuth();
  const navigate = useNavigate();

  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!code.trim()) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    setSubmitting(true);
    try {
      const session = await verifyEmail(code.trim());
      pushToast('success', 'Email verified');
      if (!session.clinic || !session.clinic.onboardingCompleted) {
        navigate('/onboarding', { replace: true });
      } else {
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    try {
      await resendVerification();
      pushToast('info', 'New verification code generated');
    } catch {
      pushToast('error', 'Unable to resend verification code');
    }
  };

  return (
    <AuthFrame>
      <AuthHeading icon={MailCheck} title="Verify your email">
        Enter the 6-digit code for{' '}
        <strong className="font-semibold text-slate-800 dark:text-slate-100">{user?.email}</strong> to continue clinic setup.
      </AuthHeading>
      {demoVerificationCode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border bg-brand-tint/45 px-4 py-3">
          <p className="text-xs font-semibold text-brand-ink">Demo verification code</p>
          <p className="font-mono text-lg font-bold tracking-widest text-brand-ink">{demoVerificationCode}</p>
        </div>
      )}
      {error && <AuthError>{error}</AuthError>}
      <form onSubmit={handleVerify} className="space-y-4">
        <Field label="Verification code" htmlFor="verify-code" required>
          <input
            id="verify-code"
            type="text"
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={`${inputClassName} min-h-12! text-center font-mono text-lg! tabular-nums tracking-[0.35em]`}
          />
        </Field>
        <AuthSubmit busy={submitting}>{submitting ? 'Verifying...' : 'Verify email'}</AuthSubmit>
      </form>
      <p className="flex flex-wrap items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        Need a new code?
        <button
          type="button"
          onClick={handleResend}
          className="cursor-pointer font-semibold text-brand-ink hover:text-brand-ink-hover hover:underline"
        >
          Resend code
        </button>
      </p>
    </AuthFrame>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sentMessage, setSentMessage] = useState('');
  const [demoResetToken, setDemoResetToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string; demoResetToken?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: { email: email.trim() }, skipAuthRedirect: true }
      );
      setSentMessage(res.message);
      setDemoResetToken(res.demoResetToken || null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send password reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame>
      {sentMessage ? (
        <div key="sent" className="ui-panel-enter space-y-4">
          <AuthHeading icon={MailCheck} title="Check your inbox">
            <span role="status">{sentMessage}</span>
          </AuthHeading>
          {demoResetToken && (
            <div className="rounded-xl border border-brand-border bg-brand-tint/45 p-4">
              <p className="mb-2 text-xs font-semibold text-brand-ink">Demo reset link</p>
              <Link
                to={`/reset-password?token=${encodeURIComponent(demoResetToken)}`}
                className="inline-flex items-center gap-2 text-sm font-semibold text-brand-ink hover:text-brand-ink-hover hover:underline"
              >
                Set new password
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
          )}
        </div>
      ) : (
        <>
          <AuthHeading icon={Mail} title="Forgot password?">
            Enter your DENTAL OS account email to receive a password reset link.
          </AuthHeading>
          {error && <AuthError>{error}</AuthError>}
          <form onSubmit={handleSubmit} className="space-y-4">
            <Field label="Email address" htmlFor="forgot-email" required>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                placeholder="dr.vance@dentalos.ca"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <AuthSubmit busy={submitting}>{submitting ? 'Sending...' : 'Send reset link'}</AuthSubmit>
          </form>
        </>
      )}
    </AuthFrame>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get('token') || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!token.trim()) {
      setError('Missing password reset token.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: { token: token.trim(), newPassword },
        skipAuthRedirect: true,
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame showSignIn={!done}>
      {done ? (
        <div key="updated" className="ui-panel-enter space-y-4">
          <AuthHeading icon={CheckCircle2} title="Password updated">
            <span role="status">You can now sign in with your new password.</span>
          </AuthHeading>
          <Link
            to="/login"
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Back to sign in
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      ) : (
        <>
          <AuthHeading icon={LockKeyhole} title="Set a new password">
            Choose a new password for your DENTAL OS account.
          </AuthHeading>
          {error && <AuthError>{error}</AuthError>}
          <form onSubmit={handleSubmit} className="space-y-4">
            {!params.get('token') && (
              <Field label="Reset token" htmlFor="reset-token" required>
                <input
                  id="reset-token"
                  type="text"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className={inputClassName}
                />
              </Field>
            )}
            <Field label="New password" htmlFor="reset-new-pass" required hint="Minimum 8 characters">
              <input
                id="reset-new-pass"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="Confirm new password" htmlFor="reset-confirm-pass" required>
              <input
                id="reset-confirm-pass"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <AuthSubmit busy={submitting}>{submitting ? 'Updating password...' : 'Update password'}</AuthSubmit>
          </form>
        </>
      )}
    </AuthFrame>
  );
}

export function AcceptInvitationPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const { completeSession, pushToast } = useAuth();
  const navigate = useNavigate();

  const [inviteInfo, setInviteInfo] = useState<{
    email: string;
    fullName: string;
    roleKey: RoleKey;
    title: string;
    clinicName: string;
  } | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('Invalid or missing invitation link.');
      setLoading(false);
      return;
    }
    apiRequest<{ invitation: NonNullable<typeof inviteInfo> }>(
      `/api/auth/invitation/${encodeURIComponent(token)}`,
      { skipAuthRedirect: true }
    )
      .then((res) => {
        setInviteInfo(res.invitation);
        setFullName(res.invitation.fullName);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Invitation not found or expired.');
      })
      .finally(() => setLoading(false));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!fullName.trim() || !phone.trim() || password.length < 8) {
      setError('Please enter your full name, phone number, and a password of at least 8 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<AuthSessionPayload & { token: string }>(
        '/api/auth/accept-invitation',
        {
          method: 'POST',
          body: { token, fullName: fullName.trim(), phone: phone.trim(), password },
          skipAuthRedirect: true,
        }
      );
      completeSession(res.token, res);
      pushToast('success', 'Joined clinic workspace');
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to activate staff account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame>
      {loading ? (
        <AuthHeading icon={UserPlus} title="Clinic invitation">
          <span role="status" className="inline-flex items-center gap-2">
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            Checking invitation...
          </span>
        </AuthHeading>
      ) : !inviteInfo ? (
        <>
          <AuthHeading icon={UserPlus} title="Invitation unavailable" />
          <AuthError>{error}</AuthError>
        </>
      ) : (
        <div key="invitation" className="ui-panel-enter space-y-5">
          <AuthHeading icon={UserPlus} title={`Join ${inviteInfo.clinicName}`}>
            Activate your staff account to join this clinic workspace.
          </AuthHeading>
          <dl className="grid gap-3 rounded-xl border border-brand-border/60 bg-brand-tint/35 px-4 py-3 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Invitation email</dt>
              <dd className="mt-1 break-all text-sm font-medium text-slate-900 dark:text-slate-100">{inviteInfo.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Assigned role</dt>
              <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">{ROLE_LABELS[inviteInfo.roleKey]}</dd>
            </div>
          </dl>

          {error && <AuthError>{error}</AuthError>}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="inv-name" required>
                <input
                  id="inv-name"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputClassName}
                />
              </Field>
              <Field label="Phone number" htmlFor="inv-phone" required>
                <input
                  id="inv-phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="(416) 555-0190"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputClassName}
                />
              </Field>
            </div>
            <Field label="Create password" htmlFor="inv-pass" required hint="Minimum 8 characters">
              <input
                id="inv-pass"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <AuthSubmit busy={submitting}>{submitting ? 'Activating...' : 'Accept invitation & sign in'}</AuthSubmit>
          </form>
        </div>
      )}
    </AuthFrame>
  );
}
