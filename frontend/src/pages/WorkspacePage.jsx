import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useComplaints } from '../context/ComplaintContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getStaffWorkHistory } from '../lib/db';
import RoleDashboard from '../components/workspace/RoleDashboard';
import DetailedComplaintModal from '../components/workspace/DetailedComplaintModal';

const STATUSES = ['Open', 'Assigned', 'In-Progress', 'Resolved', 'Escalated'];
const LIFECYCLE_STEPS = ['Open', 'Assigned', 'In-Progress', 'Resolved'];
const STATUS_PRIORITY = { Escalated: 0, Open: 1, Assigned: 2, 'In-Progress': 3, Resolved: 4 };

export default function WorkspacePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    complaints,
    totalCount,
    hasMore,
    loadMoreComplaints,
    categories,
    hostels,
    staffMembers,
    addComplaint,
    updateStatus,
    assignStaffToTicket,
    submitFeedback,
    loading,
  } = useComplaints();
  const { session, profile, role: authRole, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const viewParam = searchParams.get('view') || 'queue'; // 'dashboard' | 'queue' | 'history'
  const hostelFilterParam = searchParams.get('hostel') || '';
  const catFilterParam = searchParams.get('category') || '';

  const [selectedId, setSelectedId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const [newOpen, setNewOpen] = useState(() => searchParams.get('new') === '1');
  const [remarks, setRemarks] = useState('');
  const [manualStaffId, setManualStaffId] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const [rating, setRating] = useState(5);
  const [fbComment, setFbComment] = useState('');
  const [submittingFb, setSubmittingFb] = useState(false);

  const [workHistory, setWorkHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (searchParams.get('new') === '1' && authRole === 'Student') {
      setNewOpen(true);
    }
  }, [searchParams, authRole]);

  useEffect(() => {
    if (viewParam === 'history' && (authRole === 'Staff' || authRole === 'Admin') && session?.token) {
      setLoadingHistory(true);
      getStaffWorkHistory()
        .then(setWorkHistory)
        .catch(() => {})
        .finally(() => setLoadingHistory(false));
    }
  }, [viewParam, authRole, session?.token]);

  const visibleComplaints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...complaints]
      .filter((c) => {
        if (statusFilter !== 'All' && c.status !== statusFilter) return false;
        if (hostelFilterParam && c.hostel_name !== hostelFilterParam) return false;
        if (catFilterParam && c.category_name !== catFilterParam) return false;
        if (!q) return true;
        return (
          String(c.complaint_id || '').includes(q) ||
          (c.description || '').toLowerCase().includes(q) ||
          (c.category_name || '').toLowerCase().includes(q) ||
          (c.hostel_name || '').toLowerCase().includes(q) ||
          (c.student_name || '').toLowerCase().includes(q) ||
          (c.assigned_staff || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pa = STATUS_PRIORITY[a.status] ?? 9;
        const pb = STATUS_PRIORITY[b.status] ?? 9;
        if (pa !== pb) return pa - pb;
        return (b.complaint_id || 0) - (a.complaint_id || 0);
      });
  }, [complaints, searchQuery, statusFilter, hostelFilterParam, catFilterParam]);

  const appliedPreferRef = useRef('');

  useEffect(() => {
    if (visibleComplaints.length === 0) {
      setSelectedId(null);
      return;
    }
    const stillExists = visibleComplaints.some((c) => c.complaint_id === selectedId);
    const preferParam = searchParams.get('prefer') || '';

    if (preferParam && appliedPreferRef.current !== preferParam) {
      const preferredStatuses = preferParam.split(',');
      const preferredItem = visibleComplaints.find((c) => preferredStatuses.includes(c.status));
      if (preferredItem) {
        appliedPreferRef.current = preferParam;
        setSelectedId(preferredItem.complaint_id);
        return;
      }
    }

    if (!preferParam) appliedPreferRef.current = '';
    if (!stillExists) setSelectedId(visibleComplaints[0].complaint_id);
  }, [visibleComplaints, selectedId, searchParams]);

  const selected = visibleComplaints.find((c) => c.complaint_id === selectedId) || null;

  if (authLoading) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '560px', margin: '24px auto' }}>
        <p style={{ color: 'var(--muted)' }}>Verifying portal access...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '640px', margin: '18px auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div>
          <span className="eyebrow">Authentication required</span>
          <h2 className="title" style={{ marginTop: '4px' }}>Sign in to open your portal</h2>
          <p className="lede" style={{ marginTop: '8px' }}>
            Complaints, hostel dispatches, and work queues are accessible only after signing in with an authorized account.
          </p>
        </div>

        <div className="row">
          <button type="button" className="btn primary" onClick={() => navigate('/login?mode=student')}>
            Student Sign In →
          </button>
          <button type="button" className="btn" onClick={() => navigate('/login?mode=register')}>
            Student Register
          </button>
          <button type="button" className="btn" onClick={() => navigate('/staff-login')}>
            Staff / Warden / Admin Login
          </button>
        </div>
      </div>
    );
  }

  const contextLine = (() => {
    if (!profile) return 'Loading portal...';
    const name = `${profile.first_name || ''} ${profile.last_name || ''}`.trim();
    const extra = profile.hostel_name
      ? ` · ${profile.hostel_name}`
      : profile.designation
        ? ` · ${profile.designation}`
        : '';
    return `Signed in as ${name} (${authRole}${extra})`;
  })();

  const canEdit = authRole && authRole !== 'Student';
  const canFile = authRole === 'Student'; // STRICTLY Student only!
  const canRate = authRole === 'Student';
  const canAssign = authRole === 'Warden' || authRole === 'Admin';
  const technicians = staffMembers.filter((s) => s.role === 'Staff');

  const computeSlaInfo = (c) => {
    const lim = c.sla_days || 2;
    const createdMs = new Date(c.created_at).getTime();
    const endMs = c.status === 'Resolved' ? new Date(c.updated_at).getTime() : Date.now();
    const ageDays = Math.max(0, (endMs - createdMs) / 86400000);
    const pct = c.status === 'Resolved' ? 100 : Math.min(100, Math.round((ageDays / lim) * 100));
    const cls = c.status === 'Escalated' || (c.status !== 'Resolved' && ageDays >= lim)
      ? 'crit'
      : pct >= 66
        ? 'warn'
        : '';

    let text = '';
    let pillLabel = '';
    if (c.status === 'Resolved') {
      text = `Resolved in ${Math.max(0.1, ageDays).toFixed(1)}d`;
      pillLabel = `SLA met (${lim}d)`;
    } else if (ageDays >= lim) {
      text = `Overdue by ${Math.max(0.1, ageDays - lim).toFixed(1)} day(s)`;
      pillLabel = 'Overdue SLA';
    } else {
      const rem = Math.max(0.1, lim - ageDays).toFixed(1);
      text = `${rem} day(s) remaining (${lim}d deadline)`;
      pillLabel = `${rem}d left · ${lim}d SLA`;
    }
    return { pct, cls, text, pillLabel };
  };

  const handleDetailedCreate = async (payload) => {
    const created = await addComplaint(payload);
    setNewOpen(false);
    setStatusFilter('All');
    setSearchQuery('');
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('new');
    nextParams.set('view', 'queue');
    setSearchParams(nextParams);
    if (created?.complaint_id) setSelectedId(created.complaint_id);
    toast.success(`Complaint #${created?.complaint_id || ''} submitted successfully.`);
  };

  const handleStatusClick = async (targetStatus) => {
    if (!selected || !canEdit) return;
    setBusyAction(true);
    const res = await updateStatus(selected.complaint_id, targetStatus, remarks.trim());
    setBusyAction(false);
    if (!res.ok) {
      toast.error(res.error || `Cannot move directly from ${selected.status} to ${targetStatus}.`);
    } else {
      setRemarks('');
      toast.success(`Ticket #${selected.complaint_id} updated to ${targetStatus}.`);
    }
  };

  const handleAssignLeastBusy = async () => {
    if (!selected || !canAssign) return;
    setBusyAction(true);
    try {
      const res = await assignStaffToTicket(selected.complaint_id, null, 'least-busy');
      toast.success(res.message || 'Assigned to available technician.');
    } catch (err) {
      toast.error(err.message || 'Could not assign technician');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAssignManual = async () => {
    if (!selected || !manualStaffId || !canAssign) return;
    setBusyAction(true);
    try {
      const res = await assignStaffToTicket(selected.complaint_id, parseInt(manualStaffId, 10), 'manual');
      setManualStaffId('');
      toast.success(res.message || 'Technician assigned.');
    } catch (err) {
      toast.error(err.message || 'Assignment failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRatingSubmit = async (e) => {
    e.preventDefault();
    if (!selected || !canRate) return;
    setSubmittingFb(true);
    try {
      const res = await submitFeedback(selected.complaint_id, rating, fbComment);
      setFbComment('');
      if (res.reopened) toast.error(res.message);
      else toast.success(res.message);
    } catch (err) {
      toast.error(err.message || 'Failed to save rating');
    } finally {
      setSubmittingFb(false);
    }
  };

  const pageHeading = viewParam === 'dashboard'
    ? `${authRole} Dashboard`
    : viewParam === 'history'
      ? 'Completed Work History'
      : authRole === 'Student'
        ? 'My Complaints'
        : authRole === 'Staff'
          ? 'My Work Queue'
          : authRole === 'Warden'
            ? 'Hostel Complaints'
            : 'All Campus Complaints';

  return (
    <>
      {/* Header + Sub-View Tabs */}
      <div className="ws-head">
        <div>
          <span className="eyebrow">{authRole} Portal</span>
          <h2 className="title">{pageHeading}</h2>
          <p className="lede" style={{ fontSize: '14px', marginTop: '4px' }}>{contextLine}</p>
        </div>

        <div className="row" style={{ alignItems: 'center' }}>
          <div className="roles" role="tablist" aria-label="Portal view">
            <button
              type="button"
              aria-pressed={viewParam === 'dashboard'}
              onClick={() => navigate('/workspace?view=dashboard')}
            >
              Dashboard
            </button>
            <button
              type="button"
              aria-pressed={viewParam === 'queue'}
              onClick={() => navigate('/workspace')}
            >
              {authRole === 'Staff' ? 'Work Queue' : 'Complaints'}
            </button>
            {authRole === 'Staff' && (
              <button
                type="button"
                aria-pressed={viewParam === 'history'}
                onClick={() => navigate('/workspace?view=history')}
              >
                Work History
              </button>
            )}
          </div>

          {canFile && (
            <button
              type="button"
              className="btn sm primary"
              onClick={() => {
                if (viewParam !== 'queue') navigate('/workspace?new=1');
                else setNewOpen((v) => !v);
              }}
            >
              {newOpen ? 'Close form' : '+ File complaint'}
            </button>
          )}
        </div>
      </div>

      {/* Expandable Student Campus-Wide Complaint Form */}
      {canFile && newOpen && (
        <DetailedComplaintModal
          categories={categories}
          hostels={hostels}
          profile={profile}
          onSubmit={handleDetailedCreate}
          onClose={() => {
            setNewOpen(false);
            if (searchParams.get('new')) {
              const p = new URLSearchParams(searchParams);
              p.delete('new');
              setSearchParams(p);
            }
          }}
        />
      )}

      {/* VIEW 1: Role-Specific Dashboard (Charts & Comparison Matrices) */}
      {viewParam === 'dashboard' && (
        <RoleDashboard
          role={authRole}
          complaints={complaints}
          onOpenQueue={() => navigate('/workspace')}
          onOpenNewComplaint={canFile ? () => navigate('/workspace?new=1') : null}
          onSelectComplaint={(cid) => {
            setSelectedId(cid);
            navigate('/workspace');
          }}
          onFilterHeatmap={(hostelName, catName) => {
            navigate(`/workspace?hostel=${encodeURIComponent(hostelName)}&category=${encodeURIComponent(catName)}`);
          }}
        />
      )}

      {/* VIEW 2: Staff Work History */}
      {viewParam === 'history' && authRole === 'Staff' && (
        <div className="panel tablewrap">
          <div className="panel-h">
            <span className="tag">Completed assignments ({workHistory.length})</span>
          </div>
          <table className="log">
            <thead>
              <tr>
                <th>ID</th>
                <th>Description</th>
                <th>Category</th>
                <th>Hostel</th>
                <th>Resolved On</th>
              </tr>
            </thead>
            <tbody>
              {loadingHistory ? (
                <tr><td colSpan={5} style={{ padding: '20px', color: 'var(--muted)' }}>Loading completed history...</td></tr>
              ) : workHistory.length === 0 ? (
                <tr><td colSpan={5} style={{ padding: '20px', color: 'var(--muted)' }}>No completed assignments yet.</td></tr>
              ) : (
                workHistory.map((h) => (
                  <tr key={h.complaint_id}>
                    <td className="mono">#{h.complaint_id}</td>
                    <td style={{ fontWeight: 500 }}>{h.cleanText || h.description}</td>
                    <td>{h.category_name}</td>
                    <td>{h.hostel_name}</td>
                    <td className="mono">{h.updated_at ? new Date(h.updated_at).toLocaleDateString() : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* VIEW 3: Primary 2-Column Queue | Case Detail */}
      {viewParam === 'queue' && (
        <>
          {(hostelFilterParam || catFilterParam) && (
            <div style={{ marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="tag">Filtered from Heatmap:</span>
              {hostelFilterParam && <span className="pill" data-s="Assigned">{hostelFilterParam}</span>}
              {catFilterParam && <span className="pill" data-s="In-Progress">{catFilterParam}</span>}
              <button type="button" className="btn ghost sm" onClick={() => navigate('/workspace')}>
                Clear filter ×
              </button>
            </div>
          )}

          <div className="ws">
            <div className="panel">
              <div className="panel-h">
                <span className="tag">
                  {loading
                    ? 'Loading...'
                    : `${visibleComplaints.length}${totalCount > complaints.length ? ` / ${totalCount}` : ''} ticket${visibleComplaints.length === 1 ? '' : 's'}`}
                </span>
              </div>

              <div className="ws-filter">
                <input
                  className="edt"
                  type="search"
                  placeholder="Search #id, location, issue..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search complaints"
                />
                <select
                  className="edt"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter by status"
                  style={{ width: 'auto', minWidth: '115px' }}
                >
                  <option value="All">All statuses</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              <div className="list">
                {visibleComplaints.length === 0 ? (
                  <p style={{ padding: '18px 14px', color: 'var(--muted)', fontSize: '13.5px' }}>
                    {complaints.length === 0
                      ? 'No complaints yet for your account.'
                      : 'No complaints match your search or filter.'}
                  </p>
                ) : (
                  <>
                    {visibleComplaints.map((item) => {
                      const sla = computeSlaInfo(item);
                      return (
                        <button
                          key={item.complaint_id}
                          type="button"
                          className="item"
                          aria-current={item.complaint_id === selected?.complaint_id ? 'true' : 'false'}
                          onClick={() => setSelectedId(item.complaint_id)}
                        >
                          <span className="t">{item.cleanText || item.description}</span>
                          <span className="m">
                            <span className="pill" data-s={item.status}>{item.status}</span>
                            <span className="mono">#{item.complaint_id}</span>
                            {item.locationTag && <span>· {item.locationTag}</span>}
                            {!item.locationTag && <span>· {item.category_name}</span>}
                            <span className="mono" style={{ fontSize: '11px', color: sla.cls === 'crit' ? 'var(--crit)' : 'var(--muted)' }}>
                              · {sla.pillLabel}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                    {hasMore && (
                      <button
                        type="button"
                        className="btn ghost sm"
                        style={{ margin: '10px auto' }}
                        onClick={loadMoreComplaints}
                      >
                        Load older tickets ({complaints.length} / {totalCount})
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {selected ? (
              <div className="panel case">
                <div>
                  <span className="tag">
                    #{selected.complaint_id} · {selected.student_name || 'Student'} ({selected.room_no || 'Campus'}) · filed{' '}
                    {selected.created_at ? new Date(selected.created_at).toLocaleDateString() : 'Today'}
                  </span>
                  {selected.locationTag && (
                    <div style={{ marginTop: '6px' }}>
                      <span className="pill" data-s="Assigned">{selected.locationTag}</span>
                    </div>
                  )}
                  <h3>{selected.cleanText || selected.description}</h3>
                </div>

                <div className="kv">
                  <div>
                    <span className="lbl">Status</span>
                    <span className="pill" data-s={selected.status}>{selected.status}</span>
                  </div>
                  <div>
                    <span className="lbl">Category &amp; Dept</span>
                    <span>{selected.category_name}{selected.handling_department ? ` · ${selected.handling_department}` : ''}</span>
                  </div>
                  <div>
                    <span className="lbl">Hostel / Origin</span>
                    <span>{selected.hostel_name}</span>
                  </div>
                  <div>
                    <span className="lbl">Assigned To</span>
                    <span>{selected.assigned_staff || 'Unassigned'}</span>
                  </div>
                </div>

                {(() => {
                  const sla = computeSlaInfo(selected);
                  const dueStr = selected.sla_due_at
                    ? new Date(selected.sla_due_at).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                    : null;
                  return (
                    <div className="sla">
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <span className="tag">
                          SLA Deadline ({selected.sla_days}d){dueStr ? ` · Due ${dueStr}` : ''}
                        </span>
                        <span className="mono" style={{ fontSize: '12px', color: sla.cls === 'crit' ? 'var(--crit)' : 'inherit' }}>
                          {sla.text}
                        </span>
                      </div>
                      <div className="bar">
                        <i className={sla.cls} style={{ width: `${sla.pct}%` }} />
                      </div>
                    </div>
                  );
                })()}

                <div>
                  <span className="tag">{canEdit ? 'Update ticket status' : 'Resolution progress'}</span>

                  {!canEdit ? (
                    <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div className="flow">
                        {LIFECYCLE_STEPS.map((step, idx) => {
                          const curIdx = LIFECYCLE_STEPS.indexOf(selected.status);
                          const isDoneOrCurrent = selected.status === 'Escalated' ? idx === 0 : curIdx >= idx;
                          return (
                            <span
                              key={step}
                              className="pill"
                              data-s={isDoneOrCurrent ? selected.status : 'Open'}
                              style={{ opacity: isDoneOrCurrent ? 1 : 0.45, padding: '6px 12px', fontSize: '12px' }}
                            >
                              {idx + 1}. {step}
                            </span>
                          );
                        })}
                        {selected.status === 'Escalated' && (
                          <span className="pill" data-s="Escalated" style={{ padding: '6px 12px', fontSize: '12px' }}>
                            Escalated to Warden
                          </span>
                        )}
                      </div>
                      <p style={{ color: 'var(--muted)', fontSize: '12.5px' }}>
                        Assigned staff and wardens update ticket progress as repairs move forward.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flow" style={{ marginTop: '8px' }}>
                        {STATUSES.map((s) => (
                          <button
                            key={s}
                            type="button"
                            className={s === selected.status ? 'cur' : ''}
                            disabled={s === selected.status || busyAction}
                            onClick={() => handleStatusClick(s)}
                          >
                            {s}
                          </button>
                        ))}
                      </div>

                      <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <p style={{ fontSize: '12.5px', color: 'var(--muted)' }}>
                          Lifecycle: <strong>Open → Assigned → In-Progress → Resolved</strong>.
                        </p>

                        <input
                          className="edt"
                          placeholder="Add work notes, diagnosis, or completion evidence remarks..."
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                        />

                        {canAssign && (
                          <div className="row" style={{ alignItems: 'center' }}>
                            <button
                              type="button"
                              className="btn sm"
                              disabled={selected.status === 'Resolved' || busyAction}
                              onClick={handleAssignLeastBusy}
                            >
                              Auto-assign least busy On-Duty staff
                            </button>

                            {technicians.length > 0 && (
                              <>
                                <select
                                  className="edt"
                                  aria-label="Manual staff dispatch"
                                  style={{ width: 'auto', minWidth: '175px', padding: '6px 8px', fontSize: '13px' }}
                                  value={manualStaffId}
                                  onChange={(e) => setManualStaffId(e.target.value)}
                                >
                                  <option value="">Pick technician manually...</option>
                                  {technicians.map((st) => (
                                    <option key={st.staff_id} value={st.staff_id}>
                                      {st.first_name} {st.last_name} ({st.active_assignments ?? 0} active{st.is_available === false ? ' · Off-Duty' : ''})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="btn sm"
                                  disabled={!manualStaffId || selected.status === 'Resolved' || busyAction}
                                  onClick={handleAssignManual}
                                >
                                  Dispatch
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {selected.status === 'Resolved' && (canRate || selected.feedback) && (
                  <div
                    style={{
                      background: 'var(--surface2)',
                      border: '1px solid var(--line)',
                      borderRadius: '10px',
                      padding: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <span className="tag">{canRate ? 'Rate resolution' : 'Student feedback'}</span>
                    {selected.feedback && (
                      <p style={{ fontSize: '12.5px', color: 'var(--ok)' }}>
                        Submitted rating: <strong>{selected.feedback.rating}/5 ★</strong>
                        {selected.feedback.comments ? ` — "${selected.feedback.comments}"` : ''}
                      </p>
                    )}
                    {canRate && (
                      <form onSubmit={handleRatingSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div className="row" style={{ alignItems: 'center' }}>
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              className={`btn sm ${rating === star ? 'primary' : ''}`}
                              onClick={() => setRating(star)}
                            >
                              {star} ★
                            </button>
                          ))}
                        </div>
                        <input
                          className="edt"
                          placeholder="Share feedback (ratings of 1–2 ★ automatically reopen the ticket)..."
                          value={fbComment}
                          onChange={(e) => setFbComment(e.target.value)}
                        />
                        <button className="btn sm primary" type="submit" disabled={submittingFb} style={{ alignSelf: 'flex-start' }}>
                          {submittingFb ? 'Saving...' : 'Submit rating'}
                        </button>
                      </form>
                    )}
                  </div>
                )}

                <div>
                  <span className="tag">Status timeline</span>
                  <ul className="hist" style={{ marginTop: '8px' }}>
                    {selected.history && selected.history.length > 0 ? (
                      [...selected.history].reverse().map((h) => (
                        <li key={`${h.complaint_id}-${h.history_num}`}>
                          <span className="d">
                            {h.changed_at ? new Date(h.changed_at).toLocaleDateString([], { month: 'short', day: 'numeric' }) : `#${h.history_num}`}
                          </span>
                          <span>
                            <b>{h.old_status || '—'} → {h.new_status || h.status}</b> by {h.changed_by}
                            {h.note && (
                              <>
                                <br />
                                <span style={{ color: 'var(--muted)' }}>{h.note}</span>
                              </>
                            )}
                          </span>
                        </li>
                      ))
                    ) : (
                      <li>
                        <span className="d">Filed</span>
                        <span><b>— → {selected.status}</b> logged</span>
                      </li>
                    )}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="panel case">
                <p style={{ color: 'var(--muted)' }}>
                  {loading ? 'Loading complaints...' : 'Select a complaint on the left or file a new one.'}
                </p>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
