import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import { Layout } from './components/Layout';
import { PendingProvider } from './components/PendingProvider';
import { useAuth } from './hooks/useAuth';
import { LoginPage } from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const ChangeRequestsPage = lazy(() => import('./pages/ChangeRequestsPage'));
const MessagesPage = lazy(() => import('./pages/MessagesPage'));
const PlacesPage = lazy(() => import('./pages/PlacesPage'));
const ReviewsPage = lazy(() => import('./pages/ReviewsPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));

function Loading({ height }: { height: string }) {
  return (
    <Box display="flex" justifyContent="center" alignItems="center" minHeight={height}>
      <CircularProgress aria-label="Wczytywanie" />
    </Box>
  );
}

export default function App() {
  const { user, isAdmin, loading } = useAuth();

  if (loading) return <Loading height="100vh" />;

  if (!user || !isAdmin) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <PendingProvider>
      <Layout>
        <Suspense fallback={<Loading height="50vh" />}>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/change-requests" element={<ChangeRequestsPage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/places" element={<PlacesPage />} />
            <Route path="/reviews" element={<ReviewsPage />} />
            <Route path="/users" element={<UsersPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Layout>
    </PendingProvider>
  );
}
