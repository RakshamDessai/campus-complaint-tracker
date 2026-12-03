import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useComplaints } from '../context/ComplaintContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { studentSignIn, staffSignIn } from '../lib/auth';
import { COMPETITION_SCENARIOS, ScenarioArt } from './HomePage';

const ROLE_CREDS = {
  Student: { kind: 'student', email: 'raksham.dessai@campus.edu', pass: 'password123' },
  Staff: { kind: 'staff', email: 'anil.pai@campus.edu', pass: 'admin123' },
  Warden: { kind: 'staff', email: 'sunita.borkar@campus.edu', pass: 'admin123' },
  Admin: { kind: 'staff', email: 'rajesh.gawas@campus.edu', pass: 'admin123' },
};

const EXTRA_SCENARIOS = [
  {
    t: 'Least-busy auto-assignment',
    s: 'DBMS · Stored procedure + Transaction',
    d: 'Sign in as Warden and assign an Open complaint to the technician with fewest active work orders inside START TRANSACTION ... COMMIT.',
    role: 'Warden',
    tab: 'activity',
    preferStatus: ['Open', 'Escalated'],
  },
  {
    t: 'Satisfaction rating & reopen',
    s: 'DBMS · CHECK + Loop trigger',
    d: 'Select a Resolved complaint as Student and submit a 1–2★ rating to watch trg_feedback_reopen reopen the case back to Open.',
    role: 'Student',
    tab: 'activity',
    preferStatus: ['Resolved'],
  },
];

export default function ScenariosPage() {
  const navigate = useNavigate();
  const { resetDemoData } = useComplaints();
  const { role: currentRole, loginUser } = useAuth();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const launch = async (scen) => {
    setBusy(true);
    try {
      if (currentRole !== scen.role) {
        const creds = ROLE_CREDS[scen.role] || ROLE_CREDS.Admin;
        const res = creds.kind === 'student'
          ? await studentSignIn(creds.email, creds.pass)
          : await staffSignIn(creds.email, creds.pass);
        if (res.error) {
          toast.error(res.error.message || 'Could not authenticate scenario role');
          return;
        }
        loginUser(res.session.token, res.profile, res.role);
      }
      navigate(`/workspace?openInspector=1&tab=${scen.tab}&prefer=${encodeURIComponent(scen.preferStatus.join(','))}`);
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    if (currentRole !== 'Admin') {
      toast.error('Admin sign-in is required to reset sample data.');
      return;
    }
    try {
      await resetDemoData();
      toast.success('Demo clock reset to Day +0 & core sample grievances restored.');
    } catch (err) {
      toast.error(err.message || 'Reset failed');
    }
  };

  return (
    <>
      <div className="ws-head" style={{ marginBottom: '20px' }}>
        <div>
          <span className="eyebrow">Demo walkthroughs</span>
          <h2 className="title">Interactive scenarios</h2>
          <p className="lede">
            Each scenario signs in with the required role, opens Complaints, and focuses the DBMS Inspector.
          </p>
        </div>

        <button type="button" className="btn sm" disabled={busy} onClick={handleResetDemo}>
          Reset demo clock &amp; seed (Admin)
        </button>
      </div>

      <div className="cards">
        {COMPETITION_SCENARIOS.map((s, i) => (
          <article key={s.t} className="card">
            <div className="art">
              <div className="sheet">
                <ScenarioArt index={i} />
              </div>
            </div>
            <div className="body">
              <h3>{s.t}</h3>
              <span className="sub">{s.s}</span>
              <p className="desc">{s.d}</p>
            </div>
            <button type="button" className="go" disabled={busy} onClick={() => launch(s)}>
              <span>Try this scenario</span>
              <span aria-hidden="true">→</span>
            </button>
          </article>
        ))}

        {EXTRA_SCENARIOS.map((s) => (
          <article key={s.t} className="card">
            <div className="body">
              <span className="tag" style={{ marginBottom: '4px' }}>Workflow</span>
              <h3>{s.t}</h3>
              <span className="sub">{s.s}</span>
              <p className="desc">{s.d}</p>
            </div>
            <button type="button" className="go" disabled={busy} onClick={() => launch(s)}>
              <span>Open in workspace</span>
              <span aria-hidden="true">→</span>
            </button>
          </article>
        ))}

        <article className="card">
          <div className="body">
            <span className="tag" style={{ marginBottom: '4px' }}>Analytics</span>
            <h3>Systemic hotspot detection</h3>
            <span className="sub">Hostels · GROUP BY + HAVING</span>
            <p className="desc">
              Inspect hostels and categories with 3+ complaints flagged automatically (requires Warden or Admin sign-in).
            </p>
          </div>
          <button type="button" className="go" onClick={() => navigate('/insights')}>
            <span>Open Analytics</span>
            <span aria-hidden="true">→</span>
          </button>
        </article>
      </div>
    </>
  );
}
