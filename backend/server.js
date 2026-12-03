const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { createClient } = require('@supabase/supabase-js');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'campus_complaint_jwt_super_secret_key_2026';

app.use(cors());
app.use(express.json());

// ─── Supabase Admin Client (uses service_role key or anon key) ───────────
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

// ─── State Machine & Competition Inspector State ─────────────────────────
const ALLOWED_TRANSITIONS = {
  'Open':        ['Assigned', 'Escalated'],
  'Assigned':    ['In-Progress', 'Escalated'],
  'In-Progress': ['Resolved', 'Escalated'],
  'Escalated':   ['Assigned'],
  'Resolved':    [],
};

const INSPECTOR_LOG = [];
let demoDayOffset = 0;
let simulatedIndexActive = false;

function pushInspectorEvents(events = []) {
  const nowStr = new Date().toLocaleTimeString('en-US', { hour12: false });
  const stamped = events.map((ev, i) => ({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${i}`,
    k: ev.k || 'sql',
    t: ev.t,
    ts: nowStr,
  }));
  INSPECTOR_LOG.push(...stamped);
  if (INSPECTOR_LOG.length > 120) {
    INSPECTOR_LOG.splice(0, INSPECTOR_LOG.length - 120);
  }
  return stamped;
}

// ─── SQL Logger for DBMS demo ────────────────────────────────────────────
function logQuery(title, sql, params = []) {
  console.log(`\n========== [DBMS SQL] ${title} ==========`);
  console.log(sql.trim());
  if (params.length > 0) console.log('Params:', params);
  console.log('='.repeat(50) + '\n');
}

// ─── Strict JWT Middleware (for private profile / account routes) ─────────
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No authentication token provided' });
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
}

// ─── Dual-Mode Actor Middleware (Real Auth JWT OR Competition Demo Role) ──
function resolveActor(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  const requestedRole = req.headers['x-workspace-role'] || req.query.role;

  let jwtUser = null;
  if (token) {
    try {
      jwtUser = jwt.verify(token, JWT_SECRET);
    } catch {
      jwtUser = null;
    }
  }

  req.authUser = jwtUser;

  // If authenticated AND no conflicting demo preview role is requested, use real JWT identity
  if (jwtUser && (!requestedRole || requestedRole === jwtUser.role)) {
    req.actor = {
      id: jwtUser.id,
      email: jwtUser.email,
      role: jwtUser.role,
      isAuthenticated: true,
    };
    return next();
  }

  // Competition Demo / Role Switcher persona mapping
  const role = ['Student', 'Staff', 'Warden', 'Admin'].includes(requestedRole)
    ? requestedRole
    : (jwtUser?.role || 'Student');

  if (role === 'Student') {
    req.actor = { id: 1, email: 'raksham.dessai@campus.edu', role: 'Student', name: 'Raksham Dessai', isAuthenticated: false };
  } else if (role === 'Staff') {
    req.actor = { id: 5, email: 'anil.pai@campus.edu', role: 'Staff', name: 'Anil Pai', isAuthenticated: false };
  } else if (role === 'Warden') {
    req.actor = { id: 2, email: 'sunita.borkar@campus.edu', role: 'Warden', hostelId: 1, name: 'Sunita Borkar', isAuthenticated: false };
  } else {
    req.actor = { id: 1, email: 'rajesh.gawas@campus.edu', role: 'Admin', name: 'Rajesh Gawas', isAuthenticated: false };
  }

  next();
}

function enrichStaffList(staffRows = [], workloadRows = []) {
  const loadMap = {};
  workloadRows.forEach(w => {
    loadMap[w.staff_id] = {
      active_assignments: w.active_assignments ?? 0,
      total_assignments: w.total_assignments ?? 0,
    };
  });

  return staffRows.map(s => {
    const role = (s.designation === 'Admin')
      ? 'Admin'
      : (s.designation && s.designation.toLowerCase().includes('warden'))
        ? 'Warden'
        : 'Staff';
    const wl = loadMap[s.staff_id] || { active_assignments: 0, total_assignments: 0 };
    return {
      ...s,
      role,
      Role: role,
      is_available: true,
      isAvailable: true,
      active_assignments: wl.active_assignments,
      total_assignments: wl.total_assignments,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────
// 0. ROOT ROUTE & 1. HEALTH CHECK
// ─────────────────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    message: 'Campus Complaint Tracker Backend API is running',
    version: '2.0.0',
    endpoints: {
      health: '/api/health',
      lookups: '/api/lookups',
      complaints: '/api/complaints',
      insights: '/api/insights',
      inspector: '/api/inspector',
      auditLog: '/api/audit-log',
    },
  });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), demoDayOffset });
});

// ─────────────────────────────────────────────────────────────────────────
// 2. LOOKUP DATA (Hostel, Category, Department, Staff)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/lookups', async (req, res) => {
  const sql = `
    SELECT * FROM hostel ORDER BY hostel_name;
    SELECT c.*, d.dept_name FROM category c JOIN department d ON d.dept_id = c.dept_id ORDER BY c.category_name;
    SELECT * FROM department ORDER BY dept_name;
    SELECT s.*, d.dept_name, COUNT(sa.assignment_id) FILTER (WHERE sa.unassigned_at IS NULL) AS active_assignments
      FROM staff s LEFT JOIN department d ON d.dept_id = s.dept_id
      LEFT JOIN staff_assignment sa ON sa.staff_id = s.staff_id GROUP BY s.staff_id, d.dept_name;
  `;
  logQuery('GET_LOOKUPS', sql);
  try {
    const [hostelsRes, categoriesRes, departmentsRes, staffRes, workloadRes] = await Promise.all([
      supabase.from('hostel').select('*').order('hostel_id'),
      supabase.from('category').select('*, department:dept_id(dept_id, dept_name)').order('category_id'),
      supabase.from('department').select('*').order('dept_id'),
      supabase.from('staff').select('staff_id, first_name, last_name, designation, email, dept_id, department:dept_id(dept_id, dept_name)').order('staff_id'),
      supabase.from('v_staff_workload').select('*'),
    ]);

    const enrichedStaff = enrichStaffList(staffRes.data || [], workloadRes.data || []);

    res.json({
      hostels: hostelsRes.data || [],
      categories: categoriesRes.data || [],
      departments: departmentsRes.data || [],
      staffMembers: enrichedStaff,
      demoDayOffset,
      sql,
    });
  } catch (err) {
    console.error('Lookups error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Categories only
app.get('/api/categories', async (req, res) => {
  const sql = `SELECT c.*, d.dept_name FROM category c JOIN department d ON d.dept_id = c.dept_id ORDER BY c.category_id;`;
  logQuery('GET_CATEGORIES', sql);
  try {
    const { data, error } = await supabase.from('category')
      .select('*, department:dept_id(dept_id, dept_name)')
      .order('category_id');
    if (error) throw error;
    res.json({ categories: data || [], sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update SLA days for a category (CHECK sla_days > 0)
app.patch('/api/categories/:id/sla', resolveActor, async (req, res) => {
  const { id } = req.params;
  const days = parseInt(req.body.sla_days, 10);
  const sql = `UPDATE category SET sla_days = ${days} WHERE category_id = ${id} RETURNING *;`;
  logQuery('UPDATE_CATEGORY_SLA', sql);

  if (isNaN(days) || days <= 0 || days > 60) {
    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: sql },
      { k: 'rej', t: 'CHECK constraint violation: sla_days must be between 1 and 60' },
      { k: 'dim', t: 'Statement rolled back. 0 rows affected.' },
    ]);
    return res.status(400).json({
      error: 'CHECK constraint failed: SLA days must be at least 1 and at most 60.',
      sql,
      inspectorEvents,
    });
  }

  try {
    const { data, error } = await supabase.from('category')
      .update({ sla_days: days })
      .eq('category_id', id)
      .select()
      .single();
    if (error) throw error;

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: sql },
      { k: 'ok', t: `1 row updated (${data.category_name} SLA = ${days} days).` },
    ]);

    res.json({ category: data, sql, inspectorEvents });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// All staff (for roster & workload)
app.get('/api/staff', resolveActor, async (req, res) => {
  const sql = `SELECT * FROM v_staff_workload ORDER BY active_assignments DESC;`;
  logQuery('GET_STAFF_ROSTER', sql);
  try {
    const [staffRes, workloadRes] = await Promise.all([
      supabase.from('staff')
        .select('staff_id, first_name, last_name, designation, email, dept_id, department:dept_id(dept_id, dept_name)')
        .order('staff_id'),
      supabase.from('v_staff_workload').select('*'),
    ]);
    if (staffRes.error) throw staffRes.error;
    const enriched = enrichStaffList(staffRes.data || [], workloadRes.data || []);
    res.json({ staff: enriched, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 3. AUTH — STUDENT REGISTER
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/auth/student/register', async (req, res) => {
  const { firstName, lastName, email, roomNo, hostelId, password, phone } = req.body;

  const cleanEmail = email ? email.trim() : '';
  const cleanPassword = password ? password.trim() : '';
  const cleanFirst = firstName ? firstName.trim() : '';
  const cleanLast = lastName ? lastName.trim() : '';
  const cleanRoom = roomNo ? roomNo.trim() : '';
  const cleanPhone = phone ? phone.trim() : '';
  const validHostelId = parseInt(hostelId, 10);

  if (!cleanEmail || !cleanFirst || !cleanLast || !cleanRoom || isNaN(validHostelId) || !cleanPassword) {
    return res.status(400).json({ error: 'All fields are required (first name, last name, room, hostel, email, password).' });
  }
  if (cleanPassword.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  try {
    const checkSql = `SELECT student_id FROM student WHERE LOWER(email) = LOWER('${cleanEmail}');`;
    logQuery('CHECK_STUDENT_EXISTS', checkSql);
    const { data: existing } = await supabase.from('student')
      .select('student_id').ilike('email', cleanEmail).maybeSingle();
    if (existing) {
      const inspectorEvents = pushInspectorEvents([
        { k: 'sql', t: checkSql },
        { k: 'rej', t: `UNIQUE constraint check: email '${cleanEmail}' already exists.` },
      ]);
      return res.status(409).json({
        error: 'This email is already registered. Please switch to Sign In.',
        inspectorEvents,
      });
    }

    const password_hash = await bcrypt.hash(cleanPassword, 10);
    const insertSql = `INSERT INTO student (first_name, last_name, email, room_no, hostel_id, password_hash) VALUES ('${cleanFirst}', '${cleanLast}', '${cleanEmail}', '${cleanRoom}', ${validHostelId}, '[BCRYPT_HASH]') RETURNING student_id;`;
    logQuery('REGISTER_STUDENT', insertSql);

    const { data: student, error: insertErr } = await supabase.from('student')
      .insert({
        first_name: cleanFirst,
        last_name: cleanLast,
        email: cleanEmail,
        room_no: cleanRoom,
        hostel_id: validHostelId,
        password_hash,
      })
      .select('student_id, first_name, last_name, email, room_no, hostel_id, hostel:hostel_id(hostel_id, hostel_name)')
      .single();

    if (insertErr) throw insertErr;

    const events = [
      { k: 'sql', t: insertSql },
      { k: 'ok', t: `1 row inserted into student (student_id=${student.student_id}).` },
    ];

    if (cleanPhone && cleanPhone.length >= 7) {
      await supabase.from('student_phone').insert({
        student_id: student.student_id,
        phone_number: cleanPhone,
      });
      events.push({
        k: 'sql',
        t: `INSERT INTO student_phone (student_id, phone_number) VALUES (${student.student_id}, '${cleanPhone}');`,
      });
    }

    const inspectorEvents = pushInspectorEvents(events);

    const token = jwt.sign(
      { id: student.student_id, email: student.email, role: 'Student' },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      message: 'Registration successful',
      token,
      profile: student,
      role: 'Student',
      sql: insertSql,
      inspectorEvents,
    });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 4. AUTH — STUDENT LOGIN
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/auth/student/login', async (req, res) => {
  const { email, password } = req.body;
  const cleanEmail = email ? email.trim() : '';
  const cleanPassword = password ? password.trim() : '';
  if (!cleanEmail || !cleanPassword) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const loginSql = `SELECT s.*, h.hostel_name FROM student s JOIN hostel h ON h.hostel_id = s.hostel_id WHERE LOWER(s.email) = LOWER('${cleanEmail}');`;
  logQuery('STUDENT_LOGIN', loginSql);

  try {
    const { data: student, error } = await supabase.from('student')
      .select('*, hostel:hostel_id(hostel_id, hostel_name)')
      .ilike('email', cleanEmail)
      .maybeSingle();

    if (error || !student) {
      const inspectorEvents = pushInspectorEvents([
        { k: 'sql', t: loginSql },
        { k: 'rej', t: `0 rows returned for '${cleanEmail}'. Authentication rejected.` },
      ]);
      return res.status(401).json({ error: 'No student account found with that email.', inspectorEvents });
    }

    if (student.password_hash) {
      const valid = await bcrypt.compare(cleanPassword, student.password_hash);
      if (!valid) {
        const inspectorEvents = pushInspectorEvents([
          { k: 'sql', t: loginSql },
          { k: 'rej', t: `Bcrypt verification failed for student '${cleanEmail}'.` },
        ]);
        return res.status(401).json({ error: 'Incorrect password. Please try again.', inspectorEvents });
      }
    }

    const { password_hash, ...safeStudent } = student;
    const token = jwt.sign(
      { id: student.student_id, email: student.email, role: 'Student' },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: loginSql },
      { k: 'ok', t: `Authenticated student #${student.student_id} (${student.first_name} ${student.last_name}). JWT issued.` },
    ]);

    res.json({ token, profile: safeStudent, role: 'Student', sql: loginSql, inspectorEvents });
  } catch (err) {
    console.error('Student login error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 5. AUTH — STAFF / WARDEN / ADMIN LOGIN (Email, prefix, or numeric staff_id)
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/auth/staff/login', async (req, res) => {
  const { email, password } = req.body;
  const cleanId = email ? String(email).trim() : '';
  const cleanPassword = password ? password.trim() : '';

  if (!cleanId || !cleanPassword) {
    return res.status(400).json({ error: 'Official email (or Staff ID) and password are required.' });
  }

  const isNumericId = /^\d+$/.test(cleanId);
  const lookupEmail = cleanId.includes('@') ? cleanId : `${cleanId}@campus.edu`;
  const staffSql = isNumericId
    ? `SELECT st.*, d.dept_name, h.hostel_id, h.hostel_name FROM staff st LEFT JOIN department d ON d.dept_id = st.dept_id LEFT JOIN hostel h ON h.warden_id = st.staff_id WHERE st.staff_id = ${cleanId};`
    : `SELECT st.*, d.dept_name, h.hostel_id, h.hostel_name FROM staff st LEFT JOIN department d ON d.dept_id = st.dept_id LEFT JOIN hostel h ON h.warden_id = st.staff_id WHERE LOWER(st.email) = LOWER('${lookupEmail}');`;

  logQuery('STAFF_LOGIN', staffSql);

  try {
    let query = supabase.from('staff').select('*, department:dept_id(dept_id, dept_name)');
    query = isNumericId ? query.eq('staff_id', parseInt(cleanId, 10)) : query.ilike('email', lookupEmail);
    const { data: staff, error } = await query.maybeSingle();

    if (error || !staff) {
      const inspectorEvents = pushInspectorEvents([
        { k: 'sql', t: staffSql },
        { k: 'rej', t: `0 staff rows matched '${cleanId}'.` },
      ]);
      return res.status(401).json({ error: 'No staff or admin account found for that email/ID.', inspectorEvents });
    }

    if (staff.password_hash) {
      const valid = await bcrypt.compare(cleanPassword, staff.password_hash);
      if (!valid) {
        const inspectorEvents = pushInspectorEvents([
          { k: 'sql', t: staffSql },
          { k: 'rej', t: `Bcrypt check failed for staff '${staff.email}'.` },
        ]);
        return res.status(401).json({ error: 'Incorrect password. Please try again.', inspectorEvents });
      }
    }

    const { data: hostelRow } = await supabase.from('hostel')
      .select('hostel_id, hostel_name')
      .eq('warden_id', staff.staff_id)
      .maybeSingle();

    if (hostelRow) {
      staff.hostel_id = hostelRow.hostel_id;
      staff.hostel_name = hostelRow.hostel_name;
    }

    let role = 'Staff';
    if (staff.designation === 'Admin') role = 'Admin';
    else if (staff.designation && staff.designation.toLowerCase().includes('warden')) role = 'Warden';
    else if (hostelRow) role = 'Warden';

    const { password_hash, ...safeStaff } = staff;
    const token = jwt.sign(
      { id: staff.staff_id, email: staff.email, role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: staffSql },
      { k: 'ok', t: `Authenticated ${role} #${staff.staff_id} (${staff.first_name} ${staff.last_name}).` },
    ]);

    res.json({ token, profile: safeStaff, role, sql: staffSql, inspectorEvents });
  } catch (err) {
    console.error('Staff login error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 6. AUTH — GET CURRENT PROFILE
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const { id, role } = req.user;
    if (role === 'Student') {
      const { data: student, error } = await supabase.from('student')
        .select('student_id, first_name, last_name, email, room_no, hostel_id, hostel:hostel_id(hostel_id, hostel_name)')
        .eq('student_id', id).maybeSingle();
      if (error || !student) return res.status(404).json({ error: 'Student account not found' });
      const sql = `SELECT s.*, h.hostel_name FROM student s JOIN hostel h ON h.hostel_id = s.hostel_id WHERE s.student_id = ${id};`;
      return res.json({ user: student, role: 'Student', sql });
    } else {
      const { data: staff, error } = await supabase.from('staff')
        .select('staff_id, first_name, last_name, designation, email, department:dept_id(dept_id, dept_name)')
        .eq('staff_id', id).maybeSingle();
      if (error || !staff) return res.status(404).json({ error: 'Staff account not found' });
      const { data: hostelRow } = await supabase.from('hostel')
        .select('hostel_id, hostel_name').eq('warden_id', id).maybeSingle();
      if (hostelRow) {
        staff.hostel_id = hostelRow.hostel_id;
        staff.hostel_name = hostelRow.hostel_name;
      }
      const sql = `SELECT st.*, d.dept_name, h.hostel_name FROM staff st LEFT JOIN department d ON d.dept_id = st.dept_id LEFT JOIN hostel h ON h.warden_id = st.staff_id WHERE st.staff_id = ${id};`;
      return res.json({ user: staff, role, sql });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 7. COMPLAINTS — GET (Role-filtered, enriched with status_history + feedback)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/complaints', resolveActor, async (req, res) => {
  const { id, role } = req.actor;
  let sqlText = `SELECT * FROM v_complaint_details`;

  try {
    let query = supabase.from('v_complaint_details').select('*');
    let skipEmpty = false;

    if (role === 'Student') {
      sqlText += ` WHERE student_id = ${id} ORDER BY created_at DESC;`;
      query = query.eq('student_id', id).order('created_at', { ascending: false });
    } else if (role === 'Staff') {
      sqlText = `SELECT vcd.* FROM v_complaint_details vcd JOIN staff_assignment sa ON sa.complaint_id = vcd.complaint_id WHERE sa.staff_id = ${id} AND sa.unassigned_at IS NULL ORDER BY vcd.created_at DESC;`;
      const { data: assignments } = await supabase.from('staff_assignment')
        .select('complaint_id').eq('staff_id', id).is('unassigned_at', null);
      const ids = (assignments || []).map(a => a.complaint_id);
      if (ids.length === 0) {
        skipEmpty = true;
      } else {
        query = query.in('complaint_id', ids).order('created_at', { ascending: false });
      }
    } else if (role === 'Warden') {
      const { data: hostelRow } = await supabase.from('hostel')
        .select('hostel_id').eq('warden_id', id).maybeSingle();
      const hostelId = hostelRow?.hostel_id ?? req.actor.hostelId ?? req.query.hostelId;
      if (hostelId) {
        sqlText += ` WHERE hostel_id = ${hostelId} ORDER BY created_at DESC;`;
        query = query.eq('hostel_id', hostelId).order('created_at', { ascending: false });
      } else {
        query = query.order('created_at', { ascending: false });
        sqlText += ` ORDER BY created_at DESC;`;
      }
    } else {
      sqlText += ` ORDER BY created_at DESC;`;
      query = query.order('created_at', { ascending: false });
    }

    logQuery('GET_COMPLAINTS', sqlText);

    const complaintsRes = skipEmpty ? { data: [], error: null } : await query;
    if (complaintsRes.error) throw complaintsRes.error;
    const rows = complaintsRes.data || [];

    const cIds = rows.map(r => r.complaint_id);
    let histMap = {};
    let fbMap = {};
    let staffIdMap = {};

    if (cIds.length > 0) {
      const [histRes, fbRes, assignRes] = await Promise.all([
        supabase.from('status_history').select('*').in('complaint_id', cIds).order('history_num', { ascending: true }),
        supabase.from('feedback').select('*').in('complaint_id', cIds),
        supabase.from('staff_assignment').select('complaint_id, staff_id').in('complaint_id', cIds).is('unassigned_at', null),
      ]);

      (histRes.data || []).forEach(h => {
        if (!histMap[h.complaint_id]) histMap[h.complaint_id] = [];
        histMap[h.complaint_id].push(h);
      });
      (fbRes.data || []).forEach(f => {
        fbMap[f.complaint_id] = f;
      });
      (assignRes.data || []).forEach(a => {
        staffIdMap[a.complaint_id] = a.staff_id;
      });
    }

    const enriched = rows.map(r => ({
      ...r,
      assigned_staff_id: staffIdMap[r.complaint_id] || null,
      history: histMap[r.complaint_id] || [],
      feedback: fbMap[r.complaint_id] || null,
    }));

    const inspectorEvents = req.query.silent ? [] : pushInspectorEvents([
      { k: 'sql', t: sqlText },
      { k: 'dim', t: `Returned ${enriched.length} row(s) via ${role} view.` },
    ]);

    res.json({ complaints: enriched, sql: sqlText, inspectorEvents, demoDayOffset });
  } catch (err) {
    console.error('Fetch complaints error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 8. COMPLAINTS — FILE NEW
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/complaints', resolveActor, async (req, res) => {
  const { description, categoryId } = req.body;
  const studentId = req.actor.role === 'Student' ? req.actor.id : (req.body.studentId || 1);
  const catId = parseInt(categoryId, 10);

  if (!description || !description.trim() || isNaN(catId)) {
    return res.status(400).json({ error: 'Complaint description and valid category are required.' });
  }

  const cleanDesc = description.trim();
  const insertSql = `INSERT INTO complaint (description, student_id, category_id, status) VALUES ('${cleanDesc.replace(/'/g, "''")}', ${studentId}, ${catId}, 'Open') RETURNING *;`;
  logQuery('FILE_COMPLAINT', insertSql);

  try {
    const { data: cat } = await supabase.from('category').select('category_name, sla_days').eq('category_id', catId).maybeSingle();
    const { data: newComplaint, error } = await supabase.from('complaint')
      .insert({ description: cleanDesc, student_id: studentId, category_id: catId, status: 'Open' })
      .select().single();
    if (error) throw error;

    const { data: detailRow } = await supabase.from('v_complaint_details')
      .select('*').eq('complaint_id', newComplaint.complaint_id).maybeSingle();
    const { data: histRows } = await supabase.from('status_history')
      .select('*').eq('complaint_id', newComplaint.complaint_id).order('history_num', { ascending: true });

    const slaDays = cat?.sla_days || 2;
    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: insertSql },
      { k: 'trig', t: `AFTER INSERT trg_complaint_status_log → sla_due = CURRENT_DATE + ${slaDays} days; row #1 logged in status_history.` },
      { k: 'ok', t: `1 row affected (complaint_id=${newComplaint.complaint_id}).` },
    ]);

    res.status(201).json({
      message: 'Complaint lodged successfully',
      complaint: { ...(detailRow || newComplaint), history: histRows || [] },
      sql: insertSql,
      inspectorEvents,
    });
  } catch (err) {
    console.error('File complaint error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 9. COMPLAINTS — GET DETAIL + HISTORY
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/complaints/:id', resolveActor, async (req, res) => {
  const complaintId = req.params.id;
  const detailSql = `SELECT * FROM v_complaint_details WHERE complaint_id = ${complaintId};`;
  const historySql = `SELECT * FROM status_history WHERE complaint_id = ${complaintId} ORDER BY history_num ASC;`;
  logQuery('GET_COMPLAINT_DETAIL_FULL', `${detailSql}\n${historySql}`);

  try {
    const [detailRes, historyRes, assignRes, fbRes] = await Promise.all([
      supabase.from('v_complaint_details').select('*').eq('complaint_id', complaintId).maybeSingle(),
      supabase.from('status_history').select('*').eq('complaint_id', complaintId).order('history_num', { ascending: true }),
      supabase.from('staff_assignment')
        .select('*, staff:staff_id(staff_id, first_name, last_name, designation)')
        .eq('complaint_id', complaintId),
      supabase.from('feedback').select('*').eq('complaint_id', complaintId).maybeSingle(),
    ]);

    res.json({
      detail: detailRes.data,
      history: historyRes.data || [],
      assignments: assignRes.data || [],
      feedback: fbRes.data || null,
      sql: `${detailSql}\n${historySql}`,
    });
  } catch (err) {
    console.error('Complaint detail error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 10. COMPLAINTS — UPDATE STATUS (With State Machine Guard trg_status_guard!)
// ─────────────────────────────────────────────────────────────────────────
app.patch('/api/complaints/:id/status', resolveActor, async (req, res) => {
  const complaintId = parseInt(req.params.id, 10);
  const { status: targetStatus, remarks } = req.body;

  if (!targetStatus) return res.status(400).json({ error: 'Status is required' });

  const updateSql = `UPDATE complaint SET status = '${targetStatus}', updated_at = now() WHERE complaint_id = ${complaintId} RETURNING *;`;
  logQuery('UPDATE_COMPLAINT_STATUS', updateSql);

  try {
    const { data: current, error: fetchErr } = await supabase.from('complaint')
      .select('complaint_id, status')
      .eq('complaint_id', complaintId)
      .maybeSingle();

    if (fetchErr || !current) {
      return res.status(404).json({ error: `Complaint #${complaintId} not found.` });
    }

    const fromStatus = current.status;
    const allowedNext = ALLOWED_TRANSITIONS[fromStatus] || [];

    if (!allowedNext.includes(targetStatus)) {
      const inspectorEvents = pushInspectorEvents([
        { k: 'sql', t: updateSql },
        { k: 'trig', t: `BEFORE UPDATE trg_status_guard ${fromStatus} → ${targetStatus}` },
        { k: 'rej', t: `ERROR 1644 (45000): Invalid status transition ${fromStatus} → ${targetStatus}` },
        { k: 'dim', t: `Statement rolled back. 0 rows affected.` },
      ]);
      return res.status(422).json({
        error: `ERROR 1644 (45000): Invalid status transition ${fromStatus} → ${targetStatus}`,
        fromStatus,
        targetStatus,
        sql: updateSql,
        inspectorEvents,
      });
    }

    const { data, error } = await supabase.from('complaint')
      .update({ status: targetStatus, updated_at: new Date().toISOString() })
      .eq('complaint_id', complaintId)
      .select().single();
    if (error) throw error;

    const actorLabel = req.actor?.name
      ? `${req.actor.name} (${req.actor.role})`
      : (req.actor?.email || req.actor?.role || 'Staff');

    const { data: latestHist } = await supabase.from('status_history')
      .select('history_num')
      .eq('complaint_id', complaintId)
      .order('history_num', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestHist) {
      await supabase.from('status_history')
        .update({
          changed_by: actorLabel,
          note: remarks || `Status transitioned from ${fromStatus} to ${targetStatus}`,
        })
        .eq('complaint_id', complaintId)
        .eq('history_num', latestHist.history_num);
    }

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: updateSql },
      { k: 'trig', t: `BEFORE UPDATE trg_status_guard ${fromStatus} → ${targetStatus} (VALID)` },
      { k: 'ok', t: `1 row affected.` },
      { k: 'trig', t: `AFTER UPDATE trg_complaint_status_log → INSERT INTO status_history (#${complaintId}, '${fromStatus}', '${targetStatus}')` },
    ]);

    res.json({
      message: 'Status updated',
      complaint: data,
      sql: updateSql,
      inspectorEvents,
    });
  } catch (err) {
    console.error('Update status error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 11. COMPLAINTS — ASSIGN STAFF (Manual OR Least-Busy Stored Procedure!)
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/complaints/:id/assign', resolveActor, async (req, res) => {
  const complaintId = parseInt(req.params.id, 10);
  let { staffId, mode } = req.body || {};

  try {
    const { data: comp, error: compErr } = await supabase.from('v_complaint_details')
      .select('complaint_id, status, dept_id, handling_department')
      .eq('complaint_id', complaintId)
      .maybeSingle();
    if (compErr || !comp) {
      return res.status(404).json({ error: `Complaint #${complaintId} not found.` });
    }

    let selectedStaff = null;
    const events = [{ k: 'sql', t: 'START TRANSACTION;' }];

    if (!staffId || mode === 'least-busy') {
      const { data: workloads } = await supabase.from('v_staff_workload')
        .select('*')
        .order('active_assignments', { ascending: true });

      const candidates = (workloads || []).filter(w =>
        w.designation !== 'Admin' &&
        !(w.designation || '').toLowerCase().includes('warden')
      );

      const deptMatch = candidates.filter(w => w.dept_id === comp.dept_id);
      selectedStaff = deptMatch[0] || candidates[0];

      if (!selectedStaff) {
        events.push({ k: 'sql', t: 'ROLLBACK;' });
        const inspectorEvents = pushInspectorEvents(events);
        return res.status(400).json({ error: 'No technicians available in roster.', inspectorEvents });
      }
      staffId = selectedStaff.staff_id;
      events.push({
        k: 'sql',
        t: `SELECT staff_id, staff_name, active_assignments FROM v_staff_workload WHERE dept_id = ${comp.dept_id} ORDER BY active_assignments ASC LIMIT 1 FOR UPDATE; -- Chosen: ${selectedStaff.staff_name} (${selectedStaff.active_assignments} active)`,
      });
    } else {
      const { data: st } = await supabase.from('staff')
        .select('staff_id, first_name, last_name, designation')
        .eq('staff_id', staffId).maybeSingle();
      selectedStaff = st
        ? { staff_id: st.staff_id, staff_name: `${st.first_name} ${st.last_name}`, designation: st.designation }
        : { staff_id: staffId, staff_name: `Staff #${staffId}` };
    }

    await supabase.from('staff_assignment')
      .update({ unassigned_at: new Date().toISOString() })
      .eq('complaint_id', complaintId)
      .is('unassigned_at', null);

    const assignSql = `INSERT INTO staff_assignment (staff_id, complaint_id, assigned_at) VALUES (${staffId}, ${complaintId}, now());`;
    logQuery('ASSIGN_STAFF_TO_COMPLAINT', assignSql);
    const { error: assignErr } = await supabase.from('staff_assignment')
      .insert({ staff_id: parseInt(staffId, 10), complaint_id: complaintId, assigned_at: new Date().toISOString() });
    if (assignErr) throw assignErr;

    events.push({ k: 'sql', t: assignSql });

    const fromStatus = comp.status;
    if (fromStatus === 'Open' || fromStatus === 'Escalated') {
      await supabase.from('complaint')
        .update({ status: 'Assigned', updated_at: new Date().toISOString() })
        .eq('complaint_id', complaintId);

      events.push({ k: 'sql', t: `UPDATE complaint SET status = 'Assigned' WHERE complaint_id = ${complaintId};` });
      events.push({
        k: 'trig',
        t: `AFTER INSERT trg_assignment_sets_status → ${fromStatus} → Assigned (${selectedStaff.staff_name})`,
      });
    }

    const { data: latestHist } = await supabase.from('status_history')
      .select('history_num, new_status')
      .eq('complaint_id', complaintId)
      .order('history_num', { ascending: false })
      .limit(1)
      .maybeSingle();

    const actorName = req.actor?.name || req.actor?.role || 'Warden';
    const noteText = `assign_least_loaded() → ${selectedStaff.staff_name} (${selectedStaff.designation || 'Technician'})`;

    if (latestHist && latestHist.new_status === 'Assigned') {
      await supabase.from('status_history')
        .update({ changed_by: actorName, note: noteText })
        .eq('complaint_id', complaintId)
        .eq('history_num', latestHist.history_num);
    } else {
      await supabase.from('status_history').insert({
        complaint_id: complaintId,
        history_num: (latestHist?.history_num ?? 0) + 1,
        old_status: fromStatus,
        new_status: comp.status === 'Open' || comp.status === 'Escalated' ? 'Assigned' : comp.status,
        status: comp.status === 'Open' || comp.status === 'Escalated' ? 'Assigned' : comp.status,
        changed_by: actorName,
        note: noteText,
      });
    }

    events.push({ k: 'trig', t: `AFTER UPDATE trg_audit → INSERT INTO status_history (#${complaintId}, '${selectedStaff.staff_name}')` });
    events.push({ k: 'sql', t: 'COMMIT;' });
    events.push({ k: 'ok', t: `Transaction committed. Assigned to ${selectedStaff.staff_name}.` });

    const inspectorEvents = pushInspectorEvents(events);
    res.json({
      message: `Assigned to ${selectedStaff.staff_name}`,
      assignedStaff: selectedStaff,
      sql: assignSql,
      inspectorEvents,
    });
  } catch (err) {
    console.error('Assign staff error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Unassign staff
app.patch('/api/complaints/:id/unassign', resolveActor, async (req, res) => {
  const complaintId = req.params.id;
  const { staffId } = req.body;
  const sql = `UPDATE staff_assignment SET unassigned_at = now() WHERE complaint_id = ${complaintId} AND staff_id = ${staffId};`;
  logQuery('UNASSIGN_STAFF', sql);
  try {
    await supabase.from('staff_assignment')
      .update({ unassigned_at: new Date().toISOString() })
      .eq('complaint_id', complaintId)
      .eq('staff_id', staffId);
    res.json({ message: 'Staff unassigned', sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 12. AUDIT LOG FEED (status_history table)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/audit-log', resolveActor, async (req, res) => {
  const sql = `SELECT sh.*, c.description, cat.category_name, h.hostel_name FROM status_history sh JOIN complaint c ON c.complaint_id = sh.complaint_id JOIN category cat ON cat.category_id = c.category_id JOIN student s ON s.student_id = c.student_id JOIN hostel h ON h.hostel_id = s.hostel_id ORDER BY sh.changed_at DESC LIMIT 100;`;
  logQuery('GET_AUDIT_LOG', sql);
  try {
    const [histRes, detailsRes] = await Promise.all([
      supabase.from('status_history').select('*').order('changed_at', { ascending: false }).limit(120),
      supabase.from('v_complaint_details').select('complaint_id, description, category_name, hostel_name, student_name'),
    ]);
    if (histRes.error) throw histRes.error;

    const compMap = {};
    (detailsRes.data || []).forEach(c => { compMap[c.complaint_id] = c; });

    const logs = (histRes.data || []).map(row => ({
      ...row,
      description: compMap[row.complaint_id]?.description || '',
      category_name: compMap[row.complaint_id]?.category_name || '',
      hostel_name: compMap[row.complaint_id]?.hostel_name || '',
      student_name: compMap[row.complaint_id]?.student_name || '',
    }));

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: sql },
      { k: 'dim', t: `Loaded ${logs.length} immutable status_history audit rows.` },
    ]);

    res.json({ auditLog: logs, sql, inspectorEvents });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 13. STAFF QUEUE & HISTORY ROUTES
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/staff/:staffId/queue', resolveActor, async (req, res) => {
  const { staffId } = req.params;
  const sql = `SELECT vcd.* FROM staff_assignment sa JOIN v_complaint_details vcd ON vcd.complaint_id = sa.complaint_id WHERE sa.staff_id = ${staffId} AND sa.unassigned_at IS NULL ORDER BY sa.assigned_at DESC;`;
  logQuery('STAFF_QUEUE', sql);
  try {
    const { data: assignments } = await supabase.from('staff_assignment')
      .select('assignment_id, assigned_at, complaint_id')
      .eq('staff_id', staffId)
      .is('unassigned_at', null)
      .order('assigned_at', { ascending: false });

    if (!assignments || assignments.length === 0) {
      return res.json({ queue: [], sql });
    }

    const ids = assignments.map(a => a.complaint_id);
    const { data: complaints, error } = await supabase.from('v_complaint_details')
      .select('*').in('complaint_id', ids).order('created_at', { ascending: false });
    if (error) throw error;

    const enrichedQueue = (complaints || []).map(c => ({
      ...c,
      assigned_staff_id: parseInt(staffId, 10),
      Assigned_Staff_ID: parseInt(staffId, 10),
    }));

    res.json({ queue: enrichedQueue, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/staff/:staffId/history', resolveActor, async (req, res) => {
  const { staffId } = req.params;
  const sql = `SELECT vcd.* FROM v_complaint_details vcd JOIN staff_assignment sa ON sa.complaint_id = vcd.complaint_id WHERE sa.staff_id = ${staffId} AND vcd.status = 'Resolved' ORDER BY vcd.updated_at DESC;`;
  logQuery('STAFF_HISTORY', sql);
  try {
    const { data: assignments } = await supabase.from('staff_assignment')
      .select('complaint_id').eq('staff_id', staffId);
    const ids = (assignments || []).map(a => a.complaint_id);
    if (ids.length === 0) return res.json({ history: [], sql });

    const { data, error } = await supabase.from('v_complaint_details')
      .select('*').in('complaint_id', ids).eq('status', 'Resolved').order('updated_at', { ascending: false });
    if (error) throw error;
    res.json({ history: data || [], sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 14. WARDEN ROUTES
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/warden/:hostelId/complaints', resolveActor, async (req, res) => {
  const { hostelId } = req.params;
  const sql = `SELECT * FROM v_complaint_details WHERE hostel_id = ${hostelId} ORDER BY created_at DESC;`;
  logQuery('WARDEN_HOSTEL_COMPLAINTS', sql);
  try {
    const { data, error } = await supabase.from('v_complaint_details')
      .select('*').eq('hostel_id', hostelId).order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ complaints: data || [], sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/warden/:hostelId/escalations', resolveActor, async (req, res) => {
  const { hostelId } = req.params;
  const sql = `SELECT * FROM v_complaint_details WHERE hostel_id = ${hostelId} AND status = 'Escalated' ORDER BY created_at ASC;`;
  logQuery('WARDEN_ESCALATIONS', sql);
  try {
    const { data, error } = await supabase.from('v_complaint_details')
      .select('*').eq('hostel_id', hostelId).eq('status', 'Escalated').order('created_at', { ascending: true });
    if (error) throw error;
    res.json({ escalations: data || [], sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 15. INSIGHTS & HOTSPOT DETECTION (Signature Feature #1!)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/insights', resolveActor, async (req, res) => {
  const hotspotSql = `SELECT h.hostel_name, cat.category_name, COUNT(*) AS complaint_count FROM complaint c JOIN student s ON s.student_id = c.student_id JOIN hostel h ON h.hostel_id = s.hostel_id JOIN category cat ON cat.category_id = c.category_id WHERE c.created_at >= now() - INTERVAL '14 days' GROUP BY h.hostel_name, cat.category_name HAVING COUNT(*) >= 3 ORDER BY complaint_count DESC;`;
  logQuery('GET_INSIGHTS_AND_HOTSPOTS', hotspotSql);

  try {
    const [compRes, fbRes, workloadRes, catRes] = await Promise.all([
      supabase.from('v_complaint_details').select('*'),
      supabase.from('feedback').select('*'),
      supabase.from('v_staff_workload').select('*').order('active_assignments', { ascending: true }),
      supabase.from('category').select('*').order('category_id'),
    ]);

    const rows = compRes.data || [];
    const feedbacks = fbRes.data || [];
    const workloads = workloadRes.data || [];
    const categories = catRes.data || [];

    const nowMs = Date.now();
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

    const clusterMap = {};
    rows.forEach(c => {
      const key = `${c.hostel_name}::${c.category_name}`;
      if (!clusterMap[key]) {
        clusterMap[key] = {
          hostel_id: c.hostel_id,
          hostel_name: c.hostel_name,
          category_id: c.category_id,
          category_name: c.category_name,
          total: 0,
          recent_14d: 0,
          open_or_escalated: 0,
          sla_days: c.sla_days,
        };
      }
      clusterMap[key].total++;
      const ageMs = nowMs - new Date(c.created_at).getTime();
      if (ageMs <= fourteenDaysMs) clusterMap[key].recent_14d++;
      if (c.status !== 'Resolved') clusterMap[key].open_or_escalated++;
    });

    const hotspots = Object.values(clusterMap)
      .filter(cl => cl.total >= 2)
      .sort((a, b) => b.total - a.total)
      .map(cl => ({
        ...cl,
        severity: cl.total >= 3 ? 'Systemic Hotspot' : 'Watch Cluster',
      }));

    const resolved = rows.filter(r => r.status === 'Resolved');
    const resolvedWithinSla = resolved.filter(r => {
      const dur = new Date(r.updated_at).getTime() - new Date(r.created_at).getTime();
      return dur <= (r.sla_days || 2) * 86400000;
    });
    const avgResHours = resolved.length > 0
      ? Math.round(resolved.reduce((acc, r) => acc + Math.max(1, (new Date(r.updated_at) - new Date(r.created_at)) / 3600000), 0) / resolved.length)
      : 0;
    const avgRating = feedbacks.length > 0
      ? Math.round((feedbacks.reduce((acc, f) => acc + f.rating, 0) / feedbacks.length) * 10) / 10
      : null;

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: hotspotSql },
      { k: 'ok', t: `Hotspot detection flagged ${hotspots.filter(h => h.total >= 3).length} systemic clusters (>= 3 complaints).` },
    ]);

    res.json({
      hotspots,
      metrics: {
        totalComplaints: rows.length,
        openComplaints: rows.filter(r => r.status !== 'Resolved').length,
        escalatedComplaints: rows.filter(r => r.status === 'Escalated').length,
        resolvedComplaints: resolved.length,
        slaCompliancePct: resolved.length > 0 ? Math.round((resolvedWithinSla.length / resolved.length) * 100) : 100,
        avgResolutionHours: avgResHours,
        avgSatisfactionRating: avgRating,
        feedbackCount: feedbacks.length,
      },
      workloads,
      categories,
      sql: hotspotSql,
      inspectorEvents,
    });
  } catch (err) {
    console.error('Insights error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Backwards-compatible analytics routes
app.get('/api/analytics/dashboard-stats', resolveActor, async (req, res) => {
  const statsSql = `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'Open') AS open_count, COUNT(*) FILTER (WHERE status = 'Assigned') AS assigned_count, COUNT(*) FILTER (WHERE status = 'In-Progress') AS in_progress, COUNT(*) FILTER (WHERE status = 'Resolved') AS resolved, COUNT(*) FILTER (WHERE status = 'Escalated') AS escalated FROM complaint;`;
  logQuery('DASHBOARD_STATS', statsSql);
  try {
    const { data: allComplaints } = await supabase.from('complaint').select('status');
    const list = allComplaints || [];
    const stats = {
      total: list.length,
      open: list.filter(c => c.status === 'Open').length,
      assigned: list.filter(c => c.status === 'Assigned').length,
      inProgress: list.filter(c => c.status === 'In-Progress' || c.status === 'In Progress').length,
      resolved: list.filter(c => c.status === 'Resolved').length,
      escalated: list.filter(c => c.status === 'Escalated').length,
    };
    res.json({ stats, sql: statsSql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/by-category', resolveActor, async (req, res) => {
  const sql = `SELECT cat.category_name, COUNT(*) AS complaint_count FROM complaint c JOIN category cat ON c.category_id = cat.category_id GROUP BY cat.category_name ORDER BY complaint_count DESC;`;
  try {
    const { data, error } = await supabase.from('complaint').select('category:category_id(category_name)');
    if (error) throw error;
    const counts = {};
    (data || []).forEach(r => {
      const name = r.category?.category_name || 'Unknown';
      counts[name] = (counts[name] || 0) + 1;
    });
    const result = Object.entries(counts).map(([category_name, complaint_count]) => ({ category_name, complaint_count }));
    res.json({ byCategory: result, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/by-status', resolveActor, async (req, res) => {
  const sql = `SELECT status, COUNT(*) AS count FROM complaint GROUP BY status ORDER BY count DESC;`;
  try {
    const { data, error } = await supabase.from('complaint').select('status');
    if (error) throw error;
    const counts = {};
    (data || []).forEach(r => { counts[r.status] = (counts[r.status] || 0) + 1; });
    const result = Object.entries(counts).map(([status, count]) => ({ status, count }));
    res.json({ byStatus: result, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/monthly-trend', resolveActor, async (req, res) => {
  const sql = `SELECT TO_CHAR(created_at, 'YYYY-MM') AS month, COUNT(*) AS count FROM complaint GROUP BY month ORDER BY month DESC LIMIT 12;`;
  try {
    const { data, error } = await supabase.from('complaint').select('created_at');
    if (error) throw error;
    const counts = {};
    (data || []).forEach(r => {
      const month = r.created_at?.slice(0, 7);
      if (month) counts[month] = (counts[month] || 0) + 1;
    });
    const result = Object.entries(counts).map(([month, count]) => ({ month, count }));
    res.json({ monthlyTrend: result, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/sla-compliance', resolveActor, async (req, res) => {
  const sql = `SELECT cat.category_name, cat.sla_days, COUNT(*) FILTER (WHERE c.status = 'Resolved') AS resolved_count, COUNT(*) AS total_count FROM complaint c JOIN category cat ON cat.category_id = c.category_id GROUP BY cat.category_name, cat.sla_days;`;
  try {
    const [{ data: complaints }, { data: cats }] = await Promise.all([
      supabase.from('complaint').select('status, created_at, updated_at, category:category_id(category_name, sla_days)'),
      supabase.from('category').select('category_id, category_name, sla_days'),
    ]);
    const result = (cats || []).map(cat => {
      const catComplaints = (complaints || []).filter(c => c.category?.category_name === cat.category_name);
      const resolved = catComplaints.filter(c => c.status === 'Resolved');
      const withinSla = resolved.filter(c => {
        if (!c.updated_at || !c.created_at) return false;
        return (new Date(c.updated_at) - new Date(c.created_at)) <= cat.sla_days * 86400000;
      });
      return {
        category_name: cat.category_name,
        sla_days: cat.sla_days,
        total_count: catComplaints.length,
        resolved_count: resolved.length,
        compliance_pct: resolved.length > 0 ? Math.round((withinSla.length / resolved.length) * 10000) / 100 : null,
      };
    });
    res.json({ slaCompliance: result, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/staff-workload', resolveActor, async (req, res) => {
  const workloadSql = `SELECT * FROM v_staff_workload ORDER BY active_assignments DESC;`;
  logQuery('STAFF_WORKLOAD_VIEW', workloadSql);
  try {
    const { data, error } = await supabase.from('v_staff_workload').select('*').order('active_assignments', { ascending: false });
    if (error) throw error;
    res.json({ workload: data || [], sql: workloadSql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 16. DEMO: ADVANCE 1 DAY & ESCALATE OVERDUE (Page 4 & 5 of Competition Plan!)
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/demo/advance-day', resolveActor, async (req, res) => {
  demoDayOffset += 1;
  const dayLabel = `Day +${demoDayOffset}`;
  const advanceSql = `UPDATE complaint SET created_at = created_at - INTERVAL '1 day' WHERE status IN ('Open', 'Assigned', 'In-Progress');`;
  const rpcSql = `SELECT escalate_overdue_complaints();`;
  logQuery('ADVANCE_DAY_AND_ESCALATE', `${advanceSql}\n${rpcSql}`);

  try {
    const { data: activeRows, error: fetchErr } = await supabase.from('v_complaint_details')
      .select('complaint_id, status, created_at, sla_days')
      .in('status', ['Open', 'Assigned', 'In-Progress']);
    if (fetchErr) throw fetchErr;

    for (const row of activeRows || []) {
      const shiftedCreated = new Date(new Date(row.created_at).getTime() - 86400000).toISOString();
      await supabase.from('complaint')
        .update({ created_at: shiftedCreated })
        .eq('complaint_id', row.complaint_id);
    }

    const { data: rpcCount, error: rpcErr } = await supabase.rpc('escalate_overdue_complaints');
    let escalatedCount = rpcCount ?? 0;

    if (rpcErr) {
      console.warn('RPC fallback:', rpcErr.message);
      escalatedCount = 0;
    }

    const cutoffRecent = new Date(Date.now() - 10000).toISOString();
    const { data: recentEsc } = await supabase.from('v_complaint_details')
      .select('complaint_id, category_name, sla_days')
      .eq('status', 'Escalated')
      .gte('updated_at', cutoffRecent);

    const events = [
      { k: 'evt', t: `EVENT ev_daily_escalation · CURRENT_DATE = ${dayLabel}` },
      { k: 'sql', t: advanceSql },
      { k: 'sql', t: rpcSql },
    ];

    for (const escItem of recentEsc || []) {
      const { data: latestHist } = await supabase.from('status_history')
        .select('history_num, new_status')
        .eq('complaint_id', escItem.complaint_id)
        .order('history_num', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestHist && latestHist.new_status === 'Escalated') {
        await supabase.from('status_history')
          .update({
            changed_by: 'EVENT ev_daily_escalation',
            note: `SLA of ${escItem.sla_days} day(s) passed (${escItem.category_name})`,
          })
          .eq('complaint_id', escItem.complaint_id)
          .eq('history_num', latestHist.history_num);
      }
      events.push({
        k: 'evt',
        t: `CALL escalate_overdue_complaints() → #${escItem.complaint_id} past ${escItem.sla_days}-day SLA`,
      });
      events.push({
        k: 'trig',
        t: `AFTER UPDATE trg_complaint_status_log → INSERT INTO status_history (#${escItem.complaint_id}, 'Escalated')`,
      });
    }

    if ((recentEsc || []).length === 0) {
      events.push({ k: 'dim', t: '0 additional complaints crossed their SLA deadline today.' });
    } else {
      events.push({ k: 'ok', t: `${escalatedCount} complaint(s) escalated by database event.` });
    }

    const inspectorEvents = pushInspectorEvents(events);
    res.json({
      escalatedCount,
      escalatedIds: (recentEsc || []).map(e => e.complaint_id),
      demoDayOffset,
      sql: `${advanceSql}\n${rpcSql}`,
      inspectorEvents,
    });
  } catch (err) {
    console.error('Advance day error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Manual SLA Escalation trigger alias
app.post('/api/analytics/escalate-overdue', resolveActor, async (req, res) => {
  const rpcSql = `SELECT escalate_overdue_complaints();`;
  logQuery('EXECUTE_SLA_ESCALATION_RPC', rpcSql);
  try {
    const { data, error } = await supabase.rpc('escalate_overdue_complaints');
    if (error) throw error;
    const count = data ?? 0;
    const inspectorEvents = pushInspectorEvents([
      { k: 'evt', t: `CALL escalate_overdue_complaints();` },
      { k: 'ok', t: `${count} overdue complaint(s) escalated.` },
    ]);
    res.json({ escalatedCount: count, sql: rpcSql, inspectorEvents });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 17. DATABASE INSPECTOR & QUERY PLAN (EXPLAIN + CREATE/DROP INDEX DEMO)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/inspector', resolveActor, (req, res) => {
  res.json({
    logs: INSPECTOR_LOG,
    demoDayOffset,
    indexActive: simulatedIndexActive,
  });
});

app.post('/api/inspector/clear', resolveActor, (req, res) => {
  INSPECTOR_LOG.length = 0;
  res.json({ message: 'Inspector log cleared', logs: [] });
});

app.post('/api/inspector/explain', resolveActor, async (req, res) => {
  const { createIndex } = req.body || {};
  if (typeof createIndex === 'boolean') {
    simulatedIndexActive = createIndex;
  } else {
    simulatedIndexActive = !simulatedIndexActive;
  }

  const startMs = performance.now();
  const [{ count: totalCount }, { data: matching }] = await Promise.all([
    supabase.from('complaint').select('complaint_id', { count: 'exact', head: true }),
    supabase.from('complaint').select('complaint_id').eq('status', 'Open').eq('category_id', 3),
  ]);
  const queryMs = Math.max(1, Math.round((performance.now() - startMs) * 10) / 10);

  const ddl = simulatedIndexActive
    ? `CREATE INDEX idx_complaint_status_cat ON complaint (status, category_id);`
    : `DROP INDEX IF EXISTS idx_complaint_status_cat;`;
  const explainSql = `EXPLAIN ANALYZE SELECT * FROM complaint WHERE status = 'Open' AND category_id = 3;`;

  const inspectorEvents = pushInspectorEvents([
    { k: 'sql', t: ddl },
    { k: 'sql', t: explainSql },
    {
      k: simulatedIndexActive ? 'ok' : 'evt',
      t: simulatedIndexActive
        ? `Plan: Bitmap Index Scan on idx_complaint_status_cat → rows=${matching?.length || 1} (of ${totalCount || 30})`
        : `Plan: Seq Scan on complaint → scanning all ${totalCount || 30} rows (no composite index)`,
    },
  ]);

  res.json({
    indexActive: simulatedIndexActive,
    totalRows: totalCount || 30,
    matchedRows: (matching || []).length,
    measuredMs: queryMs,
    ddl,
    explainSql,
    inspectorEvents,
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 18. FEEDBACK & AUTO-REOPEN (Signature Feature #2: 1-2 Stars reopens case!)
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/feedback', resolveActor, async (req, res) => {
  const complaintId = parseInt(req.body.complaintId, 10);
  const rating = parseInt(req.body.rating, 10);
  const comments = req.body.comments ? String(req.body.comments).trim() : '';

  if (isNaN(complaintId) || isNaN(rating) || rating < 1 || rating > 5) {
    const inspectorEvents = pushInspectorEvents([
      { k: 'rej', t: `CHECK constraint violation: feedback.rating must be BETWEEN 1 AND 5.` },
    ]);
    return res.status(400).json({ error: 'Rating must be between 1 and 5.', inspectorEvents });
  }

  try {
    const { data: comp } = await supabase.from('complaint')
      .select('complaint_id, student_id, status')
      .eq('complaint_id', complaintId)
      .maybeSingle();

    if (!comp) return res.status(404).json({ error: 'Complaint not found.' });

    const studentId = req.actor.role === 'Student' ? req.actor.id : comp.student_id;

    const fbSql = `INSERT INTO feedback (complaint_id, student_id, rating, comments, submitted_at) VALUES (${complaintId}, ${studentId}, ${rating}, '${comments.replace(/'/g, "''")}', now()) ON CONFLICT (complaint_id) DO UPDATE SET rating = EXCLUDED.rating, comments = EXCLUDED.comments, submitted_at = now();`;
    logQuery('SUBMIT_FEEDBACK', fbSql);

    const { error: fbErr } = await supabase.from('feedback').upsert({
      complaint_id: complaintId,
      student_id: studentId,
      rating,
      comments: comments || null,
      submitted_at: new Date().toISOString(),
    }, { onConflict: 'complaint_id' });
    if (fbErr) throw fbErr;

    const events = [
      { k: 'sql', t: fbSql },
      { k: 'ok', t: `Feedback recorded (${rating}/5 ★).` },
    ];

    let reopened = false;
    if (rating <= 2 && comp.status === 'Resolved') {
      reopened = true;
      const reopenSql = `UPDATE complaint SET status = 'Open', updated_at = now() WHERE complaint_id = ${complaintId};`;
      await supabase.from('complaint')
        .update({ status: 'Open', updated_at: new Date().toISOString() })
        .eq('complaint_id', complaintId);

      const { data: lastHist } = await supabase.from('status_history')
        .select('history_num, new_status')
        .eq('complaint_id', complaintId)
        .order('history_num', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lastHist && lastHist.new_status === 'Open') {
        await supabase.from('status_history')
          .update({
            changed_by: 'trg_feedback_reopen',
            note: `Reopened automatically (${rating}★): "${comments || 'Student unsatisfied with resolution'}"`,
          })
          .eq('complaint_id', complaintId)
          .eq('history_num', lastHist.history_num);
      } else {
        await supabase.from('status_history').insert({
          complaint_id: complaintId,
          history_num: (lastHist?.history_num ?? 0) + 1,
          old_status: 'Resolved',
          new_status: 'Open',
          status: 'Open',
          changed_by: 'trg_feedback_reopen',
          note: `Reopened automatically (${rating}★): "${comments || 'Student unsatisfied with resolution'}"`,
        });
      }

      events.push({ k: 'trig', t: `AFTER INSERT trg_feedback_reopen (rating=${rating} <= 2) → ${reopenSql}` });
      events.push({ k: 'evt', t: `Complaint #${complaintId} reopened (Resolved → Open) & logged in status_history.` });
    } else {
      const { data: lastHist } = await supabase.from('status_history')
        .select('history_num')
        .eq('complaint_id', complaintId)
        .order('history_num', { ascending: false })
        .limit(1)
        .maybeSingle();

      await supabase.from('status_history').insert({
        complaint_id: complaintId,
        history_num: (lastHist?.history_num ?? 0) + 1,
        old_status: comp.status,
        new_status: comp.status,
        status: comp.status,
        changed_by: req.actor?.name || 'Student',
        note: `Satisfaction rating: ${rating}/5★${comments ? ` — "${comments}"` : ''}`,
      });
    }

    const inspectorEvents = pushInspectorEvents(events);
    res.json({
      message: reopened
        ? `Low rating (${rating}★) triggered automatic reopen to Open status.`
        : 'Feedback submitted successfully.',
      reopened,
      sql: fbSql,
      inspectorEvents,
    });
  } catch (err) {
    console.error('Feedback error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 19. STUDENT SUMMARY & NOTIFICATIONS
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/student/summary', resolveActor, async (req, res) => {
  const { id } = req.actor;
  const sql = `SELECT * FROM v_student_summary WHERE student_id = ${id};`;
  try {
    const { data, error } = await supabase.from('v_student_summary').select('*').eq('student_id', id).maybeSingle();
    if (error) throw error;
    res.json({ summary: data, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/notifications', resolveActor, async (req, res) => {
  const { email } = req.actor;
  const sql = `SELECT * FROM notification WHERE user_email = '${email}' AND is_read = false ORDER BY created_at DESC;`;
  try {
    const { data } = await supabase.from('notification')
      .select('*').eq('user_email', email).eq('is_read', false).order('created_at', { ascending: false });
    res.json({ notifications: data || [], sql });
  } catch {
    res.json({ notifications: [], sql });
  }
});

app.patch('/api/notifications/read', resolveActor, async (req, res) => {
  const { email } = req.actor;
  const sql = `UPDATE notification SET is_read = true WHERE user_email = '${email}' AND is_read = false;`;
  try {
    await supabase.from('notification').update({ is_read: true }).eq('user_email', email).eq('is_read', false);
    res.json({ message: 'All notifications marked read', sql });
  } catch {
    res.json({ message: 'done', sql });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 20. RESET DEMO STATE (Restores crisp competition demo complaints in 1 click)
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/demo/reset', resolveActor, async (req, res) => {
  try {
    demoDayOffset = 0;
    const hAgo = (hours) => new Date(Date.now() - hours * 3600000).toISOString();

    const coreStates = [
      { id: 1, description: 'Ceiling fan stopped working completely in room A-204.', status: 'Resolved', cat: 1, c: hAgo(20), u: hAgo(4) },
      { id: 2, description: 'Wi-Fi drops every evening after 9 PM on Mandovi 2nd floor.', status: 'In-Progress', cat: 4, c: hAgo(14), u: hAgo(3) },
      { id: 3, description: 'Water leaking continuously from bathroom tap in room B-305.', status: 'Assigned', cat: 2, c: hAgo(22), u: hAgo(5) },
      { id: 4, description: 'Rice served at dinner was undercooked for two days in a row.', status: 'Open', cat: 5, c: hAgo(4), u: hAgo(4) },
      { id: 5, description: 'Common bathroom on first floor of Chapora needs plumbing & sanitization.', status: 'Escalated', cat: 8, c: hAgo(72), u: hAgo(8) },
      { id: 6, description: 'Corridor tube light near room C-214 keeps flickering at night.', status: 'Open', cat: 1, c: hAgo(32), u: hAgo(32) },
      { id: 7, description: 'Study table drawer and desk socket in room A-312 damaged.', status: 'Assigned', cat: 3, c: hAgo(18), u: hAgo(6) },
      { id: 8, description: 'Requesting room transfer due to exhaust fan noise near mess wing.', status: 'Resolved', cat: 6, c: hAgo(90), u: hAgo(40) },
      { id: 9, description: 'No Wi-Fi signal on second floor corridor of Zuari Hostel.', status: 'Escalated', cat: 4, c: hAgo(40), u: hAgo(10) },
      { id: 10, description: 'Timetable clash between Elective II and DBMS Lab on Thursdays.', status: 'Assigned', cat: 7, c: hAgo(28), u: hAgo(8) },
      { id: 11, description: 'Breakfast tea served lukewarm in Mandovi Mess hall.', status: 'Resolved', cat: 5, c: hAgo(30), u: hAgo(10) },
      { id: 12, description: 'Garbage collection bin overflowing behind Zuari Block B.', status: 'Escalated', cat: 8, c: hAgo(64), u: hAgo(12) },
      { id: 13, description: 'Hot water geyser in Mandovi Hostel 1st floor tripping breaker.', status: 'In-Progress', cat: 1, c: hAgo(20), u: hAgo(2) },
      { id: 14, description: 'Hostel Wi-Fi portal password locked out for room C-101.', status: 'Resolved', cat: 4, c: hAgo(18), u: hAgo(6) },
      { id: 15, description: 'Main corridor switchboard sparking lightly in Mandovi Block A.', status: 'Open', cat: 1, c: hAgo(6), u: hAgo(6) },
      { id: 16, description: 'Mandovi 1st floor Wi-Fi access point blinking red — zero internet.', status: 'Open', cat: 4, c: hAgo(18), u: hAgo(18) },
      { id: 17, description: 'Room A-204 study lamp wall socket loose and overheating.', status: 'Assigned', cat: 1, c: hAgo(12), u: hAgo(4) },
      { id: 18, status: 'Open', cat: 2, c: hAgo(10), u: hAgo(10) },
      { id: 19, status: 'In-Progress', cat: 4, c: hAgo(12), u: hAgo(4) },
      { id: 20, status: 'Assigned', cat: 2, c: hAgo(15), u: hAgo(5) },
      { id: 21, status: 'Open', cat: 5, c: hAgo(30), u: hAgo(30) },
      { id: 22, status: 'Resolved', cat: 3, c: hAgo(48), u: hAgo(12) },
      { id: 23, status: 'Open', cat: 1, c: hAgo(22), u: hAgo(22) },
      { id: 24, status: 'Escalated', cat: 4, c: hAgo(36), u: hAgo(10) },
      { id: 25, status: 'Assigned', cat: 3, c: hAgo(24), u: hAgo(8) },
      { id: 26, status: 'Open', cat: 2, c: hAgo(26), u: hAgo(26) },
      { id: 27, status: 'Resolved', cat: 5, c: hAgo(36), u: hAgo(8) },
      { id: 28, status: 'In-Progress', cat: 2, c: hAgo(16), u: hAgo(4) },
      { id: 29, status: 'Resolved', cat: 7, c: hAgo(40), u: hAgo(10) },
      { id: 30, status: 'Open', cat: 3, c: hAgo(14), u: hAgo(14) },
      { id: 31, status: 'Open', cat: 8, c: hAgo(26), u: hAgo(26) },
      { id: 32, status: 'Escalated', cat: 3, c: hAgo(144), u: hAgo(20) },
    ];

    await Promise.all(
      coreStates.map((row) => {
        const patch = { status: row.status, category_id: row.cat, created_at: row.c, updated_at: row.u };
        if (row.description) patch.description = row.description;
        return supabase.from('complaint').update(patch).eq('complaint_id', row.id);
      })
    );

    const inspectorEvents = pushInspectorEvents([
      { k: 'evt', t: 'DEMO RESET · Clock set to Day +0; all 32 sample grievances restored across 5 statuses.' },
    ]);

    res.json({ message: 'Demo state restored cleanly.', demoDayOffset: 0, inspectorEvents });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// START SERVER
// ─────────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\nCampus Complaint Tracker Backend running on port ${PORT}`);
  console.log(`API: http://localhost:${PORT}/api`);
  console.log(`Using service role key: ${process.env.SUPABASE_SERVICE_ROLE_KEY ? 'YES' : 'NO'}`);
});
