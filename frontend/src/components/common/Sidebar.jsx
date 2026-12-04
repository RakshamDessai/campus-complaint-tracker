import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useComplaints } from '../../context/ComplaintContext';
import { useDbInspector } from '../../context/DbInspectorContext';
import { useToast } from '../../context/ToastContext';

export default function Sidebar() {
  const { session, profile, role, logout } = useAuth();
  const { notifications, unreadCount, markAllNotificationsRead } = useComplaints();
  const { inspectorOpen, setInspectorOpen } = useDbInspector();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [notifOpen, setNotifOpen] = useState(false);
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
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleNewComplaint = () => {
    if (!session) {
      navigate('/login?mode=student&next=%2Fworkspace%3Fnew%3D1');
      return;
    }
    navigate('/workspace?new=1');
  };

  const handleLogout = async () => {
    setNotifOpen(false);
    await logout();
    toast.info('Signed out cleanly.');
    navigate('/');
  };

  const searchParams = new URLSearchParams(location.search);
  const viewParam = searchParams.get('view') || 'queue';

  const isNavActive = (path, expectedView = null) => {
    if (path === '/') return location.pathname === '/';
    if (path === '/workspace') {
      if (!location.pathname.startsWith('/workspace')) return false;
      if (!expectedView) return viewParam === 'queue';
      return viewParam === expectedView;
    }
    return location.pathname.startsWith(path);
  };

  const fullName = profile
    ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim()
    : '';

  const isWardenOrAdmin = Boolean(session && (role === 'Warden' || role === 'Admin'));
  const isAdmin = Boolean(session && role === 'Admin');
  const isStudent = Boolean(session && role === 'Student');
  const isStaff = Boolean(session && role === 'Staff');

  const queueLabel = isStudent
    ? 'My complaints'
    : isStaff
      ? 'My work queue'
      : role === 'Warden'
        ? 'Hostel queue'
        : 'All complaints';

  return (
    <aside className="side">
      <NavLink to={session ? '/workspace?view=dashboard' : '/'} className="brand">
        <img src="/logo.png" alt="Campus Grievance Tracker" className="brand-logo" />
        <div>
          <b>Grievance Tracker</b>
          <small>Campus &amp; Hostel Support</small>
        </div>
      </NavLink>

      <nav className="nav" aria-label="Pages">
        {!session ? (
          <>
            <button type="button" onClick={() => navigate('/')} aria-current={isNavActive('/') ? 'page' : 'false'}>
              <svg viewBox="0 0 16 16"><path d="M2 7.5 8 2.5l6 5M3.5 6.5V13h9V6.5" /></svg>
              Home
            </button>
            <button type="button" onClick={() => navigate('/login?mode=student')} aria-current={location.pathname === '/login' ? 'page' : 'false'}>
              <svg viewBox="0 0 16 16"><circle cx="8" cy="5.5" r="2.5" /><path d="M3 13c.8-2.4 2.8-3.5 5-3.5s4.2 1.1 5 3.5" /></svg>
              Student Login
            </button>
            <button type="button" onClick={() => navigate('/staff-login')} aria-current={location.pathname === '/staff-login' ? 'page' : 'false'}>
              <svg viewBox="0 0 16 16"><rect x="2.5" y="4" width="11" height="9" rx="1.5" /><path d="M5.5 4V2.5h5V4" /></svg>
              Staff / Admin
            </button>
            <button
              type="button"
              onClick={() => setInspectorOpen((v) => !v)}
              aria-current={inspectorOpen ? 'page' : 'false'}
            >
              <svg viewBox="0 0 16 16"><ellipse cx="8" cy="4" rx="5" ry="2" /><path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" /></svg>
              Database
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => navigate('/workspace?view=dashboard')}
              aria-current={isNavActive('/workspace', 'dashboard') ? 'page' : 'false'}
            >
              <svg viewBox="0 0 16 16"><path d="M2 7.5 8 2.5l6 5M3.5 6.5V13h9V6.5" /></svg>
              Dashboard
            </button>

            <button
              type="button"
              onClick={() => navigate('/workspace')}
              aria-current={isNavActive('/workspace', 'queue') ? 'page' : 'false'}
            >
              <svg viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M6 3v10" /></svg>
              {queueLabel}
            </button>

            {isStaff && (
              <button
                type="button"
                onClick={() => navigate('/workspace?view=history')}
                aria-current={isNavActive('/workspace', 'history') ? 'page' : 'false'}
              >
                <svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3.2l2 1.3" /></svg>
                Work history
              </button>
            )}

            {isWardenOrAdmin && (
              <button
                type="button"
                onClick={() => navigate('/insights')}
                aria-current={isNavActive('/insights') ? 'page' : 'false'}
              >
                <svg viewBox="0 0 16 16"><path d="M2.5 13V9M6.5 13V5M10.5 13V7M14.5 13V3" /></svg>
                Analytics
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => navigate('/management')}
                aria-current={isNavActive('/management') ? 'page' : 'false'}
              >
                <svg viewBox="0 0 16 16"><circle cx="8" cy="5.5" r="2.2" /><path d="M3 13c.8-2.2 2.8-3.2 5-3.2s4.2 1 5 3.2" /></svg>
                Management
              </button>
            )}

            {isWardenOrAdmin && (
              <button
                type="button"
                onClick={() => navigate('/audit-log')}
                aria-current={isNavActive('/audit-log') ? 'page' : 'false'}
              >
                <svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3.2l2 1.3" /></svg>
                Activity log
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('/profile')}
              aria-current={isNavActive('/profile') ? 'page' : 'false'}
            >
              <svg viewBox="0 0 16 16"><circle cx="8" cy="5.5" r="2.5" /><path d="M3.5 13.2a4.8 4.8 0 0 1 9 0" /></svg>
              My profile
            </button>

            <button
              type="button"
              onClick={() => setInspectorOpen((v) => !v)}
              aria-current={inspectorOpen ? 'page' : 'false'}
            >
              <svg viewBox="0 0 16 16"><ellipse cx="8" cy="4" rx="5" ry="2" /><path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" /></svg>
              Database
            </button>
          </>
        )}
      </nav>

      {notifOpen && session && (
        <div className="notif-pop" role="dialog" aria-label="Notifications">
          <div className="notif-head">
            <span className="tag">Notifications ({unreadCount} unread)</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              {unreadCount > 0 && (
                <button type="button" className="btn ghost sm" style={{ padding: '2px 6px', fontSize: '11px' }} onClick={markAllNotificationsRead}>
                  Mark read
                </button>
              )}
              <button type="button" className="btn ghost sm" style={{ padding: '2px 6px', fontSize: '11px' }} onClick={() => setNotifOpen(false)}>
                ×
              </button>
            </div>
          </div>
          <div className="notif-list">
            {notifications.length === 0 ? (
              <p style={{ padding: '12px', color: 'var(--muted)', fontSize: '12.5px' }}>No updates yet.</p>
            ) : (
              notifications.slice(0, 8).map((n) => (
                <div key={n.notification_id} className={`notif-item ${!n.is_read ? 'unread' : ''}`}>
                  <p>{n.message}</p>
                  <span>
                    {n.created_at ? new Date(n.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Just now'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <div className="side-foot">
        {session && fullName ? (
          <div className="account-pill">
            <div className="acc-top">
              <span className="acc-name" title={fullName}>{fullName}</span>
              <span className="acc-role">{role}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                onClick={handleLogout}
                className="btn ghost sm"
                style={{ padding: '3px 6px', fontSize: '12px', justifyContent: 'flex-start' }}
              >
                Sign out →
              </button>
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="btn ghost sm"
                aria-label="Toggle notifications"
                style={{ padding: '3px 7px', fontSize: '11.5px', position: 'relative' }}
              >
                <span>Alerts{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
              </button>
            </div>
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

        {isStudent && (
          <button type="button" className="btn primary" onClick={handleNewComplaint}>
            + New complaint
          </button>
        )}
      </div>
    </aside>
  );
}
