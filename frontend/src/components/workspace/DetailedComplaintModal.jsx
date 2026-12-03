import React, { useState, useEffect } from 'react';
import { useToast } from '../../context/ToastContext';

const LOCATION_TYPES = [
  'Hostel',
  'Classroom',
  'Laboratory',
  'Library',
  'Canteen',
  'Washroom',
  'Campus Area',
  'Other',
];

export default function DetailedComplaintModal({
  categories = [],
  hostels = [],
  profile = null,
  onSubmit,
  onClose,
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [locationType, setLocationType] = useState('Hostel');
  const [building, setBuilding] = useState('');
  const [floor, setFloor] = useState('');
  const [roomNo, setRoomNo] = useState(profile?.room_no || '');
  const [issueAt, setIssueAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [description, setDescription] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [attachmentPreview, setAttachmentPreview] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (categories.length > 0 && !categoryId) {
      setCategoryId(String(categories[0].category_id));
    }
  }, [categories, categoryId]);

  useEffect(() => {
    if (locationType === 'Hostel') {
      const myHostel = profile?.hostel?.hostel_name || hostels.find((h) => h.hostel_id === profile?.hostel_id)?.hostel_name || '';
      if (myHostel && !building) setBuilding(myHostel);
      if (profile?.room_no && !roomNo) setRoomNo(profile.room_no);
    }
  }, [locationType, profile, hostels]);

  const selectedCat = categories.find((c) => String(c.category_id) === String(categoryId));

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      toast.error('Please pick an image smaller than 3 MB.');
      return;
    }
    setAttachmentName(file.name);
    const reader = new FileReader();
    reader.onload = () => setAttachmentPreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (description.trim().length < 5) {
      toast.error('Please describe the issue (at least 5 characters).');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        title: title.trim(),
        categoryId: parseInt(categoryId, 10) || 1,
        locationType,
        building: building.trim(),
        floor: floor.trim(),
        roomNo: roomNo.trim(),
        issueAt: issueAt ? issueAt.replace('T', ' ') : '',
        description: description.trim(),
        attachmentName,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="panel" style={{ padding: '20px', marginBottom: '18px', borderColor: 'var(--link)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px' }}>
        <div>
          <span className="eyebrow">Student grievance submission</span>
          <h3 style={{ font: 'italic 400 24px/1.15 var(--font-display)', marginTop: '2px' }}>
            File a campus complaint
          </h3>
        </div>
        <button type="button" className="btn sm" onClick={onClose}>
          Close form
        </button>
      </div>

      <form onSubmit={handleFormSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
          <div>
            <label className="tag" style={{ marginBottom: '5px' }}>Complaint Title *</label>
            <input
              className="edt"
              required
              maxLength={80}
              placeholder="e.g. Projector flickering in Lecture Hall 3"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <label className="tag" style={{ marginBottom: '5px' }}>Category &amp; Department *</label>
            <select
              className="edt"
              aria-label="Complaint category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              {categories.map((cat) => (
                <option key={cat.category_id} value={cat.category_id}>
                  {cat.category_name} — {cat.department?.dept_name || 'Operations'} ({cat.sla_days}d SLA)
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedCat && (
          <div style={{ background: 'var(--surface2)', padding: '8px 12px', borderRadius: '8px', display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '12.5px' }}>
            <span><strong>Assigned Department:</strong> {selectedCat.department?.dept_name || 'Maintenance'}</span>
            <span><strong>SLA Resolution Target:</strong> {selectedCat.sla_days} day(s)</span>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
          <div>
            <label className="tag" style={{ marginBottom: '5px' }}>Location Type *</label>
            <select
              className="edt"
              aria-label="Location type"
              value={locationType}
              onChange={(e) => setLocationType(e.target.value)}
            >
              {LOCATION_TYPES.map((loc) => (
                <option key={loc} value={loc}>{loc}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="tag" style={{ marginBottom: '5px' }}>Building / Block</label>
            <input
              className="edt"
              placeholder={locationType === 'Hostel' ? 'e.g. Mandovi Block A' : 'e.g. Academic Block B'}
              value={building}
              onChange={(e) => setBuilding(e.target.value)}
            />
          </div>

          <div>
            <label className="tag" style={{ marginBottom: '5px' }}>Floor</label>
            <input
              className="edt"
              placeholder="e.g. 2nd Floor"
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
            />
          </div>

          <div>
            <label className="tag" style={{ marginBottom: '5px' }}>
              Room No {locationType === 'Hostel' ? '' : '(Optional)'}
            </label>
            <input
              className="edt"
              placeholder="e.g. A-204 or LH-1"
              value={roomNo}
              onChange={(e) => setRoomNo(e.target.value)}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
          <div>
            <label className="tag" style={{ marginBottom: '5px' }}>Date &amp; Time of Issue</label>
            <input
              type="datetime-local"
              className="edt"
              value={issueAt}
              onChange={(e) => setIssueAt(e.target.value)}
            />
          </div>

          <div>
            <label className="tag" style={{ marginBottom: '5px' }}>Photo Evidence (Optional)</label>
            <input
              type="file"
              accept="image/*"
              className="edt"
              style={{ padding: '6px 8px', fontSize: '12.5px' }}
              onChange={handleFileChange}
            />
          </div>
        </div>

        {attachmentPreview && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <img
              src={attachmentPreview}
              alt="Complaint attachment preview"
              style={{ width: '76px', height: '56px', objectFit: 'cover', borderRadius: '8px', border: '1px solid var(--line-strong)' }}
            />
            <span className="mono" style={{ fontSize: '12px', color: 'var(--muted)' }}>{attachmentName}</span>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => { setAttachmentName(''); setAttachmentPreview(''); }}
            >
              Remove
            </button>
          </div>
        )}

        <div>
          <label className="tag" style={{ marginBottom: '5px' }}>Detailed Description *</label>
          <textarea
            className="edt"
            rows={3}
            required
            minLength={5}
            maxLength={360}
            placeholder="Describe what happened, exact spot, and urgency..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="row">
          <button type="submit" className="btn primary sm" disabled={submitting}>
            {submitting ? 'Submitting...' : 'Submit campus complaint →'}
          </button>
          <button type="button" className="btn sm" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
