import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { ComplaintsPage } from './pages/ComplaintsPage.jsx';
import { ServiceDeskPage } from './pages/ServiceDeskPage.jsx';
import { Layout } from './components/Layout.jsx';

const VENDOR_BLOCKED = new Set(['/software', '/infra', '/service-desk']);
const EMPLOYEE_BLOCKED = new Set(['/infra']);

// Retired standalone routes now live as tabs on /service-desk. These
// wrappers keep old bookmarks/deep-links (e.g. from GlobalSearch results
// generated before this change) working by forwarding to the right tab,
// preserving any other query params such as ?open=<id>.
function ServiceDeskRedirect({ tab }) {
  const [searchParams] = useSearchParams();
  const next = new URLSearchParams(searchParams);
  next.set('tab', tab);
  return <Navigate to={`/service-desk?${next.toString()}`} replace />;
}

// Vendor still works its repair queue on the standalone page — Employee and
// Network Admin get redirected into the unified Service Desk instead.
function ComplaintsRoute() {
  const { user } = useAuth();
  if (user.role === 'RCT_VENDOR') return <ComplaintsPage />;
  return <ServiceDeskRedirect tab="hardware" />;
}

// Home was retired — this is every role's landing page now. Vendor's
// default is their repair queue; everyone else's is Service Desk.
function DefaultRedirect() {
  const { user } = useAuth();
  if (user.role === 'RCT_VENDOR') return <Navigate to="/complaints" replace />;
  return <ServiceDeskRedirect tab="hardware" />;
}

function RequireAuth({ children }) {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return null;
  if (status === 'signed-out' || !user) return <Navigate to="/login" replace />;

  if (user.role === 'RCT_VENDOR' && VENDOR_BLOCKED.has(location.pathname)) {
    return <Navigate to="/complaints" replace />;
  }
  if (user.role === 'RCT_EMPLOYEE' && EMPLOYEE_BLOCKED.has(location.pathname)) {
    return <Navigate to="/complaints" replace />;
  }

  return <Layout pathname={location.pathname}>{children}</Layout>;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/complaints"
        element={
          <RequireAuth>
            <ComplaintsRoute />
          </RequireAuth>
        }
      />
      <Route
        path="/software"
        element={
          <RequireAuth>
            <ServiceDeskRedirect tab="software" />
          </RequireAuth>
        }
      />
      <Route
        path="/service-desk"
        element={
          <RequireAuth>
            <ServiceDeskPage />
          </RequireAuth>
        }
      />
      <Route
        path="/infra"
        element={
          <RequireAuth>
            <ServiceDeskRedirect tab="infrastructure" />
          </RequireAuth>
        }
      />
      <Route
        path="/dashboard"
        element={
          <RequireAuth>
            <DefaultRedirect />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/complaints" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
