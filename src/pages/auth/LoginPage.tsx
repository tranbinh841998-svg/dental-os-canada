import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, LoaderCircle, UserRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, ApiError } from '../../lib/api';
import { Button, DentalLogo, Field, inputClassName } from '../../components/ui/Primitives';
import clinicHero from '../../assets/images/dental-studio-editorial.jpg';

interface DemoStatusResponse {
  mode: string;
  googleOAuthConfigured: boolean;
  demoPasswordHint: string;
  demoAccounts: Array<{ email: string; role: string; label: string }>;
}

const FALLBACK_DEMO_ACCOUNTS = [
  { email: 'dr.vance@dentalos.ca', role: 'clinic_owner', label: 'Clinic Owner' },
  { email: 'dr.chen@dentalos.ca', role: 'dentist', label: 'Dentist' },
  { email: 'frontdesk@dentalos.ca', role: 'receptionist', label: 'Receptionist' },
  { email: 'assistant@dentalos.ca', role: 'dental_assistant', label: 'Dental Assistant' },
];

export default function LoginPage() {
  const { login, pushToast } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState(() => {
    const google = new URLSearchParams(window.location.search).get('google');
    if (google === 'not-linked') return 'Sign in with your password and link Google from Account Profile first.';
    return google === 'failed' ? 'Google sign-in failed. Try again or sign in with your password.' : '';
  });
  const [submitting, setSubmitting] = useState(false);
  const [systemStatus, setSystemStatus] = useState<DemoStatusResponse | null>(null);

  useEffect(() => {
    apiRequest<DemoStatusResponse>('/api/system/status', { skipAuthRedirect: true })
      .then(setSystemStatus)
      .catch(() => undefined);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await login(email.trim(), password, rememberMe);
      pushToast('success', 'Signed in', `Welcome back, ${session.user.fullName}`);
      if (!session.user.emailVerified) {
        navigate('/verify-email', { replace: true });
      } else if (!session.clinic || !session.clinic.onboardingCompleted) {
        navigate('/onboarding', { replace: true });
      } else {
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoFill = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword(systemStatus?.demoPasswordHint || 'DentalOS@2026');
    setError('');
  };

  const demoAccounts = systemStatus?.demoAccounts?.length
    ? systemStatus.demoAccounts
    : FALLBACK_DEMO_ACCOUNTS;

  return (
    <div className="ui-auth-page min-h-screen w-full lg:grid lg:grid-cols-[minmax(0,0.93fr)_minmax(0,1fr)] lg:gap-6 lg:p-5 xl:p-7">
      <section
        aria-label="About DENTAL OS"
        className="relative isolate flex min-h-[255px] flex-col justify-between overflow-hidden bg-slate-900 px-5 py-6 text-white sm:px-8 lg:min-h-[calc(100svh-2.5rem)] lg:rounded-[2rem] lg:p-10 xl:min-h-[calc(100svh-3.5rem)] xl:p-12"
      >
        <img
          src={clinicHero}
          alt=""
          width={1024}
          height={1536}
          fetchPriority="high"
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[center_58%]"
        />
        <div className="login-art-scrim absolute inset-0 -z-10" aria-hidden="true" />

        <div className="ui-panel-enter">
          <DentalLogo light />
        </div>

        <div className="ui-stagger mt-auto max-w-[32rem] pt-12 lg:pb-9">
          <div aria-hidden="true" className="mb-5 h-px w-12 bg-[#f3c896]" />
          <p className="display-title text-[2rem] text-white sm:text-5xl lg:text-[clamp(3rem,4.3vw,4.75rem)]">
            Clinic management, simplified.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-[#f6e4d8] sm:text-base">
            Built for modern Canadian dental practices.
          </p>
        </div>

        <div className="hidden border-t border-white/25 pt-5 text-xs text-white/85 lg:block">
          © 2026 DENTAL OS
        </div>
      </section>

      <main className="flex items-center justify-center px-4 py-7 sm:p-10 lg:px-6 xl:px-12">
        <div className="ui-auth-card ui-panel-enter w-full max-w-[31rem] space-y-6 rounded-[1.75rem] p-5 sm:p-8">
          <div>
            <h1 className="display-title text-[2.35rem] text-slate-900 dark:text-slate-50">
              Welcome back
            </h1>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Sign in to your clinic workspace.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Field label="Email address" htmlFor="login-email" required>
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                placeholder="dr.vance@dentalos.ca"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClassName}
              />
            </Field>

            <Field label="Password" htmlFor="login-password" required>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClassName} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-slate-500 transition-colors hover:bg-brand-tint hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand dark:text-slate-400"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="size-4 accent-brand"
                />
                <span>Remember me</span>
              </label>
              <Link
                to="/forgot-password"
                className="whitespace-nowrap font-medium text-brand-ink hover:text-brand-ink-hover hover:underline"
              >
                Forgot password?
              </Link>
            </div>

            <Button type="submit" size="lg" className="group w-full" disabled={submitting} aria-busy={submitting}>
              {submitting ? 'Signing in...' : 'Sign in'}
              {submitting ? (
                <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              ) : (
                <ArrowRight aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
              )}
            </Button>

            {systemStatus?.googleOAuthConfigured && (
              <a href="/api/auth/google/start" className="block rounded-xl border border-brand-border p-3 text-center text-sm font-semibold text-brand-ink">
                Continue with Google
              </a>
            )}
          </form>

          <p className="text-sm text-center text-slate-600 dark:text-slate-400">
            New clinic?{' '}
            <Link to="/register" className="font-semibold text-brand-ink hover:text-brand-ink-hover hover:underline">
              Create an account
            </Link>
          </p>

          <section aria-labelledby="demo-accounts-title" className="space-y-3 rounded-2xl border border-brand-border/60 bg-brand-tint/35 p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="demo-accounts-title" className="text-sm font-bold text-slate-800 dark:text-slate-200">
                Try a demo account
              </h2>
              <span className="rounded-md bg-panel px-2 py-0.5 text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                <span className="sr-only">Demo password: </span>
                {systemStatus?.demoPasswordHint || 'DentalOS@2026'}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => handleDemoFill(acc.email)}
                  className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-panel px-2.5 py-2.5 text-left transition-colors hover:border-brand hover:bg-brand-tint/60 focus-visible:outline-2 focus-visible:outline-brand dark:border-slate-700"
                >
                  <span aria-hidden="true" className="hidden size-7 shrink-0 place-items-center rounded-md bg-brand-tint text-brand-ink sm:grid">
                    <UserRound className="size-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {acc.label}
                    </span>
                    <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400" title={acc.email}>
                      {acc.email}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
