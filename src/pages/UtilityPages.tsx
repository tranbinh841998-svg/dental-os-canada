import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCheck,
  ChevronRight,
  ClipboardClock,
  LockKeyhole,
  Moon,
  Receipt,
  ShieldCheck,
  Sun,
  SunMoon,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import { ROLE_LABELS } from '../shared/rbac';
import { formatDateTimeVN } from '../shared/scheduling';
import type { NotificationItem } from '../shared/types';
import {
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  TableSkeleton,
  UserAvatar,
  inputClassName,
} from '../components/ui/Primitives';

const notificationIcons: Record<NotificationItem['type'], LucideIcon> = {
  appointment_created: CalendarPlus,
  appointment_changed: CalendarClock,
  follow_up_due: ClipboardClock,
  unpaid_invoice: Receipt,
  staff_invitation: UserPlus,
  internal: Bell,
};

export function NotificationsPage() {
  const { pushToast } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const allNotificationsButton = useRef<HTMLButtonElement>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ notifications: NotificationItem[] }>('/api/notifications');
      setItems(res.notifications);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const markAll = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'PUT' });
    pushToast('success', 'All notifications marked as read');
    load();
  };

  const openItem = async (item: NotificationItem) => {
    if (!item.isRead) {
      await apiRequest(`/api/notifications/${item.id}/read`, { method: 'PUT' }).catch(() => undefined);
    }
    navigate(item.targetPath);
  };

  const unread = items.filter((item) => !item.isRead);
  const visible = filter === 'unread' ? unread : items;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Stay informed on new appointments, schedule changes, upcoming recalls, and patient balances."
        actions={
          <Button variant="secondary" onClick={markAll}>
            <CheckCheck className="w-4 h-4" />
            Mark All Read
          </Button>
        }
      />

      <div role="group" aria-label="Filter notifications" className="ui-segmented inline-flex">
        <button
          type="button"
          ref={allNotificationsButton}
          onClick={() => setFilter('all')}
          aria-pressed={filter === 'all'}
          className="ui-tab"
        >
          All ({items.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('unread')}
          aria-pressed={filter === 'unread'}
          className="ui-tab"
        >
          Unread ({unread.length})
        </button>
      </div>

      <Card className="overflow-hidden ui-accent-card">
        {loading ? (
          <TableSkeleton rows={5} />
        ) : (
          <div key={filter} className="ui-panel-enter">
            {visible.length === 0 ? (
              <EmptyState
                icon={filter === 'unread' ? CheckCheck : Bell}
                title={filter === 'unread' ? 'You’re all caught up' : 'No notifications'}
                description={filter === 'unread'
                  ? 'New clinic updates will appear here.'
                  : 'Updates relevant to your clinic role will appear here.'}
                action={filter === 'unread' && items.length > 0 ? (
                  <Button variant="secondary" onClick={() => {
                    setFilter('all');
                    allNotificationsButton.current?.focus();
                  }}>
                    View All Notifications
                  </Button>
                ) : undefined}
              />
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {visible.map((item) => {
                  const Icon = notificationIcons[item.type];
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => openItem(item)}
                        className={`group grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-l-4 px-3 py-4 text-left transition-colors cursor-pointer hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand sm:px-5 dark:hover:bg-slate-800/60 ${
                          item.isRead ? 'border-transparent' : 'border-brand bg-brand-tint/40'
                        }`}
                      >
                        <span className={`grid size-9 place-items-center rounded-xl ${item.isRead ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' : 'bg-brand-tint text-brand-ink'}`}>
                          <Icon aria-hidden="true" className="size-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="min-w-0 break-words text-sm font-bold text-slate-900 dark:text-slate-100">{item.title}</span>
                            {!item.isRead && <span className="rounded-full bg-brand-tint px-2 py-0.5 text-[11px] font-semibold text-brand-ink">Unread</span>}
                          </span>
                          <span className="mt-1 block break-words text-xs text-slate-600 dark:text-slate-400">{item.message}</span>
                          <time dateTime={item.createdAt} className="mt-1.5 block text-xs tabular-nums text-slate-500 dark:text-slate-400">{formatDateTimeVN(item.createdAt)}</time>
                        </span>
                        <ChevronRight aria-hidden="true" className="size-4 text-slate-400 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

export function SettingsPage() {
  const { theme, setTheme, clinic } = useAuth();

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="System Settings"
        description="Configure display appearance, Canadian regional formatting, and clinic data security."
      />

      <Card className="ui-panel-enter p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-ink">
            <SunMoon aria-hidden="true" className="size-5" />
          </span>
          <h2 id="appearance-heading" className="text-lg font-bold text-slate-900 dark:text-slate-50">Display Appearance</h2>
        </div>
        <div role="group" aria-labelledby="appearance-heading" className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
          {([
            { value: 'light', label: 'Light Mode', icon: Sun, preview: 'border-[#e5d5df] bg-[#f8f1ea] text-[#694384]' },
            { value: 'dark', label: 'Dark Mode', icon: Moon, preview: 'border-[#594168] bg-[#2b1e36] text-[#ddc3f3]' },
          ] as const).map(({ value, label, icon: Icon, preview }) => (
            <button
              key={value}
              type="button"
              aria-pressed={theme === value}
              onClick={() => setTheme(value)}
              className="cursor-pointer rounded-xl border border-slate-200 p-2.5 text-left transition-colors hover:border-brand-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand aria-pressed:border-brand aria-pressed:bg-brand-tint dark:border-slate-700 dark:aria-pressed:border-brand-ink"
            >
              <span className={`flex h-14 items-center gap-2 rounded-lg border px-3 ${preview}`} aria-hidden="true">
                <Icon className="size-5 shrink-0" />
                <span className="grid w-full max-w-24 gap-1.5">
                  <span className="h-1.5 w-full rounded-full bg-current opacity-45" />
                  <span className="h-1.5 w-2/3 rounded-full bg-current opacity-25" />
                </span>
              </span>
              <span className="flex items-center justify-between gap-2 px-0.5 pt-2 text-sm font-semibold text-slate-900 dark:text-slate-50">
                {label}
                {theme === value && <Check aria-hidden="true" className="size-4 text-brand-ink" />}
              </span>
            </button>
          ))}
        </div>
      </Card>

      <Card className="ui-panel-enter p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-ink">
            <ShieldCheck aria-hidden="true" className="size-5" />
          </span>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">Data Privacy & Canadian Locale</h2>
        </div>
        <dl className="grid gap-x-4 gap-y-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2 dark:bg-slate-800/50">
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Clinic</dt>
            <dd className="font-semibold">{clinic?.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Language & Currency</dt>
            <dd>English (Canada) · CAD ($)</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Date & Time Format</dt>
            <dd className="tabular-nums">MM/DD/YYYY · 24h</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Timezone</dt>
            <dd>America/Toronto</dd>
          </div>
        </dl>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <strong>Local Demo Mode</strong> stores data locally and uses scrypt password hashing, server-enforced RBAC,
          and per-clinic data isolation. Email and SMS reminders require a production provider.
        </p>
      </Card>
    </div>
  );
}

export function ProfilePage() {
  const { user, member, refreshSession, pushToast } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPass, setSavingPass] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const googleResult = new URLSearchParams(window.location.search).get('google');
  useEffect(() => {
    apiRequest<{ googleOAuthConfigured: boolean }>('/api/system/status')
      .then((status) => setGoogleConfigured(status.googleOAuthConfigured))
      .catch(() => setGoogleConfigured(false));
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PUT',
        body: { fullName, phone },
      });
      await refreshSession();
      pushToast('success', 'Account profile updated');
    } catch (err) {
      pushToast('error', 'Update failed', err instanceof ApiError ? err.message : undefined);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      pushToast('error', 'New password must be at least 8 characters');
      return;
    }
    setSavingPass(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      pushToast('success', 'Password updated');
    } catch (err) {
      pushToast('error', 'Password update failed', err instanceof ApiError ? err.message : undefined);
    } finally {
      setSavingPass(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Account Profile"
        description="Manage your personal information and DENTAL OS sign-in password."
      />

      {googleConfigured && <Card className="space-y-2 p-5">
        <h2 className="text-lg font-bold">Google sign-in</h2>
        {googleResult === 'linked' && <p role="status" className="text-sm">Google account linked.</p>}
        {googleResult === 'failed' && <p role="alert" className="text-sm">Could not link this Google account.</p>}
        <a className="text-sm font-semibold text-brand-ink hover:underline" href="/api/auth/google/link">Link Google account</a>
      </Card>}
      <Card className="ui-panel-enter p-5 sm:p-6">
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="ui-detail-hero flex flex-wrap items-center gap-4 rounded-xl p-4 sm:p-5">
            <UserAvatar src={user?.avatarUrl} name={user?.fullName} size="lg" />
            <div className="min-w-0 grow">
              <h2 className="break-words text-lg font-bold text-slate-900 dark:text-slate-50">{user?.fullName}</h2>
              <p className="break-words text-xs text-slate-600 dark:text-slate-300">{user?.email}</p>
            </div>
            {member && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-border bg-panel px-3 py-1 text-xs font-semibold text-brand-ink">
                <ShieldCheck aria-hidden="true" className="size-3.5" />
                {ROLE_LABELS[member.roleKey]}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Full Name" htmlFor="pr-name" required>
              <input
                id="pr-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="Phone Number" htmlFor="pr-phone" required>
              <input
                id="pr-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={`${inputClassName} tabular-nums`}
              />
            </Field>
          </div>
          <Button type="submit" disabled={savingProfile}>
            {savingProfile ? 'Saving...' : 'Save Profile'}
          </Button>
        </form>
      </Card>

      <Card className="ui-panel-enter p-5 sm:p-6">
        <form onSubmit={handleChangePassword} className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-ink">
              <LockKeyhole aria-hidden="true" className="size-5" />
            </span>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">Change Password</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Current Password" htmlFor="pr-cur-pass" required>
              <input
                id="pr-cur-pass"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className={inputClassName}
              />
            </Field>
            <Field label="New Password (min. 8 characters)" htmlFor="pr-new-pass" required>
              <input
                id="pr-new-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputClassName}
              />
            </Field>
          </div>
          <Button type="submit" variant="secondary" disabled={savingPass}>
            {savingPass ? 'Updating...' : 'Update Password'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
