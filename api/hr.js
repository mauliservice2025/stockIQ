/* ==========================================================================
   STOCKIQ ENTERPRISE - HR MODULE REST API ROUTER & POSTGRESQL PERSISTENCE
   Append-only punch ledger (AUD-01), idempotency (PCH-07), trusted server
   timestamps (FR-07), GPS geofence validation, AES-256-GCM biometric template
   security, liveness & face matching, verification logs & assistance requests.
   ========================================================================== */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const pg = require('../database/pg');

const BIOMETRIC_MASTER_KEY = crypto.scryptSync(
  process.env.BIOMETRIC_SECRET || 'StockIQ-Enterprise-Biometric-AES256-Key-v1',
  'stockiq-biometric-salt-v1',
  32
);

const memStore = {
  punches: [],
  verificationLogs: [],
  collections: {}
};

let hrTablesEnsured = false;

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseBody(req, callback) {
  let body = '';
  req.on('data', chunk => { body += chunk.toString(); });
  req.on('end', () => {
    try {
      callback(null, body ? JSON.parse(body) : {});
    } catch (err) {
      callback(err);
    }
  });
}

function extractClientIp(req) {
  if (!req) return '127.0.0.1';
  const fwd = req.headers && req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  const addr = req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : '127.0.0.1';
  return String(addr).replace(/^::ffff:/, '');
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * (Math.sin(dLon / 2) ** 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function encryptBiometricTemplate(descriptor) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', BIOMETRIC_MASTER_KEY, iv);
  const plaintext = JSON.stringify(descriptor);
  let encrypted = cipher.update(plaintext, 'utf8', 'base64');
  encrypted += cipher.final('base64');
  const authTag = cipher.getAuthTag().toString('base64');
  const templateHash = crypto.createHash('sha256').update(plaintext).digest('hex');
  return {
    encrypted_template: encrypted,
    iv: iv.toString('base64'),
    auth_tag: authTag,
    template_hash: templateHash
  };
}

function decryptBiometricTemplate(profile) {
  if (!profile || !profile.encrypted_template || !profile.iv || !profile.auth_tag) return null;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    BIOMETRIC_MASTER_KEY,
    Buffer.from(profile.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(profile.auth_tag, 'base64'));
  let decrypted = decipher.update(profile.encrypted_template, 'base64', 'utf8');
  decrypted += decipher.final('utf8');
  const vec = JSON.parse(decrypted);
  return Array.isArray(vec) ? vec.map(Number) : null;
}

function cosineSimilarityPct(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 1e-8) return 0;
  const rawCos = Math.max(0, Math.min(1, dot / denom));

  // Calibrate spatial-gradient descriptor similarity to human confidence percentage:
  // - Distinct/unrelated human faces have baseline cosine dot in 0.40 - 0.62 range.
  //   These MUST map to a low confidence score (< 40%) so impostors are definitively rejected.
  // - Borderline / ambiguous angle captures: 0.65 - 0.74 (maps to 40% - 59%)
  // - Acceptable genuine face matches: 0.75 - 0.84 (maps to 65% - 84%)
  // - Strong genuine face matches: >= 0.85 (maps to 85% - 100%)
  let score;
  if (rawCos >= 0.85) {
    score = 85 + ((rawCos - 0.85) / 0.15) * 15;
  } else if (rawCos >= 0.75) {
    score = 65 + ((rawCos - 0.75) / 0.10) * 20;
  } else if (rawCos >= 0.65) {
    score = 40 + ((rawCos - 0.65) / 0.10) * 25;
  } else if (rawCos >= 0.45) {
    score = 15 + ((rawCos - 0.45) / 0.20) * 25;
  } else {
    score = Math.max(0, (rawCos / 0.45) * 15);
  }
  return Math.round(Math.max(0, Math.min(100, score)));
}

function redactFaceProfile(profile) {
  if (!profile || typeof profile !== 'object') return profile;
  const { encrypted_template, iv, auth_tag, descriptor, ...safe } = profile;
  return {
    ...safe,
    has_template: Boolean(encrypted_template || safe.template_hash)
  };
}

