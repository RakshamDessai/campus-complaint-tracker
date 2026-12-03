import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { ToastProvider } from './context/ToastContext';
import { DbInspectorProvider } from './context/DbInspectorContext';
import { ComplaintProvider } from './context/ComplaintContext';
import Sidebar from './components/common/Sidebar';
import DatabaseInspector from './components/dev/DatabaseInspector';

import HomePage from './pages/HomePage';
import WorkspacePage from './pages/WorkspacePage';
import ScenariosPage from './pages/ScenariosPage';
import AuditLogPage from './pages/AuditLogPage';
import InsightsPage from './pages/InsightsPage';
import ManagementPage from './pages/ManagementPage';
import ProfilePage from './pages/ProfilePage';
import LoginPage from './pages/LoginPage';

export default function App() {
  return (
    <ToastProvider>
      <DbInspectorProvider>
        <ComplaintProvider>
          <div className="app">
            <Sidebar />
            <main className="main">
              <div className="wrap">
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/workspace" element={<WorkspacePage />} />
                  <Route path="/scenarios" element={<ScenariosPage />} />
                  <Route path="/audit-log" element={<AuditLogPage />} />
                  <Route path="/insights" element={<InsightsPage />} />
                  <Route path="/management" element={<ManagementPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                  <Route path="/login" element={<LoginPage defaultMode="student" />} />
                  <Route path="/staff-login" element={<LoginPage defaultMode="staff" />} />

                  {/* Legacy portal route aliases */}
                  <Route path="/student/*" element={<Navigate to="/workspace" replace />} />
                  <Route path="/staff/*" element={<Navigate to="/workspace" replace />} />
                  <Route path="/warden/*" element={<Navigate to="/workspace" replace />} />
                  <Route path="/admin/*" element={<Navigate to="/insights" replace />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </div>
            </main>
            <DatabaseInspector />
          </div>
        </ComplaintProvider>
      </DbInspectorProvider>
    </ToastProvider>
  );
}
