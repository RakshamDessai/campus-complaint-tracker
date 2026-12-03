import React from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export const COMPETITION_SCENARIOS = [
  {
    t: 'Invalid status jump',
    s: 'DBMS · Trigger',
    d: 'Try to mark an Open or Assigned complaint Resolved and watch the database refuse the update.',
    role: 'Staff',
    tab: 'activity',
    preferStatus: ['Open', 'Assigned'],
  },
  {
    t: 'Auto-escalation',
    s: 'DBMS · Scheduled event',
    d: 'Advance the clock and see overdue complaints escalate with no human involved.',
    role: 'Admin',
    tab: 'activity',
    preferStatus: ['Open', 'Assigned', 'In-Progress'],
  },
  {
    t: 'Index vs full scan',
    s: 'DBMS · Query optimization',
    d: 'Open the query plan tab and compare an EXPLAIN before and after an index.',
    role: 'Admin',
    tab: 'plan',
    preferStatus: ['Open', 'Resolved', 'Assigned'],
  },
];

function HeroArt() {
  return (
    <svg viewBox="0 0 520 420" role="img" aria-label="Notebook sketch of a complaint moving through Open, Assigned, In-Progress and Resolved">
      <defs>
        <marker id="arrowHero" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 8 4 0 8z" fill="var(--ink)" />
        </marker>
      </defs>

      <g transform="rotate(-4 170 210)">
        <rect x="52" y="40" width="250" height="330" rx="8" fill="var(--surface)" stroke="var(--ink)" strokeWidth="1.6" />
        <g fill="var(--ink)">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
            <circle key={i} cx="52" cy={66 + i * 30} r="4" />
          ))}
        </g>
        <text x="84" y="84" fontSize="12" fill="var(--accent)" style={{ fontFamily: 'var(--font-mono)' }}>
          #1 · HOSTEL
        </text>
        <text x="84" y="116" fontSize="22" fill="var(--ink)" style={{ fontFamily: 'var(--font-hand)' }}>
          Fan not working,
        </text>
        <text x="84" y="142" fontSize="22" fill="var(--ink)" style={{ fontFamily: 'var(--font-hand)' }}>
          room A-204
        </text>
        <line x1="84" y1="162" x2="280" y2="162" stroke="var(--line-strong)" />
        {['Open', 'Assigned', 'In-Progress', 'Resolved'].map((s, i) => (
          <g key={s}>
            <rect
              x="84"
              y={178 + i * 44}
              width="116"
              height="30"
              rx="15"
              fill="none"
              stroke="var(--ink)"
              strokeWidth="1.4"
            />
            <text
              x="142"
              y={198 + i * 44}
              textAnchor="middle"
              fontSize="12"
              fill="var(--ink)"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {s}
            </text>
            {i < 3 && (
              <path
                d={`M142 ${208 + i * 44}v14`}
                stroke="var(--ink)"
                strokeWidth="1.4"
                markerEnd="url(#arrowHero)"
              />
            )}
          </g>
        ))}
        <path
          d="M200 193 C250 200 250 330 200 337"
          fill="none"
          stroke="var(--crit)"
          strokeWidth="1.6"
          strokeDasharray="5 4"
        />
        <text x="232" y="262" fontSize="20" fill="var(--crit)" style={{ fontFamily: 'var(--font-hand)' }}>
          no skipping!
        </text>
      </g>

      <g transform="rotate(5 410 150)">
        <rect x="318" y="62" width="170" height="150" rx="6" fill="var(--surface)" stroke="var(--ink)" strokeWidth="1.6" />
        <text x="334" y="90" fontSize="11" fill="var(--muted)" style={{ fontFamily: 'var(--font-mono)' }}>
          SLA · 2 days
        </text>
        <rect x="334" y="102" width="138" height="10" rx="5" fill="var(--surface2)" stroke="var(--line-strong)" />
        <rect x="334" y="102" width="108" height="10" rx="5" fill="var(--warn)" />
        <text x="334" y="142" fontSize="22" fill="var(--crit)" style={{ fontFamily: 'var(--font-hand)' }}>
          escalates by itself
        </text>
        <rect
          x="334"
          y="158"
          width="92"
          height="28"
          rx="4"
          fill="none"
          stroke="var(--crit)"
          strokeWidth="2"
          transform="rotate(-3 380 172)"
        />
        <text
          x="380"
          y="177"
          textAnchor="middle"
          fontSize="13"
          fill="var(--crit)"
          style={{ fontFamily: 'var(--font-mono)' }}
          transform="rotate(-3 380 172)"
        >
          ESCALATED
        </text>
      </g>

      <text x="330" y="272" fontSize="22" fill="var(--link)" style={{ fontFamily: 'var(--font-hand)' }}>
        updates tracked live →
      </text>

      <g transform="rotate(3 410 330)">
        <rect x="318" y="290" width="170" height="92" rx="6" fill="var(--con-bg)" stroke="var(--ink)" strokeWidth="1.6" />
        <text x="332" y="314" fontSize="11" fill="var(--c-trig)" style={{ fontFamily: 'var(--font-mono)' }}>
          Staff: Anil Pai
        </text>
        <text x="332" y="334" fontSize="11" fill="var(--c-ok)" style={{ fontFamily: 'var(--font-mono)' }}>
          Fixed · Room A-204
        </text>
        <text x="332" y="354" fontSize="11" fill="var(--c-evt)" style={{ fontFamily: 'var(--font-mono)' }}>
          Status: Resolved ✓
        </text>
      </g>

      <text x="52" y="398" fontSize="20" fill="var(--link)" style={{ fontFamily: 'var(--font-hand)' }}>
        From a WhatsApp message… to a tracked lifecycle.
      </text>
    </svg>
  );
}

