import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { studentSignIn, studentSignUp, staffSignIn } from '../lib/auth';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const DEFAULT_HOSTELS = [
  { hostel_id: 1, hostel_name: 'Mandovi Boys Hostel' },
  { hostel_id: 2, hostel_name: 'Zuari Boys Hostel' },
  { hostel_id: 3, hostel_name: 'Chapora Girls Hostel' },
];

const QUICK_ACCOUNTS = [
  { mode: 'student', label: 'Student · Raksham Dessai', email: 'raksham.dessai@campus.edu', pass: 'password123', sub: 'Mandovi Hostel · A-204' },
  { mode: 'student', label: 'Student · Chirag S.', email: 'simepurushkarchirag84@gmail.com', pass: 'password123', sub: 'Mandovi Hostel · A-21' },
  { mode: 'staff', label: 'Warden · Sunita Borkar', email: 'sunita.borkar@campus.edu', pass: 'admin123', sub: 'Mandovi Hostel Warden' },
  { mode: 'staff', label: 'Technician · Anil Pai', email: 'anil.pai@campus.edu', pass: 'admin123', sub: 'Electrical Dept' },
  { mode: 'staff', label: 'Admin · Rajesh Gawas', email: 'rajesh.gawas@campus.edu', pass: 'admin123', sub: 'Central Administrator' },
];

