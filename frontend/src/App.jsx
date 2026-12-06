import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { requestData } from './pages/analyticsApi';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const ExecutiveSummary = lazy(() => import('./pages/ExecutiveSummary'));
const Explorer = lazy(() => import('./pages/Explorer'));
const Themes = lazy(() => import('./pages/Themes'));
const UploadAnalysis = lazy(() => import('./pages/UploadAnalysis'));

const navigation = [
  { to: '/upload', label: 'Upload & analyse' },
  { to: '/insights', label: 'Insights' },
  { to: '/themes', label: 'Themes' },
  { to: '/comments', label: 'Comment explorer' },
  { to: '/summary', label: 'Executive summary' },
];

function BackendStatus() {
  const [status, setStatus] = useState('checking');

  useEffect(() => {
    const controller = new AbortController();
    let timer;

    async function checkHealth() {
      try {
        await requestData('/api/health', { signal: controller.signal });
        setStatus('connected');
      } catch (cause) {
        if (cause.name === 'AbortError') return;
        setStatus('unavailable');
      }
      timer = setTimeout(checkHealth, 15000);
    }

    checkHealth();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  return (
    <span className={`qb-api-status is-${status}`} role="status">
      <i />
      {status === 'checking' ? 'Checking API…' : `API ${status}`}
    </span>
  );
}

export default function App() {
  return (
    <div className="qb-app">
      <aside className="qb-sidebar">
        <div className="qb-brand">
          <span className="qb-brand-mark">Q</span>
          <span>
            <strong>QuickBite</strong>
            <small>Voice of Customer</small>
          </span>
        </div>
        <nav className="qb-navigation" aria-label="Main navigation">
          {navigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `qb-nav-link${isActive ? ' is-active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <p className="qb-sidebar-note">Customer feedback insights</p>
      </aside>

      <div className="qb-app-content">
        <header className="qb-topbar">
          <span>QuickBite analytics</span>
          <BackendStatus />
        </header>
        <Suspense fallback={<p className="qb-page-loading">Loading page…</p>}>
          <Routes>
            <Route path="/" element={<Navigate to="/upload" replace />} />
            <Route path="/upload" element={<UploadAnalysis />} />
            <Route path="/insights" element={<Dashboard />} />
            <Route path="/themes" element={<Themes />} />
            <Route path="/comments" element={<Explorer />} />
            <Route path="/summary" element={<ExecutiveSummary />} />
            <Route path="*" element={<Navigate to="/upload" replace />} />
          </Routes>
        </Suspense>
      </div>
    </div>
  );
}
