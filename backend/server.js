const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { createClient } = require('@supabase/supabase-js');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'campus_complaint_jwt_super_secret_key_2026';

if (!process.env.JWT_SECRET) {
  console.warn('[SECURITY] JWT_SECRET not set in environment; set JWT_SECRET in production.');
}

app.use(cors());
app.use(express.json({ limit: '64kb' }));

// ─── Lightweight Rate Limiter (campus-NAT safe) ──────────────────────────
function createRateLimiter(maxRequests, windowMs, message) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, windowMs).unref();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = hits.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      return res.status(429).json({ error: message || 'Too many requests. Please slow down and try again shortly.' });
    }
    next();
  };
}

const apiLimiter = createRateLimiter(240, 60 * 1000, 'Rate limit exceeded. Please retry in a few seconds.');
const authLimiter = createRateLimiter(45, 60 * 1000, 'Too many sign-in attempts. Please wait a minute and try again.');
app.use('/api', apiLimiter);

// ─── Supabase Admin Client ───────────────────────────────────────────────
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

// ─── State Machine & Inspector State ─────────────────────────────────────
const ALLOWED_TRANSITIONS = {
  'Open':        ['Assigned', 'Escalated'],
  'Assigned':    ['In-Progress', 'Escalated'],
  'In-Progress': ['Resolved', 'Escalated'],
  'Escalated':   ['Assigned'],
  'Resolved':    [],
};

const INSPECTOR_LOG = [];
const STAFF_DUTY_STATUS = new Map(); // staff_id -> boolean (Admin-controlled duty availability)
const inspectorState = {
  triggers: [],
  diffs: [],
};
let demoDayOffset = 0;
let simulatedIndexActive = false;

function redactSqlText(text = '') {
  return String(text || '')
    .replace(/password_hash/gi, '[REDACTED_COL]')
    .replace(/'\[BCRYPT_HASH\]'/g, "'[REDACTED]'");
}

function recordTriggerEvent({ trigger, event, table, before = null, after = null, detail = '' }) {
  inspectorState.triggers.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    trigger,
    event,
    table,
    before,
    after,
    detail,
    ts: new Date().toISOString(),
  });
  if (inspectorState.triggers.length > 50) inspectorState.triggers.length = 50;
}

function recordDataDiff({ complaintId, actor, endpoint, changes = [] }) {
  inspectorState.diffs.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    complaintId,
    actor,
    endpoint,
    changes,
    ts: new Date().toISOString(),
  });
  if (inspectorState.diffs.length > 50) inspectorState.diffs.length = 50;
}

function pushInspectorEvents(events = []) {
  const nowStr = new Date().toLocaleTimeString('en-US', { hour12: false });
  const stamped = events.map((ev, i) => ({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${i}`,
    k: ev.k || 'sql',
    t: redactSqlText(ev.t),
    source: ev.source || 'LIVE',
    ts: nowStr,
  }));
  INSPECTOR_LOG.push(...stamped);
  if (INSPECTOR_LOG.length > 120) {
    INSPECTOR_LOG.splice(0, INSPECTOR_LOG.length - 120);
  }
  return stamped;
}

function logQuery(title, sql, params = []) {
  console.log(`\n========== [DBMS SQL] ${title} ==========`);
  console.log(sql.trim());
  if (params.length > 0) console.log('Params:', params);
  console.log('='.repeat(50) + '\n');
}

function chunkArray(arr, size = 150) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

async function fetchInBatches(table, selectCols, idCol, ids, extraFn = null) {
  if (!ids || ids.length === 0) return [];
  const batches = chunkArray(ids, 150);
  const results = await Promise.all(
    batches.map(async (batch) => {
      let q = supabase.from(table).select(selectCols).in(idCol, batch);
      if (extraFn) q = extraFn(q);
      const { data, error } = await q;
      if (error) throw error;
      return data || [];
    })
  );
  return results.flat();
}

async function getWardenHostelId(staffId) {
  const { data } = await supabase.from('hostel')
    .select('hostel_id, hostel_name')
    .eq('warden_id', staffId)
    .maybeSingle();
  return data || null;
}

async function createNotifications(entries = []) {
  const valid = entries.filter((e) => e && e.user_email && e.message);
  if (valid.length === 0) return;
  try {
    await supabase.from('notification').insert(
      valid.map((e) => ({
        user_email: e.user_email,
        message: e.message.slice(0, 260),
        is_read: false,
      }))
    );
  } catch (err) {
    console.warn('Notification insert warning:', err.message);
  }
}

// ─── Strict JWT Auth & Role Guards ───────────────────────────────────────
function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
  }
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err || !decoded || !decoded.id || !decoded.role) {
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }
    req.user = decoded;
    req.actor = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role,
      name: decoded.name || decoded.email,
      isAuthenticated: true,
    };
    next();
  });
}

function optionalAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return next();
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (!err && decoded && decoded.id && decoded.role) {
      req.user = decoded;
    }
    next();
  });
}

function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. ${allowedRoles.join(' or ')} role required.`,
      });
    }
    next();
  };
}

function enrichStaffList(staffRows = [], workloadRows = [], includeEmail = true) {
  const loadMap = {};
  workloadRows.forEach((w) => {
    loadMap[w.staff_id] = {
      active_assignments: w.active_assignments ?? 0,
      total_assignments: w.total_assignments ?? 0,
    };
  });

  return staffRows.map((s) => {
    const role = (s.designation === 'Admin')
      ? 'Admin'
      : (s.designation && s.designation.toLowerCase().includes('warden'))
        ? 'Warden'
        : 'Staff';
    const wl = loadMap[s.staff_id] || { active_assignments: 0, total_assignments: 0 };
    const base = {
      staff_id: s.staff_id,
      first_name: s.first_name,
      last_name: s.last_name,
      designation: s.designation,
      dept_id: s.dept_id,
      department: s.department,
      role,
      Role: role,
      is_available: STAFF_DUTY_STATUS.get(s.staff_id) !== false,
      isAvailable: STAFF_DUTY_STATUS.get(s.staff_id) !== false,
      active_assignments: wl.active_assignments,
      total_assignments: wl.total_assignments,
    };
    if (includeEmail) base.email = s.email;
    return base;
  });
}

const { registerInspectorAndDirectoryRoutes } = require('./inspectorRoutes');

// ─────────────────────────────────────────────────────────────────────────
// 0. ROOT ROUTE & 1. HEALTH CHECK
// ─────────────────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    message: 'Campus Complaint Tracker Backend API is running',
    version: '2.2.0',
    endpoints: {
      health: '/api/health',
      lookups: '/api/lookups',
      complaints: '/api/complaints',
      insights: '/api/insights',
      auditLog: '/api/audit-log',
      notifications: '/api/notifications',
    },
  });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), demoDayOffset });
});