async function ensureHrTables() {
  if (hrTablesEnsured || !pg.isAvailable()) return;
  try {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS hr_punches (
        id VARCHAR(80) PRIMARY KEY,
        employee_id VARCHAR(80) NOT NULL,
        employee_code VARCHAR(80),
        request_key VARCHAR(120) UNIQUE,
        event_type VARCHAR(30) NOT NULL,
        attendance_date VARCHAR(20) NOT NULL,
        server_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        device_timestamp VARCHAR(64),
        is_offline BOOLEAN DEFAULT FALSE,
        capture_mode VARCHAR(30) DEFAULT 'WEB',
        branch_id VARCHAR(64),
        device_id VARCHAR(120),
        ip_address VARCHAR(80),
        latitude DOUBLE PRECISION,
        longitude DOUBLE PRECISION,
        gps_accuracy DOUBLE PRECISION,
        location_result VARCHAR(40) DEFAULT 'NOT_CAPTURED',
        face_verification_status VARCHAR(30) DEFAULT 'NOT_REQUIRED',
        liveness_status VARCHAR(30) DEFAULT 'NOT_REQUIRED',
        face_match_score DOUBLE PRECISION,
        liveness_score DOUBLE PRECISION,
        verification_reference VARCHAR(100),
        attendance_source VARCHAR(40) DEFAULT 'WEB',
        transaction_status VARCHAR(30) DEFAULT 'SUCCESS',
        remarks TEXT DEFAULT '',
        metadata JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const punchCols = [
      'ALTER TABLE hr_punches ADD COLUMN IF NOT EXISTS gps_accuracy DOUBLE PRECISION;',
      "ALTER TABLE hr_punches ADD COLUMN IF NOT EXISTS face_verification_status VARCHAR(30) DEFAULT 'NOT_REQUIRED';",
      "ALTER TABLE hr_punches ADD COLUMN IF NOT EXISTS liveness_status VARCHAR(30) DEFAULT 'NOT_REQUIRED';",
      'ALTER TABLE hr_punches ADD COLUMN IF NOT EXISTS face_match_score DOUBLE PRECISION;',
      'ALTER TABLE hr_punches ADD COLUMN IF NOT EXISTS liveness_score DOUBLE PRECISION;',
      'ALTER TABLE hr_punches ADD COLUMN IF NOT EXISTS verification_reference VARCHAR(100);',
      "ALTER TABLE hr_punches ADD COLUMN IF NOT EXISTS attendance_source VARCHAR(40) DEFAULT 'WEB';",
      "ALTER TABLE hr_punches ADD COLUMN IF NOT EXISTS transaction_status VARCHAR(30) DEFAULT 'SUCCESS';",
      "ALTER TABLE hr_punches ADD COLUMN IF NOT EXISTS remarks TEXT DEFAULT '';"
    ];
    for (const ddl of punchCols) {
      await pg.query(ddl).catch(() => {});
    }

    await pg.query(`
      CREATE TABLE IF NOT EXISTS hr_verification_logs (
        id VARCHAR(80) PRIMARY KEY,
        employee_id VARCHAR(80),
        employee_code VARCHAR(80),
        facility_id VARCHAR(64),
        punch_type VARCHAR(30),
        attendance_date VARCHAR(20),
        server_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        latitude DOUBLE PRECISION,
        longitude DOUBLE PRECISION,
        gps_accuracy DOUBLE PRECISION,
        geofence_status VARCHAR(40),
        face_verification VARCHAR(30),
        liveness_status VARCHAR(30),
        face_match_score DOUBLE PRECISION,
        liveness_score DOUBLE PRECISION,
        verification_reference VARCHAR(100),
        device_id VARCHAR(120),
        ip_address VARCHAR(80),
        attendance_source VARCHAR(40) DEFAULT 'FACE',
        transaction_status VARCHAR(30) NOT NULL,
        failure_code VARCHAR(60),
        remarks TEXT DEFAULT '',
        metadata JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await pg.query(`
      CREATE TABLE IF NOT EXISTS hr_records (
        collection_name VARCHAR(80) NOT NULL,
        record_id VARCHAR(120) NOT NULL,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (collection_name, record_id)
      );
    `);
    await pg.query(`CREATE INDEX IF NOT EXISTS idx_hr_punches_emp_date ON hr_punches (employee_id, attendance_date);`);
    await pg.query(`CREATE INDEX IF NOT EXISTS idx_hr_verif_logs_emp_date ON hr_verification_logs (employee_id, attendance_date);`);
    await pg.query(`CREATE INDEX IF NOT EXISTS idx_hr_records_coll ON hr_records (collection_name);`);
    hrTablesEnsured = true;
  } catch (err) {
    console.warn('[HR API] Ensure tables warning:', err.message);
  }
}

function toLocalDateStr(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatPunchRow(r) {
  const meta = (r.metadata && typeof r.metadata === 'object') ? r.metadata : {};
  const attDate = r.attendance_date instanceof Date ? toLocalDateStr(r.attendance_date) : String(r.attendance_date || '').slice(0, 10);
  return {
    ...meta,
    id: r.id,
    employee_id: r.employee_id,
    employee_code: r.employee_code || meta.employee_code || '',
    request_key: r.request_key,
    event_type: r.event_type,
    attendance_date: attDate,
    server_timestamp: r.server_timestamp instanceof Date ? r.server_timestamp.toISOString() : r.server_timestamp,
    device_timestamp: r.device_timestamp || meta.device_timestamp || '',
    is_offline: Boolean(r.is_offline),
    capture_mode: r.capture_mode || 'WEB',
    branch_id: r.branch_id || '',
    device_id: r.device_id || '',
    ip_address: r.ip_address || '',
    latitude: r.latitude !== null && r.latitude !== undefined ? Number(r.latitude) : null,
    longitude: r.longitude !== null && r.longitude !== undefined ? Number(r.longitude) : null,
    gps_accuracy: r.gps_accuracy !== null && r.gps_accuracy !== undefined ? Number(r.gps_accuracy) : (meta.gps_accuracy ?? null),
    location_result: r.location_result || 'NOT_CAPTURED',
    face_verification_status: r.face_verification_status || meta.face_verification_status || 'NOT_REQUIRED',
    liveness_status: r.liveness_status || meta.liveness_status || 'NOT_REQUIRED',
    face_match_score: r.face_match_score !== null && r.face_match_score !== undefined ? Number(r.face_match_score) : (meta.face_match_score ?? null),
    liveness_score: r.liveness_score !== null && r.liveness_score !== undefined ? Number(r.liveness_score) : (meta.liveness_score ?? null),
    verification_reference: r.verification_reference || meta.verification_reference || '',
    attendance_source: r.attendance_source || meta.attendance_source || r.capture_mode || 'WEB',
    transaction_status: r.transaction_status || meta.transaction_status || 'SUCCESS',
    remarks: r.remarks || meta.remarks || '',
    created_at: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
  };
}

function formatVerifLogRow(r) {
  const attDate = r.attendance_date instanceof Date ? toLocalDateStr(r.attendance_date) : String(r.attendance_date || '').slice(0, 10);
  return {
    id: r.id,
    employee_id: r.employee_id || '',
    employee_code: r.employee_code || '',
    facility_id: r.facility_id || '',
    punch_type: r.punch_type || '',
    attendance_date: attDate,
    server_timestamp: r.server_timestamp instanceof Date ? r.server_timestamp.toISOString() : r.server_timestamp,
    latitude: r.latitude !== null && r.latitude !== undefined ? Number(r.latitude) : null,
    longitude: r.longitude !== null && r.longitude !== undefined ? Number(r.longitude) : null,
    gps_accuracy: r.gps_accuracy !== null && r.gps_accuracy !== undefined ? Number(r.gps_accuracy) : null,
    geofence_status: r.geofence_status || 'NOT_CHECKED',
    face_verification: r.face_verification || 'NOT_CHECKED',
    liveness_status: r.liveness_status || 'NOT_CHECKED',
    face_match_score: r.face_match_score !== null && r.face_match_score !== undefined ? Number(r.face_match_score) : null,
    liveness_score: r.liveness_score !== null && r.liveness_score !== undefined ? Number(r.liveness_score) : null,
    verification_reference: r.verification_reference || '',
    device_id: r.device_id || '',
    ip_address: r.ip_address || '',
    attendance_source: r.attendance_source || 'FACE',
    transaction_status: r.transaction_status || 'FAILED',
    failure_code: r.failure_code || '',
    remarks: r.remarks || '',
    metadata: (r.metadata && typeof r.metadata === 'object') ? r.metadata : {},
    created_at: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
  };
}

async function getHrCollection(collectionName) {
  if (pg.isAvailable()) {
    try {
      const res = await pg.query(
        'SELECT payload FROM hr_records WHERE collection_name = $1 ORDER BY updated_at DESC;',
        [collectionName]
      );
      return res.rows.map(r => r.payload).filter(Boolean);
    } catch (err) {
      console.warn(`[HR API] getHrCollection(${collectionName}) PG fallback:`, err.message);
    }
  }
  return [...(memStore.collections[collectionName] || [])];
}

async function getHrRecordById(collectionName, recordId) {
  if (!recordId) return null;
  if (pg.isAvailable()) {
    try {
      const res = await pg.query(
        'SELECT payload FROM hr_records WHERE collection_name = $1 AND record_id = $2 LIMIT 1;',
        [collectionName, String(recordId)]
      );
      return res.rowCount > 0 ? res.rows[0].payload : null;
    } catch (_) {}
  }
  return (memStore.collections[collectionName] || []).find(r => r && String(r.id) === String(recordId)) || null;
}

async function upsertHrRecord(collectionName, record) {
  if (!record || !record.id) return record;
  const col = String(collectionName);
  const id = String(record.id);

  if (!memStore.collections[col]) memStore.collections[col] = [];
  const idx = memStore.collections[col].findIndex(r => r && String(r.id) === id);
  if (idx !== -1) memStore.collections[col][idx] = record;
  else memStore.collections[col].unshift(record);

  if (pg.isAvailable()) {
    try {
      await pg.query(
        `INSERT INTO hr_records (collection_name, record_id, payload, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW())
         ON CONFLICT (collection_name, record_id) DO UPDATE SET
           payload = EXCLUDED.payload,
           updated_at = NOW();`,
        [col, id, JSON.stringify(record)]
      );
    } catch (err) {
      console.warn(`[HR API] Upsert ${col}/${id} PG error:`, err.message);
    }
  }
  return record;
}

async function getEffectivePolicy() {
  const list = await getHrCollection('hr_policies');
  const saved = list[0] || {};
  return {
    face_match_threshold_pct: 70,
    min_liveness_score: 50,
    max_failed_attempts: 5,
    lockout_minutes: 5,
    default_geofence_radius_m: 100,
    default_max_gps_accuracy_m: 300,
    biometric_retention_years: 3,
    allow_alternative_manual_attendance: true,
    ...saved,
    // Strict biometric facial match threshold to prevent impostor / buddy-punch acceptance
    face_match_threshold_pct: (saved.face_match_threshold_pct !== undefined && Number(saved.face_match_threshold_pct) >= 40 && Number(saved.face_match_threshold_pct) <= 95)
      ? Number(saved.face_match_threshold_pct)
      : 70,
    min_liveness_score: (saved.min_liveness_score !== undefined && Number(saved.min_liveness_score) <= 50)
      ? Number(saved.min_liveness_score)
      : 50,
    lockout_minutes: (saved.lockout_minutes !== undefined && Number(saved.lockout_minutes) <= 5)
      ? Number(saved.lockout_minutes)
      : 5
  };
}

async function getEffectiveApplicationRules() {
  const list = await getHrCollection('hr_application_rules');
  const saved = (Array.isArray(list) ? list.find(r => r && r.status === 'Active') || list[0] : null) || {};
  return {
    id: saved.id || 'HR-APP-RULE-DEFAULT',
    configuration_name: saved.configuration_name || 'Attendance & Leave Rules',
    missed_punch_allowed: saved.missed_punch_allowed !== false,
    missed_punch_period: saved.missed_punch_period || 'WITHIN_7_DAYS',
    leave_allowed: saved.leave_allowed !== false,
    leave_period: saved.leave_period || 'WITHIN_7_DAYS',
    period_type: saved.period_type || 'DAYS',
    effective_from: saved.effective_from || '2026-11-01',
    effective_to: saved.effective_to || '',
    status: saved.status || 'Active',
    ...saved
  };
}

async function validateServerApplicationPeriod({ type, targetDate, toDate, employeeId, appliedByUserId, reason, specialOverride }) {
  const rules = await getEffectiveApplicationRules();
  const today = toLocalDateStr(new Date());

  // Check if disabled by policy (TC07, TC08)
  if (type === 'MISSED_PUNCH' && rules.missed_punch_allowed === false) {
    return { allowed: false, error: 'Attendance correction requests are currently disabled.' };
  }
  if (type === 'LEAVE' && rules.leave_allowed === false) {
    return { allowed: false, error: 'Leave applications are currently disabled.' };
  }

  // Find target employee and submitter
  const allEmps = await getHrCollection('hr_employees');
  const targetEmp = allEmps.find(e => e && (String(e.id) === String(employeeId) || String(e.employee_code) === String(employeeId)));
  const submitterEmp = allEmps.find(e => e && (
    String(e.user_id) === String(appliedByUserId) ||
    String(e.id) === String(appliedByUserId) ||
    String(e.employee_code) === String(appliedByUserId)
  ));

  // Determine isSelf
  const isSelf = Boolean(
    targetEmp && appliedByUserId && (
      String(targetEmp.user_id) === String(appliedByUserId) ||
      String(targetEmp.id) === String(appliedByUserId) ||
      String(targetEmp.employee_code) === String(appliedByUserId) ||
      (submitterEmp && String(submitterEmp.id) === String(targetEmp.id))
    )
  );

  // If Manager/Authorized Person applying on behalf of Staff (Section 8 / TC10-TC15)
  if (!isSelf) {
    // 1. Hierarchy verification (TC14)
    const isAdmin = appliedByUserId === 'USR-001' || appliedByUserId === 'admin' ||
      (submitterEmp && ['ROLE-ADMIN', 'ROLE-OWNER', 'ROLE-HR-MGR'].includes(submitterEmp.primary_role));
    const isDirectManager = targetEmp && (
      (submitterEmp && String(targetEmp.reporting_manager_id) === String(submitterEmp.id)) ||
      (submitterEmp && String(targetEmp.reporting_manager_id) === String(submitterEmp.employee_code)) ||
      String(targetEmp.reporting_manager_id) === String(appliedByUserId)
    );

    if (!isDirectManager && !isAdmin) {
      return { allowed: false, error: 'You are only authorized to submit requests for employees reporting to you.' };
    }

    // 2. Reason is mandatory when submitting on behalf of staff (TC15)
    if (!reason || !String(reason).trim()) {
      return { allowed: false, error: 'Reason is required when submitting a request on behalf of an employee.' };
    }

    // 3. Manager bypasses period restrictions for staff! (TC10, TC11)
    return { allowed: true, isSelf: false, isStaff: true, bypassed: true };
  }

  // Self Application: Manager applying for self has NO bypass (TC12, TC13)
  if (specialOverride) {
    return { allowed: true, specialOverride: true };
  }

  const periodConfig = type === 'MISSED_PUNCH' ? rules.missed_punch_period : rules.leave_period;
  const tDate = String(targetDate || '').slice(0, 10);
  if (!tDate) {
    return { allowed: false, error: 'Target date is required.' };
  }

  const diffDays = Math.floor((Date.parse(today + 'T00:00:00Z') - Date.parse(tDate + 'T00:00:00Z')) / 86400000);

  let expired = false;
  if (periodConfig === 'WITHIN_7_DAYS') {
    if (diffDays > 7) expired = true;
  } else if (periodConfig === 'WITHIN_15_DAYS') {
    if (diffDays > 15) expired = true;
  } else if (periodConfig === 'WITHIN_30_DAYS') {
    if (diffDays > 30) expired = true;
  } else if (periodConfig === 'CURRENT_MONTH_ONLY') {
    if (tDate.slice(0, 7) !== today.slice(0, 7)) expired = true;
    if (type === 'LEAVE' && toDate && String(toDate).slice(0, 7) !== today.slice(0, 7)) expired = true;
  } else if (periodConfig === 'PREV_AND_CURRENT_MONTH') {
    const [y, m] = today.split('-').map(Number);
    const prevM = m === 1 ? 12 : m - 1;
    const prevY = m === 1 ? y - 1 : y;
    const prevMonthStr = `${prevY}-${String(prevM).padStart(2, '0')}`;
    const curMonthStr = today.slice(0, 7);
    if (tDate.slice(0, 7) !== curMonthStr && tDate.slice(0, 7) !== prevMonthStr) expired = true;
  }

  if (expired) {
    const errorMsg = type === 'MISSED_PUNCH'
      ? 'Attendance correction request period has expired.'
      : 'Leave application period has expired.';
    return { allowed: false, error: errorMsg };
  }

  return { allowed: true, isSelf: true, isStaff: false };
}

async function getFacilityMasterAndConfig(facilityId, pol) {
  let plant = null;
  if (pg.isAvailable() && facilityId) {
    try {
      const fRes = await pg.query(
        'SELECT * FROM facilities WHERE id = $1 OR UPPER(code) = UPPER($1) LIMIT 1;',
        [String(facilityId)]
      );
      if (fRes.rowCount > 0) plant = fRes.rows[0];
    } catch (_) {}
  }

  const savedCfg = await getHrRecordById('hr_facility_configs', facilityId) ||
    (plant ? await getHrRecordById('hr_facility_configs', plant.id) : null);

  const cfg = {
    id: (plant && plant.id) || facilityId,
    facility_id: (plant && plant.id) || facilityId,
    facility_code: (savedCfg && savedCfg.facility_code) || (plant && plant.code) || facilityId,
    facility_name: (savedCfg && savedCfg.facility_name) || (plant && plant.name) || facilityId,
    address: (savedCfg && savedCfg.address) || (plant && [plant.address, plant.city, plant.state, plant.pincode].filter(Boolean).join(', ')) || '',
    latitude: savedCfg && savedCfg.latitude !== undefined && savedCfg.latitude !== null && savedCfg.latitude !== '' ? Number(savedCfg.latitude) : null,
    longitude: savedCfg && savedCfg.longitude !== undefined && savedCfg.longitude !== null && savedCfg.longitude !== '' ? Number(savedCfg.longitude) : null,
    geofence_radius_m: Number((savedCfg && savedCfg.geofence_radius_m) || pol.default_geofence_radius_m || 100),
    max_gps_accuracy_m: Number((savedCfg && savedCfg.max_gps_accuracy_m) || pol.default_max_gps_accuracy_m || 300),
    location_validation_enabled: savedCfg && savedCfg.location_validation_enabled !== undefined ? Boolean(savedCfg.location_validation_enabled) : true,
    face_validation_enabled: savedCfg && savedCfg.face_validation_enabled !== undefined ? Boolean(savedCfg.face_validation_enabled) : true,
    liveness_validation_enabled: savedCfg && savedCfg.liveness_validation_enabled !== undefined ? Boolean(savedCfg.liveness_validation_enabled) : true,
    status: (savedCfg && savedCfg.status) || ((plant && plant.is_active === false) ? 'INACTIVE' : 'ACTIVE')
  };
  return { plant, cfg };
}

async function getPunchesForEmployee(employeeId) {
  if (pg.isAvailable()) {
    try {
      const res = await pg.query(
        'SELECT * FROM hr_punches WHERE employee_id = $1 ORDER BY server_timestamp ASC, created_at ASC;',
        [String(employeeId)]
      );
      return res.rows.map(formatPunchRow);
    } catch (_) {}
  }
  return memStore.punches
    .filter(p => String(p.employee_id) === String(employeeId))
    .sort((a, b) => Date.parse(a.server_timestamp) - Date.parse(b.server_timestamp));
}

function inspectEmployeeSession(punches, todayDateStr) {
  let openIn = null;
  let openBreak = null;
  let completedToday = false;
  let lastOutToday = null;

  (punches || []).forEach(p => {
    const isPunchIn = p.event_type === 'PUNCH_IN' || p.event_type === 'IN' || p.punch_type === 'PUNCH_IN' || p.punch_type === 'IN';
    const isBreakStart = p.event_type === 'BREAK_START';
    const isBreakEnd = p.event_type === 'BREAK_END';
    const isPunchOut = p.event_type === 'PUNCH_OUT' || p.event_type === 'OUT' || p.punch_type === 'PUNCH_OUT' || p.punch_type === 'OUT';

    if (isPunchIn) {
      openIn = p;
      openBreak = null;
    } else if (isBreakStart && openIn) {
      openBreak = p;
    } else if (isBreakEnd && openIn) {
      openBreak = null;
    } else if (isPunchOut) {
      if (p.attendance_date === todayDateStr && p.capture_mode !== 'SYSTEM_AUTO_CLOSE') {
        completedToday = true;
        lastOutToday = p;
      }
      openIn = null;
      openBreak = null;
    }
  });

  let previousSinglePunch = null;
  if (openIn && openIn.attendance_date < todayDateStr) {
    previousSinglePunch = openIn;
    openIn = null;
    openBreak = null;
  }

  return { openIn, openBreak, completedToday, lastOutToday, previousSinglePunch };
}

async function logVerificationAttempt(req, entry) {
  const rec = {
    id: entry.id || `VLOG-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    employee_id: entry.employee_id || '',
    employee_code: entry.employee_code || '',
    facility_id: entry.facility_id || '',
    punch_type: entry.punch_type || '',
    attendance_date: entry.attendance_date || toLocalDateStr(new Date()),
    server_timestamp: entry.server_timestamp || new Date().toISOString(),
    latitude: entry.latitude !== undefined && entry.latitude !== null ? Number(entry.latitude) : null,
    longitude: entry.longitude !== undefined && entry.longitude !== null ? Number(entry.longitude) : null,
    gps_accuracy: entry.gps_accuracy !== undefined && entry.gps_accuracy !== null ? Number(entry.gps_accuracy) : null,
    geofence_status: entry.geofence_status || 'NOT_CHECKED',
    face_verification: entry.face_verification || 'NOT_CHECKED',
    liveness_status: entry.liveness_status || 'NOT_CHECKED',
    face_match_score: entry.face_match_score !== undefined && entry.face_match_score !== null ? Number(entry.face_match_score) : null,
    liveness_score: entry.liveness_score !== undefined && entry.liveness_score !== null ? Number(entry.liveness_score) : null,
    verification_reference: entry.verification_reference || '',
    device_id: entry.device_id || 'WEB-BROWSER',
    ip_address: extractClientIp(req),
    attendance_source: entry.attendance_source || 'FACE',
    transaction_status: entry.transaction_status || 'FAILED',
    failure_code: entry.failure_code || '',
    remarks: entry.remarks || '',
    metadata: entry.metadata || {},
    created_at: new Date().toISOString()
  };

  if (pg.isAvailable()) {
    try {
      await pg.query(
        `INSERT INTO hr_verification_logs (
          id, employee_id, employee_code, facility_id, punch_type, attendance_date, server_timestamp,
          latitude, longitude, gps_accuracy, geofence_status, face_verification, liveness_status,
          face_match_score, liveness_score, verification_reference, device_id, ip_address,
          attendance_source, transaction_status, failure_code, remarks, metadata
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23::jsonb);`,
        [
          rec.id, rec.employee_id, rec.employee_code, rec.facility_id, rec.punch_type, rec.attendance_date, rec.server_timestamp,
          rec.latitude, rec.longitude, rec.gps_accuracy, rec.geofence_status, rec.face_verification, rec.liveness_status,
          rec.face_match_score, rec.liveness_score, rec.verification_reference, rec.device_id, rec.ip_address,
          rec.attendance_source, rec.transaction_status, rec.failure_code, rec.remarks, JSON.stringify(rec.metadata)
        ]
      );
    } catch (err) {
      console.warn('[HR VerifLog] Insert PG warning:', err.message);
    }
  }
  memStore.verificationLogs.unshift(rec);
  return rec;
}

async function getConsecutiveFailedAttempts(employeeId, windowMins = 5) {
  const cutoffIso = new Date(Date.now() - windowMins * 60000).toISOString();
  let rows = [];
  if (pg.isAvailable()) {
    try {
      const res = await pg.query(
        `SELECT transaction_status, failure_code, server_timestamp
         FROM hr_verification_logs
         WHERE employee_id = $1 AND server_timestamp >= $2
         ORDER BY server_timestamp DESC LIMIT 30;`,
        [String(employeeId), cutoffIso]
      );
      rows = res.rows;
    } catch (_) {}
  } else {
    rows = memStore.verificationLogs.filter(l => String(l.employee_id) === String(employeeId) && String(l.server_timestamp) >= cutoffIso);
  }

  let streak = 0;
  for (const r of rows) {
    if (r.transaction_status === 'SUCCESS') break;
    if (r.transaction_status === 'FAILED' && ['FACE_MISMATCH', 'LIVENESS_FAILED', 'NO_FACE_DETECTED', 'MULTIPLE_FACES_DETECTED'].includes(r.failure_code)) {
      streak++;
    }
  }
  return streak;
}

async function insertPunchRecord(req, p) {
  const reqKey = p.request_key ? String(p.request_key).trim() : `RK-${p.employee_id}-${p.event_type}-${Date.now()}`;
  const serverTs = p.server_timestamp || new Date().toISOString();
  const clientIp = extractClientIp(req);

  if (pg.isAvailable()) {
    try {
      const existingRes = await pg.query('SELECT * FROM hr_punches WHERE request_key = $1 LIMIT 1;', [reqKey]);
      if (existingRes.rowCount > 0) {
        return { saved: formatPunchRow(existingRes.rows[0]), duplicate: true };
      }
      const punchId = p.id || `PCH-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const meta = {
        ...(p.metadata || {}),
        shift_id: p.shift_id || null,
        remarks: p.remarks || '',
        sync_gap_minutes: p.sync_gap_minutes || 0,
        offline_flagged: Boolean(p.offline_flagged)
      };
      const ins = await pg.query(
        `INSERT INTO hr_punches (
          id, employee_id, employee_code, request_key, event_type, attendance_date,
          server_timestamp, device_timestamp, is_offline, capture_mode, branch_id,
          device_id, ip_address, latitude, longitude, gps_accuracy, location_result,
          face_verification_status, liveness_status, face_match_score, liveness_score,
          verification_reference, attendance_source, transaction_status, remarks, metadata
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26::jsonb) RETURNING *;`,
        [
          punchId,
          String(p.employee_id),
          p.employee_code || null,
          reqKey,
          String(p.event_type),
          p.attendance_date ? String(p.attendance_date).slice(0, 10) : toLocalDateStr(serverTs),
          serverTs,
          p.device_timestamp || serverTs,
          Boolean(p.is_offline),
          p.capture_mode || 'WEB',
          p.branch_id || null,
          p.device_id || null,
          clientIp,
          p.latitude !== undefined && p.latitude !== null ? Number(p.latitude) : null,
          p.longitude !== undefined && p.longitude !== null ? Number(p.longitude) : null,
          p.gps_accuracy !== undefined && p.gps_accuracy !== null ? Number(p.gps_accuracy) : null,
          p.location_result || 'NOT_CAPTURED',
          p.face_verification_status || 'NOT_REQUIRED',
          p.liveness_status || 'NOT_REQUIRED',
          p.face_match_score !== undefined && p.face_match_score !== null ? Number(p.face_match_score) : null,
          p.liveness_score !== undefined && p.liveness_score !== null ? Number(p.liveness_score) : null,
          p.verification_reference || null,
          p.attendance_source || p.capture_mode || 'WEB',
          p.transaction_status || 'SUCCESS',
          p.remarks || '',
          JSON.stringify(meta)
        ]
      );
      const saved = formatPunchRow(ins.rows[0]);
      memStore.punches.unshift(saved);
      return { saved, duplicate: false };
    } catch (err) {
      console.warn('[HR API] Punch insert PG error:', err.message);
    }
  }

  const dupMem = memStore.punches.find(x => x.request_key === reqKey);
  if (dupMem) return { saved: dupMem, duplicate: true };

  const memPunch = {
    ...p,
    id: p.id || `PCH-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    request_key: reqKey,
    attendance_date: p.attendance_date ? String(p.attendance_date).slice(0, 10) : toLocalDateStr(serverTs),
    server_timestamp: serverTs,
    ip_address: clientIp,
    duplicate: false
  };
  memStore.punches.unshift(memPunch);
  return { saved: memPunch, duplicate: false };
}

async function handlePunchPost(req, res, body) {
  const b = body || {};
  if (!b.employee_id || !b.event_type || !b.attendance_date) {
    return sendJson(res, 400, { error: 'employee_id, event_type, and attendance_date are required.' });
  }
  const { saved, duplicate } = await insertPunchRecord(req, b);
  return sendJson(res, duplicate ? 200 : 201, { ...saved, duplicate });
}

async function loadAllHrState() {
  await ensureHrTables();

  if (pg.isAvailable()) {
    try {
      const punchRes = await pg.query('SELECT * FROM hr_punches ORDER BY server_timestamp DESC, created_at DESC LIMIT 5000;');
      const punches = punchRes.rows.map(formatPunchRow);

      const vlogRes = await pg.query('SELECT * FROM hr_verification_logs ORDER BY server_timestamp DESC, created_at DESC LIMIT 1000;');
      const verificationLogs = vlogRes.rows.map(formatVerifLogRow);

      const collections = {};
      const recRes = await pg.query('SELECT collection_name, payload FROM hr_records ORDER BY updated_at DESC;');
      recRes.rows.forEach(row => {
        if (!collections[row.collection_name]) collections[row.collection_name] = [];
        const item = row.collection_name === 'hr_face_profiles'
          ? redactFaceProfile(row.payload)
          : row.payload;
        collections[row.collection_name].push(item);
      });
      return {
        serverTime: new Date().toISOString(),
        punches,
        verificationLogs,
        collections
      };
    } catch (err) {
      console.warn('[HR API] State load fallback:', err.message);
    }
  }

  const collections = {};
  Object.keys(memStore.collections).forEach(k => {
    collections[k] = k === 'hr_face_profiles'
      ? memStore.collections[k].map(redactFaceProfile)
      : [...memStore.collections[k]];
  });
  return {
    serverTime: new Date().toISOString(),
    punches: [...memStore.punches],
    verificationLogs: [...memStore.verificationLogs],
    collections
  };
}

/**
 * Shared server-side geofence & GPS accuracy validator (§4, §6, §8.1).
 * Features enterprise indoor GPS jitter tolerance & adaptive punch-out geofencing.
 */
function evaluateGeofenceServer(cfg, coords, punchType = 'PUNCH_IN') {
  if (!cfg.location_validation_enabled) {
    return { ok: true, geofence_status: 'DISABLED', distance_meters: null, note: 'Location validation disabled for this facility.' };
  }
  if (cfg.latitude === null || cfg.longitude === null || isNaN(cfg.latitude) || isNaN(cfg.longitude)) {
    return {
      ok: false,
      code: 'FACILITY_GPS_NOT_CONFIGURED',
      geofence_status: 'NOT_CONFIGURED',
      error: `Facility "${cfg.facility_name}" GPS coordinates are not configured yet. Ask HR/Admin to configure Latitude/Longitude in Face & Geofence Settings.`
    };
  }
  if (!coords || coords.latitude === undefined || coords.latitude === null || coords.longitude === undefined || coords.longitude === null || isNaN(Number(coords.latitude)) || isNaN(Number(coords.longitude))) {
    return {
      ok: false,
      code: 'GPS_UNAVAILABLE',
      geofence_status: 'UNAVAILABLE',
      error: 'Unable to obtain GPS coordinates. Enable location permissions and retry.'
    };
  }
  const lat = Number(coords.latitude);
  const lng = Number(coords.longitude);
  const accuracy = (coords.accuracy !== undefined && coords.accuracy !== null) ? Number(coords.accuracy) : 0;
  
  const isPunchOut = punchType === 'PUNCH_OUT' || punchType === 'OUT';
  // Enterprise workshop/commercial indoor accuracy threshold defaults to 300m
  const baseMaxAcc = Number(cfg.max_gps_accuracy_m || 300);
  // For Punch Out: employee is already verified on-site at this facility today.
  // Indoor GPS signal jitter / multipath drift often reaches 200m–350m inside workshops/garages.
  // We provide an adaptive indoor tolerance of at least 350m to avoid trapping employees from clocking out.
  const effectiveMaxAcc = isPunchOut ? Math.max(baseMaxAcc, 350) : Math.max(baseMaxAcc, 300);

  if (accuracy > effectiveMaxAcc) {
    return {
      ok: false,
      code: 'GPS_ACCURACY_INSUFFICIENT',
      geofence_status: 'ACCURACY_LOW',
      gps_accuracy: accuracy,
      max_gps_accuracy_m: effectiveMaxAcc,
      error: `GPS accuracy (±${Math.round(accuracy)}m) exceeds permitted limit (±${effectiveMaxAcc}m). Move near an open area or window and retry.`
    };
  }

  const dist = haversineMeters(lat, lng, Number(cfg.latitude), Number(cfg.longitude));
  const radius = Number(cfg.geofence_radius_m || 100);
  // Account for GPS accuracy confidence radius and indoor physical drift
  const accuracyBuffer = accuracy > 0 ? Math.min(accuracy * 0.5, 150) : 0;
  const effectiveRadius = isPunchOut ? Math.max(radius + accuracyBuffer, radius * 1.5) : (radius + accuracyBuffer);

  if (dist > effectiveRadius) {
    return {
      ok: false,
      code: 'OUTSIDE_GEOFENCE',
      geofence_status: 'INVALID',
      distance_meters: dist,
      radius_meters: radius,
      effective_radius_meters: Math.round(effectiveRadius),
      gps_accuracy: accuracy,
      error: `You are ${dist}m away from "${cfg.facility_name}" (allowed radius: ${radius}m). Reach the authorized facility or submit an Attendance Assistance Request.`
    };
  }

  return {
    ok: true,
    geofence_status: 'VALID',
    distance_meters: dist,
    radius_meters: radius,
    gps_accuracy: accuracy,
    note: `Verified within facility geofence (${dist}m <= ${Math.round(effectiveRadius)}m, accuracy ±${Math.round(accuracy)}m)`
  };
}

/**
 * Shared server-side pre-validation of employee status, facility status, lockout & session rules.
 */
async function precheckAttendanceEligibility(employeeId, facilityId, punchType) {
  const emp = await getHrRecordById('hr_employees', employeeId);
  if (!emp) {
    return { ok: false, code: 'EMPLOYEE_NOT_FOUND', error: 'Employee profile not found on server.' };
  }
  if (emp.status !== 'Active' && emp.status !== 'ACTIVE' && emp.status !== 'On Notice') {
    return { ok: false, code: 'EMPLOYEE_INACTIVE', error: `Employee status is "${emp.status}". Only Active employees can record attendance.` };
  }

  const pol = await getEffectivePolicy();
  const { cfg } = await getFacilityMasterAndConfig(facilityId || emp.plant_id, pol);
  if (!cfg || cfg.status === 'INACTIVE') {
    return { ok: false, code: 'FACILITY_INACTIVE', error: `Facility "${(cfg && cfg.facility_name) || facilityId}" is currently inactive.`, emp, cfg, pol };
  }

  const serverNow = new Date();
  const todayStr = toLocalDateStr(serverNow);
  const punches = await getPunchesForEmployee(emp.id);
  const session = inspectEmployeeSession(punches, todayStr);

  if (session.previousSinglePunch) {
    // If a punch was left unclosed on a previous date, record the SYSTEM_AUTO_CLOSE marker
    // so it is formally marked as a Single Punch (Missing Out Punch) requiring correction request.
    try {
      const autoCloseKey = `AUTOCLOSE-${emp.id}-${session.previousSinglePunch.id}`;
      const existingClose = punches.find(p => p.request_key === autoCloseKey || (p.capture_mode === 'SYSTEM_AUTO_CLOSE' && p.attendance_date === session.previousSinglePunch.attendance_date));
      if (!existingClose) {
        await insertPunchRecord(null, {
          employee_id: emp.id,
          employee_code: emp.employee_code,
          request_key: autoCloseKey,
          event_type: 'PUNCH_OUT',
          attendance_date: session.previousSinglePunch.attendance_date,
          capture_mode: 'SYSTEM_AUTO_CLOSE',
          branch_id: session.previousSinglePunch.branch_id || emp.plant_id,
          device_id: 'SYSTEM-SCHEDULER',
          location_result: 'SYSTEM_AUTO_CLOSE',
          remarks: 'Auto-closed stale session on date turnover (Single Punch / Missing Out Punch).',
          metadata: { system_auto_close: true, missing_punch_flag: true, single_punch: true }
        });
      }
    } catch (e) {
      console.warn('[HR API] Auto-close stale punch marker error:', e.message);
    }
  }

  if (punchType === 'PUNCH_IN') {
    if (session.openIn) {
      return { ok: false, code: 'DUPLICATE_PUNCH_IN', error: `Duplicate Punch In blocked: active Punch In exists from ${session.openIn.attendance_date}. Please Punch Out first.`, emp, cfg, pol, session };
    }
    if (session.completedToday) {
      return { ok: false, code: 'ALREADY_PUNCHED_OUT', error: `Attendance already completed for ${todayStr} (already Punched Out). Raise an Attendance Assistance Request if a correction is needed.`, emp, cfg, pol, session };
    }
  } else if (punchType === 'PUNCH_OUT') {
    if (!session.openIn) {
      return { ok: false, code: 'NO_ACTIVE_PUNCH_IN', error: 'Cannot Punch Out without an active Punch In session for today.', emp, cfg, pol, session };
    }
    if (session.openBreak) {
      return { ok: false, code: 'OPEN_BREAK_ACTIVE', error: 'Break is still active. Please close your active break before Punch Out.', emp, cfg, pol, session };
    }
    if (serverNow.getTime() <= Date.parse(session.openIn.server_timestamp)) {
      return { ok: false, code: 'INVALID_PUNCH_ORDER', error: 'Punch Out time must be later than Punch In time.', emp, cfg, pol, session };
    }
  } else {
    return { ok: false, code: 'INVALID_PUNCH_TYPE', error: 'Punch type must be IN/PUNCH_IN or OUT/PUNCH_OUT.', emp, cfg, pol, session };
  }

  const failedStreak = await getConsecutiveFailedAttempts(emp.id, Number(pol.lockout_minutes || 5));
  const maxRetries = Number(pol.max_failed_attempts || 5);
  if (failedStreak >= maxRetries) {
    return {
      ok: false,
      code: 'RETRY_LIMIT_EXCEEDED',
      failed_attempts: failedStreak,
      max_attempts: maxRetries,
      error: `Verification locked after ${failedStreak} consecutive failed attempts. Wait ${pol.lockout_minutes || 5} mins or submit an Attendance Assistance Request.`,
      emp, cfg, pol, session
    };
  }

  const faceProfile = await getHrRecordById('hr_face_profiles', emp.id);
  return { ok: true, emp, cfg, pol, session, failedStreak, maxRetries, faceProfile, todayStr, serverNow };
}

async function handleRequest(req, res, pathname) {
  if (!pathname.startsWith('/api/hr')) return false;
  await ensureHrTables();

  if (pathname === '/api/hr/server-time' && req.method === 'GET') {
    const now = new Date();
    return sendJson(res, 200, { serverTime: now.toISOString(), serverDate: toLocalDateStr(now) });
  }

  if (pathname === '/api/hr/state' && req.method === 'GET') {
    const state = await loadAllHrState();
    return sendJson(res, 200, state);
  }

  // Attendance & Leave Application Rules Configuration (§1 & §6.9)
  if (pathname === '/api/hr/application-rules') {
    if (req.method === 'GET') {
      const rules = await getEffectiveApplicationRules();
      return sendJson(res, 200, rules);
    }
    if (req.method === 'POST') {
      return parseBody(req, async (err, body) => {
        if (err || !body) return sendJson(res, 400, { error: 'Invalid payload' });
        const record = {
          id: body.id || 'HR-APP-RULE-DEFAULT',
          configuration_name: body.configuration_name || 'Attendance & Leave Rules',
          missed_punch_allowed: body.missed_punch_allowed !== false,
          missed_punch_period: body.missed_punch_period || 'WITHIN_7_DAYS',
          leave_allowed: body.leave_allowed !== false,
          leave_period: body.leave_period || 'WITHIN_7_DAYS',
          period_type: body.period_type || 'DAYS',
          effective_from: body.effective_from || '2026-11-01',
          effective_to: body.effective_to || '',
          status: body.status || 'Active',
          updated_at: new Date().toISOString(),
          updated_by: body.updated_by || 'Administrator'
        };
        const saved = await upsertHrRecord('hr_application_rules', record);
        // Log audit record for administrator configuration change (Requirement 6.9)
        const auditRec = {
          id: `AUD-RULES-${Date.now()}`,
          timestamp: new Date().toISOString(),
          user: body.updated_by || 'Administrator',
          role: 'System Administrator',
          action: 'HR_APP_RULES_UPDATE',
          module: 'HR_GOVERNANCE',
          recordId: record.id,
          details: `Attendance & Leave Application Configuration updated. Missed Punch: ${record.missed_punch_period} (Allowed: ${record.missed_punch_allowed}), Leave: ${record.leave_period} (Allowed: ${record.leave_allowed}), Status: ${record.status}`
        };
        await upsertHrRecord('audit_logs', auditRec);
        return sendJson(res, 200, saved);
      });
    }
  }

  // Save Facility Geofence & Verification Configuration (§4)
  if (pathname === '/api/hr/facility-config' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      if (err || !body || !body.facility_id) {
        return sendJson(res, 400, { error: 'facility_id is required.' });
      }
      const id = String(body.facility_id);
      const lat = (body.latitude !== undefined && body.latitude !== null && body.latitude !== '') ? Number(body.latitude) : null;
      const lng = (body.longitude !== undefined && body.longitude !== null && body.longitude !== '') ? Number(body.longitude) : null;
      if ((lat !== null && (isNaN(lat) || lat < -90 || lat > 90)) || (lng !== null && (isNaN(lng) || lng < -180 || lng > 180))) {
        return sendJson(res, 400, { error: 'Valid GPS Latitude (-90..90) and Longitude (-180..180) are required.' });
      }
      const radius = Math.max(10, Math.min(10000, Number(body.geofence_radius_m || 100)));
      const maxAcc = Math.max(10, Math.min(5000, Number(body.max_gps_accuracy_m || 300)));
      const record = {
        id,
        facility_id: id,
        facility_code: body.facility_code || id,
        facility_name: body.facility_name || id,
        address: body.address || '',
        latitude: lat,
        longitude: lng,
        geofence_radius_m: radius,
        max_gps_accuracy_m: maxAcc,
        location_validation_enabled: body.location_validation_enabled !== false,
        face_validation_enabled: body.face_validation_enabled !== false,
        liveness_validation_enabled: body.liveness_validation_enabled !== false,
        status: body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
        updated_by: body.updated_by || 'HR/Admin',
        updated_at: new Date().toISOString()
      };
      await upsertHrRecord('hr_facility_configs', record);
      return sendJson(res, 200, record);
    });
  }

  // Employee Face Registration & Encrypted Template Storage (§5 & §8.4)
  if (pathname === '/api/hr/face/enroll' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      if (err || !body || !body.employee_id) {
        return sendJson(res, 400, { error: 'employee_id is required for face enrollment.' });
      }
      const emp = await getHrRecordById('hr_employees', body.employee_id);
      if (!emp) return sendJson(res, 404, { error: 'Employee profile not found.' });
      if (!body.consent_accepted) {
        return sendJson(res, 400, { error: 'Explicit biometric processing consent is required before enrollment.' });
      }
      if (Number(body.faces_detected) !== 1) {
        return sendJson(res, 400, { error: 'Exactly one clear face must be visible for enrollment.' });
      }
      if (Number(body.quality_score || 0) < 25) {
        return sendJson(res, 400, { error: 'Face image quality is too low. Ensure clear front lighting and retry.' });
      }
      if (!Array.isArray(body.descriptor) || body.descriptor.length !== 64) {
        return sendJson(res, 400, { error: 'Valid 64-d facial descriptor vector is required.' });
      }

      const encrypted = encryptBiometricTemplate(body.descriptor.map(Number));
      const nowIso = new Date().toISOString();
      const profile = {
        id: emp.id,
        employee_id: emp.id,
        employee_code: emp.employee_code || emp.id,
        employee_name: emp.full_name || '',
        consent_accepted: true,
        consent_version: body.consent_version || 'v1.0',
        consent_timestamp: nowIso,
        quality_score: Number(body.quality_score),
        ...encrypted,
        status: 'PENDING_APPROVAL',
        enrolled_by: body.enrolled_by || emp.full_name || emp.employee_code,
        enrolled_at: nowIso,
        approved_by: '',
        approved_at: '',
        remarks: body.remarks || 'Enrolled via Biometric Wizard (awaiting HR/Admin activation)'
      };
      await upsertHrRecord('hr_face_profiles', profile);
      await logVerificationAttempt(req, {
        employee_id: emp.id,
        employee_code: emp.employee_code,
        facility_id: emp.plant_id || '',
        punch_type: 'ENROLLMENT',
        attendance_date: toLocalDateStr(nowIso),
        geofence_status: 'N/A',
        face_verification: 'ENROLLED_PENDING',
        liveness_status: body.liveness_passed ? 'SUCCESS' : 'NOT_REQUIRED',
        liveness_score: body.liveness_score || null,
        verification_reference: `ENR-${Date.now().toString(36).toUpperCase()}`,
        attendance_source: 'BIOMETRIC_ENROLL',
        transaction_status: 'SUCCESS',
        remarks: 'Protected biometric template encrypted (AES-256-GCM) and queued for HR approval.'
      });
      return sendJson(res, 200, redactFaceProfile(profile));
    });
  }

  // HR/Admin Biometric Profile Approval / Rejection / Revocation (§5 Step 6)
  if (pathname === '/api/hr/face/approve' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      if (err || !body || !body.employee_id || !body.status) {
        return sendJson(res, 400, { error: 'employee_id and status (ACTIVE / REJECTED / REVOKED) are required.' });
      }
      const allowed = ['ACTIVE', 'REJECTED', 'REVOKED'];
      if (!allowed.includes(body.status)) {
        return sendJson(res, 400, { error: 'Invalid status. Must be ACTIVE, REJECTED, or REVOKED.' });
      }
      const existing = await getHrRecordById('hr_face_profiles', body.employee_id);
      if (!existing) return sendJson(res, 404, { error: 'Biometric profile not found for this employee.' });

      const nowIso = new Date().toISOString();
      const updated = {
        ...existing,
        status: body.status,
        approved_by: body.approved_by || 'HR/Admin',
        approved_at: nowIso,
        remarks: body.remarks || `Profile marked ${body.status} by HR/Admin`
      };
      await upsertHrRecord('hr_face_profiles', updated);
      await logVerificationAttempt(req, {
        employee_id: existing.employee_id,
        employee_code: existing.employee_code,
        facility_id: '',
        punch_type: 'PROFILE_DECISION',
        attendance_date: toLocalDateStr(nowIso),
        geofence_status: 'N/A',
        face_verification: body.status,
        liveness_status: 'N/A',
        verification_reference: `APR-${Date.now().toString(36).toUpperCase()}`,
        attendance_source: 'BIOMETRIC_ADMIN',
        transaction_status: 'SUCCESS',
        remarks: `Face profile ${body.status} by ${updated.approved_by}.`
      });
      return sendJson(res, 200, redactFaceProfile(updated));
    });
  }

  // Stage 1: Validate Location & Attendance Eligibility before Camera (§2 Steps 5-8 / §3 Steps 5-8)
  if (pathname === '/api/hr/attendance/validate-location' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      if (err || !body || !body.employee_id || !body.punch_type) {
        return sendJson(res, 400, { error: 'employee_id and punch_type are required.' });
      }
      const normType = body.punch_type === 'IN' || body.punch_type === 'PUNCH_IN' ? 'PUNCH_IN' : 'PUNCH_OUT';
      const pre = await precheckAttendanceEligibility(body.employee_id, body.facility_id, normType);
      if (!pre.ok) {
        await logVerificationAttempt(req, {
          employee_id: body.employee_id,
          employee_code: (pre.emp && pre.emp.employee_code) || '',
          facility_id: (pre.cfg && pre.cfg.facility_id) || body.facility_id || '',
          punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT',
          attendance_date: toLocalDateStr(new Date()),
          latitude: body.latitude ?? null,
          longitude: body.longitude ?? null,
          gps_accuracy: body.gps_accuracy ?? null,
          geofence_status: 'NOT_CHECKED',
          face_verification: 'NOT_CHECKED',
          liveness_status: 'NOT_CHECKED',
          device_id: body.device_id || 'WEB-BROWSER',
          attendance_source: 'FACE',
          transaction_status: 'FAILED',
          failure_code: pre.code,
          remarks: pre.error
        });
        return sendJson(res, 403, pre);
      }

      const geoCheck = evaluateGeofenceServer(pre.cfg, {
        latitude: body.latitude,
        longitude: body.longitude,
        accuracy: body.gps_accuracy
      }, normType);
      if (!geoCheck.ok) {
        await logVerificationAttempt(req, {
          employee_id: pre.emp.id,
          employee_code: pre.emp.employee_code,
          facility_id: pre.cfg.facility_id,
          punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT',
          attendance_date: pre.todayStr,
          latitude: body.latitude ?? null,
          longitude: body.longitude ?? null,
          gps_accuracy: body.gps_accuracy ?? null,
          geofence_status: geoCheck.geofence_status || 'INVALID',
          face_verification: 'NOT_CHECKED',
          liveness_status: 'NOT_CHECKED',
          device_id: body.device_id || 'WEB-BROWSER',
          attendance_source: 'FACE',
          transaction_status: 'FAILED',
          failure_code: geoCheck.code,
          remarks: geoCheck.error
        });
        return sendJson(res, 403, { ...geoCheck, facility: pre.cfg });
      }

      // Check Face Enrollment Readiness before activating camera if face verification enabled
      if (pre.cfg.face_validation_enabled) {
        if (!pre.faceProfile || !pre.faceProfile.encrypted_template) {
          const msg = 'Your face profile is not enrolled yet. Please contact HR/Admin to register your face or raise an Attendance Assistance Request.';
          await logVerificationAttempt(req, {
            employee_id: pre.emp.id,
            employee_code: pre.emp.employee_code,
            facility_id: pre.cfg.facility_id,
            punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT',
            attendance_date: pre.todayStr,
            latitude: body.latitude ?? null,
            longitude: body.longitude ?? null,
            gps_accuracy: body.gps_accuracy ?? null,
            geofence_status: geoCheck.geofence_status,
            face_verification: 'NOT_ENROLLED',
            liveness_status: 'NOT_CHECKED',
            device_id: body.device_id || 'WEB-BROWSER',
            attendance_source: 'FACE',
            transaction_status: 'FAILED',
            failure_code: 'NOT_ENROLLED',
            remarks: msg
          });
          return sendJson(res, 403, { ok: false, code: 'NOT_ENROLLED', error: msg, geofence_status: geoCheck.geofence_status, distance_meters: geoCheck.distance_meters });
        }
        if (pre.faceProfile.status !== 'ACTIVE' || !pre.faceProfile.consent_accepted) {
          const msg = `Your biometric face profile status is "${pre.faceProfile.status}". Contact HR/Admin for enrollment approval before using face attendance.`;
          await logVerificationAttempt(req, {
            employee_id: pre.emp.id,
            employee_code: pre.emp.employee_code,
            facility_id: pre.cfg.facility_id,
            punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT',
            attendance_date: pre.todayStr,
            latitude: body.latitude ?? null,
            longitude: body.longitude ?? null,
            gps_accuracy: body.gps_accuracy ?? null,
            geofence_status: geoCheck.geofence_status,
            face_verification: pre.faceProfile.status,
            liveness_status: 'NOT_CHECKED',
            device_id: body.device_id || 'WEB-BROWSER',
            attendance_source: 'FACE',
            transaction_status: 'FAILED',
            failure_code: 'ENROLLMENT_NOT_ACTIVE',
            remarks: msg
          });
          return sendJson(res, 403, { ok: false, code: 'ENROLLMENT_NOT_ACTIVE', error: msg });
        }
      }

      return sendJson(res, 200, {
        ok: true,
        geofence_status: geoCheck.geofence_status,
        distance_meters: geoCheck.distance_meters,
        radius_meters: geoCheck.radius_meters,
        gps_accuracy: geoCheck.gps_accuracy,
        note: geoCheck.note,
        facility_config: {
          facility_id: pre.cfg.facility_id,
          facility_code: pre.cfg.facility_code,
          facility_name: pre.cfg.facility_name,
          location_validation_enabled: pre.cfg.location_validation_enabled,
          face_validation_enabled: pre.cfg.face_validation_enabled,
          liveness_validation_enabled: pre.cfg.liveness_validation_enabled
        },
        remaining_retries: Math.max(0, pre.maxRetries - pre.failedStreak)
      });
    });
  }

  // Stage 2 & Final: Authoritative Verified Punch In / Punch Out (§2, §3, §7, §8, §9)
  if (pathname === '/api/hr/attendance/verified-punch' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      if (err || !body || !body.employee_id || !body.punch_type) {
        return sendJson(res, 400, { error: 'employee_id and punch_type are required.' });
      }
      const normType = body.punch_type === 'IN' || body.punch_type === 'PUNCH_IN' ? 'PUNCH_IN' : 'PUNCH_OUT';
      const pre = await precheckAttendanceEligibility(body.employee_id, body.facility_id, normType);
      if (!pre.ok) {
        await logVerificationAttempt(req, {
          employee_id: body.employee_id,
          employee_code: (pre.emp && pre.emp.employee_code) || '',
          facility_id: (pre.cfg && pre.cfg.facility_id) || body.facility_id || '',
          punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT',
          attendance_date: toLocalDateStr(new Date()),
          latitude: body.latitude ?? null,
          longitude: body.longitude ?? null,
          gps_accuracy: body.gps_accuracy ?? null,
          device_id: body.device_id || 'WEB-BROWSER',
          attendance_source: 'FACE',
          transaction_status: 'FAILED',
          failure_code: pre.code,
          remarks: pre.error
        });
        return sendJson(res, 403, pre);
      }

      const geoCheck = evaluateGeofenceServer(pre.cfg, {
        latitude: body.latitude,
        longitude: body.longitude,
        accuracy: body.gps_accuracy
      }, normType);
      if (!geoCheck.ok) {
        await logVerificationAttempt(req, {
          employee_id: pre.emp.id,
          employee_code: pre.emp.employee_code,
          facility_id: pre.cfg.facility_id,
          punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT',
          attendance_date: pre.todayStr,
          latitude: body.latitude ?? null,
          longitude: body.longitude ?? null,
          gps_accuracy: body.gps_accuracy ?? null,
          geofence_status: geoCheck.geofence_status || 'INVALID',
          face_verification: 'NOT_CHECKED',
          liveness_status: 'NOT_CHECKED',
          device_id: body.device_id || 'WEB-BROWSER',
          attendance_source: 'FACE',
          transaction_status: 'FAILED',
          failure_code: geoCheck.code,
          remarks: geoCheck.error
        });
        return sendJson(res, 403, geoCheck);
      }

      let faceVerifStatus = 'NOT_REQUIRED';
      let livenessStatus = 'NOT_REQUIRED';
      let matchScore = null;
      let livenessScore = body.liveness_score !== undefined && body.liveness_score !== null ? Number(body.liveness_score) : null;

      if (pre.cfg.face_validation_enabled) {
        if (!pre.faceProfile || !pre.faceProfile.encrypted_template || pre.faceProfile.status !== 'ACTIVE' || !pre.faceProfile.consent_accepted) {
          const msg = !pre.faceProfile
            ? 'Employee is not enrolled for face verification. Contact HR/Admin or submit an Attendance Assistance Request.'
            : `Biometric profile status is "${pre.faceProfile.status}". Approval by HR/Admin is required.`;
          await logVerificationAttempt(req, {
            employee_id: pre.emp.id,
            employee_code: pre.emp.employee_code,
            facility_id: pre.cfg.facility_id,
            punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT',
            attendance_date: pre.todayStr,
            latitude: body.latitude ?? null,
            longitude: body.longitude ?? null,
            gps_accuracy: body.gps_accuracy ?? null,
            geofence_status: geoCheck.geofence_status,
            face_verification: 'FAILED',
            liveness_status: 'NOT_CHECKED',
            device_id: body.device_id || 'WEB-BROWSER',
            attendance_source: 'FACE',
            transaction_status: 'FAILED',
            failure_code: !pre.faceProfile ? 'NOT_ENROLLED' : 'ENROLLMENT_NOT_ACTIVE',
            remarks: msg
          });
          return sendJson(res, 403, { ok: false, code: !pre.faceProfile ? 'NOT_ENROLLED' : 'ENROLLMENT_NOT_ACTIVE', error: msg });
        }

        const facesDetected = Number(body.faces_detected || 0);
        if (facesDetected === 0) {
          const rem = Math.max(0, pre.maxRetries - (pre.failedStreak + 1));
          const msg = `No usable face detected. Ensure clear lighting and retry (${rem} attempts remaining).`;
          await logVerificationAttempt(req, {
            employee_id: pre.emp.id, employee_code: pre.emp.employee_code, facility_id: pre.cfg.facility_id,
            punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT', attendance_date: pre.todayStr,
            latitude: body.latitude ?? null, longitude: body.longitude ?? null, gps_accuracy: body.gps_accuracy ?? null,
            geofence_status: geoCheck.geofence_status, face_verification: 'FAILED', liveness_status: 'FAILED',
            device_id: body.device_id || 'WEB-BROWSER', attendance_source: 'FACE', transaction_status: 'FAILED',
            failure_code: 'NO_FACE_DETECTED', remarks: msg
          });
          return sendJson(res, 403, { ok: false, code: 'NO_FACE_DETECTED', error: msg, remaining_retries: rem });
        }
        if (facesDetected > 1) {
          const rem = Math.max(0, pre.maxRetries - (pre.failedStreak + 1));
          const msg = `Multiple faces detected (${facesDetected}). Ensure only one person is visible (${rem} attempts remaining).`;
          await logVerificationAttempt(req, {
            employee_id: pre.emp.id, employee_code: pre.emp.employee_code, facility_id: pre.cfg.facility_id,
            punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT', attendance_date: pre.todayStr,
            latitude: body.latitude ?? null, longitude: body.longitude ?? null, gps_accuracy: body.gps_accuracy ?? null,
            geofence_status: geoCheck.geofence_status, face_verification: 'FAILED', liveness_status: 'FAILED',
            device_id: body.device_id || 'WEB-BROWSER', attendance_source: 'FACE', transaction_status: 'FAILED',
            failure_code: 'MULTIPLE_FACES_DETECTED', remarks: msg
          });
          return sendJson(res, 403, { ok: false, code: 'MULTIPLE_FACES_DETECTED', error: msg, remaining_retries: rem });
        }

        if (pre.cfg.liveness_validation_enabled) {
          const minLiv = Number(pre.pol.min_liveness_score || 60);
          if (!body.liveness_passed || Number(livenessScore || 0) < minLiv) {
            livenessStatus = 'FAILED';
            const rem = Math.max(0, pre.maxRetries - (pre.failedStreak + 1));
            const msg = `Liveness verification failed (score: ${livenessScore ?? 0}% < ${minLiv}%). Spoof/static photo rejected (${rem} attempts remaining).`;
            await logVerificationAttempt(req, {
              employee_id: pre.emp.id, employee_code: pre.emp.employee_code, facility_id: pre.cfg.facility_id,
              punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT', attendance_date: pre.todayStr,
              latitude: body.latitude ?? null, longitude: body.longitude ?? null, gps_accuracy: body.gps_accuracy ?? null,
              geofence_status: geoCheck.geofence_status, face_verification: 'FAILED', liveness_status: 'FAILED',
              liveness_score: livenessScore, device_id: body.device_id || 'WEB-BROWSER',
              attendance_source: 'FACE', transaction_status: 'FAILED', failure_code: 'LIVENESS_FAILED', remarks: msg
            });
            return sendJson(res, 403, { ok: false, code: 'LIVENESS_FAILED', error: msg, remaining_retries: rem });
          }
          livenessStatus = 'SUCCESS';
        }

        const storedDesc = decryptBiometricTemplate(pre.faceProfile);
        const probeDesc = Array.isArray(body.probe_descriptor) ? body.probe_descriptor.map(Number) : null;
        matchScore = cosineSimilarityPct(storedDesc, probeDesc);
        const minMatch = Number(pre.pol.face_match_threshold_pct || 70);

        if (matchScore < minMatch) {
          faceVerifStatus = 'FAILED';
          const rem = Math.max(0, pre.maxRetries - (pre.failedStreak + 1));
          const msg = `Face verification mismatch (similarity: ${matchScore}% < ${minMatch}% required). Retry or submit an Attendance Assistance Request (${rem} attempts remaining).`;
          await logVerificationAttempt(req, {
            employee_id: pre.emp.id, employee_code: pre.emp.employee_code, facility_id: pre.cfg.facility_id,
            punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT', attendance_date: pre.todayStr,
            latitude: body.latitude ?? null, longitude: body.longitude ?? null, gps_accuracy: body.gps_accuracy ?? null,
            geofence_status: geoCheck.geofence_status, face_verification: 'FAILED', liveness_status: livenessStatus,
            face_match_score: matchScore, liveness_score: livenessScore, device_id: body.device_id || 'WEB-BROWSER',
            attendance_source: 'FACE', transaction_status: 'FAILED', failure_code: 'FACE_MISMATCH', remarks: msg
          });
          return sendJson(res, 403, { ok: false, code: 'FACE_MISMATCH', face_match_score: matchScore, error: msg, remaining_retries: rem });
        }
        faceVerifStatus = 'SUCCESS';
      }

      // All security checks passed -> Record immutable punch using trusted server timestamp!
      const serverTs = new Date().toISOString();
      const attendanceDate = (normType === 'PUNCH_OUT' && pre.session.openIn)
        ? pre.session.openIn.attendance_date
        : toLocalDateStr(serverTs);
      const verifRef = `VREF-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      const { saved, duplicate } = await insertPunchRecord(req, {
        employee_id: pre.emp.id,
        employee_code: pre.emp.employee_code,
        request_key: body.request_key || `FACE-${pre.emp.id}-${normType}-${Math.floor(Date.now() / 3000)}`,
        event_type: normType,
        attendance_date: attendanceDate,
        server_timestamp: serverTs,
        device_timestamp: body.device_timestamp || serverTs,
        is_offline: false,
        capture_mode: pre.cfg.face_validation_enabled ? 'FACE_GEO' : 'GPS_WEB',
        branch_id: pre.cfg.facility_id,
        device_id: body.device_id || 'WEB-BROWSER',
        latitude: body.latitude !== undefined && body.latitude !== null ? Number(body.latitude) : null,
        longitude: body.longitude !== undefined && body.longitude !== null ? Number(body.longitude) : null,
        gps_accuracy: geoCheck.gps_accuracy ?? null,
        location_result: geoCheck.geofence_status === 'VALID' ? 'INSIDE_ZONE' : geoCheck.geofence_status,
        face_verification_status: faceVerifStatus,
        liveness_status: livenessStatus,
        face_match_score: matchScore,
        liveness_score: livenessScore,
        verification_reference: verifRef,
        attendance_source: pre.cfg.face_validation_enabled ? 'FACE' : 'GEO_WEB',
        transaction_status: 'SUCCESS',
        remarks: `Verified ${normType === 'PUNCH_IN' ? 'Punch In' : 'Punch Out'} (${geoCheck.note})`,
        metadata: {
          distance_meters: geoCheck.distance_meters,
          radius_meters: geoCheck.radius_meters,
          facility_name: pre.cfg.facility_name,
          geofence_status: geoCheck.geofence_status
        }
      });

      const verifLog = await logVerificationAttempt(req, {
        employee_id: pre.emp.id,
        employee_code: pre.emp.employee_code,
        facility_id: pre.cfg.facility_id,
        punch_type: normType === 'PUNCH_IN' ? 'IN' : 'OUT',
        attendance_date: attendanceDate,
        server_timestamp: saved.server_timestamp || serverTs,
        latitude: saved.latitude,
        longitude: saved.longitude,
        gps_accuracy: geoCheck.gps_accuracy ?? null,
        geofence_status: geoCheck.geofence_status,
        face_verification: faceVerifStatus,
        liveness_status: livenessStatus,
        face_match_score: matchScore,
        liveness_score: livenessScore,
        verification_reference: verifRef,
        device_id: saved.device_id,
        attendance_source: saved.attendance_source,
        transaction_status: 'SUCCESS',
        remarks: `${normType === 'PUNCH_IN' ? 'Punch In' : 'Punch Out'} confirmed cleanly.`
      });

      return sendJson(res, duplicate ? 200 : 201, {
        ok: true,
        duplicate,
        punch: saved,
        verification_log: verifLog,
        verification_reference: verifRef,
        geofence_status: geoCheck.geofence_status,
        distance_meters: geoCheck.distance_meters,
        face_verification: faceVerifStatus,
        liveness_status: livenessStatus,
        face_match_score: matchScore,
        liveness_score: livenessScore,
        facility_name: pre.cfg.facility_name,
        server_timestamp: saved.server_timestamp || serverTs
      });
    });
  }

  // Exception Handling: Raise, Supervisor Verify, & Authorized Manager Manual Approval (§6)
  if (pathname === '/api/hr/attendance/assistance' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      if (err || !body || !body.action) {
        return sendJson(res, 400, { error: 'action (RAISE / SUPERVISOR_VERIFY / MANAGER_DECIDE) is required.' });
      }
      const nowIso = new Date().toISOString();

      if (body.action === 'RAISE') {
        if (!body.employee_id || !body.punch_type || !body.failure_reason) {
          return sendJson(res, 400, { error: 'employee_id, punch_type, and failure_reason are required.' });
        }
        const emp = await getHrRecordById('hr_employees', body.employee_id);
        if (!emp) return sendJson(res, 404, { error: 'Employee not found.' });

        const reqRec = {
          id: `AST-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
          employee_id: emp.id,
          employee_code: emp.employee_code || emp.id,
          employee_name: emp.full_name || '',
          facility_id: body.facility_id || emp.plant_id || '',
          attendance_date: body.attendance_date || toLocalDateStr(nowIso),
          punch_type: body.punch_type === 'PUNCH_OUT' || body.punch_type === 'OUT' ? 'PUNCH_OUT' : 'PUNCH_IN',
          failure_reason: body.failure_reason,
          employee_remarks: body.employee_remarks || '',
          status: 'PENDING_SUPERVISOR_VERIFY',
          supervisor_verified_by: '',
          supervisor_reason: '',
          supervisor_verified_at: '',
          manager_decided_by: '',
          manager_remarks: '',
          manager_decided_at: '',
          created_at: nowIso
        };
        await upsertHrRecord('hr_assistance_requests', reqRec);
        await logVerificationAttempt(req, {
          employee_id: emp.id, employee_code: emp.employee_code, facility_id: reqRec.facility_id,
          punch_type: reqRec.punch_type === 'PUNCH_IN' ? 'IN' : 'OUT', attendance_date: reqRec.attendance_date,
          geofence_status: 'PENDING_MANUAL', face_verification: 'FAILED_OR_BYPASS_REQ', liveness_status: 'NOT_APPLICABLE',
          verification_reference: reqRec.id, attendance_source: 'AUTHORIZED_MANUAL', transaction_status: 'PENDING',
          failure_code: reqRec.failure_reason, remarks: `Attendance assistance raised: ${reqRec.employee_remarks || reqRec.failure_reason}`
        });
        return sendJson(res, 201, reqRec);
      }

      if (body.action === 'SUPERVISOR_VERIFY') {
        const rec = await getHrRecordById('hr_assistance_requests', body.id);
        if (!rec) return sendJson(res, 404, { error: 'Assistance request not found.' });
        if (rec.status !== 'PENDING_SUPERVISOR_VERIFY') {
          return sendJson(res, 400, { error: `Request is already in state "${rec.status}".` });
        }
        if (body.supervisor_employee_id && String(body.supervisor_employee_id) === String(rec.employee_id)) {
          return sendJson(res, 403, { error: 'Segregation of duties: employee cannot verify their own attendance assistance request.' });
        }
        if (!body.supervisor_reason || !String(body.supervisor_reason).trim()) {
          return sendJson(res, 400, { error: 'Supervisor verification reason is mandatory.' });
        }
        const updated = {
          ...rec,
          status: 'SUPERVISOR_VERIFIED',
          supervisor_verified_by: body.supervisor_name || 'Supervisor',
          supervisor_employee_id: body.supervisor_employee_id || '',
          supervisor_reason: String(body.supervisor_reason).trim(),
          supervisor_verified_at: nowIso
        };
        await upsertHrRecord('hr_assistance_requests', updated);
        return sendJson(res, 200, updated);
      }

      if (body.action === 'MANAGER_DECIDE') {
        const rec = await getHrRecordById('hr_assistance_requests', body.id);
        if (!rec) return sendJson(res, 404, { error: 'Assistance request not found.' });
        if (rec.status !== 'SUPERVISOR_VERIFIED') {
          return sendJson(res, 400, { error: 'Supervisor identity verification must be completed before Manager approval.' });
        }
        if (body.manager_employee_id && String(body.manager_employee_id) === String(rec.employee_id)) {
          return sendJson(res, 403, { error: 'Segregation of duties: manager cannot self-approve their own attendance.' });
        }
        const decision = body.decision === 'APPROVED' || body.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
        const cleanRemarks = String(body.manager_remarks || '').trim();
        if (decision === 'REJECTED' && !cleanRemarks) {
          return sendJson(res, 400, { error: 'Rejection reason is mandatory when rejecting an attendance assistance request.' });
        }
        const updated = {
          ...rec,
          status: decision,
          manager_decided_by: body.manager_name || 'Authorized Manager',
          manager_employee_id: body.manager_employee_id || '',
          manager_remarks: cleanRemarks,
          manager_decided_at: nowIso
        };

        let punchSaved = null;
        if (decision === 'APPROVED') {
          const verifRef = `MNL-${rec.id}`;
          const { saved } = await insertPunchRecord(req, {
            employee_id: rec.employee_id,
            employee_code: rec.employee_code,
            request_key: `AST-${rec.id}`,
            event_type: rec.punch_type,
            attendance_date: rec.attendance_date,
            server_timestamp: nowIso,
            capture_mode: 'AUTHORIZED_MANUAL',
            branch_id: rec.facility_id,
            device_id: body.device_id || 'SUPERVISOR-CONSOLE',
            location_result: 'MANUAL_OVERRIDE',
            face_verification_status: 'MANUAL_OVERRIDE',
            liveness_status: 'MANUAL_OVERRIDE',
            verification_reference: verifRef,
            attendance_source: 'AUTHORIZED_MANUAL',
            transaction_status: 'SUCCESS',
            remarks: `Manual override approved by ${updated.manager_decided_by}. Supervisor: ${rec.supervisor_verified_by} (${rec.supervisor_reason})`,
            metadata: {
              assistance_request_id: rec.id,
              failure_reason: rec.failure_reason,
              supervisor_verified_by: rec.supervisor_verified_by,
              supervisor_reason: rec.supervisor_reason,
              approved_by: updated.manager_decided_by
            }
          });
          punchSaved = saved;

          await logVerificationAttempt(req, {
            employee_id: rec.employee_id,
            employee_code: rec.employee_code,
            facility_id: rec.facility_id,
            punch_type: rec.punch_type === 'PUNCH_IN' ? 'IN' : 'OUT',
            attendance_date: rec.attendance_date,
            server_timestamp: nowIso,
            geofence_status: 'MANUAL_OVERRIDE',
            face_verification: 'MANUAL_OVERRIDE',
            liveness_status: 'MANUAL_OVERRIDE',
            verification_reference: verifRef,
            attendance_source: 'AUTHORIZED_MANUAL',
            transaction_status: 'SUCCESS',
            remarks: `Authorized Manual Override (${rec.id}): Verified by ${rec.supervisor_verified_by}, Approved by ${updated.manager_decided_by}`
          });
        } else {
          await logVerificationAttempt(req, {
            employee_id: rec.employee_id,
            employee_code: rec.employee_code,
            facility_id: rec.facility_id,
            punch_type: rec.punch_type === 'PUNCH_IN' ? 'IN' : 'OUT',
            attendance_date: rec.attendance_date,
            server_timestamp: nowIso,
            geofence_status: 'REJECTED',
            face_verification: 'REJECTED',
            liveness_status: 'REJECTED',
            verification_reference: rec.id,
            attendance_source: 'AUTHORIZED_MANUAL',
            transaction_status: 'FAILED',
            failure_code: 'ASSISTANCE_REJECTED',
            remarks: `Assistance request rejected by ${updated.manager_decided_by}: ${updated.manager_remarks}`
          });
        }

        await upsertHrRecord('hr_assistance_requests', updated);
        return sendJson(res, 200, { request: updated, punch: punchSaved });
      }

      return sendJson(res, 400, { error: 'Unknown assistance action.' });
    });
  }

  // Append-only Punch Events (AUD-01 / UAT-67)
  if (pathname === '/api/hr/punch' || pathname.startsWith('/api/hr/punch/')) {
    if (req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
      return sendJson(res, 403, {
        error: 'Punch events are append-only and immutable. Use Attendance Correction workflow instead (AUD-01).'
      });
    }
    if (req.method === 'GET') {
      const state = await loadAllHrState();
      return sendJson(res, 200, state.punches);
    }
    if (req.method === 'POST') {
      return parseBody(req, (err, body) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });
        return handlePunchPost(req, res, body);
      });
    }
  }

  // =========================================================================
  // HR SENSITIVE EMPLOYEE DOCUMENTS (Upload, Validation, Secure Retrieval)
  // =========================================================================
  if (pathname === '/api/hr/documents/upload' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });
      try {
        const { employee_id, doc_type, doc_ref, file_name, file_type, file_size, file_data, uploaded_by } = body;
        if (!employee_id) return sendJson(res, 400, { error: 'Employee ID is required.' });
        if (!file_name || !file_data) return sendJson(res, 400, { error: 'File name and file content are required.' });

        // Extension validation: only JPEG, PNG, PDF allowed
        const ext = String(file_name).split('.').pop().toLowerCase();
        const allowedExts = ['jpg', 'jpeg', 'png', 'pdf'];
        const allowedMimes = ['image/jpeg', 'image/png', 'application/pdf'];
        const mime = String(file_type || '').toLowerCase();

        const extValid = allowedExts.includes(ext);
        const mimeValid = !mime || allowedMimes.includes(mime) || mime === 'application/octet-stream';

        if (!extValid || (!allowedMimes.includes(mime) && mime && mime !== 'application/octet-stream')) {
          return sendJson(res, 400, {
            error: `Invalid file format "${ext}". Only JPEG, PNG, and PDF files are allowed.`
          });
        }

        // Size validation: Maximum 5 MB = 5 * 1024 * 1024 = 5,242,880 bytes
        const MAX_SIZE = 5 * 1024 * 1024;
        const size = Number(file_size) || 0;
        if (size > MAX_SIZE) {
          return sendJson(res, 400, {
            error: `File size (${(size / (1024 * 1024)).toFixed(2)} MB) exceeds maximum allowed limit of 5 MB.`
          });
        }

        const base64Data = file_data.replace(/^data:[^;]+;base64,/, '');
        const fileBuffer = Buffer.from(base64Data, 'base64');
        if (fileBuffer.length > MAX_SIZE) {
          return sendJson(res, 400, {
            error: `Decoded file size (${(fileBuffer.length / (1024 * 1024)).toFixed(2)} MB) exceeds maximum allowed limit of 5 MB.`
          });
        }

        const docId = `DOC-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        const safeExt = ext === 'jpeg' ? 'jpg' : ext;
        const diskFileName = `${docId}.${safeExt}`;
        const uploadsDir = path.join(__dirname, '..', 'uploads', 'hr_documents');
        if (!fs.existsSync(uploadsDir)) {
          fs.mkdirSync(uploadsDir, { recursive: true });
        }

        const filePath = path.join(uploadsDir, diskFileName);
        fs.writeFileSync(filePath, fileBuffer);

        const canonicalMime = (safeExt === 'pdf') ? 'application/pdf' : (safeExt === 'png' ? 'image/png' : 'image/jpeg');
        const docRecord = {
          id: docId,
          employee_id,
          doc_type: doc_type || 'Identity Proof',
          doc_ref: doc_ref || '',
          file_name: file_name,
          file_type: canonicalMime,
          file_size: fileBuffer.length,
          file_url: `/api/hr/documents/file/${docId}`,
          uploaded_at: new Date().toISOString(),
          uploaded_by: uploaded_by || 'Admin'
        };

        return sendJson(res, 200, { success: true, doc: docRecord });
      } catch (uploadErr) {
        console.error('[HR Doc Upload Error]', uploadErr);
        return sendJson(res, 500, { error: 'Failed to process document upload: ' + uploadErr.message });
      }
    });
  }

  if (pathname.startsWith('/api/hr/documents/file/')) {
    const docId = pathname.replace('/api/hr/documents/file/', '').split('/')[0].split('?')[0];
    const uploadsDir = path.join(__dirname, '..', 'uploads', 'hr_documents');

    if (req.method === 'DELETE') {
      try {
        const files = fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : [];
        const match = files.find(f => f.startsWith(docId));
        if (match) {
          fs.unlinkSync(path.join(uploadsDir, match));
        }
        return sendJson(res, 200, { success: true, deletedDocId: docId });
      } catch (delErr) {
        return sendJson(res, 500, { error: delErr.message });
      }
    }

    if (req.method === 'GET') {
      try {
        const files = fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : [];
        const match = files.find(f => f.startsWith(docId));
        if (!match) {
          return sendJson(res, 404, { error: 'Document file not found.' });
        }
        const filePath = path.join(uploadsDir, match);
        const ext = match.split('.').pop().toLowerCase();
        const mime = (ext === 'pdf') ? 'application/pdf' : (ext === 'png' ? 'image/png' : 'image/jpeg');
        const stat = fs.statSync(filePath);
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': stat.size,
          'Content-Disposition': `inline; filename="${match}"`
        });
        const readStream = fs.createReadStream(filePath);
        return readStream.pipe(res);
      } catch (readErr) {
        return sendJson(res, 500, { error: readErr.message });
      }
    }
  }

  if (pathname.startsWith('/api/hr/records/')) {
    const sub = pathname.replace('/api/hr/records/', '');
    const parts = sub.split('/').filter(Boolean);
    const collection = decodeURIComponent(parts[0] || '');
    const recordId = parts[1] ? decodeURIComponent(parts[1]) : null;

    if (!collection) return sendJson(res, 400, { error: 'Collection name is required.' });
    if ((collection === 'hr_punches' || collection === 'hr_verification_logs') && (req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE')) {
      return sendJson(res, 403, { error: 'Attendance punch & verification logs are immutable audit records (AUD-01).' });
    }
    if (collection === 'hr_face_profiles' && req.method !== 'GET') {
      return sendJson(res, 403, { error: 'Biometric face profiles can only be modified via /api/hr/face/enroll and /api/hr/face/approve.' });
    }

    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          const rows = recordId
            ? await pg.query('SELECT payload FROM hr_records WHERE collection_name = $1 AND record_id = $2;', [collection, recordId])
            : await pg.query('SELECT payload FROM hr_records WHERE collection_name = $1 ORDER BY updated_at DESC;', [collection]);
          const mapped = rows.rows.map(r => collection === 'hr_face_profiles' ? redactFaceProfile(r.payload) : r.payload);
          return sendJson(res, 200, recordId ? (mapped[0] || null) : mapped);
        } catch (err) {
          console.warn('[HR API] GET records error:', err.message);
        }
      }
      const list = (memStore.collections[collection] || []).map(p => collection === 'hr_face_profiles' ? redactFaceProfile(p) : p);
      return sendJson(res, 200, recordId ? (list.find(x => x.id === recordId) || null) : list);
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      return parseBody(req, async (err, body) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });
        const items = Array.isArray(body) ? body : [body];
        const saved = [];
        for (const item of items) {
          if (item && item.id) {
            // Server-side enforcement for Missed Punch / Correction applications (§6.4)
            if (collection === 'hr_corrections' && (!item.status || item.status === 'PENDING_APPROVAL')) {
              const chk = await validateServerApplicationPeriod({
                type: 'MISSED_PUNCH',
                targetDate: item.attendance_date,
                employeeId: item.employee_id,
                appliedByUserId: item.applied_by_user_id || item.employee_id,
                reason: item.reason,
                specialOverride: Boolean(item.special_window_override)
              });
              if (!chk.allowed) {
                return sendJson(res, 400, { error: chk.error });
              }
            }

            // Server-side enforcement for Leave applications (§6.4)
            if (collection === 'hr_leave_applications' && (!item.status || item.status === 'PENDING_APPROVAL')) {
              const chk = await validateServerApplicationPeriod({
                type: 'LEAVE',
                targetDate: item.from_date,
                toDate: item.to_date,
                employeeId: item.employee_id,
                appliedByUserId: item.applied_by_user_id || item.employee_id,
                reason: item.reason,
                specialOverride: Boolean(item.special_window_override)
              });
              if (!chk.allowed) {
                return sendJson(res, 400, { error: chk.error });
              }
            }

            // Audit administrator configuration changes (§6.9)
            if (collection === 'hr_application_rules') {
              const auditRec = {
                id: `AUD-RULES-${Date.now()}`,
                timestamp: new Date().toISOString(),
                user: item.updated_by || 'Administrator',
                role: 'System Administrator',
                action: 'HR_APP_RULES_UPDATE',
                module: 'HR_GOVERNANCE',
                recordId: item.id || 'HR-APP-RULE-DEFAULT',
                details: `Attendance & Leave Application Configuration updated. Missed Punch: ${item.missed_punch_period} (Allowed: ${item.missed_punch_allowed}), Leave: ${item.leave_period} (Allowed: ${item.leave_allowed}), Status: ${item.status || 'Active'}`
              };
              await upsertHrRecord('audit_logs', auditRec);
            }

            const resRec = await upsertHrRecord(collection, item);
            saved.push(collection === 'hr_face_profiles' ? redactFaceProfile(resRec) : resRec);
          }
        }
        return sendJson(res, 200, Array.isArray(body) ? saved : (saved[0] || {}));
      });
    }

    if (req.method === 'DELETE' && recordId) {
      if (memStore.collections[collection]) {
        memStore.collections[collection] = memStore.collections[collection].filter(x => String(x.id) !== String(recordId));
      }
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM hr_records WHERE collection_name = $1 AND record_id = $2;', [collection, recordId]);
        } catch (err) {
          console.warn('[HR API] DELETE error:', err.message);
        }
      }
      return sendJson(res, 200, { success: true, deletedId: recordId });
    }
  }

  return sendJson(res, 404, { error: 'HR API endpoint not found', path: pathname });
}

module.exports = {
  ensureHrTables,
  handleRequest
};