export default function LoginPage({ defaultMode = 'student' }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { session, profile, role: currentRole, loginUser, logout } = useAuth();
  const { toast } = useToast();

  const urlMode = searchParams.get('mode');
  const initialMode = location.pathname === '/staff-login'
    ? 'staff'
    : (urlMode && ['student', 'register', 'staff'].includes(urlMode) ? urlMode : defaultMode);
  const [mode, setMode] = useState(initialMode); // 'student' | 'register' | 'staff'
  const nextUrl = searchParams.get('next') || '/workspace?view=dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [roomNo, setRoomNo] = useState('');
  const [phone, setPhone] = useState('');
  const [hostelId, setHostelId] = useState('1');
  const [hostels, setHostels] = useState(DEFAULT_HOSTELS);

  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [slowWake, setSlowWake] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const paramMode = searchParams.get('mode');
    if (location.pathname === '/staff-login') {
      setMode('staff');
    } else if (paramMode && ['student', 'register', 'staff'].includes(paramMode)) {
      setMode(paramMode);
    }
  }, [location.pathname, searchParams]);

  useEffect(() => {
    let active = true;
    apiRequest('/lookups', 'GET', null, { silent: true })
      .then((res) => {
        if (!active) return;
        if (res?.hostels?.length > 0) {
          setHostels(res.hostels);
          setHostelId(String(res.hostels[0].hostel_id));
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const fillDemo = (acc) => {
    setMode(acc.mode);
    setEmail(acc.email);
    setPassword(acc.pass);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    setSlowWake(false);

    const wakeTimer = setTimeout(() => setSlowWake(true), 3500);

    try {
      const cleanEmail = email.trim();
      const cleanPass = password.trim();

      if (mode === 'register') {
        if (!firstName.trim() || !lastName.trim() || !roomNo.trim() || !cleanEmail || !cleanPass) {
          setError('Please fill in all required registration fields.');
          return;
        }
        if (cleanPass.length < 6) {
          setError('Password must be at least 6 characters long.');
          return;
        }
        const cleanPhone = phone.replace(/[\s\-()]/g, '').trim();
        if (cleanPhone && !/^[+]?[0-9]{10,15}$/.test(cleanPhone)) {
          setError('Phone number must be 10–15 digits (optional + country code).');
          return;
        }
        const res = await studentSignUp({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: cleanEmail,
          roomNo: roomNo.trim(),
          hostelId: parseInt(hostelId, 10) || 1,
          phone: cleanPhone,
          password: cleanPass,
        });
        if (res.error) {
          setError(res.error.message || 'Registration failed.');
          return;
        }
        loginUser(res.session.token, res.profile, 'Student');
        toast.success(`Registered ${res.profile.first_name} ${res.profile.last_name} and signed in!`);
        navigate(nextUrl.startsWith('/') ? nextUrl : '/workspace?view=dashboard');
      } else if (mode === 'staff') {
        if (!cleanEmail || !cleanPass) {
          setError('Please enter your official email (or Staff ID) and password.');
          return;
        }
        const res = await staffSignIn(cleanEmail, cleanPass);
        if (res.error) {
          setError(res.error.message || 'Authentication failed.');
          return;
        }
        loginUser(res.session.token, res.profile, res.role);
        toast.success(`Signed in as ${res.profile.first_name} ${res.profile.last_name} (${res.role})`);
        navigate('/workspace?view=dashboard');
      } else {
        if (!cleanEmail || !cleanPass) {
          setError('Please enter your campus email and password.');
          return;
        }
        const res = await studentSignIn(cleanEmail, cleanPass);
        if (res.error) {
          setError(res.error.message || 'Invalid credentials.');
          return;
        }
        loginUser(res.session.token, res.profile, 'Student');
        toast.success(`Welcome back, ${res.profile.first_name} ${res.profile.last_name}!`);
        navigate(nextUrl.startsWith('/') ? nextUrl : '/workspace?view=dashboard');
      }
    } finally {
      clearTimeout(wakeTimer);
      setLoading(false);
      setSlowWake(false);
    }
  };

  return (
    <div style={{ maxWidth: '760px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="ws-head" style={{ marginBottom: 0 }}>
        <div>
          <span className="eyebrow">Account access</span>
          <h2 className="title">Portal sign in</h2>
          <p className="lede">
            Sign in with your campus account, register as a new student resident, or try a demo account.
          </p>
        </div>

        <div className="roles" role="tablist" aria-label="Auth Mode">
          <button
            type="button"
            aria-pressed={mode === 'student'}
            onClick={() => { setMode('student'); setError(''); }}
          >
            Student Sign In
          </button>
          <button
            type="button"
            aria-pressed={mode === 'register'}
            onClick={() => { setMode('register'); setError(''); }}
          >
            Create Student Account
          </button>
          <button
            type="button"
            aria-pressed={mode === 'staff'}
            onClick={() => { setMode('staff'); setError(''); }}
          >
            Staff / Warden / Admin
          </button>
        </div>
      </div>

      {session && profile && (
        <div
          className="panel"
          style={{
            padding: '14px 18px',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            background: 'var(--surface2)',
          }}
        >
          <div>
            <span className="tag" style={{ color: 'var(--ok)' }}>Active session</span>
            <p style={{ fontWeight: 600, fontSize: '14px', marginTop: '2px' }}>
              Signed in as {profile.first_name} {profile.last_name} ({currentRole}) — {profile.email}
            </p>
          </div>
          <div className="row">
            <button type="button" className="btn primary sm" onClick={() => navigate('/workspace')}>
              Open workspace →
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={async () => {
                await logout();
                toast.info('Signed out cleanly');
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '18px', alignItems: 'start' }}>
        {/* Left: Form Panel */}
        <div className="panel" style={{ padding: '20px' }}>
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {mode === 'register' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label className="tag" style={{ marginBottom: '5px' }}>First Name *</label>
                    <input
                      className="edt"
                      autoComplete="given-name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="e.g. Aarav"
                      required
                    />
                  </div>
                  <div>
                    <label className="tag" style={{ marginBottom: '5px' }}>Last Name *</label>
                    <input
                      className="edt"
                      autoComplete="family-name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="e.g. Gaonkar"
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label className="tag" style={{ marginBottom: '5px' }}>Hostel *</label>
                    <select className="edt" value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
                      {hostels.map((h) => (
                        <option key={h.hostel_id} value={h.hostel_id}>{h.hostel_name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="tag" style={{ marginBottom: '5px' }}>Room No *</label>
                    <input
                      className="edt"
                      value={roomNo}
                      onChange={(e) => setRoomNo(e.target.value)}
                      placeholder="e.g. A-204"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="tag" style={{ marginBottom: '5px' }}>Phone Number (Optional)</label>
                  <input
                    className="edt"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                  />
                </div>
              </>
            )}

            <div>
              <label className="tag" style={{ marginBottom: '5px' }}>
                {mode === 'staff' ? 'Official Email or Staff ID *' : 'Campus Email *'}
              </label>
              <input
                className="edt"
                type={mode === 'staff' ? 'text' : 'email'}
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={mode === 'staff' ? 'anil.pai@campus.edu or anil.pai or 5' : 'you@campus.edu'}
                required
              />
            </div>

            <div>
              <label className="tag" style={{ marginBottom: '5px' }}>Password *</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  className="edt"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => setShowPassword((v) => !v)}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              {mode === 'register' && (
                <span style={{ fontSize: '12px', color: 'var(--muted)', display: 'block', marginTop: '4px' }}>
                  Minimum 6 characters required.
                </span>
              )}
            </div>

            {error && (
              <div
                style={{
                  background: 'var(--st-esc-bg)',
                  color: 'var(--st-esc)',
                  borderRadius: '8px',
                  padding: '9px 12px',
                  fontSize: '13px',
                  fontWeight: 500,
                }}
              >
                {error}
              </div>
            )}

            {slowWake && loading && (
              <p style={{ fontSize: '12px', color: 'var(--muted)' }}>
                Waking cloud database server on Render (may take 10–20s on first load)...
              </p>
            )}

            <button type="submit" className="btn primary" disabled={loading} style={{ marginTop: '4px' }}>
              {loading
                ? 'Authenticating...'
                : mode === 'register'
                  ? 'Create account & open workspace →'
                  : 'Sign in to workspace →'}
            </button>
          </form>
        </div>

        {/* Right: Collapsible Evaluator / Demo Credentials */}
        <details className="panel" style={{ padding: '18px', background: 'var(--paper)' }}>
          <summary style={{ cursor: 'pointer', listStyle: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="eyebrow">Demo &amp; evaluator quick sign-in</span>
            <span className="mono" style={{ fontSize: '12px', color: 'var(--muted)' }}>▾</span>
          </summary>
          <p style={{ fontSize: '13px', color: 'var(--muted)', margin: '8px 0 12px' }}>
            For testing or presentation: click any role to fill verified credentials, then press Sign in.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {QUICK_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                className="btn sm"
                onClick={() => fillDemo(acc)}
                style={{
                  justifyContent: 'space-between',
                  textAlign: 'left',
                  padding: '9px 12px',
                }}
              >
                <span>
                  <strong style={{ display: 'block', fontSize: '13px' }}>{acc.label}</strong>
                  <span className="mono" style={{ fontSize: '11px', color: 'var(--muted)' }}>
                    {acc.email} · {acc.sub}
                  </span>
                </span>
                <span className="mono" style={{ fontSize: '11px', color: 'var(--accent)' }}>
                  Fill →
                </span>
              </button>
            ))}
          </div>
        </details>
      </div>
    </div>
  );
}
