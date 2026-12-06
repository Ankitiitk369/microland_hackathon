import React, { lazy, Suspense } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router-dom';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const DataManagement = lazy(() => import('./pages/DataManagement'));
const ExecutiveSummary = lazy(() => import('./pages/ExecutiveSummary'));
const Explorer = lazy(() => import('./pages/Explorer'));
const Themes = lazy(() => import('./pages/Themes'));

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/themes', label: 'Themes' },
  { to: '/explorer', label: 'Explorer' },
  { to: '/summary', label: 'Executive Summary' },
  { to: '/data', label: 'Data' },
];

export default function App() {
  return (
    <div className="qb-app">
      <header className="qb-app-header">
        <NavLink className="qb-brand" to="/dashboard">
          <span className="qb-brand-mark" aria-hidden="true">Q</span>
          <span>QuickBite <small>VOICE OF CUSTOMER</small></span>
        </NavLink>
        <nav className="qb-app-nav" aria-label="Main navigation">
          {NAV_ITEMS.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => `qb-nav-link${isActive ? ' is-active' : ''}`}
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
      <Suspense fallback={<p className="qb-route-loading" role="status">Loading page…</p>}>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/themes" element={<Themes />} />
          <Route path="/explorer" element={<Explorer />} />
          <Route path="/summary" element={<ExecutiveSummary />} />
          <Route path="/data" element={<DataManagement />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}
