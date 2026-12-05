import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Building2, Eye, EyeOff, LoaderCircle, MailCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../lib/api';
import { Button, DentalLogo, Field, inputClassName } from '../../components/ui/Primitives';

export default function RegisterPage() {
  const { register, pushToast } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!fullName.trim() || !email.trim() || !phone.trim() || !password) {
      setError('Please fill in all required fields.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptTerms) {
      setError('You must agree to the Terms of Service and Privacy Policy.');
      return;
    }

    setSubmitting(true);
    try {
      await register({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
        acceptTerms,
      });
      pushToast('success', 'Account created', 'Please verify your email address to continue.');
      navigate('/verify-email', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="ui-auth-page flex min-h-screen items-center px-4 py-7 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[59rem]">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-4 px-1">
          <DentalLogo />
          <Link to="/login" className="group inline-flex items-center gap-2 text-sm font-semibold text-brand-ink hover:text-brand-ink-hover hover:underline">
            <ArrowLeft aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:-translate-x-0.5" />
            Back to sign in
          </Link>
        </header>

        <div className="ui-auth-card ui-panel-enter grid overflow-hidden rounded-[1.75rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
          <section className="space-y-6 p-5 sm:p-8" aria-labelledby="register-title">
            <div>
              <h1 id="register-title" className="display-title text-[2rem] text-slate-900 sm:text-[2.35rem] dark:text-slate-50">
                Create a clinic owner account
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                Start a DENTAL OS workspace for your dental practice.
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
              <Field label="Full name" htmlFor="reg-name" required>
                <input
                  id="reg-name"
                  type="text"
                  autoComplete="name"
                  placeholder="e.g., Dr. Jordan Miller"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputClassName}
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Email address" htmlFor="reg-email" required>
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    placeholder="dr.miller@clinic.ca"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
                <Field label="Phone number" htmlFor="reg-phone" required>
                  <input
                    id="reg-phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="(416) 555-0190"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Password" htmlFor="reg-password" required hint="Minimum 8 characters">
                  <div className="relative">
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${inputClassName} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-slate-500 transition-colors hover:bg-brand-tint hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand dark:text-slate-400"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </Field>

                <Field label="Confirm password" htmlFor="reg-confirm" required>
                  <input
                    id="reg-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={inputClassName}
                  />
                </Field>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-brand-border/55 bg-brand-tint/35 p-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={acceptTerms}
                  onChange={(e) => setAcceptTerms(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-brand"
                />
                <span>
                  I agree to the DENTAL OS Terms of Service and Canadian healthcare privacy (PIPEDA/PHIPA) policy.
                </span>
              </label>

              <Button type="submit" size="lg" className="group w-full" disabled={submitting} aria-busy={submitting}>
                {submitting ? 'Creating account...' : 'Create account'}
                {submitting ? (
                  <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                ) : (
                  <ArrowRight aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
                )}
              </Button>
            </form>
            <p className="text-center text-xs leading-relaxed text-slate-500 lg:hidden dark:text-slate-400">
              Joining an existing clinic? Use the invitation link from your clinic owner.
            </p>
          </section>

          <aside className="ui-detail-hero hidden border-l border-brand-border/60 p-7 lg:flex lg:flex-col lg:justify-between">
            <div>
              <h2 className="display-title text-[1.6rem] text-slate-900 dark:text-slate-50">What happens next?</h2>
              <ol className="ui-stagger mt-6 space-y-5">
                <li className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-brand-border bg-panel text-brand-ink">
                    <MailCheck aria-hidden="true" className="size-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Verify your email</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">Enter the six-digit code for your account.</p>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-brand-border bg-panel text-brand-ink">
                    <Building2 aria-hidden="true" className="size-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Set up your clinic</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">Add your hours and fees, then invite your team.</p>
                  </div>
                </li>
              </ol>
            </div>
            <p className="mt-8 border-t border-brand-border pt-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Joining an existing clinic? Use the invitation link from your clinic owner.
            </p>
          </aside>
        </div>
      </div>
    </main>
  );
}
