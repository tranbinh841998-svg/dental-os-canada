import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  AuthSessionPayload,
  Clinic,
  ClinicMember,
  ModuleKey,
  PermissionAction,
  Profile,
} from '../shared/types';
import { hasPermission } from '../shared/rbac';
import { apiRequest, registerUnauthorizedHandler, setAuthToken } from '../lib/api';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface AuthContextValue {
  user: Profile | null;
  clinic: Clinic | null;
  member: ClinicMember | null;
  permissions: Record<ModuleKey, PermissionAction[]>;
  systemMode: 'local_demo';
  demoVerificationCode: string | null;
  isAuthenticated: boolean;
  isLoadingSession: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setTheme: (next: 'light' | 'dark') => void;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<AuthSessionPayload>;
  register: (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    acceptTerms: boolean;
  }) => Promise<AuthSessionPayload>;
  verifyEmail: (code: string) => Promise<AuthSessionPayload>;
  resendVerification: () => Promise<string | undefined>;
  completeSession: (token: string, session: AuthSessionPayload) => void;
  refreshSession: () => Promise<void>;
  logout: () => void;
  can: (module: ModuleKey, action: PermissionAction) => boolean;
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage['type'], title: string, description?: string) => void;
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const EMPTY_PERMS = {} as Record<ModuleKey, PermissionAction[]>;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [member, setMember] = useState<ClinicMember | null>(null);
  const [permissions, setPermissions] = useState<Record<ModuleKey, PermissionAction[]>>(EMPTY_PERMS);
  const [demoVerificationCode, setDemoVerificationCode] = useState<string | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [theme, setThemeState] = useState<'light' | 'dark'>('light');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const applyTheme = useCallback((next: 'light' | 'dark') => {
    setThemeState(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
  }, []);

  const toggleTheme = useCallback(() => {
    applyTheme(theme === 'light' ? 'dark' : 'light');
  }, [applyTheme, theme]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (type: ToastMessage['type'], title: string, description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, title, description }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const applySession = useCallback((session: AuthSessionPayload) => {
    setUser(session.user);
    setClinic(session.clinic);
    setMember(session.member);
    setPermissions(session.permissions || EMPTY_PERMS);
  }, []);

  const logout = useCallback(() => {
    apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }).catch(() => undefined);
    setAuthToken(null);
    setUser(null);
    setClinic(null);
    setMember(null);
    setPermissions(EMPTY_PERMS);
    setDemoVerificationCode(null);
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      logout();
      pushToast('error', 'Session expired', 'Please sign in again to continue.');
    });
  }, [logout, pushToast]);

  const login = useCallback(
    async (email: string, password: string, rememberMe = false) => {
      const data = await apiRequest<
        AuthSessionPayload & { token: string; demoVerificationCode?: string; verificationDeliveryFailed?: boolean }
      >('/api/auth/login', {
        method: 'POST',
        body: { email, password, rememberMe },
        skipAuthRedirect: true,
      });
      setAuthToken(data.token);
      setDemoVerificationCode(data.demoVerificationCode || null);
      applySession(data);
      return data;
    },
    [applySession]
  );

  // Restore existing HttpOnly cookie session on initial load (or honor ?autostart=1)
  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const data = await apiRequest<
          ({ authenticated: true } & AuthSessionPayload) | { authenticated: false }
        >('/api/auth/session', {
          skipAuthRedirect: true,
        });
        if (active && data.authenticated) {
          applySession(data);
        } else if (active) {
          const params = new URLSearchParams(window.location.search);
          if (params.get('autostart') === '1') {
            await login('dr.vance@dentalos.ca', 'DentalOS@2026', false);
          }
        }
      } catch {
        // ignore network bootstrap errors
      } finally {
        if (active) setIsLoadingSession(false);
      }
    };
    bootstrap();
    return () => {
      active = false;
    };
  }, [applySession, login]);

  const register = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      phone: string;
      password: string;
      acceptTerms: boolean;
    }) => {
      const data = await apiRequest<
        AuthSessionPayload & { token: string; demoVerificationCode?: string; verificationDeliveryFailed?: boolean }
      >('/api/auth/register', {
        method: 'POST',
        body: payload,
        skipAuthRedirect: true,
      });
      setAuthToken(data.token);
      setDemoVerificationCode(data.demoVerificationCode || null);
      applySession(data);
      if (data.verificationDeliveryFailed) pushToast('error', 'Verification email could not be sent', 'Request a new code on the verification page.');
      return data;
    },
    [applySession, pushToast]
  );

  const verifyEmail = useCallback(
    async (code: string) => {
      const data = await apiRequest<AuthSessionPayload>('/api/auth/verify-email', {
        method: 'POST',
        body: { code },
      });
      setDemoVerificationCode(null);
      applySession(data);
      return data;
    },
    [applySession]
  );

  const resendVerification = useCallback(async () => {
    const data = await apiRequest<{ message: string; demoVerificationCode?: string }>(
      '/api/auth/resend-verification',
      { method: 'POST' }
    );
    if (data.demoVerificationCode) {
      setDemoVerificationCode(data.demoVerificationCode);
    }
    return data.demoVerificationCode;
  }, []);

  const completeSession = useCallback(
    (token: string, session: AuthSessionPayload) => {
      setAuthToken(token);
      applySession(session);
    },
    [applySession]
  );

  const refreshSession = useCallback(async () => {
    const data = await apiRequest<AuthSessionPayload>('/api/auth/me');
    applySession(data);
  }, [applySession]);

  const can = useCallback(
    (module: ModuleKey, action: PermissionAction) => hasPermission(permissions, module, action),
    [permissions]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        clinic,
        member,
        permissions,
        systemMode: 'local_demo',
        demoVerificationCode,
        isAuthenticated: Boolean(user),
        isLoadingSession,
        theme,
        toggleTheme,
        setTheme: applyTheme,
        login,
        register,
        verifyEmail,
        resendVerification,
        completeSession,
        refreshSession,
        logout,
        can,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
