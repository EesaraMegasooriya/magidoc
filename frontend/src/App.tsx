import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './lib/api';
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { FullPageSpinner } from './components/ui';
import { AuthPage } from './pages/AuthPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { useAuth } from './store/auth';
import { useV2Intro } from './store/v2intro';
import { shouldShowV2Intro, v2IntroSeen } from './lib/release';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const TeamsPage = lazy(() => import('./pages/TeamsPage').then((m) => ({ default: m.TeamsPage })));
const WorkspacePage = lazy(() => import('./pages/WorkspacePage').then((m) => ({ default: m.WorkspacePage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ReportPage = lazy(() => import('./pages/ReportPage').then((m) => ({ default: m.ReportPage })));
const V2Intro = lazy(() => import('./components/V2Intro').then((m) => ({ default: m.V2Intro })));
const PublicDocsPage = lazy(() => import('./pages/PublicDocsPage').then((m) => ({ default: m.PublicDocsPage })));

function RequireAuth({ children }: { children: ReactNode }) {
  const user = useAuth((s) => s.user);
  const location = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const user = useAuth((s) => s.user);
  return user ? <Navigate to="/" replace /> : <>{children}</>;
}


/** Plays the v1 → v2 upgrade once for people who used MagiDoc before v2 (and on demand from the account menu). */
function V2Gate() {
  const user = useAuth((s) => s.user);
  const { pathname } = useLocation();
  const { open, show, hide } = useV2Intro();
  const inApp = !!user && !pathname.startsWith('/docs/') && !pathname.endsWith('/report') && pathname !== '/about';
  useEffect(() => {
    if (inApp && user && shouldShowV2Intro(user.createdAt, v2IntroSeen())) show();
  }, [inApp, user, show]);
  if (!open || !user) return null;
  return (
    <Suspense fallback={null}>
      <V2Intro onDone={hide} />
    </Suspense>
  );
}

export default function App() {
  const user = useAuth((s) => s.user);
  const qc = useQueryClient();

  // Validate the persisted session once per load (the cookie may have expired or been revoked).
  const setUser = useAuth((s) => s.setUser);
  useQuery({
    queryKey: ['me', user?.id],
    queryFn: () => api.get('/users/me').then((r) => { setUser(r.data); return r.data; }),
    enabled: !!user,
    staleTime: Infinity,
    retry: false,
  });

  // Drop cached data from a previous session when the user logs out.
  useEffect(() => {
    if (!user) qc.clear();
  }, [user, qc]);

  return (
    <Suspense fallback={<FullPageSpinner />}>
    <Routes>
      <Route path="/login" element={<GuestOnly><AuthPage mode="login" /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><AuthPage mode="register" /></GuestOnly>} />
      <Route path="/reset-password" element={<GuestOnly><ResetPasswordPage /></GuestOnly>} />
      <Route path="/docs/:token" element={<PublicDocsPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/" element={<RequireAuth><DashboardPage /></RequireAuth>} />
      <Route path="/teams" element={<RequireAuth><TeamsPage /></RequireAuth>} />
      <Route path="/w/:workspaceId" element={<RequireAuth><WorkspacePage /></RequireAuth>} />
      <Route path="/w/:workspaceId/collections/:collectionId/report" element={<RequireAuth><ReportPage /></RequireAuth>} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    <V2Gate />
    </Suspense>
  );
}
