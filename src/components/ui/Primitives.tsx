import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Lock,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export function DentalLogo({ light = false, collapsed = false }: { light?: boolean; collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none shrink-0">
      <div
        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-150 ${
          light
            ? 'bg-white/15 border border-white/25 text-white backdrop-blur-xs'
            : 'bg-gradient-to-br from-brand to-brand-hover text-white shadow-[0_1px_2px_rgba(105,72,139,0.3)]'
        }`}
      >
        <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="2">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M7.5 4.5C5.2 4.5 4 6.5 4 8.8c0 2.5 1.1 4.4 1.8 6.8.5 1.7.9 3.9 2.2 3.9 1.2 0 1.5-2.1 2-3.4.4-1 1-1.6 2-1.6s1.6.6 2 1.6c.5 1.3.8 3.4 2 3.4 1.3 0 1.7-2.2 2.2-3.9.7-2.4 1.8-4.3 1.8-6.8 0-2.3-1.2-4.3-3.5-4.3-1.6 0-2.8.8-4.5.8s-2.9-.8-4.5-.8Z"
          />
        </svg>
      </div>
      {!collapsed && (
        <span
          className={`font-heading text-[16px] font-black tracking-[-0.02em] whitespace-nowrap ${
            light ? 'text-white' : 'text-slate-900 dark:text-slate-50'
          }`}
        >
          DENTAL OS
        </span>
      )}
    </div>
  );
}

export function UserAvatar({
  src,
  name,
  size = 'md',
}: {
  src?: string;
  name?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const dims =
    size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'lg'
        ? 'w-14 h-14 text-base'
        : 'w-9 h-9 text-xs';

  const initials = (name || 'U')
    .replace(/^Dr\.\s*/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name || 'Staff avatar'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dims} rounded-full object-cover shrink-0 ring-1 ring-slate-200/90 dark:ring-slate-700`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${dims} rounded-full bg-brand-tint text-brand-ink-hover font-heading font-bold flex items-center justify-center shrink-0 ring-1 ring-brand-border/70`}
    >
      {initials || 'U'}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="ui-page-header ui-panel-enter flex flex-col md:flex-row md:items-end md:justify-between gap-4 px-5 py-5 sm:px-7 sm:py-6">
      <div className="min-w-0">
        <h1 className="display-title text-[clamp(1.75rem,3vw,2.35rem)] text-slate-900 dark:text-slate-50">
          {title}
        </h1>
        {description && (
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex max-w-full items-center gap-2.5 flex-wrap">{actions}</div>}
    </div>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`ui-card bg-panel border border-slate-200 dark:border-slate-800 rounded-2xl ${className}`}
    >
      {children}
    </div>
  );
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-semibold rounded-lg transition duration-150 enabled:active:scale-[0.975] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ink focus-visible:ring-offset-2 focus-visible:ring-offset-panel disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer';
  const variants = {
    primary:
      'bg-brand hover:bg-brand-hover text-white shadow-[0_1px_2px_rgba(105,72,139,0.28)]',
    secondary:
      'bg-panel border border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 shadow-sm',
    ghost:
      'bg-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white',
    danger: 'bg-red-600 hover:bg-red-700 text-white shadow-[0_1px_2px_rgba(220,38,38,0.25)]',
  };
  const sizes = {
    sm: 'text-xs px-3 py-1.5 min-h-[34px]',
    md: 'text-sm px-4 py-2 min-h-[40px]',
    lg: 'text-sm px-5 py-2.5 min-h-[44px]',
  };
  return (
    <button
      type={props.type || 'button'}
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  htmlFor,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={htmlFor}
        className="block text-[13px] font-medium text-slate-700 dark:text-slate-200"
      >
        {label}
        {required && <span className="text-red-600 ml-0.5">*</span>}
      </label>
      {children}
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {!error && hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

export const inputClassName =
  'w-full rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-3 focus:ring-brand/15 transition-[border-color,box-shadow,background-color] duration-150 min-h-[40px]';

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}

function DialogOverlay({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-lg',
  side = false,
}: OverlayProps & {
  maxWidth?: string;
  side?: boolean;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;

    const beforeOpen = document.activeElement;
    if (!panel.contains(beforeOpen)) panel.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      const dialogs = document.querySelectorAll('[data-ui-dialog]');
      if (event.defaultPrevented || dialogs[dialogs.length - 1] !== panel) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current();
      }
      if (event.key !== 'Tab') return;

      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]',
      )).filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first) {
        event.preventDefault();
        return;
      }
      const active = document.activeElement;
      const reachedEdge = event.shiftKey ? active === first : active === last;
      if (reachedEdge || active === panel || !panel.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const active = document.activeElement;
      if (beforeOpen instanceof HTMLElement && beforeOpen.isConnected &&
          (active === document.body || panel.contains(active))) {
        beforeOpen.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  const frame = side
    ? 'ui-drawer-enter max-w-xl h-full rounded-l-2xl border-l'
    : `ui-dialog-enter ${maxWidth} max-h-[calc(100dvh-2rem)] rounded-2xl border`;

  return createPortal(
    <div className={`ui-backdrop-enter fixed inset-0 z-50 flex bg-slate-950/55 backdrop-blur-[2px] overflow-hidden ${side ? 'justify-end' : 'items-center justify-center p-4'}`}>
      <div
        ref={panelRef}
        data-ui-dialog
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`${frame} w-full bg-panel border-brand-border shadow-2xl flex flex-col overflow-hidden focus:outline-none`}
      >
        <div className="ui-detail-hero flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <div>
            <h2 id={titleId} className="text-lg font-bold tracking-[-0.01em] text-slate-900 dark:text-slate-50">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={side ? 'Close drawer' : 'Close dialog'}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-brand-ink hover:bg-brand-tint focus-visible:outline-2 focus-visible:outline-brand-ink transition-colors cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Modal(props: OverlayProps & { maxWidth?: string }) {
  return <DialogOverlay {...props} />;
}

export function Drawer(props: OverlayProps) {
  return <DialogOverlay {...props} side />;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-14 px-6 text-center flex flex-col items-center justify-center">
      <div className="relative size-12 rounded-2xl bg-brand-tint ring-1 ring-brand-border text-brand-ink flex items-center justify-center mb-4">
        <span className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-panel bg-[#e8af77]" aria-hidden="true" />
        <Icon className="size-5" />
      </div>
      <h3 className="font-heading text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="p-8 text-center">
      <div className="w-11 h-11 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto mb-3">
        <AlertCircle className="w-5 h-5" />
      </div>
      <h3 className="font-heading text-sm font-bold text-slate-900 dark:text-slate-100">
        Unable to load data
      </h3>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{message}</p>
      {onRetry && (
        <div className="mt-4">
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
    </Card>
  );
}

export function PermissionDenied({
  moduleName,
}: {
  moduleName?: string;
}) {
  return (
    <Card className="p-10 text-center max-w-lg mx-auto my-8">
      <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-4">
        <Lock className="w-5 h-5" />
      </div>
      <h2 className="font-heading text-base font-bold text-slate-900 dark:text-slate-100">
        Access Restricted
      </h2>
      <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
        Your current role does not have permission to access{' '}
        {moduleName ? `the ${moduleName} module` : 'this section'}. Contact your Clinic Owner if you
        need your RBAC permissions updated.
      </p>
    </Card>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="p-5 space-y-3" aria-busy="true" aria-label="Loading data">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="ui-skeleton-row h-10 rounded-lg"
        />
      ))}
    </div>
  );
}

export function StatusIndicator({
  colorClass,
  textClass,
  label,
}: {
  colorClass: string;
  textClass: string;
  label: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${textClass}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${colorClass}`} aria-hidden="true" />
      <span className="whitespace-nowrap">{label}</span>
    </span>
  );
}

export function ToastContainer() {
  const { toasts, dismissToast } = useAuth();
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 inset-x-4 sm:left-auto z-[60] flex flex-col gap-2 sm:max-w-sm sm:w-full pointer-events-none no-print"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const Icon =
          t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
        const accent =
          t.type === 'success'
            ? 'text-green-600 dark:text-green-400'
            : t.type === 'error'
              ? 'text-red-600 dark:text-red-400'
              : 'text-blue-600 dark:text-blue-400';
        return (
          <div
            key={t.id}
            className="ui-toast-enter pointer-events-auto bg-panel border border-brand-border rounded-xl shadow-lg px-4 py-3 flex items-start gap-3"
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${accent}`} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t.title}</p>
              {t.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
