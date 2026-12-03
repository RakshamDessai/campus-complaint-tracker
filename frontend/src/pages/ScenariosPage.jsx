import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useComplaints } from '../context/ComplaintContext';
import { useToast } from '../context/ToastContext';
import { COMPETITION_SCENARIOS, ScenarioArt } from './HomePage';

const EXTRA_SCENARIOS = [
  {
    t: 'Least-busy auto-assignment',
    s: 'DBMS · Stored procedure + Transaction',
    d: 'Switch to Warden and assign an Open complaint to the technician with fewest active work orders inside START TRANSACTION ... COMMIT.',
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
  const { switchWorkspaceRole, resetDemoData } = useComplaints();
  const { toast } = useToast();

  const launch = async (scen) => {
    await switchWorkspaceRole(scen.role);
    navigate(`/workspace?openInspector=1&tab=${scen.tab}&prefer=${encodeURIComponent(scen.preferStatus.join(','))}`);
  };

  const handleResetDemo = async () => {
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
          <span className="eyebrow">Scenarios</span>
          <h2 className="title">Demos for the judges</h2>
          <p className="lede">
            Each scenario loads the workspace with the right role, complaint, and Database Inspector tab selected.
          </p>
        </div>

        <button type="button" className="btn sm" onClick={handleResetDemo}>
          Reset demo clock &amp; seed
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
            <button type="button" className="go" onClick={() => launch(s)}>
              <span>Try this scenario</span>
              <span aria-hidden="true">→</span>
            </button>
          </article>
        ))}

        {EXTRA_SCENARIOS.map((s) => (
          <article key={s.t} className="card">
            <div className="body">
              <span className="tag" style={{ marginBottom: '4px' }}>Signature feature</span>
              <h3>{s.t}</h3>
              <span className="sub">{s.s}</span>
              <p className="desc">{s.d}</p>
            </div>
            <button type="button" className="go" onClick={() => launch(s)}>
              <span>Open in workspace</span>
              <span aria-hidden="true">→</span>
            </button>
          </article>
        ))}

        <article className="card">
          <div className="body">
            <span className="tag" style={{ marginBottom: '4px' }}>Signature feature</span>
            <h3>Systemic hotspot detection</h3>
            <span className="sub">DBMS · GROUP BY + HAVING view</span>
            <p className="desc">
              See hostels and categories with 3+ complaints flagged automatically using vw_hotspots and aggregate measures.
            </p>
          </div>
          <button type="button" className="go" onClick={() => navigate('/insights')}>
            <span>Open Insights &amp; Hotspots</span>
            <span aria-hidden="true">→</span>
          </button>
        </article>
      </div>
    </>
  );
}
