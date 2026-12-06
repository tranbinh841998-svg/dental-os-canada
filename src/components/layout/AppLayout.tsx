import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Stethoscope,
  Sun,
  Users,
  UserCog,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/api';
import { ROLE_LABELS } from '../../shared/rbac';
import { formatDateVN, getTodayISOInVN } from '../../shared/scheduling';
import type { ModuleKey, NotificationItem } from '../../shared/types';
import { DentalLogo, Modal, UserAvatar } from '../ui/Primitives';

interface NavItem {
  to: string;
  label: string;
  module: ModuleKey;
  icon: React.ComponentType<{ className?: string }>;
}

const MAIN_NAV: NavItem[] = [
  { to: '/doctor-workspace', label: 'Doctor Workspace', module: 'appointments', icon: Stethoscope },
  { to: '/dashboard', label: 'Dashboard', module: 'dashboard', icon: LayoutDashboard },
  { to: '/clinic', label: 'Clinic', module: 'clinic', icon: Building2 },
  { to: '/appointments', label: 'Appointments', module: 'appointments', icon: Calendar },
  { to: '/patients', label: 'Patients', module: 'patients', icon: Users },
  { to: '/treatments', label: 'Treatments', module: 'treatments', icon: ClipboardList },
  { to: '/finance', label: 'Finance', module: 'finance', icon: Wallet },
  { to: '/staff', label: 'Staff', module: 'staff', icon: UserCog },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/doctor-workspace': 'Doctor Workspace',
  '/clinic': 'Clinic Management',
  '/appointments': 'Appointments',
  '/patients': 'Patients',
  '/treatments': 'Treatment Plans',
  '/finance': 'Finance & Billing',
  '/staff': 'Staff & Permissions',
  '/notifications': 'Notifications',
  '/settings': 'Settings',
  '/profile': 'My Profile',
};

interface SearchResult {
  patients: Array<{ id: string; code: string; fullName: string; phone: string }>;
  appointments: Array<{ id: string; date: string; startTime: string; patientName: string; status: string }>;
  treatments: Array<{ id: string; code: string; title: string; status: string }>;
}

