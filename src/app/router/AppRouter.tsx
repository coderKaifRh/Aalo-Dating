import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/app/providers/AuthProvider';
import { LandingPage } from '@/features/landing/LandingPage';
import { ContactPage, PrivacyPolicyPage, SafetyPage, TermsPage } from '@/features/landing/LegalPages';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { VerifyEmailGate } from '@/features/auth/VerifyEmailGate';
import { AppShell } from '@/components/navigation/AppShell';
import { DiscoverPage } from '@/features/discovery/DiscoverPage';
import { TopPicksPage } from '@/features/discovery/TopPicksPage';
import { LikesPage } from '@/features/likes/LikesPage';
import { MatchesPage } from '@/features/matches/MatchesPage';
import { MessagesPage } from '@/features/messaging/MessagesPage';
import { ProfilePage } from '@/features/profiles/ProfilePage';
import { OnboardingPage } from '@/features/profiles/OnboardingPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { AdminDashboardPage } from '@/features/moderation/AdminDashboardPage';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, isEmailVerified, isLoading, signOut } = useAuth();
  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading Aalo...</div>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!isEmailVerified) return <Navigate to="/verify-email" replace />;
  if (profile && profile.account_status !== 'active') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl p-8 shadow-xl border border-slate-100 text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-slate-900">Account Restricted</h1>
          <p className="text-sm text-slate-600">
            Your account status is currently <span className="font-semibold">{profile.account_status}</span>. Please contact support@aalo.app for assistance.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="px-6 py-2.5 rounded-full text-sm font-semibold text-white gradient-brand"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }
  return <>{children}</>;
};

const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { adminRole, isLoading } = useAuth();
  if (isLoading) return null;
  if (!adminRole) return <Navigate to="/app/discover" replace />;
  return <>{children}</>;
};

export const AppRouter: React.FC = () => (
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/privacy" element={<PrivacyPolicyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/safety" element={<SafetyPage />} />
      <Route path="/contact" element={<ContactPage />} />

      <Route path="/register" element={<RegisterPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailGate />} />

      <Route
        path="/app"
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/app/discover" replace />} />
        <Route path="discover" element={<DiscoverPage />} />
        <Route path="likes" element={<LikesPage />} />
        <Route path="matches" element={<MatchesPage />} />
        <Route path="messages" element={<MessagesPage />} />
        <Route path="messages/:conversationId" element={<MessagesPage />} />
        <Route path="top-picks" element={<TopPicksPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="onboarding" element={<OnboardingPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route
          path="admin"
          element={
            <AdminRoute>
              <AdminDashboardPage />
            </AdminRoute>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </BrowserRouter>
);