export function ScenarioArt({ index }) {
  if (index === 0) {
    return (
      <svg viewBox="0 0 320 170">
        <defs>
          <marker id="arrowS0" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0 8 4 0 8z" fill="var(--ink)" />
          </marker>
        </defs>
        {[['Open', 20], ['Assigned', 95], ['In-Prog', 170], ['Resolved', 245]].map(([label, x], i) => (
          <g key={label}>
            <rect x={x} y="60" width="62" height="28" rx="14" fill="var(--surface)" stroke="var(--ink)" strokeWidth="1.3" />
            <text x={x + 31} y="78" textAnchor="middle" fontSize="10" fill="var(--ink)" style={{ fontFamily: 'var(--font-mono)' }}>
              {label}
            </text>
            {i < 3 && <path d={`M${x + 62} 74h13`} stroke="var(--ink)" markerEnd="url(#arrowS0)" />}
          </g>
        ))}
        <path d="M51 58 C80 10 220 10 276 58" fill="none" stroke="var(--crit)" strokeWidth="1.6" strokeDasharray="5 4" />
        <text x="148" y="30" fontSize="22" textAnchor="middle" fill="var(--crit)" style={{ fontFamily: 'var(--font-hand)' }}>
          ✗ rejected
        </text>
        <text x="160" y="130" fontSize="19" textAnchor="middle" fill="var(--link)" style={{ fontFamily: 'var(--font-hand)' }}>
          trigger guards every UPDATE
        </text>
      </svg>
    );
  }
  if (index === 1) {
    return (
      <svg viewBox="0 0 320 170">
        <text x="20" y="34" fontSize="11" fill="var(--muted)" style={{ fontFamily: 'var(--font-mono)' }}>
          MESS · SLA 2 DAYS
        </text>
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <line x1={30 + i * 75} y1="62" x2={30 + i * 75} y2="86" stroke="var(--ink)" />
            <text x={30 + i * 75} y="104" textAnchor="middle" fontSize="10" fill="var(--muted)" style={{ fontFamily: 'var(--font-mono)' }}>
              D{i}
            </text>
          </g>
        ))}
        <rect x="30" y="68" width="150" height="12" rx="6" fill="var(--warn)" />
        <rect x="180" y="68" width="75" height="12" rx="6" fill="var(--crit)" />
        <circle cx="180" cy="74" r="9" fill="var(--surface)" stroke="var(--crit)" strokeWidth="2" />
        <text x="180" y="130" textAnchor="middle" fontSize="21" fill="var(--crit)" style={{ fontFamily: 'var(--font-hand)' }}>
          event escalates it
        </text>
        <text x="160" y="156" textAnchor="middle" fontSize="18" fill="var(--link)" style={{ fontFamily: 'var(--font-hand)' }}>
          nobody had to remember
        </text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 320 170">
      <text x="20" y="30" fontSize="11" fill="var(--muted)" style={{ fontFamily: 'var(--font-mono)' }}>
        EXPLAIN WHERE status=&apos;Open&apos;
      </text>
      <rect x="20" y="44" width="270" height="22" rx="4" fill="var(--crit)" />
      <text x="28" y="59" fontSize="11" fill="#fff" style={{ fontFamily: 'var(--font-mono)' }}>
        full scan · 12,480 rows
      </text>
      <rect x="20" y="84" width="9" height="22" rx="2" fill="var(--ok)" />
      <text x="38" y="100" fontSize="11" fill="var(--ink)" style={{ fontFamily: 'var(--font-mono)' }}>
        index · 14 rows
      </text>
      <text x="160" y="146" textAnchor="middle" fontSize="20" fill="var(--link)" style={{ fontFamily: 'var(--font-hand)' }}>
        one index, 900× fewer rows
      </text>
    </svg>
  );
}

