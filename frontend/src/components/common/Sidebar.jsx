import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useComplaints } from '../../context/ComplaintContext';
import { useToast } from '../../context/ToastContext';

export default function Sidebar() {
  const { session, profile, role, logout } = useAuth();
  const { switchWorkspaceRole } = useComplaints();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('campus_theme');
    if (saved) return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('campus_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleNewComplaint = async () => {
    await switchWorkspaceRole('Student');
    navigate('/workspace?new=1');
  };

  const handleLogout = async () => {
    await logout();
    toast.info('Signed out cleanly. Switched back to showcase workspace.');
    navigate('/');
  };

  const isNavActive = (path) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  const fullName = profile
    ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim()
    : '';

  return (
    <aside className="side">
      <NavLink to="/" className="brand">
        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <rect x="5" y="3" width="18" height="22" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M9 9h10M9 13h10M9 17h6" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <div>
          <b>Grievance Tracker</b>
          <small>Schema Summit · TE 2026</small>
        </div>
      </NavLink>

      <nav className="nav" aria-label="Pages">
        <button
          type="button"
          onClick={() => navigate('/')}
          aria-current={isNavActive('/') ? 'page' : 'false'}
        >
          <svg viewBox="0 0 16 16">
            <path d="M2 7.5 8 2.5l6 5M3.5 6.5V13h9V6.5" />
          </svg>
          Home
        </button>

        <button
          type="button"
          onClick={() => navigate('/workspace')}
          aria-current={isNavActive('/workspace') || isNavActive('/student') || isNavActive('/staff') || isNavActive('/warden') || isNavActive('/admin') ? 'page' : 'false'}
        >
          <svg viewBox="0 0 16 16">
            <rect x="2" y="3" width="12" height="10" rx="1.5" />
            <path d="M6 3v10" />
          </svg>
          Workspace
        </button>

        <button
          type="button"
          onClick={() => navigate('/scenarios')}
          aria-current={isNavActive('/scenarios') ? 'page' : 'false'}
        >
          <svg viewBox="0 0 16 16">
            <path d="M2.5 3.5h4.5a1.5 1.5 0 0 1 1 .4 1.5 1.5 0 0 1 1-.4h4.5v9H9a1.5 1.5 0 0 0-1 .5 1.5 1.5 0 0 0-1-.5H2.5z" />
          </svg>
          Scenarios
        </button>

        <button
          type="button"
          onClick={() => navigate('/audit-log')}
          aria-current={isNavActive('/audit-log') ? 'page' : 'false'}
        >
          <svg viewBox="0 0 16 16">
            <circle cx="8" cy="8" r="5.5" />
            <path d="M8 5v3.2l2 1.3" />
          </svg>
          Audit log
        </button>

        <button
          type="button"
          onClick={() => navigate('/insights')}
          aria-current={isNavActive('/insights') ? 'page' : 'false'}
        >
          <svg viewBox="0 0 16 16">
            <path d="M2.5 13V9M6.5 13V5M10.5 13V7M14.5 13V3" />
          </svg>
          Insights
        </button>
      </nav>

      <div className="side-foot">
        {session && fullName ? (
          <div className="account-pill">
            <div className="acc-top">
              <span className="acc-name" title={fullName}>{fullName}</span>
              <span className="acc-role">{role}</span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="btn ghost sm"
              style={{ padding: '4px 6px', fontSize: '12px', justifyContent: 'flex-start' }}
            >
              Sign out →
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn sm"
            onClick={() => navigate('/login')}
            style={{ justifyContent: 'center' }}
          >
            Sign in / Register
          </button>
        )}

        <button type="button" className="btn ghost" onClick={toggleTheme}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="8" cy="8" r="3" />
            <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" />
          </svg>
          <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>

        <button type="button" className="btn primary" onClick={handleNewComplaint}>
          + New complaint
        </button>
      </div>
    </aside>
  );
}