// ─────────────────────────────────────────────────────────────────────────
// 2. LOOKUP DATA (Hostels, Categories, Departments; Staff roster details only if signed in)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/lookups', optionalAuth, async (req, res) => {
  const sql = `
    SELECT * FROM hostel ORDER BY hostel_name;
    SELECT c.*, d.dept_name FROM category c JOIN department d ON d.dept_id = c.dept_id ORDER BY c.category_id;
    SELECT * FROM department ORDER BY dept_id;
  `;
  logQuery('GET_LOOKUPS', sql);
  try {
    const includeStaff = Boolean(req.user && ['Warden', 'Admin'].includes(req.user.role));
    const queries = [
      supabase.from('hostel').select('hostel_id, hostel_name, warden_id').order('hostel_id'),
      supabase.from('category').select('*, department:dept_id(dept_id, dept_name)').order('category_id'),
      supabase.from('department').select('*').order('dept_id'),
    ];
    if (includeStaff) {
      queries.push(
        supabase.from('staff').select('staff_id, first_name, last_name, designation, email, dept_id, department:dept_id(dept_id, dept_name)').order('staff_id'),
        supabase.from('v_staff_workload').select('*')
      );
    }

    const [hostelsRes, categoriesRes, departmentsRes, staffRes, workloadRes] = await Promise.all(queries);

    const enrichedStaff = includeStaff
      ? enrichStaffList(staffRes?.data || [], workloadRes?.data || [], req.user.role === 'Admin')
      : [];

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

// Admin-only: Update SLA days for a category (CHECK sla_days BETWEEN 1 AND 60)
app.patch('/api/categories/:id/sla', requireAuth, requireRoles('Admin'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const days = parseInt(req.body.sla_days, 10);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid category ID.' });

  const sql = `UPDATE category SET sla_days = ${days} WHERE category_id = ${id} RETURNING *;`;
  logQuery('UPDATE_CATEGORY_SLA', sql);

  if (isNaN(days) || days <= 0 || days > 60) {
    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: sql },
      { k: 'rej', t: 'CHECK constraint violation: sla_days must be between 1 and 60' },
      { k: 'dim', t: 'Statement rolled back. 0 rows affected.' },
    ]);
    return res.status(400).json({
      error: 'SLA days must be between 1 and 60.',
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

app.get('/api/staff', requireAuth, requireRoles('Warden', 'Admin'), async (req, res) => {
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
    const enriched = enrichStaffList(staffRes.data || [], workloadRes.data || [], req.user.role === 'Admin');
    res.json({ staff: enriched, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 3. AUTH — STUDENT REGISTER
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/auth/student/register', authLimiter, async (req, res) => {
  const { firstName, lastName, email, roomNo, hostelId, password, phone } = req.body;

  const cleanEmail = email ? String(email).trim().toLowerCase() : '';
  const cleanPassword = password ? String(password).trim() : '';
  const cleanFirst = firstName ? String(firstName).trim() : '';
  const cleanLast = lastName ? String(lastName).trim() : '';
  const cleanRoom = roomNo ? String(roomNo).trim() : '';
  const cleanPhone = phone ? String(phone).replace(/[\s\-()]/g, '').trim() : '';
  const validHostelId = parseInt(hostelId, 10);

  if (!cleanEmail || !cleanFirst || !cleanLast || !cleanRoom || isNaN(validHostelId) || !cleanPassword) {
    return res.status(400).json({ error: 'All required fields (first name, last name, room, hostel, email, password) must be filled.' });
  }
  if (cleanPassword.length < 6 || cleanPassword.length > 128) {
    return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (cleanPhone && !/^[+]?[0-9]{10,15}$/.test(cleanPhone)) {
    return res.status(400).json({ error: 'Phone number must be 10–15 digits (optional + country code).' });
  }

  try {
    const { data: hostelExists } = await supabase.from('hostel')
      .select('hostel_id').eq('hostel_id', validHostelId).maybeSingle();
    if (!hostelExists) {
      return res.status(400).json({ error: 'Selected hostel does not exist.' });
    }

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
        error: 'This email is already registered. Please sign in instead.',
        inspectorEvents,
      });
    }

    const password_hash = await bcrypt.hash(cleanPassword, 10);
    const insertSql = `INSERT INTO student (first_name, last_name, email, room_no, hostel_id, password_hash) VALUES ('${cleanFirst.replace(/'/g, "''")}', '${cleanLast.replace(/'/g, "''")}', '${cleanEmail}', '${cleanRoom.replace(/'/g, "''")}', ${validHostelId}, '[BCRYPT_HASH]') RETURNING student_id;`;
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

    if (cleanPhone) {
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
    const fullName = `${student.first_name} ${student.last_name}`.trim();

    const token = jwt.sign(
      { id: student.student_id, email: student.email, role: 'Student', name: fullName },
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
app.post('/api/auth/student/login', authLimiter, async (req, res) => {
  const { email, password } = req.body;
  const cleanEmail = email ? String(email).trim() : '';
  const cleanPassword = password ? String(password).trim() : '';
  if (!cleanEmail || !cleanPassword) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const loginSql = `SELECT s.*, h.hostel_name FROM student s JOIN hostel h ON h.hostel_id = s.hostel_id WHERE LOWER(s.email) = LOWER('${cleanEmail.replace(/'/g, "''")}');`;
  logQuery('STUDENT_LOGIN', loginSql);

  try {
    const { data: student, error } = await supabase.from('student')
      .select('*, hostel:hostel_id(hostel_id, hostel_name)')
      .ilike('email', cleanEmail)
      .maybeSingle();

    if (error || !student || !student.password_hash) {
      const inspectorEvents = pushInspectorEvents([
        { k: 'sql', t: loginSql },
        { k: 'rej', t: `0 matching active credentials for '${cleanEmail}'.` },
      ]);
      return res.status(401).json({ error: 'Invalid email or password.', inspectorEvents });
    }

    const valid = await bcrypt.compare(cleanPassword, student.password_hash);
    if (!valid) {
      const inspectorEvents = pushInspectorEvents([
        { k: 'sql', t: loginSql },
        { k: 'rej', t: `Password verification failed for student '${cleanEmail}'.` },
      ]);
      return res.status(401).json({ error: 'Incorrect password. Please try again.', inspectorEvents });
    }

    const { password_hash, ...safeStudent } = student;
    const fullName = `${student.first_name} ${student.last_name}`.trim();
    const token = jwt.sign(
      { id: student.student_id, email: student.email, role: 'Student', name: fullName },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: loginSql },
      { k: 'ok', t: `Authenticated student #${student.student_id} (${fullName}). JWT issued.` },
    ]);

    res.json({ token, profile: safeStudent, role: 'Student', sql: loginSql, inspectorEvents });
  } catch (err) {
    console.error('Student login error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 5. AUTH — STAFF / WARDEN / ADMIN LOGIN
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/auth/staff/login', authLimiter, async (req, res) => {
  const { email, password } = req.body;
  const cleanId = email ? String(email).trim() : '';
  const cleanPassword = password ? String(password).trim() : '';

  if (!cleanId || !cleanPassword) {
    return res.status(400).json({ error: 'Official email (or Staff ID) and password are required.' });
  }

  const isNumericId = /^\d+$/.test(cleanId);
  const lookupEmail = cleanId.includes('@') ? cleanId : `${cleanId}@campus.edu`;
  const staffSql = isNumericId
    ? `SELECT st.*, d.dept_name, h.hostel_id, h.hostel_name FROM staff st LEFT JOIN department d ON d.dept_id = st.dept_id LEFT JOIN hostel h ON h.warden_id = st.staff_id WHERE st.staff_id = ${cleanId};`
    : `SELECT st.*, d.dept_name, h.hostel_id, h.hostel_name FROM staff st LEFT JOIN department d ON d.dept_id = st.dept_id LEFT JOIN hostel h ON h.warden_id = st.staff_id WHERE LOWER(st.email) = LOWER('${lookupEmail.replace(/'/g, "''")}');`;

  logQuery('STAFF_LOGIN', staffSql);

  try {
    let query = supabase.from('staff').select('*, department:dept_id(dept_id, dept_name)');
    query = isNumericId ? query.eq('staff_id', parseInt(cleanId, 10)) : query.ilike('email', lookupEmail);
    const { data: staff, error } = await query.maybeSingle();

    if (error || !staff || !staff.password_hash) {
      const inspectorEvents = pushInspectorEvents([
        { k: 'sql', t: staffSql },
        { k: 'rej', t: `0 matching staff accounts for '${cleanId}'.` },
      ]);
      return res.status(401).json({ error: 'Invalid credentials or staff ID.', inspectorEvents });
    }

    const valid = await bcrypt.compare(cleanPassword, staff.password_hash);
    if (!valid) {
      const inspectorEvents = pushInspectorEvents([
        { k: 'sql', t: staffSql },
        { k: 'rej', t: `Password check failed for staff '${staff.email}'.` },
      ]);
      return res.status(401).json({ error: 'Incorrect password. Please try again.', inspectorEvents });
    }

    const hostelRow = await getWardenHostelId(staff.staff_id);
    if (hostelRow) {
      staff.hostel_id = hostelRow.hostel_id;
      staff.hostel_name = hostelRow.hostel_name;
    }

    let role = 'Staff';
    if (staff.designation === 'Admin') role = 'Admin';
    else if (staff.designation && staff.designation.toLowerCase().includes('warden')) role = 'Warden';
    else if (hostelRow) role = 'Warden';

    const { password_hash, ...safeStaff } = staff;
    const fullName = `${staff.first_name} ${staff.last_name}`.trim();
    const token = jwt.sign(
      { id: staff.staff_id, email: staff.email, role, name: fullName },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: staffSql },
      { k: 'ok', t: `Authenticated ${role} #${staff.staff_id} (${fullName}).` },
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
app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const { id, role } = req.user;
    if (role === 'Student') {
      const [{ data: student, error }, { data: phoneRows }, { data: summaryRow }] = await Promise.all([
        supabase.from('student')
          .select('student_id, first_name, last_name, email, room_no, hostel_id, hostel:hostel_id(hostel_id, hostel_name)')
          .eq('student_id', id).maybeSingle(),
        supabase.from('student_phone').select('phone_number').eq('student_id', id),
        supabase.from('v_student_summary').select('*').eq('student_id', id).maybeSingle(),
      ]);
      if (error || !student) return res.status(404).json({ error: 'Student account not found' });
      student.phones = (phoneRows || []).map((p) => p.phone_number);
      student.summary = summaryRow || null;
      const sql = `SELECT s.*, h.hostel_name FROM student s JOIN hostel h ON h.hostel_id = s.hostel_id WHERE s.student_id = ${id};`;
      return res.json({ user: student, role: 'Student', sql });
    } else {
      const { data: staff, error } = await supabase.from('staff')
        .select('staff_id, first_name, last_name, designation, email, dept_id, department:dept_id(dept_id, dept_name)')
        .eq('staff_id', id).maybeSingle();
      if (error || !staff) return res.status(404).json({ error: 'Staff account not found' });
      const hostelRow = await getWardenHostelId(id);
      if (hostelRow) {
        staff.hostel_id = hostelRow.hostel_id;
        staff.hostel_name = hostelRow.hostel_name;
      }
      staff.is_available = STAFF_DUTY_STATUS.get(id) !== false;
      const sql = `SELECT st.*, d.dept_name, h.hostel_name FROM staff st LEFT JOIN department d ON d.dept_id = st.dept_id LEFT JOIN hostel h ON h.warden_id = st.staff_id WHERE st.staff_id = ${id};`;
      return res.json({ user: staff, role, sql });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 7. COMPLAINTS — GET (Strict RBAC + Paginated & Batch-Safe for 1000+ Users)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/complaints', requireAuth, async (req, res) => {
  const { id, role } = req.user;
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 150, 1), 250);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const statusFilter = req.query.status ? String(req.query.status).trim() : '';

  let sqlText = `SELECT * FROM v_complaint_details`;

  try {
    let query = supabase.from('v_complaint_details').select('*', { count: 'exact' });
    let skipEmpty = false;

    if (role === 'Student') {
      sqlText += ` WHERE student_id = ${id}`;
      query = query.eq('student_id', id);
    } else if (role === 'Staff') {
      sqlText = `SELECT vcd.* FROM v_complaint_details vcd JOIN staff_assignment sa ON sa.complaint_id = vcd.complaint_id WHERE sa.staff_id = ${id} AND sa.unassigned_at IS NULL`;
      const { data: assignments } = await supabase.from('staff_assignment')
        .select('complaint_id').eq('staff_id', id).is('unassigned_at', null);
      const ids = (assignments || []).map((a) => a.complaint_id);
      if (ids.length === 0) {
        skipEmpty = true;
      } else {
        query = query.in('complaint_id', ids);
      }
    } else if (role === 'Warden') {
      const hostelRow = await getWardenHostelId(id);
      if (!hostelRow?.hostel_id) {
        skipEmpty = true;
      } else {
        sqlText += ` WHERE hostel_id = ${hostelRow.hostel_id}`;
        query = query.eq('hostel_id', hostelRow.hostel_id);
      }
    }

    if (!skipEmpty && statusFilter && ['Open', 'Assigned', 'In-Progress', 'Resolved', 'Escalated'].includes(statusFilter)) {
      query = query.eq('status', statusFilter);
      sqlText += (sqlText.includes('WHERE') ? ' AND ' : ' WHERE ') + `status = '${statusFilter}'`;
    }

    sqlText += ` ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset};`;
    query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

    logQuery('GET_COMPLAINTS', sqlText);

    const complaintsRes = skipEmpty ? { data: [], count: 0, error: null } : await query;
    if (complaintsRes.error) throw complaintsRes.error;
    const rows = complaintsRes.data || [];
    const totalCount = complaintsRes.count ?? rows.length;

    const cIds = rows.map((r) => r.complaint_id);
    let histMap = {};
    let fbMap = {};
    let staffIdMap = {};

    if (cIds.length > 0) {
      const [histRows, fbRows, assignRows] = await Promise.all([
        fetchInBatches('status_history', '*', 'complaint_id', cIds, (q) => q.order('history_num', { ascending: true })),
        fetchInBatches('feedback', '*', 'complaint_id', cIds),
        fetchInBatches('staff_assignment', 'complaint_id, staff_id', 'complaint_id', cIds, (q) => q.is('unassigned_at', null)),
      ]);

      histRows.forEach((h) => {
        if (!histMap[h.complaint_id]) histMap[h.complaint_id] = [];
        histMap[h.complaint_id].push(h);
      });
      fbRows.forEach((f) => {
        fbMap[f.complaint_id] = f;
      });
      assignRows.forEach((a) => {
        staffIdMap[a.complaint_id] = a.staff_id;
      });
    }

    const enriched = rows.map((r) => ({
      ...r,
      assigned_staff_id: staffIdMap[r.complaint_id] || null,
      history: histMap[r.complaint_id] || [],
      feedback: fbMap[r.complaint_id] || null,
    }));

    const inspectorEvents = req.query.silent ? [] : pushInspectorEvents([
      { k: 'sql', t: sqlText },
      { k: 'dim', t: `Returned ${enriched.length} of ${totalCount} row(s) via ${role} view.` },
    ]);

    res.json({
      complaints: enriched,
      totalCount,
      hasMore: offset + enriched.length < totalCount,
      sql: sqlText,
      inspectorEvents,
      demoDayOffset,
    });
  } catch (err) {
    console.error('Fetch complaints error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 8. COMPLAINTS — FILE NEW (Students ONLY; campus-wide locations supported)
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/complaints', requireAuth, requireRoles('Student'), async (req, res) => {
  const {
    description,
    categoryId,
    title,
    locationType,
    building,
    floor,
    roomNo,
    issueAt,
    attachmentName,
  } = req.body || {};
  const studentId = req.user.id;
  const catId = parseInt(categoryId, 10);

  const rawBody = description ? String(description).trim() : '';
  const rawTitle = title ? String(title).trim() : '';

  // Compose compact human-readable description including campus-wide location metadata
  let finalDesc = rawBody;
  if (rawTitle || locationType || building || floor || roomNo || issueAt || attachmentName) {
    const locParts = [locationType, building, floor ? `Floor ${floor}` : '', roomNo ? `Room ${roomNo}` : '']
      .map((s) => (s || '').trim())
      .filter(Boolean);
    const metaTag = locParts.length > 0 ? `[${locParts.join(' · ')}] ` : '';
    const timeTag = issueAt ? ` (${issueAt})` : '';
    const fileTag = attachmentName ? ` [Ref: ${String(attachmentName).slice(0, 40)}]` : '';
    const headline = rawTitle ? `${rawTitle} — ` : '';
    finalDesc = `${metaTag}${headline}${rawBody}${timeTag}${fileTag}`.trim();
  }

  if (finalDesc.length > 500) {
    finalDesc = finalDesc.slice(0, 497) + '...';
  }

  if (rawBody.length < 5 || isNaN(catId)) {
    return res.status(400).json({ error: 'Complaint description must be at least 5 characters and include a valid category.' });
  }

  const insertSql = `INSERT INTO complaint (description, student_id, category_id, status) VALUES ('${finalDesc.replace(/'/g, "''")}', ${studentId}, ${catId}, 'Open') RETURNING *;`;
  logQuery('FILE_COMPLAINT', insertSql);

  try {
    const [{ data: cat }, { data: studentInfo }] = await Promise.all([
      supabase.from('category').select('category_id, category_name, sla_days').eq('category_id', catId).maybeSingle(),
      supabase.from('student').select('student_id, first_name, last_name, room_no, hostel_id, hostel:hostel_id(hostel_name, warden_id)').eq('student_id', studentId).maybeSingle(),
    ]);

    if (!cat) return res.status(400).json({ error: 'Selected category not found.' });
    if (!studentInfo) return res.status(404).json({ error: 'Student account not found.' });

    const { data: newComplaint, error } = await supabase.from('complaint')
      .insert({ description: finalDesc, student_id: studentId, category_id: catId, status: 'Open' })
      .select().single();
    if (error) throw error;

    const [{ data: detailRow }, { data: histRows }] = await Promise.all([
      supabase.from('v_complaint_details').select('*').eq('complaint_id', newComplaint.complaint_id).maybeSingle(),
      supabase.from('status_history').select('*').eq('complaint_id', newComplaint.complaint_id).order('history_num', { ascending: true }),
    ]);

    if (studentInfo.hostel?.warden_id) {
      const { data: wardenStaff } = await supabase.from('staff')
        .select('email').eq('staff_id', studentInfo.hostel.warden_id).maybeSingle();
      if (wardenStaff?.email) {
        await createNotifications([{
          user_email: wardenStaff.email,
          message: `New #${newComplaint.complaint_id} (${cat.category_name}) filed by ${studentInfo.first_name} (${locationType || studentInfo.room_no}).`,
        }]);
      }
    }

    const slaDays = cat.sla_days || 2;
    recordTriggerEvent({
      trigger: 'trg_complaint_status_log',
      event: 'AFTER INSERT',
      table: 'complaint → status_history',
      before: null,
      after: { complaint_id: newComplaint.complaint_id, status: 'Open' },
      detail: `Created initial history row #1 for #${newComplaint.complaint_id}`,
    });
    recordDataDiff({
      complaintId: newComplaint.complaint_id,
      actor: req.user.name,
      endpoint: 'POST /api/complaints',
      changes: [{ field: 'status', before: '—', after: 'Open' }],
    });

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: insertSql },
      { k: 'trig', t: `AFTER INSERT trg_complaint_status_log → sla_due = CURRENT_DATE + ${slaDays} days; row #1 logged in status_history.` },
      { k: 'ok', t: `1 row affected (complaint_id=${newComplaint.complaint_id}).` },
    ]);

    res.status(201).json({
      message: 'Complaint submitted successfully',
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
// 9. COMPLAINTS — GET SINGLE DETAIL (With strict ownership/hostel/staff check)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/complaints/:id', requireAuth, async (req, res) => {
  const complaintId = parseInt(req.params.id, 10);
  if (isNaN(complaintId)) return res.status(400).json({ error: 'Invalid complaint ID.' });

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

    const detail = detailRes.data;
    if (!detail) return res.status(404).json({ error: 'Complaint not found.' });

    // Strict RBAC verification
    const { id, role } = req.user;
    if (role === 'Student' && detail.student_id !== id) {
      return res.status(403).json({ error: 'Access denied to another student’s complaint.' });
    }
    if (role === 'Staff') {
      const assignedActive = (assignRes.data || []).some((a) => a.staff_id === id && !a.unassigned_at);
      if (!assignedActive) {
        return res.status(403).json({ error: 'Access denied. This complaint is not assigned to you.' });
      }
    }
    if (role === 'Warden') {
      const hostelRow = await getWardenHostelId(id);
      if (!hostelRow || detail.hostel_id !== hostelRow.hostel_id) {
        return res.status(403).json({ error: 'Access denied to another hostel’s complaint.' });
      }
    }

    res.json({
      detail,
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
// 10. COMPLAINTS — UPDATE STATUS (Staff assigned / Warden hostel / Admin + State Machine Guard)
// ─────────────────────────────────────────────────────────────────────────
app.patch('/api/complaints/:id/status', requireAuth, requireRoles('Staff', 'Warden', 'Admin'), async (req, res) => {
  const complaintId = parseInt(req.params.id, 10);
  const { status: targetStatus, remarks } = req.body;

  if (isNaN(complaintId) || !targetStatus) {
    return res.status(400).json({ error: 'Valid complaint ID and status are required.' });
  }

  const updateSql = `UPDATE complaint SET status = '${targetStatus}', updated_at = now() WHERE complaint_id = ${complaintId} RETURNING *;`;
  logQuery('UPDATE_COMPLAINT_STATUS', updateSql);

  try {
    const { data: current, error: fetchErr } = await supabase.from('v_complaint_details')
      .select('complaint_id, status, hostel_id, student_id, student_email, category_name')
      .eq('complaint_id', complaintId)
      .maybeSingle();

    if (fetchErr || !current) {
      return res.status(404).json({ error: `Complaint #${complaintId} not found.` });
    }

    // Scope enforcement for Staff & Warden
    if (req.user.role === 'Staff') {
      const { data: activeAssign } = await supabase.from('staff_assignment')
        .select('assignment_id')
        .eq('complaint_id', complaintId)
        .eq('staff_id', req.user.id)
        .is('unassigned_at', null)
        .maybeSingle();
      if (!activeAssign) {
        return res.status(403).json({ error: 'You can only update complaints assigned to you.' });
      }
    } else if (req.user.role === 'Warden') {
      const hostelRow = await getWardenHostelId(req.user.id);
      if (!hostelRow || current.hostel_id !== hostelRow.hostel_id) {
        return res.status(403).json({ error: 'You can only update complaints in your own hostel.' });
      }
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

    const actorLabel = `${req.user.name} (${req.user.role})`;
    const cleanRemarks = remarks ? String(remarks).trim().slice(0, 300) : '';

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
          note: cleanRemarks || `Status updated from ${fromStatus} to ${targetStatus}`,
        })
        .eq('complaint_id', complaintId)
        .eq('history_num', latestHist.history_num);
    }

    // Send real notification to Student
    if (current.student_email) {
      await createNotifications([{
        user_email: current.student_email,
        message: `Ticket #${complaintId} (${current.category_name}) is now ${targetStatus}${cleanRemarks ? `: "${cleanRemarks}"` : '.'}`,
      }]);
    }

    recordTriggerEvent({
      trigger: 'trg_complaint_status_log',
      event: 'AFTER UPDATE OF status',
      table: 'complaint → status_history',
      before: { complaint_id: complaintId, status: fromStatus },
      after: { complaint_id: complaintId, status: targetStatus },
      detail: cleanRemarks || `Transitioned ${fromStatus} → ${targetStatus}`,
    });
    recordDataDiff({
      complaintId,
      actor: actorLabel,
      endpoint: `PATCH /api/complaints/${complaintId}/status`,
      changes: [{ field: 'status', before: fromStatus, after: targetStatus }],
    });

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
// 11. COMPLAINTS — ASSIGN STAFF (Strictly Warden for own hostel OR Admin)
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/complaints/:id/assign', requireAuth, requireRoles('Warden', 'Admin'), async (req, res) => {
  const complaintId = parseInt(req.params.id, 10);
  let { staffId, mode } = req.body || {};
  if (isNaN(complaintId)) return res.status(400).json({ error: 'Invalid complaint ID.' });

  try {
    const { data: comp, error: compErr } = await supabase.from('v_complaint_details')
      .select('complaint_id, status, dept_id, hostel_id, handling_department, student_email, category_name')
      .eq('complaint_id', complaintId)
      .maybeSingle();
    if (compErr || !comp) {
      return res.status(404).json({ error: `Complaint #${complaintId} not found.` });
    }

    if (req.user.role === 'Warden') {
      const hostelRow = await getWardenHostelId(req.user.id);
      if (!hostelRow || comp.hostel_id !== hostelRow.hostel_id) {
        return res.status(403).json({ error: 'Wardens can only assign tickets belonging to their own hostel.' });
      }
    }

    if (comp.status === 'Resolved') {
      return res.status(400).json({ error: 'Cannot assign staff to an already Resolved complaint.' });
    }

    let selectedStaff = null;
    const events = [{ k: 'sql', t: 'START TRANSACTION;' }];

    if (!staffId || mode === 'least-busy') {
      const { data: workloads } = await supabase.from('v_staff_workload')
        .select('*')
        .order('active_assignments', { ascending: true });

      const allTechs = (workloads || []).filter((w) =>
        w.designation !== 'Admin' &&
        !(w.designation || '').toLowerCase().includes('warden')
      );
      const onDutyTechs = allTechs.filter((w) => STAFF_DUTY_STATUS.get(w.staff_id) !== false);
      const candidates = onDutyTechs.length > 0 ? onDutyTechs : allTechs;

      const deptMatch = candidates.filter((w) => w.dept_id === comp.dept_id);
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
      const targetId = parseInt(staffId, 10);
      const { data: st } = await supabase.from('staff')
        .select('staff_id, first_name, last_name, designation, email')
        .eq('staff_id', targetId).maybeSingle();
      if (!st) return res.status(404).json({ error: 'Selected technician does not exist.' });
      selectedStaff = {
        staff_id: st.staff_id,
        staff_name: `${st.first_name} ${st.last_name}`,
        designation: st.designation,
        email: st.email,
      };
      staffId = st.staff_id;
    }

    await supabase.from('staff_assignment')
      .update({ unassigned_at: new Date().toISOString() })
      .eq('complaint_id', complaintId)
      .is('unassigned_at', null);

    const assignSql = `INSERT INTO staff_assignment (staff_id, complaint_id, assigned_at) VALUES (${staffId}, ${complaintId}, now());`;
    logQuery('ASSIGN_STAFF_TO_COMPLAINT', assignSql);
    const { error: assignErr } = await supabase.from('staff_assignment')
      .insert({ staff_id: staffId, complaint_id: complaintId, assigned_at: new Date().toISOString() });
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

    const actorName = `${req.user.name} (${req.user.role})`;
    const noteText = `Assigned to ${selectedStaff.staff_name} (${selectedStaff.designation || 'Technician'})`;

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

    // Lookup assigned staff email if needed and create live notifications for both student & technician
    let staffEmail = selectedStaff.email;
    if (!staffEmail) {
      const { data: sRow } = await supabase.from('staff').select('email').eq('staff_id', staffId).maybeSingle();
      staffEmail = sRow?.email;
    }

    await createNotifications([
      staffEmail ? { user_email: staffEmail, message: `You were assigned ticket #${complaintId} (${comp.category_name}).` } : null,
      comp.student_email ? { user_email: comp.student_email, message: `${selectedStaff.staff_name} was assigned to your ticket #${complaintId}.` } : null,
    ]);

    recordTriggerEvent({
      trigger: 'trg_assignment_sets_status',
      event: 'AFTER INSERT',
      table: 'staff_assignment → complaint',
      before: { complaint_id: complaintId, status: fromStatus },
      after: { complaint_id: complaintId, status: fromStatus === 'Open' || fromStatus === 'Escalated' ? 'Assigned' : fromStatus, staff: selectedStaff.staff_name },
      detail: `Assigned to ${selectedStaff.staff_name}`,
    });
    recordDataDiff({
      complaintId,
      actor: actorName,
      endpoint: `POST /api/complaints/${complaintId}/assign`,
      changes: [
        { field: 'assigned_staff', before: 'Unassigned', after: selectedStaff.staff_name },
        ...(fromStatus === 'Open' || fromStatus === 'Escalated' ? [{ field: 'status', before: fromStatus, after: 'Assigned' }] : []),
      ],
    });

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

app.patch('/api/complaints/:id/unassign', requireAuth, requireRoles('Warden', 'Admin'), async (req, res) => {
  const complaintId = parseInt(req.params.id, 10);
  const staffId = parseInt(req.body.staffId, 10);
  if (isNaN(complaintId) || isNaN(staffId)) return res.status(400).json({ error: 'Valid IDs required.' });

  const sql = `UPDATE staff_assignment SET unassigned_at = now() WHERE complaint_id = ${complaintId} AND staff_id = ${staffId};`;
  logQuery('UNASSIGN_STAFF', sql);
  try {
    if (req.user.role === 'Warden') {
      const [{ data: comp }, hostelRow] = await Promise.all([
        supabase.from('v_complaint_details').select('hostel_id').eq('complaint_id', complaintId).maybeSingle(),
        getWardenHostelId(req.user.id),
      ]);
      if (!comp || !hostelRow || comp.hostel_id !== hostelRow.hostel_id) {
        return res.status(403).json({ error: 'Access denied to another hostel’s assignment.' });
      }
    }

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
// 12. AUDIT LOG FEED (Strictly Warden [own hostel] & Admin [all hostels])
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/audit-log', requireAuth, requireRoles('Warden', 'Admin'), async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 120, 1), 250);
  const sql = `SELECT sh.*, c.description, cat.category_name, h.hostel_name FROM status_history sh JOIN complaint c ON c.complaint_id = sh.complaint_id JOIN category cat ON cat.category_id = c.category_id JOIN student s ON s.student_id = c.student_id JOIN hostel h ON h.hostel_id = s.hostel_id ORDER BY sh.changed_at DESC LIMIT ${limit};`;
  logQuery('GET_AUDIT_LOG', sql);

  try {
    let allowedComplaintIds = null;
    let hostelId = null;

    if (req.user.role === 'Warden') {
      const hostelRow = await getWardenHostelId(req.user.id);
      if (!hostelRow?.hostel_id) {
        return res.json({ auditLog: [], sql, inspectorEvents: [] });
      }
      hostelId = hostelRow.hostel_id;
    }

    let detailsQuery = supabase.from('v_complaint_details')
      .select('complaint_id, description, category_name, hostel_name, hostel_id, student_name');
    if (hostelId) {
      detailsQuery = detailsQuery.eq('hostel_id', hostelId);
    }
    const { data: detailsData, error: detErr } = await detailsQuery.limit(5000);
    if (detErr) throw detErr;

    const compMap = {};
    (detailsData || []).forEach((c) => { compMap[c.complaint_id] = c; });
    allowedComplaintIds = (detailsData || []).map((c) => c.complaint_id);

    let histRows = [];
    if (hostelId) {
      if (allowedComplaintIds.length > 0) {
        histRows = await fetchInBatches(
          'status_history',
          '*',
          'complaint_id',
          allowedComplaintIds,
          (q) => q.order('changed_at', { ascending: false }).limit(limit)
        );
        histRows.sort((a, b) => new Date(b.changed_at) - new Date(a.changed_at));
        histRows = histRows.slice(0, limit);
      }
    } else {
      const { data: histData, error: histErr } = await supabase.from('status_history')
        .select('*').order('changed_at', { ascending: false }).limit(limit);
      if (histErr) throw histErr;
      histRows = histData || [];
    }

    const logs = histRows.map((row) => ({
      ...row,
      description: compMap[row.complaint_id]?.description || '',
      category_name: compMap[row.complaint_id]?.category_name || '',
      hostel_name: compMap[row.complaint_id]?.hostel_name || '',
      student_name: compMap[row.complaint_id]?.student_name || '',
    }));

    const inspectorEvents = pushInspectorEvents([
      { k: 'sql', t: sql },
      { k: 'dim', t: `Loaded ${logs.length} audit rows (${req.user.role} scope).` },
    ]);

    res.json({ auditLog: logs, sql, inspectorEvents });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 13. STAFF QUEUE & HISTORY ROUTES (Own Staff, Warden, or Admin only)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/staff/:staffId/queue', requireAuth, async (req, res) => {
  const targetStaffId = parseInt(req.params.staffId, 10);
  if (req.user.role === 'Student' || (req.user.role === 'Staff' && req.user.id !== targetStaffId)) {
    return res.status(403).json({ error: 'Access denied to another staff member’s work queue.' });
  }
  const sql = `SELECT vcd.* FROM staff_assignment sa JOIN v_complaint_details vcd ON vcd.complaint_id = sa.complaint_id WHERE sa.staff_id = ${targetStaffId} AND sa.unassigned_at IS NULL ORDER BY sa.assigned_at DESC;`;
  logQuery('STAFF_QUEUE', sql);
  try {
    const { data: assignments } = await supabase.from('staff_assignment')
      .select('assignment_id, assigned_at, complaint_id')
      .eq('staff_id', targetStaffId)
      .is('unassigned_at', null)
      .order('assigned_at', { ascending: false });

    if (!assignments || assignments.length === 0) return res.json({ queue: [], sql });

    const ids = assignments.map((a) => a.complaint_id);
    const { data: complaints, error } = await supabase.from('v_complaint_details')
      .select('*').in('complaint_id', ids).order('created_at', { ascending: false });
    if (error) throw error;

    const enrichedQueue = (complaints || []).map((c) => ({
      ...c,
      assigned_staff_id: targetStaffId,
      Assigned_Staff_ID: targetStaffId,
    }));

    res.json({ queue: enrichedQueue, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/staff/:staffId/history', requireAuth, async (req, res) => {
  const targetStaffId = parseInt(req.params.staffId, 10);
  if (req.user.role === 'Student' || (req.user.role === 'Staff' && req.user.id !== targetStaffId)) {
    return res.status(403).json({ error: 'Access denied to another staff member’s history.' });
  }
  const sql = `SELECT vcd.* FROM v_complaint_details vcd JOIN staff_assignment sa ON sa.complaint_id = vcd.complaint_id WHERE sa.staff_id = ${targetStaffId} AND vcd.status = 'Resolved' ORDER BY vcd.updated_at DESC;`;
  logQuery('STAFF_HISTORY', sql);
  try {
    const { data: assignments } = await supabase.from('staff_assignment')
      .select('complaint_id').eq('staff_id', targetStaffId);
    const ids = (assignments || []).map((a) => a.complaint_id);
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
// 14. WARDEN ROUTES (Strictly own Hostel Warden or Admin)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/warden/:hostelId/complaints', requireAuth, requireRoles('Warden', 'Admin'), async (req, res) => {
  const hostelId = parseInt(req.params.hostelId, 10);
  if (req.user.role === 'Warden') {
    const hostelRow = await getWardenHostelId(req.user.id);
    if (!hostelRow || hostelRow.hostel_id !== hostelId) {
      return res.status(403).json({ error: 'Access denied to another hostel.' });
    }
  }
  const sql = `SELECT * FROM v_complaint_details WHERE hostel_id = ${hostelId} ORDER BY created_at DESC;`;
  logQuery('WARDEN_HOSTEL_COMPLAINTS', sql);
  try {
    const { data, error } = await supabase.from('v_complaint_details')
      .select('*').eq('hostel_id', hostelId).order('created_at', { ascending: false }).limit(500);
    if (error) throw error;
    res.json({ complaints: data || [], sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/warden/:hostelId/escalations', requireAuth, requireRoles('Warden', 'Admin'), async (req, res) => {
  const hostelId = parseInt(req.params.hostelId, 10);
  if (req.user.role === 'Warden') {
    const hostelRow = await getWardenHostelId(req.user.id);
    if (!hostelRow || hostelRow.hostel_id !== hostelId) {
      return res.status(403).json({ error: 'Access denied to another hostel.' });
    }
  }
  const sql = `SELECT * FROM v_complaint_details WHERE hostel_id = ${hostelId} AND status = 'Escalated' ORDER BY created_at ASC;`;
  logQuery('WARDEN_ESCALATIONS', sql);
  try {
    const { data, error } = await supabase.from('v_complaint_details')
      .select('*').eq('hostel_id', hostelId).eq('status', 'Escalated').order('created_at', { ascending: true }).limit(500);
    if (error) throw error;
    res.json({ escalations: data || [], sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 15. INSIGHTS & HOTSPOT DETECTION (Strictly Warden [own hostel] & Admin)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/insights', requireAuth, requireRoles('Warden', 'Admin'), async (req, res) => {
  const hotspotSql = `SELECT h.hostel_name, cat.category_name, COUNT(*) AS complaint_count FROM complaint c JOIN student s ON s.student_id = c.student_id JOIN hostel h ON h.hostel_id = s.hostel_id JOIN category cat ON cat.category_id = c.category_id WHERE c.created_at >= now() - INTERVAL '14 days' GROUP BY h.hostel_name, cat.category_name HAVING COUNT(*) >= 3 ORDER BY complaint_count DESC;`;
  logQuery('GET_INSIGHTS_AND_HOTSPOTS', hotspotSql);

  try {
    let scopedHostelId = null;
    if (req.user.role === 'Warden') {
      const hostelRow = await getWardenHostelId(req.user.id);
      scopedHostelId = hostelRow?.hostel_id || -1;
    }

    let compQuery = supabase.from('v_complaint_details')
      .select('complaint_id, hostel_id, hostel_name, category_id, category_name, status, sla_days, created_at, updated_at');
    if (scopedHostelId !== null) {
      compQuery = compQuery.eq('hostel_id', scopedHostelId);
    }

    const [compRes, fbRes, workloadRes, catRes] = await Promise.all([
      compQuery.limit(5000),
      supabase.from('feedback').select('complaint_id, rating').limit(5000),
      supabase.from('v_staff_workload').select('*').order('active_assignments', { ascending: true }),
      supabase.from('category').select('*').order('category_id'),
    ]);

    const rows = compRes.data || [];
    const compIdSet = new Set(rows.map((r) => r.complaint_id));
    const feedbacks = (fbRes.data || []).filter((f) => scopedHostelId === null || compIdSet.has(f.complaint_id));
    const workloads = workloadRes.data || [];
    const categories = catRes.data || [];

    const nowMs = Date.now();
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

    const clusterMap = {};
    rows.forEach((c) => {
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
      .filter((cl) => cl.total >= 2)
      .sort((a, b) => b.total - a.total)
      .map((cl) => ({
        ...cl,
        severity: cl.total >= 3 ? 'Systemic Hotspot' : 'Watch Cluster',
      }));

    const resolved = rows.filter((r) => r.status === 'Resolved');
    const resolvedWithinSla = resolved.filter((r) => {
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
      { k: 'ok', t: `Hotspot detection flagged ${hotspots.filter((h) => h.total >= 3).length} systemic clusters (${req.user.role} scope).` },
    ]);

    res.json({
      hotspots,
      scopedHostelId,
      metrics: {
        totalComplaints: rows.length,
        openComplaints: rows.filter((r) => r.status !== 'Resolved').length,
        escalatedComplaints: rows.filter((r) => r.status === 'Escalated').length,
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

app.get('/api/analytics/dashboard-stats', requireAuth, requireRoles('Warden', 'Admin'), async (req, res) => {
  const statsSql = `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'Open') AS open_count, COUNT(*) FILTER (WHERE status = 'Assigned') AS assigned_count, COUNT(*) FILTER (WHERE status = 'In-Progress') AS in_progress, COUNT(*) FILTER (WHERE status = 'Resolved') AS resolved, COUNT(*) FILTER (WHERE status = 'Escalated') AS escalated FROM complaint;`;
  logQuery('DASHBOARD_STATS', statsSql);
  try {
    const { data: allComplaints } = await supabase.from('complaint').select('status').limit(5000);
    const list = allComplaints || [];
    const stats = {
      total: list.length,
      open: list.filter((c) => c.status === 'Open').length,
      assigned: list.filter((c) => c.status === 'Assigned').length,
      inProgress: list.filter((c) => c.status === 'In-Progress').length,
      resolved: list.filter((c) => c.status === 'Resolved').length,
      escalated: list.filter((c) => c.status === 'Escalated').length,
    };
    res.json({ stats, sql: statsSql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/staff-workload', requireAuth, requireRoles('Warden', 'Admin'), async (req, res) => {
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
// 16. ADMIN ONLY: ADVANCE 1 DAY & ESCALATE OVERDUE
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/demo/advance-day', requireAuth, requireRoles('Admin'), async (req, res) => {
  demoDayOffset += 1;
  const dayLabel = `Day +${demoDayOffset}`;
  const advanceSql = `UPDATE complaint SET created_at = created_at - INTERVAL '1 day' WHERE status IN ('Open', 'Assigned', 'In-Progress');`;
  const rpcSql = `SELECT escalate_overdue_complaints();`;
  logQuery('ADVANCE_DAY_AND_ESCALATE', `${advanceSql}\n${rpcSql}`);

  try {
    const { data: activeRows, error: fetchErr } = await supabase.from('v_complaint_details')
      .select('complaint_id, status, created_at, sla_days')
      .in('status', ['Open', 'Assigned', 'In-Progress'])
      .limit(500);
    if (fetchErr) throw fetchErr;

    // Batch concurrent updates cleanly in chunks of 25
    const batches = chunkArray(activeRows || [], 25);
    for (const batch of batches) {
      await Promise.all(
        batch.map((row) => {
          const shiftedCreated = new Date(new Date(row.created_at).getTime() - 86400000).toISOString();
          return supabase.from('complaint')
            .update({ created_at: shiftedCreated })
            .eq('complaint_id', row.complaint_id);
        })
      );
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
      escalatedIds: (recentEsc || []).map((e) => e.complaint_id),
      demoDayOffset,
      sql: `${advanceSql}\n${rpcSql}`,
      inspectorEvents,
    });
  } catch (err) {
    console.error('Advance day error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/analytics/escalate-overdue', requireAuth, requireRoles('Admin'), async (req, res) => {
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
// 17. DATABASE INSPECTOR & QUERY PLAN (Strictly Admin for global controls)
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/inspector', requireAuth, requireRoles('Admin'), (req, res) => {
  res.json({
    logs: INSPECTOR_LOG,
    demoDayOffset,
    indexActive: simulatedIndexActive,
  });
});

app.post('/api/inspector/clear', requireAuth, requireRoles('Admin'), (req, res) => {
  INSPECTOR_LOG.length = 0;
  res.json({ message: 'Inspector log cleared', logs: [] });
});

const EXPLAIN_PRESETS = {
  status: {
    label: 'Complaint search by status',
    table: 'complaint',
    indexName: 'idx_complaint_status',
    columns: '(status)',
    sql: `EXPLAIN ANALYZE SELECT * FROM complaint WHERE status = 'Open';`,
    query: (sb) => sb.from('complaint').select('complaint_id').eq('status', 'Open'),
  },
  category: {
    label: 'Complaint search by category',
    table: 'complaint',
    indexName: 'idx_complaint_category',
    columns: '(category_id)',
    sql: `EXPLAIN ANALYZE SELECT * FROM complaint WHERE category_id = 1;`,
    query: (sb) => sb.from('complaint').select('complaint_id').eq('category_id', 1),
  },
  status_cat: {
    label: 'Complaint search by status and category',
    table: 'complaint',
    indexName: 'idx_complaint_status_cat',
    columns: '(status, category_id)',
    sql: `EXPLAIN ANALYZE SELECT * FROM complaint WHERE status = 'Open' AND category_id = 3;`,
    query: (sb) => sb.from('complaint').select('complaint_id').eq('status', 'Open').eq('category_id', 3),
  },
  staff_assign: {
    label: 'Staff assignment lookup',
    table: 'staff_assignment',
    indexName: 'idx_assignment_staff',
    columns: '(staff_id)',
    sql: `EXPLAIN ANALYZE SELECT * FROM staff_assignment WHERE staff_id = 5 AND unassigned_at IS NULL;`,
    query: (sb) => sb.from('staff_assignment').select('assignment_id').eq('staff_id', 5).is('unassigned_at', null),
  },
  student_hist: {
    label: 'Student complaint history',
    table: 'complaint',
    indexName: 'idx_complaint_student',
    columns: '(student_id, created_at DESC)',
    sql: `EXPLAIN ANALYZE SELECT * FROM complaint WHERE student_id = 1 ORDER BY created_at DESC;`,
    query: (sb) => sb.from('complaint').select('complaint_id').eq('student_id', 1).order('created_at', { ascending: false }),
  },
};

app.post('/api/inspector/explain', requireAuth, requireRoles('Admin'), async (req, res) => {
  const { createIndex, preset: rawPreset } = req.body || {};
  const presetKey = EXPLAIN_PRESETS[rawPreset] ? rawPreset : 'status_cat';
  const preset = EXPLAIN_PRESETS[presetKey];

  if (typeof createIndex === 'boolean') {
    simulatedIndexActive = createIndex;
  } else if (rawPreset === undefined) {
    simulatedIndexActive = !simulatedIndexActive;
  }

  const startMs = performance.now();
  const [{ count: totalCount }, { data: matching }] = await Promise.all([
    supabase.from(preset.table).select('*', { count: 'exact', head: true }),
    preset.query(supabase),
  ]);
  const queryMs = Math.max(1, Math.round((performance.now() - startMs) * 10) / 10);

  const ddl = simulatedIndexActive
    ? `CREATE INDEX IF NOT EXISTS ${preset.indexName} ON ${preset.table} ${preset.columns};`
    : `DROP INDEX IF EXISTS ${preset.indexName};`;

  const totalRows = totalCount ?? 0;
  const matchedRows = (matching || []).length;
  const actualScanNote = totalRows < 100
    ? (simulatedIndexActive
        ? `PostgreSQL Planner Note: Table has ${totalRows} rows; small tables often prefer Seq Scan even with ${preset.indexName} (${matchedRows} matched in ${queryMs}ms).`
        : `Seq Scan on ${preset.table}: ${totalRows} rows scanned, ${matchedRows} returned (${queryMs}ms).`)
    : (simulatedIndexActive
        ? `Index Scan using ${preset.indexName}: ${matchedRows} of ${totalRows} rows (${queryMs}ms).`
        : `Seq Scan on ${preset.table}: ${totalRows} rows scanned (${queryMs}ms).`);

  const inspectorEvents = pushInspectorEvents([
    { k: 'sql', t: ddl },
    { k: 'sql', t: preset.sql },
    { k: simulatedIndexActive ? 'ok' : 'evt', t: actualScanNote },
  ]);

  res.json({
    preset: presetKey,
    presetLabel: preset.label,
    table: preset.table,
    indexName: preset.indexName,
    columns: preset.columns,
    indexActive: simulatedIndexActive,
    totalRows,
    matchedRows,
    measuredMs: queryMs,
    plannerMode: totalRows < 100 ? 'Seq Scan (small-table planner cost)' : (simulatedIndexActive ? `Index Scan (${preset.indexName})` : 'Sequential Scan'),
    ddl,
    explainSql: preset.sql,
    inspectorEvents,
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 18. FEEDBACK & AUTO-REOPEN (Strictly owning Student on Resolved complaint)
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/feedback', requireAuth, requireRoles('Student', 'Admin'), async (req, res) => {
  const complaintId = parseInt(req.body.complaintId, 10);
  const rating = parseInt(req.body.rating, 10);
  const comments = req.body.comments ? String(req.body.comments).trim().slice(0, 300) : '';

  if (isNaN(complaintId) || isNaN(rating) || rating < 1 || rating > 5) {
    const inspectorEvents = pushInspectorEvents([
      { k: 'rej', t: `CHECK constraint violation: feedback.rating must be BETWEEN 1 AND 5.` },
    ]);
    return res.status(400).json({ error: 'Rating must be between 1 and 5.', inspectorEvents });
  }

  try {
    const { data: comp } = await supabase.from('v_complaint_details')
      .select('complaint_id, student_id, status, hostel_id, category_name')
      .eq('complaint_id', complaintId)
      .maybeSingle();

    if (!comp) return res.status(404).json({ error: 'Complaint not found.' });

    if (req.user.role === 'Student' && comp.student_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only rate your own complaints.' });
    }
    if (comp.status !== 'Resolved') {
      return res.status(400).json({ error: 'Feedback can only be submitted once a complaint is Resolved.' });
    }

    const studentId = req.user.role === 'Student' ? req.user.id : comp.student_id;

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
    if (rating <= 2) {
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

      // Notify assigned technician and warden about reopen
      const [{ data: activeAssign }, { data: hostelRow }] = await Promise.all([
        supabase.from('staff_assignment').select('staff_id').eq('complaint_id', complaintId).is('unassigned_at', null).maybeSingle(),
        supabase.from('hostel').select('warden_id').eq('hostel_id', comp.hostel_id).maybeSingle(),
      ]);
      const notifyIds = [activeAssign?.staff_id, hostelRow?.warden_id].filter(Boolean);
      if (notifyIds.length > 0) {
        const { data: staffEmails } = await supabase.from('staff').select('email').in('staff_id', notifyIds);
        await createNotifications((staffEmails || []).map((s) => ({
          user_email: s.email,
          message: `Ticket #${complaintId} (${comp.category_name}) was reopened by student (${rating}★ feedback).`,
        })));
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
        changed_by: req.user.name || 'Student',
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
// 19. STUDENT SUMMARY & REAL NOTIFICATIONS
// ─────────────────────────────────────────────────────────────────────────
app.get('/api/student/summary', requireAuth, requireRoles('Student'), async (req, res) => {
  const { id } = req.user;
  const sql = `SELECT * FROM v_student_summary WHERE student_id = ${id};`;
  try {
    const { data, error } = await supabase.from('v_student_summary').select('*').eq('student_id', id).maybeSingle();
    if (error) throw error;
    res.json({ summary: data, sql });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/notifications', requireAuth, async (req, res) => {
  const { email } = req.user;
  const sql = `SELECT * FROM notification WHERE user_email = '${email}' ORDER BY created_at DESC LIMIT 25;`;
  try {
    const { data } = await supabase.from('notification')
      .select('*')
      .eq('user_email', email)
      .order('created_at', { ascending: false })
      .limit(25);
    res.json({ notifications: data || [], sql });
  } catch {
    res.json({ notifications: [], sql });
  }
});

app.patch('/api/notifications/read', requireAuth, async (req, res) => {
  const { email } = req.user;
  const sql = `UPDATE notification SET is_read = true WHERE user_email = '${email}' AND is_read = false;`;
  try {
    await supabase.from('notification').update({ is_read: true }).eq('user_email', email).eq('is_read', false);
    res.json({ message: 'All notifications marked read', sql });
  } catch {
    res.json({ message: 'done', sql });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 20. ADMIN ONLY: RESET DEMO SEED STATE
// ─────────────────────────────────────────────────────────────────────────
app.post('/api/demo/reset', requireAuth, requireRoles('Admin'), async (req, res) => {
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

registerInspectorAndDirectoryRoutes(app, {
  supabase,
  requireAuth,
  requireRoles,
  pushInspectorEvents,
  getWardenHostelId,
  enrichStaffList,
  staffDutyStatus: STAFF_DUTY_STATUS,
  inspectorState,
});

// ─────────────────────────────────────────────────────────────────────────
// START SERVER
// ─────────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\nCampus Complaint Tracker Backend running on port ${PORT}`);
  console.log(`API: http://localhost:${PORT}/api`);
  console.log(`Using service role key: ${process.env.SUPABASE_SERVICE_ROLE_KEY ? 'YES' : 'NO'}`);
});
