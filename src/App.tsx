import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import AppLayout from './components/layout/AppLayout';
import { ToastContainer } from './components/ui/Primitives';
import LoginPage from './pages/auth/LoginPage';
import RegisterPage from './pages/auth/RegisterPage';
import {
  AcceptInvitationPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from './pages/auth/AuthFlowPages';
import OnboardingPage from './pages/OnboardingPage';
import DashboardPage from './pages/DashboardPage';
import DoctorWorkspacePage from './pages/DoctorWorkspacePage';
import ClinicalVisitPage from './pages/ClinicalVisitPage';
import ClinicPage from './pages/ClinicPage';
import AppointmentsPage from './pages/AppointmentsPage';
import PatientsPage from './pages/PatientsPage';
import PatientDetailPage from './pages/PatientDetailPage';
import TreatmentsPage from './pages/TreatmentsPage';
import TreatmentDetailPage from './pages/TreatmentDetailPage';
import FinancePage from './pages/FinancePage';
import StaffPage from './pages/StaffPage';
import { NotificationsPage, ProfilePage, SettingsPage } from './pages/UtilityPages';

function ProtectedWorkspaceGuard({ children }: { children: React.ReactNode }) {
  const { user, clinic, isLoadingSession } = useAuth();

  if (isLoadingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas text-sm text-slate-500">
        Loading DENTAL OS workspace...
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  if (!user.emailVerified) return <Navigate to="/verify-email" replace />;
  if (!clinic || !clinic.onboardingCompleted) return <Navigate to="/onboarding" replace />;

  return <>{children}</>;
}

function VerifyEmailGuard({ children }: { children: React.ReactNode }) {
  const { user, clinic } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.emailVerified) {
    return <Navigate to={clinic?.onboardingCompleted ? '/dashboard' : '/onboarding'} replace />;
  }
  return <>{children}</>;
}

function OnboardingGuard({ children }: { children: React.ReactNode }) {
  const { user, clinic } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!user.emailVerified) return <Navigate to="/verify-email" replace />;
  if (clinic?.onboardingCompleted) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function GuestOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, clinic, isLoadingSession } = useAuth();
  if (isLoadingSession) return null;
  if (user) {
    if (!user.emailVerified) return <Navigate to="/verify-email" replace />;
    if (!clinic || !clinic.onboardingCompleted) return <Navigate to="/onboarding" replace />;
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public & Auth Flow Routes */}
          <Route
            path="/login"
            element={
              <GuestOnlyRoute>
                <LoginPage />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <GuestOnlyRoute>
                <RegisterPage />
              </GuestOnlyRoute>
            }
          />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/accept-invitation" element={<AcceptInvitationPage />} />

          <Route
            path="/verify-email"
            element={
              <VerifyEmailGuard>
                <VerifyEmailPage />
              </VerifyEmailGuard>
            }
          />
          <Route
            path="/onboarding"
            element={
              <OnboardingGuard>
                <OnboardingPage />
              </OnboardingGuard>
            }
          />

          {/* Protected Clinic Management Workspace */}
          <Route
            element={
              <ProtectedWorkspaceGuard>
                <AppLayout />
              </ProtectedWorkspaceGuard>
            }
          >
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/doctor-workspace" element={<DoctorWorkspacePage />} />
            <Route path="/visits/:id" element={<ClinicalVisitPage />} />
            <Route path="/clinic" element={<ClinicPage />} />
            <Route path="/appointments" element={<AppointmentsPage />} />
            <Route path="/patients" element={<PatientsPage />} />
            <Route path="/patients/:id" element={<PatientDetailPage />} />
            <Route path="/treatments" element={<TreatmentsPage />} />
            <Route path="/treatments/:id" element={<TreatmentDetailPage />} />
            <Route path="/finance" element={<FinancePage />} />
            <Route path="/staff" element={<StaffPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
          </Route>

          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        <ToastContainer />
      </BrowserRouter>
    </AuthProvider>
  );
}