function WorkflowArt({ index }) {
  if (index === 0) {
    return (
      <svg viewBox="0 0 320 170">
        <defs>
          <marker id="arrowW0" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0 8 4 0 8z" fill="var(--ink)" />
          </marker>
        </defs>
        {[['Open', 20], ['Assigned', 95], ['In-Prog', 170], ['Resolved', 245]].map(([label, x], i) => (
          <g key={label}>
            <rect x={x} y="62" width="62" height="28" rx="14" fill="var(--surface)" stroke="var(--ink)" strokeWidth="1.3" />
            <text x={x + 31} y="80" textAnchor="middle" fontSize="10" fill="var(--ink)" style={{ fontFamily: 'var(--font-mono)' }}>
              {label}
            </text>
            {i < 3 && <path d={`M${x + 62} 76h13`} stroke="var(--ink)" markerEnd="url(#arrowW0)" />}
          </g>
        ))}
        <text x="160" y="130" fontSize="20" textAnchor="middle" fill="var(--link)" style={{ fontFamily: 'var(--font-hand)' }}>
          every ticket follows clear steps
        </text>
      </svg>
    );
  }
  if (index === 1) {
    return (
      <svg viewBox="0 0 320 170">
        <text x="20" y="34" fontSize="11" fill="var(--muted)" style={{ fontFamily: 'var(--font-mono)' }}>
          TARGET · 2 DAYS
        </text>
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <line x1={30 + i * 75} y1="62" x2={30 + i * 75} y2="86" stroke="var(--ink)" />
            <text x={30 + i * 75} y="104" textAnchor="middle" fontSize="10" fill="var(--muted)" style={{ fontFamily: 'var(--font-mono)' }}>
              Day {i}
            </text>
          </g>
        ))}
        <rect x="30" y="68" width="150" height="12" rx="6" fill="var(--warn)" />
        <rect x="180" y="68" width="75" height="12" rx="6" fill="var(--crit)" />
        <circle cx="180" cy="74" r="9" fill="var(--surface)" stroke="var(--crit)" strokeWidth="2" />
        <text x="160" y="136" textAnchor="middle" fontSize="20" fill="var(--crit)" style={{ fontFamily: 'var(--font-hand)' }}>
          escalates automatically if delayed
        </text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 320 170">
      <text x="20" y="32" fontSize="11" fill="var(--muted)" style={{ fontFamily: 'var(--font-mono)' }}>
        MANDOVI · ZUARI · CHAPORA
      </text>
      <rect x="20" y="48" width="210" height="18" rx="4" fill="var(--crit)" />
      <text x="28" y="61" fontSize="10" fill="#fff" style={{ fontFamily: 'var(--font-mono)' }}>
        Electrical · 5 tickets
      </text>
      <rect x="20" y="76" width="165" height="18" rx="4" fill="var(--warn)" />
      <text x="28" y="89" fontSize="10" fill="#fff" style={{ fontFamily: 'var(--font-mono)' }}>
        Wi-Fi · 4 tickets
      </text>
      <rect x="20" y="104" width="185" height="18" rx="4" fill="var(--ok)" />
      <text x="28" y="117" fontSize="10" fill="#fff" style={{ fontFamily: 'var(--font-mono)' }}>
        Resolved · 92% on time
      </text>
      <text x="160" y="150" textAnchor="middle" fontSize="20" fill="var(--link)" style={{ fontFamily: 'var(--font-hand)' }}>
        spot hostel hotspots at a glance
      </text>
    </svg>
  );
}

