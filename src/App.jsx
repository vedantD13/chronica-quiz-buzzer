import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { CompetitionProvider } from './contexts/CompetitionContext';
import { ProtectedAdminRoute } from './components/auth/ProtectedAdminRoute';
import { BrandMark } from './components/ui/BrandLogo';

import { HomePage } from './pages/HomePage';
import { TeamBuzzerPage } from './pages/TeamBuzzerPage';

const lazyNamed = (loader, name) =>
  lazy(() => loader().then((mod) => ({ default: mod[name] })));

const AdminLayout = lazyNamed(() => import('./components/layout/AdminLayout'), 'AdminLayout');
const ScoreboardPage = lazyNamed(() => import('./pages/ScoreboardPage'), 'ScoreboardPage');
const StageViewPage = lazyNamed(() => import('./pages/StageViewPage'), 'StageViewPage');
const AdminLoginPage = lazyNamed(() => import('./pages/admin/AdminLoginPage'), 'AdminLoginPage');
const AdminOverviewPage = lazyNamed(
  () => import('./pages/admin/AdminOverviewPage'),
  'AdminOverviewPage'
);
const AdminTeamsPage = lazyNamed(() => import('./pages/admin/AdminTeamsPage'), 'AdminTeamsPage');
const AdminRoundsPage = lazyNamed(() => import('./pages/admin/AdminRoundsPage'), 'AdminRoundsPage');
const AdminScoreboardPage = lazyNamed(
  () => import('./pages/admin/AdminScoreboardPage'),
  'AdminScoreboardPage'
);
const AdminLogsPage = lazyNamed(() => import('./pages/admin/AdminLogsPage'), 'AdminLogsPage');
const AdminAdminsPage = lazyNamed(() => import('./pages/admin/AdminAdminsPage'), 'AdminAdminsPage');
const AdminAuditPage = lazyNamed(() => import('./pages/admin/AdminAuditPage'), 'AdminAuditPage');
const AdminManualPage = lazyNamed(() => import('./pages/admin/AdminManualPage'), 'AdminManualPage');
const QuizControlPage = lazyNamed(() => import('./pages/QuizControlPage'), 'QuizControlPage');

function RouteLoader() {
  return (
    <div className="min-h-[100dvh] bg-parchment flex flex-col items-center justify-center gap-3 text-navy">
      <BrandMark size={46} className="animate-pulse" />
      <p className="font-heritage text-base font-semibold">Loading Chronica…</p>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<RouteLoader />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/buzz" element={<TeamBuzzerPage />} />
            <Route path="/scoreboard" element={<ScoreboardPage />} />
            <Route path="/stage" element={<StageViewPage />} />
            <Route path="/admin/login" element={<AdminLoginPage />} />

            {/* Protected Admin & Quizmaster Routes */}
            <Route
              element={
                <ProtectedAdminRoute>
                  <CompetitionProvider>
                    <AdminLayout />
                  </CompetitionProvider>
                </ProtectedAdminRoute>
              }
            >
              <Route path="/admin" element={<AdminOverviewPage />} />
              <Route path="/admin/teams" element={<AdminTeamsPage />} />
              <Route path="/admin/rounds" element={<AdminRoundsPage />} />
              <Route path="/admin/scoreboard" element={<AdminScoreboardPage />} />
              <Route path="/admin/audit" element={<AdminAuditPage />} />
              <Route path="/admin/logs" element={<AdminLogsPage />} />
              <Route path="/admin/admins" element={<AdminAdminsPage />} />
              <Route path="/admin/manual" element={<AdminManualPage />} />
              <Route path="/control" element={<QuizControlPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}