export default function AppLayout() {
  const { user, clinic, member, can, logout, theme, toggleTheme } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [notiOpen, setNotiOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchDismissed = useRef(false);

  const fetchNotifications = () => {
    if (!can('notifications', 'view')) return;
    apiRequest<{ notifications: NotificationItem[]; unreadCount: number }>('/api/notifications')
      .then((res) => {
        setNotifications(res.notifications);
        setUnreadCount(res.unreadCount);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    fetchNotifications();
  }, [location.pathname]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults(null);
      return;
    }
    let current = true;
    const timer = window.setTimeout(() => {
      apiRequest<SearchResult>(`/api/search?q=${encodeURIComponent(q)}`)
        .then((res) => {
          if (!current) return;
          setSearchResults(res);
          if (!searchDismissed.current && searchRef.current?.contains(document.activeElement)) {
            setSearchOpen(true);
          }
        })
        .catch(() => {
          if (current) setSearchResults(null);
        });
    }, 220);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleMarkRead = async (noti: NotificationItem) => {
    if (!noti.isRead) {
      await apiRequest(`/api/notifications/${noti.id}/read`, { method: 'PUT' }).catch(() => undefined);
      fetchNotifications();
    }
    setNotiOpen(false);
    navigate(noti.targetPath);
  };

  const handleMarkAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'PUT' }).catch(() => undefined);
    fetchNotifications();
  };

  const quickActions = [
    can('appointments', 'create') && {
      label: 'New Appointment',
      to: '/appointments?action=create',
    },
    can('patients', 'create') && {
      label: 'Add Patient',
      to: '/patients?action=create',
    },
    can('treatments', 'create') && {
      label: 'New Treatment Plan',
      to: '/treatments?action=create',
    },
    can('finance', 'create') && {
      label: 'Record Payment',
      to: '/finance?action=payment',
    },
  ].filter(Boolean) as Array<{ label: string; to: string }>;

  const baseRoute = `/${location.pathname.split('/')[1] || 'dashboard'}`;
  const breadcrumbTitle = ROUTE_TITLES[baseRoute] || 'Dashboard';
  const visibleMainNav = MAIN_NAV.filter((item) => can(item.module, 'view') &&
    (item.to !== '/doctor-workspace' || member?.roleKey !== 'dental_assistant'))
    .map((item) => item.to === '/doctor-workspace' && member?.roleKey === 'receptionist'
      ? { ...item, label: 'Front Desk Queue' } : item);

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const renderSidebarContent = (isMobile = false) => {
    const iconOnly = !isMobile && collapsed;

    return (
      <div className="workspace-sidebar-content flex flex-col h-full" data-collapsed={iconOnly || undefined}>
        {/* Top Clinic Header */}
        <div className="shrink-0 px-3.5 pt-4 pb-3">
          <div className={`flex items-center gap-2 ${iconOnly ? 'flex-col' : 'justify-between px-1'}`}>
            <Link to="/dashboard" aria-label="Dental OS dashboard" className="workspace-control min-w-0 rounded-lg">
              <DentalLogo light collapsed={iconOnly} />
            </Link>
            {isMobile ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="workspace-control grid size-8 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCollapsed((c) => !c)}
                aria-label={iconOnly ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-expanded={!iconOnly}
                className="workspace-control grid size-8 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                {iconOnly ? <ChevronRight className="size-4" aria-hidden="true" /> : <ChevronLeft className="size-4" aria-hidden="true" />}
              </button>
            )}
          </div>

          {!iconOnly && clinic && (
            <div className="workspace-clinic mt-3 flex items-center gap-2.5 rounded-xl p-2.5">
              <div className="workspace-clinic-monogram grid size-9 shrink-0 place-items-center rounded-lg text-[13px] font-heading font-bold" aria-hidden="true">
                {clinic.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-white truncate" title={clinic.name}>
                  {clinic.name}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-300 truncate">
                  Canada Clinic Edition
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Main Navigation */}
        <nav aria-label="Main navigation" className="workspace-nav min-h-0 flex-1 overflow-y-auto px-2.5 pb-2">
          {!iconOnly && (
            <p className="workspace-nav-label">
              Workspace
            </p>
          )}
          {visibleMainNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => isMobile && setMobileMenuOpen(false)}
                aria-label={iconOnly ? item.label : undefined}
                title={iconOnly ? item.label : undefined}
                className="workspace-nav-item workspace-control"
              >
                <span className="workspace-nav-icon" aria-hidden="true"><Icon className="size-4" /></span>
                {!iconOnly && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}

          <div className="pt-1.5 mt-1.5 border-t border-white/10">
            {!iconOnly && (
              <p className="workspace-nav-label">
                System
              </p>
            )}
            <NavLink
              to="/settings"
              onClick={() => isMobile && setMobileMenuOpen(false)}
              aria-label={iconOnly ? 'Settings' : undefined}
              title={iconOnly ? 'Settings' : undefined}
              className="workspace-nav-item workspace-control"
            >
              <span className="workspace-nav-icon" aria-hidden="true"><Settings className="size-4" /></span>
              {!iconOnly && <span>Settings</span>}
            </NavLink>
            <button
              type="button"
              onClick={() => {
                setHelpOpen(true);
                if (isMobile) setMobileMenuOpen(false);
              }}
              aria-label={iconOnly ? 'Help' : undefined}
              title={iconOnly ? 'Help' : undefined}
              className="workspace-nav-item workspace-control w-full text-left cursor-pointer"
            >
              <span className="workspace-nav-icon" aria-hidden="true"><HelpCircle className="size-4" /></span>
              {!iconOnly && <span>Help</span>}
            </button>
          </div>
        </nav>

        {/* Bottom User Area */}
        <div className={`workspace-account flex shrink-0 items-center gap-1.5 p-2.5 ${iconOnly ? 'flex-col' : ''}`}>
          <Link
            to="/profile"
            onClick={() => isMobile && setMobileMenuOpen(false)}
            aria-label="My profile"
            title={iconOnly ? 'My profile' : undefined}
            className="workspace-control flex min-w-0 flex-1 items-center gap-2.5 p-1.5 rounded-lg hover:bg-white/8 transition-colors"
          >
            <UserAvatar src={user?.avatarUrl} name={user?.fullName} size="sm" />
            {!iconOnly && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white truncate">
                  {user?.fullName}
                </p>
                <p className="text-[11px] text-slate-300 truncate">
                  {member ? ROLE_LABELS[member.roleKey] : 'Account'}
                </p>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            title="Sign out"
            className="workspace-control grid size-9 shrink-0 place-items-center rounded-lg text-slate-300 hover:text-red-200 hover:bg-white/8 transition-colors cursor-pointer"
          >
            <LogOut className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-canvas text-slate-900 dark:text-slate-100">
      <a
        href="#workspace-main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-panel focus:p-3 focus:text-brand-ink focus:outline-2"
      >
        Skip to main content
      </a>
      {/* Desktop Sidebar */}
      <aside
        className={`workspace-sidebar hidden lg:flex flex-col shrink-0 sticky top-0 h-dvh transition-[width] duration-200 no-print ${
          collapsed ? 'w-[72px]' : 'w-[256px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="ui-backdrop-enter fixed inset-0 z-50 lg:hidden flex bg-slate-950/50 backdrop-blur-[1px] overflow-hidden no-print">
          <aside className="ui-mobile-nav-enter workspace-sidebar w-64 h-full">
            {renderSidebarContent(true)}
          </aside>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navigation Bar */}
        <header
          className="sticky top-0 z-30 h-16 bg-panel/92 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80 px-4 lg:px-8 flex items-center justify-between gap-4 no-print"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              searchDismissed.current = true;
              setSearchOpen(false);
              setQuickCreateOpen(false);
              setNotiOpen(false);
            }
          }}
        >
          {/* Left: Mobile Trigger + Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 dark:text-slate-500 whitespace-nowrap">
                {clinic?.name || 'DENTAL OS'}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {breadcrumbTitle}
              </span>
            </div>
          </div>

          {/* Center: Global RBAC-Scoped Search */}
          <div ref={searchRef} className="hidden md:block relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Global workspace search"
              placeholder="Search patients, phone numbers, appointments, treatments..."
              value={searchQuery}
              onChange={(e) => {
                searchDismissed.current = false;
                setSearchQuery(e.target.value);
                setSearchResults(null);
                setSearchOpen(false);
              }}
              onFocus={() => {
                searchDismissed.current = false;
                if (searchResults) setSearchOpen(true);
              }}
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-200/90 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none transition-all"
            />
            {searchOpen && searchResults && (
              <div className="ui-popover-enter absolute left-0 right-0 mt-1.5 bg-panel border border-brand-border rounded-xl shadow-lg p-2 z-50 space-y-2 max-h-80 overflow-y-auto">
                {searchResults.patients.length === 0 &&
                searchResults.appointments.length === 0 &&
                searchResults.treatments.length === 0 ? (
                  <p className="text-xs text-slate-500 px-3 py-4 text-center">
                    No matching records found within your access scope.
                  </p>
                ) : (
                  <>
                    {searchResults.patients.length > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-semibold text-slate-400">
                          Patients
                        </p>
                        {searchResults.patients.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              setSearchQuery('');
                              navigate(`/patients/${p.id}`);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs flex items-center justify-between cursor-pointer"
                          >
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {p.fullName}
                            </span>
                            <span className="tabular-nums text-slate-500">{p.phone}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.appointments.length > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Appointments
                        </p>
                        {searchResults.appointments.map((appointment) => (
                          <Link
                            key={appointment.id}
                            to={`/appointments?${new URLSearchParams({ date: appointment.date, appointmentId: appointment.id })}`}
                            onClick={() => {
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-brand-tint/70"
                          >
                            <span className="flex min-w-0 items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                              <Calendar className="size-3.5 shrink-0 text-brand-ink" aria-hidden="true" />
                              <span className="truncate">{appointment.patientName}</span>
                            </span>
                            <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                              {formatDateVN(appointment.date)} · {appointment.startTime}
                            </span>
                          </Link>
                        ))}
                      </div>
                    )}
                    {searchResults.treatments.length > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-semibold text-slate-400">
                          Treatment Plans
                        </p>
                        {searchResults.treatments.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              setSearchQuery('');
                              navigate(`/treatments/${t.id}`);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {t.title}
                            </span>
                            <span className="tabular-nums text-slate-500 shrink-0">{t.code}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Right: Date, Theme, Quick Create, Notifications, Account */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden xl:inline text-xs tabular-nums text-slate-500 dark:text-slate-400 px-2 whitespace-nowrap">
              {formatDateVN(getTodayISOInVN())}
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {quickActions.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setQuickCreateOpen((v) => !v);
                    setNotiOpen(false);
                  }}
                  aria-label="Quick Create"
                  aria-expanded={quickCreateOpen}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold shadow-xs transition-all active:scale-[0.985] whitespace-nowrap cursor-pointer min-h-[36px]"
                >
                  <Plus className="w-4 h-4" />
                  <span className="hidden sm:inline">Quick Create</span>
                </button>
                {quickCreateOpen && (
                  <div className="ui-popover-enter absolute right-0 mt-1.5 w-52 bg-panel border border-brand-border rounded-xl shadow-lg py-1.5 z-50">
                    {quickActions.map((act) => (
                      <button
                        key={act.to}
                        type="button"
                        onClick={() => {
                          setQuickCreateOpen(false);
                          navigate(act.to);
                        }}
                        className="w-full text-left px-3.5 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotiOpen((v) => !v);
                  setQuickCreateOpen(false);
                }}
                aria-label="Notifications"
                aria-expanded={notiOpen}
                className="relative p-2 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] tabular-nums font-semibold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notiOpen && (
                <div className="ui-popover-enter absolute -right-10 sm:right-0 mt-1.5 w-[min(20rem,calc(100vw-2rem))] sm:w-96 bg-panel border border-brand-border rounded-xl shadow-xl z-50 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Notifications ({unreadCount} unread)
                    </span>
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      className="text-xs font-medium text-brand-ink hover:text-brand-ink-hover cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">No notifications yet.</p>
                    ) : (
                      notifications.slice(0, 6).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => handleMarkRead(n)}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer ${
                            !n.isRead ? 'bg-brand-tint/40' : ''
                          }`}
                        >
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {n.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                            {n.message}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 text-center">
                    <Link
                      to="/notifications"
                      onClick={() => setNotiOpen(false)}
                      className="text-xs font-medium text-brand-ink hover:text-brand-ink-hover"
                    >
                      View all notifications
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <Link
              to="/profile"
              aria-label="My profile"
              className="p-0.5 rounded-full hover:ring-2 hover:ring-brand/30 transition-all"
            >
              <UserAvatar src={user?.avatarUrl} name={user?.fullName} size="sm" />
            </Link>
          </div>
        </header>

        {/* Main Viewport */}
        <main id="workspace-main" tabIndex={-1} className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto focus:outline-none">
          <Outlet />
        </main>
      </div>

      {/* Help Modal */}
      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="DENTAL OS Operations Guide"
        description="Standard clinical workflow for Canadian dental practices"
      >
        <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300">
          <div>
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              1. Intake & Appointment Scheduling
            </p>
            <p className="mt-1">
              Open <strong>Appointments</strong> to manage Day, Week, or Month schedules, create new
              bookings, or drag appointments to reschedule. Conflict detection automatically checks
              dentist availability, operatory chairs, and clinic break windows.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              2. Patient Charts & FDI Odontogram
            </p>
            <p className="mt-1">
              Always review medical alerts and drug allergies at the top of each patient record.
              Inside every treatment plan, clinicians can chart 32 permanent or 20 primary teeth
              using international FDI numbering.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              3. Billing Integrity & Audit Trail
            </p>
            <p className="mt-1">
              Confirmed invoices and payment receipts are immutable for compliance. Refunds and
              adjustments are recorded as separate auditable entries in CAD.
            </p>
          </div>
        </div>
      </Modal>
    </div>
  );
}