export default function HomePage() {
  const navigate = useNavigate();
  const { session, loading } = useAuth();

  if (!loading && session) {
    return <Navigate to="/workspace?view=dashboard" replace />;
  }

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Campus &amp; hostel grievance portal</span>
          <h1 className="display">
            Nothing gets
            <br />
            ignored<span className="dot">.</span>
          </h1>
          <p className="lede">
            Report hostel, classroom, lab, mess, or campus Wi-Fi issues in seconds and track every step from intake to verified repair. Sign in for your role portal below.
          </p>
          <div className="row">
            <button
              type="button"
              className="btn primary"
              onClick={() => navigate('/login?mode=student&next=%2Fworkspace%3Fnew%3D1')}
            >
              File a complaint (Student Login)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => navigate('/login?mode=register')}
            >
              Student Register
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => navigate('/staff-login')}
            >
              Staff / Warden / Admin Login
            </button>
          </div>
          <span className="tag">Hostel · Classroom · Labs · Mess · IT · Campus</span>
        </div>

        <div className="hero-art">
          <HeroArt />
        </div>
      </section>

      <div className="section-head">
        <span className="eyebrow">Role portals</span>
      </div>

      <div className="cards">
        <article className="card">
          <div className="art">
            <div className="sheet">
              <WorkflowArt index={0} />
            </div>
          </div>
          <div className="body">
            <h3>1. Students &amp; Residents</h3>
            <span className="sub">Report &amp; Track Issues</span>
            <p className="desc">
              Submit campus-wide complaints with exact location &amp; photo details, monitor SLA deadlines, and rate resolved fixes.
            </p>
          </div>
          <button
            type="button"
            className="go"
            onClick={() => navigate('/login?mode=student&next=%2Fworkspace%3Fview%3Ddashboard')}
          >
            <span>Student sign in / register</span>
            <span aria-hidden="true">→</span>
          </button>
        </article>

        <article className="card">
          <div className="art">
            <div className="sheet">
              <WorkflowArt index={1} />
            </div>
          </div>
          <div className="body">
            <h3>2. Technicians &amp; Wardens</h3>
            <span className="sub">Work Queue &amp; Hostel Dispatch</span>
            <p className="desc">
              Maintenance staff update assigned work orders while Wardens dispatch technicians, monitor hostel SLAs, and resolve escalations.
            </p>
          </div>
          <button
            type="button"
            className="go"
            onClick={() => navigate('/staff-login?role=staff&next=%2Fworkspace%3Fview%3Ddashboard')}
          >
            <span>Staff &amp; Warden sign in</span>
            <span aria-hidden="true">→</span>
          </button>
        </article>

        <article className="card">
          <div className="art">
            <div className="sheet">
              <WorkflowArt index={2} />
            </div>
          </div>
          <div className="body">
            <h3>3. Central Administration</h3>
            <span className="sub">Heatmaps, SLA &amp; Governance</span>
            <p className="desc">
              Compare hostel hotspots and staff workloads with interactive heatmaps, configure SLAs, manage rosters, and export CSV reports.
            </p>
          </div>
          <button
            type="button"
            className="go"
            onClick={() => navigate('/staff-login?role=admin&next=%2Fworkspace%3Fview%3Ddashboard')}
          >
            <span>Admin portal sign in</span>
            <span aria-hidden="true">→</span>
          </button>
        </article>
      </div>
    </>
  );
}
