import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function ProfilePage() {
  const navigate = useNavigate();
  const { session, profile, role, loading, logout } = useAuth();
  const { toast } = useToast();

  if (loading) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '640px', margin: '24px auto' }}>
        <p style={{ color: 'var(--muted)' }}>Loading your profile...</p>
      </div>
    );
  }

  if (!session || !profile) {
    return (
      <div className="panel" style={{ padding: '28px', maxWidth: '560px', margin: '24px auto' }}>
        <span className="eyebrow">Authentication required</span>
        <h2 className="title" style={{ marginTop: '4px' }}>Sign in to view profile</h2>
        <div className="row" style={{ marginTop: '16px' }}>
          <button type="button" className="btn primary" onClick={() => navigate('/login')}>
            Sign in →
          </button>
        </div>
      </div>
    );
  }

  const fullName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim();

  const handleLogout = async () => {
    await logout();
    toast.info('Signed out cleanly.');
    navigate('/');
  };

  return (
    <div style={{ maxWidth: '720px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="ws-head" style={{ marginBottom: 0 }}>
        <div>
          <span className="eyebrow">My account</span>
          <h2 className="title">{fullName}</h2>
          <p className="lede" style={{ fontSize: '14px', marginTop: '4px' }}>{profile.email}</p>
        </div>

        <div className="row" style={{ alignItems: 'center' }}>
          <span className="pill" data-s="Assigned">{role}</span>
          <button type="button" className="btn sm" onClick={handleLogout}>
            Sign out →
          </button>
        </div>
      </div>

      <div className="panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div className="kv">
          <div>
            <span className="lbl">Role</span>
            <span>{role}</span>
          </div>
          <div>
            <span className="lbl">{role === 'Student' ? 'Student ID' : 'Staff ID'}</span>
            <span className="mono">#{profile.student_id || profile.staff_id}</span>
          </div>
          {role === 'Student' && (
            <>
              <div>
                <span className="lbl">Hostel</span>
                <span>{profile.hostel?.hostel_name || profile.hostel_name || 'Campus Hostel'}</span>
              </div>
              <div>
                <span className="lbl">Room Number</span>
                <span className="mono">{profile.room_no || '—'}</span>
              </div>
            </>
          )}
          {role !== 'Student' && (
            <>
              <div>
                <span className="lbl">Designation</span>
                <span>{profile.designation || role}</span>
              </div>
              <div>
                <span className="lbl">Department</span>
                <span>{profile.department?.dept_name || 'Operations'}</span>
              </div>
              {profile.hostel_name && (
                <div>
                  <span className="lbl">Assigned Hostel</span>
                  <span>{profile.hostel_name}</span>
                </div>
              )}
              <div>
                <span className="lbl">Duty Status (Read-only)</span>
                <span className="pill" data-s={profile.is_available !== false ? 'Resolved' : 'Escalated'}>
                  {profile.is_available !== false ? 'On-Duty' : 'Off-Duty'}
                </span>
              </div>
            </>
          )}
        </div>

        {role === 'Student' && Array.isArray(profile.phones) && (
          <div style={{ borderTop: '1px solid var(--line)', paddingTop: '12px' }}>
            <span className="tag">Registered phone numbers</span>
            <p className="mono" style={{ fontSize: '13px', marginTop: '6px' }}>
              {profile.phones.length > 0 ? profile.phones.join(', ') : 'No phone number added.'}
            </p>
          </div>
        )}

        <div style={{ borderTop: '1px solid var(--line)', paddingTop: '12px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <button type="button" className="btn primary sm" onClick={() => navigate('/workspace?view=dashboard')}>
            Go to Dashboard →
          </button>
          <button type="button" className="btn sm" onClick={() => navigate('/login')}>
            Switch account
          </button>
        </div>
      </div>
    </div>
  );
}
