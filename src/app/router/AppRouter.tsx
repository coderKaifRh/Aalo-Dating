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
  const { user, isEmailVerified, isLoading } = useAuth();
  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading Aalo...</div>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!isEmailVerified) return <Navigate to="/verify-email" replace />;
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
