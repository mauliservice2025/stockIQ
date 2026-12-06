/* ==========================================================================
   STOCKIQ ENTERPRISE - HTTP & POSTGRESQL REST API SERVER
   Serves single-page application & provides dual-mode REST APIs backed by
   PostgreSQL with resilient in-memory fallback
   ========================================================================== */

require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const pg = require('./database/pg');
const rtvApi = require('./api/rtv');
const hrApi = require('./api/hr');
const productivityApi = require('./api/productivity');
const recoveryApi = require('./api/recovery');
const feedbackApi = require('./api/feedback');
const marketingApi = require('./api/marketing');
const societyCampApi = require('./api/society-camp');
const offerEngineApi = require('./api/offer-engine');
const workflowsApi = require('./api/workflows');
const purchaseRequisitionsApi = require('./api/purchase-requisitions');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

let apiData = {};
try {
  const rawMock = require('./js/data/mock-data.js');
  apiData = JSON.parse(JSON.stringify(rawMock.INITIAL_DATA || rawMock));
} catch (e) {
  console.warn('Could not load mock-data for API fallback', e);
}
if (!Array.isArray(apiData.zones)) apiData.zones = [];
if (!Array.isArray(apiData.racks)) apiData.racks = [];
if (!Array.isArray(apiData.shelves)) apiData.shelves = [];
if (!Array.isArray(apiData.bins)) apiData.bins = [];

const deletedUserIds = new Set();

// Helper to send JSON responses
function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

// Helper to parse JSON request body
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

// Helper to keep mock-data.js on disk in sync with database updates
function syncUserToMockDataFile(user) {
  if (!user || !user.id) return false;
  try {
    const mockFilePath = path.join(__dirname, 'js', 'data', 'mock-data.js');
    if (!fs.existsSync(mockFilePath)) return false;
    let content = fs.readFileSync(mockFilePath, 'utf8');

    const idRegex = new RegExp(`(\\{\\s*"id":\\s*"${user.id}"[\\s\\S]*?\\n\\s*\\})`, 'g');
    const match = idRegex.exec(content);
    if (match) {
      let existingUserObj = JSON.parse(match[1]);
      const mergedObj = {
        ...existingUserObj,
        ...user,
        primary_role: user.primary_role || user.primary_role_id || existingUserObj.primary_role
      };
      const prettyUser = JSON.stringify(mergedObj, null, 4).replace(/\n/g, '\n    ');
      content = content.replace(match[1], prettyUser);
      fs.writeFileSync(mockFilePath, content, 'utf8');
      console.log(`[Disk Sync] Successfully persisted user ${user.id} (${user.username}) to js/data/mock-data.js`);
      return true;
    } else {
      const usersMarker = '"users": [';
      const insertIdx = content.indexOf(usersMarker);
      if (insertIdx !== -1) {
        const afterMarker = insertIdx + usersMarker.length;
        const prettyUser = '\n    ' + JSON.stringify(user, null, 4).replace(/\n/g, '\n    ') + ',';
        content = content.slice(0, afterMarker) + prettyUser + content.slice(afterMarker);
        fs.writeFileSync(mockFilePath, content, 'utf8');
        console.log(`[Disk Sync] Successfully appended new user ${user.id} (${user.username}) to js/data/mock-data.js`);
        return true;
      }
    }
  } catch (err) {
    console.warn('[Disk Sync] Could not sync user to mock-data.js:', err.message);
  }
  return false;
}

function deleteUserFromMockDataFile(userId) {
  if (!userId) return false;
  try {
    const mockFilePath = path.join(__dirname, 'js', 'data', 'mock-data.js');
    if (!fs.existsSync(mockFilePath)) return false;
    let content = fs.readFileSync(mockFilePath, 'utf8');

    const usersStart = content.indexOf('"users": [');
    if (usersStart === -1) return false;
    
    const usersEnd = content.indexOf('\n  ],', usersStart);
    if (usersEnd === -1) return false;

    const usersSection = content.slice(usersStart, usersEnd);
    const userMarker = `"id": "${userId}"`;
    const idPos = usersSection.indexOf(userMarker);
    if (idPos === -1) return false;

    const userObjStart = usersSection.lastIndexOf('{', idPos);
    if (userObjStart === -1) return false;

    let depth = 0;
    let userObjEnd = -1;
    for (let i = userObjStart; i < usersSection.length; i++) {
      if (usersSection[i] === '{') depth++;
      else if (usersSection[i] === '}') {
        depth--;
        if (depth === 0) {
          userObjEnd = i + 1;
          break;
        }
      }
    }

    if (userObjEnd === -1) return false;

    let removeEnd = userObjEnd;
    while (removeEnd < usersSection.length && (usersSection[removeEnd] === ' ' || usersSection[removeEnd] === ',' || usersSection[removeEnd] === '\r' || usersSection[removeEnd] === '\n')) {
      if (usersSection[removeEnd] === ',') {
        removeEnd++;
        break;
      }
      removeEnd++;
    }

    let removeStart = userObjStart;
    while (removeStart > 0 && (usersSection[removeStart - 1] === ' ' || usersSection[removeStart - 1] === '\t')) {
      removeStart--;
    }
    if (removeStart > 0 && usersSection[removeStart - 1] === '\n') {
      removeStart--;
      if (removeStart > 0 && usersSection[removeStart - 1] === '\r') removeStart--;
    }

    const newUsersSection = usersSection.slice(0, removeStart) + usersSection.slice(removeEnd);
    content = content.slice(0, usersStart) + newUsersSection + content.slice(usersEnd);

    fs.writeFileSync(mockFilePath, content, 'utf8');
    console.log(`[Disk Sync] Successfully removed user ${userId} from js/data/mock-data.js`);
    return true;
  } catch (err) {
    console.warn('[Disk Sync] Could not delete user from mock-data.js:', err.message);
    return false;
  }
}

// PostgreSQL is the persistent database for branch/plant records
function syncPlantToMockDataFile(plant) {
  return false;
}

function removePlantFromMockDataFile(plantId) {
  return false;
}

let storageTablesEnsured = false;
async function ensureStorageHierarchyTables() {
  if (storageTablesEnsured || !pg.isAvailable()) return;
  try {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS warehouse_zones (
        id VARCHAR(36) PRIMARY KEY,
        warehouse_id VARCHAR(36) NOT NULL,
        code VARCHAR(30) NOT NULL,
        name VARCHAR(100) NOT NULL,
        zone_type VARCHAR(50) DEFAULT 'STORAGE',
        location_type VARCHAR(50) DEFAULT 'HIGH_DENSITY_RACK',
        status VARCHAR(30) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pg.query(`ALTER TABLE warehouse_zones ADD COLUMN IF NOT EXISTS location_type VARCHAR(50) DEFAULT 'HIGH_DENSITY_RACK';`);
    await pg.query(`ALTER TABLE warehouse_zones ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'Active';`);
    await pg.query(`ALTER TABLE warehouse_zones ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;`);
    await pg.query(`ALTER TABLE warehouse_zones ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;`);
    await pg.query(`ALTER TABLE warehouse_zones DROP CONSTRAINT IF EXISTS warehouse_zones_warehouse_id_fkey;`);

    await pg.query(`
      CREATE TABLE IF NOT EXISTS warehouse_racks (
        id VARCHAR(36) PRIMARY KEY,
        warehouse_id VARCHAR(36) NOT NULL,
        storage_location_id VARCHAR(36),
        code VARCHAR(30) NOT NULL,
        name VARCHAR(150) NOT NULL,
        rack_type VARCHAR(50) DEFAULT 'Selective Pallet',
        max_weight_capacity_kg NUMERIC(12, 2) DEFAULT 3000.00,
        total_shelves INT DEFAULT 2,
        status VARCHAR(30) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pg.query(`
      CREATE TABLE IF NOT EXISTS warehouse_shelves (
        id VARCHAR(36) PRIMARY KEY,
        rack_id VARCHAR(36) NOT NULL,
        warehouse_id VARCHAR(36) NOT NULL,
        code VARCHAR(30) NOT NULL,
        level_number INT DEFAULT 1,
        weight_limit_kg NUMERIC(12, 2) DEFAULT 1500.00,
        status VARCHAR(30) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    storageTablesEnsured = true;
  } catch (schemaErr) {
    console.warn('[Storage Hierarchy Schema] Ensure warning:', schemaErr.message);
  }
}

async function ensureFacilitySchema() {
  if (!pg.isAvailable()) return;
  try {
    await pg.query(`ALTER TABLE facilities ADD COLUMN IF NOT EXISTS email VARCHAR(255) DEFAULT '';`);
  } catch (err) {
    console.warn('[Facility Schema] Ensure warning:', err.message);
  }
}

const DEFAULT_TGP_SLABS = [
  { id: 'TGP-SLAB-01', plant_id: 'ALL', slab_name: 'Protected Low Margin', min_tgp_pct: 0.0, max_tgp_pct: 25.0, max_discount_pct: 0.0, is_locked: true, is_active: true },
  { id: 'TGP-SLAB-02', plant_id: 'ALL', slab_name: 'Basic Margin', min_tgp_pct: 25.1, max_tgp_pct: 31.0, max_discount_pct: 5.0, is_locked: false, is_active: true },
  { id: 'TGP-SLAB-03', plant_id: 'ALL', slab_name: 'Controlled Margin', min_tgp_pct: 31.1, max_tgp_pct: 60.0, max_discount_pct: 10.0, is_locked: false, is_active: true },
  { id: 'TGP-SLAB-04', plant_id: 'ALL', slab_name: 'Standard Margin', min_tgp_pct: 60.1, max_tgp_pct: 75.0, max_discount_pct: 15.0, is_locked: false, is_active: true },
  { id: 'TGP-SLAB-05', plant_id: 'ALL', slab_name: 'High Margin', min_tgp_pct: 75.1, max_tgp_pct: 84.0, max_discount_pct: 20.0, is_locked: false, is_active: true },
  { id: 'TGP-SLAB-06', plant_id: 'ALL', slab_name: 'Premium Margin', min_tgp_pct: 84.1, max_tgp_pct: 100.0, max_discount_pct: 25.0, is_locked: false, is_active: true }
];

let tgpSchemaEnsured = false;
async function ensureTgpSchema() {
  if (tgpSchemaEnsured || !pg.isAvailable()) return;
  try {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS tgp_slabs (
        id VARCHAR(40) PRIMARY KEY,
        plant_id VARCHAR(40) DEFAULT 'ALL',
        slab_name VARCHAR(120) NOT NULL,
        min_tgp_pct NUMERIC(6, 2) NOT NULL,
        max_tgp_pct NUMERIC(6, 2) NOT NULL,
        max_discount_pct NUMERIC(6, 2) NOT NULL DEFAULT 0,
        is_locked BOOLEAN DEFAULT FALSE,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    const cnt = await pg.query('SELECT COUNT(*) AS cnt FROM tgp_slabs');
    if (Number(cnt.rows[0].cnt) === 0) {
      for (const s of DEFAULT_TGP_SLABS) {
        await pg.query(
          `INSERT INTO tgp_slabs (id, plant_id, slab_name, min_tgp_pct, max_tgp_pct, max_discount_pct, is_locked, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
          [s.id, s.plant_id, s.slab_name, s.min_tgp_pct, s.max_tgp_pct, s.max_discount_pct, s.is_locked, s.is_active]
        );
      }
    }
    tgpSchemaEnsured = true;
  } catch (err) {
    console.warn('[TGP Schema] Ensure warning:', err.message);
  }
}

function lookupTgpMaxDiscount(tgp, slabs = DEFAULT_TGP_SLABS) {
  const active = (Array.isArray(slabs) && slabs.length > 0 ? slabs : DEFAULT_TGP_SLABS)
    .filter(s => s && s.is_active !== false)
    .sort((a, b) => Number(b.min_tgp_pct) - Number(a.min_tgp_pct));
  const val = Number(tgp);
  if (isNaN(val) || val <= 0) return 0;
  for (const s of active) {
    if (val >= Number(s.min_tgp_pct) && val <= Number(s.max_tgp_pct)) {
      return Number(s.max_discount_pct) || 0;
    }
  }
  if (val >= 84.1) return 25.0;
  if (val >= 75.1) return 20.0;
  if (val >= 60.1) return 15.0;
  if (val >= 31.1) return 10.0;
  if (val >= 25.1) return 5.0;
  return 0.0;
}

function validateTgpDiscountItem(item, slabs = DEFAULT_TGP_SLABS) {
  if (!item) return { valid: true };
  const tp = String(item.item_type || item.type || '').toUpperCase();
  if (tp === 'LABOR' || tp === 'LABOUR') {
    return { valid: true, exempt: true };
  }
  const mrp = Number(item.mrp || item.rate || 0);
  const cost = Number(item.purchase_cost !== undefined ? item.purchase_cost : (item.purchase_price || 0));
  const discPct = Number(item.discount_percent || 0);
  if (mrp <= 0 || cost <= 0) {
    if (discPct > 0) {
      return { valid: false, status: 400, error: 'Item TGP is 0.0% (missing MRP or Purchase Cost). Maximum allowed discount is 0%. You cannot give ' + discPct + '%.' };
    }
    return { valid: true, tgpPercent: 0, maxDiscount: 0 };
  }
  const tgpPercent = ((mrp - cost) / mrp) * 100;
  const maxDiscount = lookupTgpMaxDiscount(tgpPercent, slabs);
  if (discPct > maxDiscount + 0.01) {
    return {
      valid: false,
      status: 400,
      tgpPercent,
      maxDiscount,
      error: `Item TGP is ${tgpPercent.toFixed(1)}%. Maximum allowed discount is ${maxDiscount}%. You cannot give ${discPct.toFixed(1)}%.`
    };
  }
  return { valid: true, tgpPercent, maxDiscount };
}

async function ensureUserMasterHrColumns() {
  if (!pg.isAvailable()) return;
  try {
    await pg.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS gender VARCHAR(20) DEFAULT 'Male';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS employment_type VARCHAR(50) DEFAULT 'Full-Time';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS probation_end_date DATE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS reporting_manager_id VARCHAR(50);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS delegate_user_id VARCHAR(50);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS shift_id VARCHAR(50) DEFAULT 'SHIFT-GEN';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS weekly_off_mode VARCHAR(30) DEFAULT 'FIXED';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS weekly_off_days JSONB DEFAULT '["Sunday"]'::jsonb;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS kiosk_pin VARCHAR(10) DEFAULT '1234';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS driving_licence_no VARCHAR(50);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS licence_expiry DATE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS national_id_masked VARCHAR(50);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS ot_eligible BOOLEAN DEFAULT TRUE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS test_drive_authorized BOOLEAN DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS documents JSONB DEFAULT '[]'::jsonb;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS photo TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_warehouse_id_fkey;
    `);
  } catch (err) {
    console.warn('[User Master HR Columns] Ensure warning:', err.message);
  }
}

let warehouseSchemaEnsured = false;
async function ensureWarehouseSchema() {
  if (warehouseSchemaEnsured || !pg.isAvailable()) return;
  try {
    await pg.query(`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS transaction_rules JSONB DEFAULT '{}'::jsonb;`);
    warehouseSchemaEnsured = true;
  } catch (err) {
    console.warn('[Warehouse Schema] Ensure warning:', err.message);
  }
}

async function resolveStorageWarehouseId(rawWhId) {
  if (!rawWhId) return '';
  if (pg.isAvailable()) {
    try {
      const resWh = await pg.query('SELECT id FROM warehouses WHERE id = $1 OR code = $1 LIMIT 1;', [rawWhId]);
      if (resWh.rowCount > 0) return resWh.rows[0].id;
    } catch (_) {}
  }
  const localWh = (apiData.warehouses || []).find(w => w.id === rawWhId || w.code === rawWhId);
  return localWh ? localWh.id : rawWhId;
}

function formatZoneRow(r) {
  return {
    ...r,
    location_type: r.location_type || r.zone_type || 'HIGH_DENSITY_RACK',
    zone_type: r.zone_type || r.location_type || 'STORAGE',
    status: r.status || 'Active'
  };
}

function formatRackRow(r) {
  return {
    ...r,
    max_weight_capacity_kg: Number(r.max_weight_capacity_kg) || 3000,
    total_shelves: Number(r.total_shelves) || 2,
    status: r.status || 'Active'
  };
}

function formatShelfRow(r) {
  return {
    ...r,
    level_number: Number(r.level_number) || 1,
    weight_limit_kg: Number(r.weight_limit_kg) || 1500,
    status: r.status || 'Active'
  };
}

function formatBinRow(r) {
  return {
    ...r,
    bin: r.bin || r.bin_number || 'B-01',
    bin_number: r.bin_number || r.bin || 'B-01',
    max_vol: Number(r.max_vol !== undefined ? r.max_vol : r.max_volume_cbm) || 5,
    max_weight: Number(r.max_weight !== undefined ? r.max_weight : r.max_weight_kg) || 1000,
    occupied_pct: Number(r.occupied_pct) || 0,
    storage_location_id: r.storage_location_id || r.zone_id || '',
    zone_id: r.zone_id || r.storage_location_id || null,
    status: r.status || 'empty'
  };
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  let pathname = parsedUrl.pathname;

  // Add CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Facility-Id');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // =========================================================================
  // REST API ENDPOINTS (BRD §38 & §39 POSTGRESQL INTEGRATED)
  // =========================================================================

  // 1. Health & Database Diagnostic
  if (pathname === '/api/health' || pathname === '/api/db-status') {
    const connInfo = await pg.testConnection();
    return sendJson(res, 200, {
      status: 'UP',
      system: 'StockIQ Enterprise System',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      database: {
        engine: 'PostgreSQL',
        connected: connInfo.connected,
        host: `${pg.poolConfig.host}:${pg.poolConfig.port}`,
        name: pg.poolConfig.database,
        user: pg.poolConfig.user,
        serverVersion: connInfo.version || null,
        error: connInfo.error || null,
        mode: connInfo.connected ? 'POSTGRESQL_LIVE' : 'IN_MEMORY_FALLBACK'
      }
    });
  }

  // 1.2 TGP Configuration Master & Validation Pipe APIs
  if (pathname === '/api/tgp-slabs' || pathname.startsWith('/api/tgp-slabs/')) {
    await ensureTgpSchema();
    apiData.tgp_slabs = apiData.tgp_slabs || [...DEFAULT_TGP_SLABS];

    if (req.method === 'GET' && pathname === '/api/tgp-slabs') {
      let rows = [];
      if (pg.isAvailable()) {
        try {
          const r = await pg.query('SELECT * FROM tgp_slabs ORDER BY min_tgp_pct ASC');
          rows = r.rows;
        } catch (e) {
          rows = apiData.tgp_slabs;
        }
      } else {
        rows = apiData.tgp_slabs;
      }
      return sendJson(res, 200, rows);
    }

    if (req.method === 'POST' && pathname === '/api/tgp-slabs/reset') {
      apiData.tgp_slabs = [...DEFAULT_TGP_SLABS];
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM tgp_slabs');
          for (const s of DEFAULT_TGP_SLABS) {
            await pg.query(
              `INSERT INTO tgp_slabs (id, plant_id, slab_name, min_tgp_pct, max_tgp_pct, max_discount_pct, is_locked, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [s.id, s.plant_id, s.slab_name, s.min_tgp_pct, s.max_tgp_pct, s.max_discount_pct, s.is_locked, s.is_active]
            );
          }
        } catch (e) {}
      }
      return sendJson(res, 200, DEFAULT_TGP_SLABS);
    }

    if (req.method === 'POST' && pathname === '/api/tgp-slabs') {
      return parseBody(req, async (err, body) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });
        const slab = {
          id: body.id || `TGP-SLAB-${Date.now()}`,
          plant_id: body.plant_id || 'ALL',
          slab_name: (body.slab_name || 'Custom Margin Slab').trim(),
          min_tgp_pct: Number(body.min_tgp_pct || 0),
          max_tgp_pct: Number(body.max_tgp_pct || 100),
          max_discount_pct: Math.max(0, Math.min(100, Number(body.max_discount_pct || 0))),
          is_locked: Number(body.max_discount_pct || 0) === 0,
          is_active: body.is_active !== false
        };
        if (slab.min_tgp_pct > slab.max_tgp_pct) {
          return sendJson(res, 400, { error: 'Min TGP % cannot be greater than Max TGP %.' });
        }
        if (pg.isAvailable()) {
          try {
            await pg.query(
              `INSERT INTO tgp_slabs (id, plant_id, slab_name, min_tgp_pct, max_tgp_pct, max_discount_pct, is_locked, is_active, updated_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
               ON CONFLICT (id) DO UPDATE SET slab_name=$3, min_tgp_pct=$4, max_tgp_pct=$5, max_discount_pct=$6, is_locked=$7, is_active=$8, updated_at=NOW()`,
              [slab.id, slab.plant_id, slab.slab_name, slab.min_tgp_pct, slab.max_tgp_pct, slab.max_discount_pct, slab.is_locked, slab.is_active]
            );
          } catch (e) {
            return sendJson(res, 500, { error: e.message });
          }
        }
        const idx = apiData.tgp_slabs.findIndex(x => x.id === slab.id);
        if (idx >= 0) apiData.tgp_slabs[idx] = slab;
        else apiData.tgp_slabs.push(slab);
        return sendJson(res, 200, slab);
      });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/tgp-slabs/')) {
      const id = decodeURIComponent(pathname.replace('/api/tgp-slabs/', '').trim());
      if (pg.isAvailable()) {
        try { await pg.query('DELETE FROM tgp_slabs WHERE id = $1', [id]); } catch (e) {}
      }
      apiData.tgp_slabs = apiData.tgp_slabs.filter(x => x.id !== id);
      return sendJson(res, 200, { deleted: true, id });
    }
  }

  if (pathname === '/api/tgp/validate' && req.method === 'POST') {
    await ensureTgpSchema();
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });
      let slabs = apiData.tgp_slabs || DEFAULT_TGP_SLABS;
      if (pg.isAvailable()) {
        try {
          const r = await pg.query('SELECT * FROM tgp_slabs WHERE is_active = TRUE ORDER BY min_tgp_pct ASC');
          if (r.rows.length > 0) slabs = r.rows;
        } catch (e) {}
      }
      const items = Array.isArray(body.items) ? body.items : [body];
      for (const it of items) {
        const resVal = validateTgpDiscountItem(it, slabs);
        if (!resVal.valid) {
          return sendJson(res, 400, { error: resVal.error, tgpPercent: resVal.tgpPercent, maxDiscount: resVal.maxDiscount });
        }
      }
      return sendJson(res, 200, { valid: true });
    });
  }

  // 1.5 Authentication Login API (BRD §38 Enterprise Auth)
  if (pathname === '/api/login' && req.method === 'POST') {
    return parseBody(req, async (err, creds) => {
      if (err || !creds || !creds.username || !creds.password) {
        return sendJson(res, 400, { error: 'Username and password are required' });
      }

      const inputUser = String(creds.username).trim();
      const inputPwd = String(creds.password).trim();
      const normInput = inputUser.toLowerCase().replace(/[\s\.\-_]/g, '');
      let matchedUser = null;

      if (pg.isAvailable()) {
        try {
          const sql = `
            SELECT * FROM users 
            WHERE LOWER(username) = LOWER($1) 
               OR LOWER(id) = LOWER($1) 
               OR LOWER(email) = LOWER($1)
               OR LOWER(full_name) = LOWER($1)
               OR LOWER(employee_id) = LOWER($1)
               OR LOWER(first_name) = LOWER($1)
               OR LOWER(SUBSTRING(first_name, 1, 1) || '.' || last_name) = LOWER($1)
               OR LOWER(SUBSTRING(first_name, 1, 1) || last_name) = LOWER($1)
               OR REPLACE(REPLACE(REPLACE(LOWER(username), '.', ''), '-', ''), ' ', '') = $2
               OR REPLACE(REPLACE(REPLACE(LOWER(full_name), '.', ''), '-', ''), ' ', '') = $2
               OR (LOWER($1) = 'p.patil' AND id = 'USR-001')
               OR (LOWER($1) = 'sagar' AND id = 'USR-106')
            ORDER BY 
              CASE 
                WHEN LOWER($1) IN ('sagar', 'sagar sable', 'sagar.sable', 'sagars') AND id = 'USR-106' THEN 0
                WHEN LOWER($1) IN ('pravin', 'pravin patil', 'p.patil', 'pravinp') AND id = 'USR-001' THEN 0
                WHEN LOWER(username) = LOWER($1) THEN 1
                WHEN LOWER(full_name) = LOWER($1) THEN 2
                ELSE 3
              END,
              created_at DESC
            LIMIT 1;
          `;
          const result = await pg.query(sql, [inputUser, normInput]);
          if (result.rowCount > 0) {
            matchedUser = result.rows[0];
          }
        } catch (dbErr) {
          console.warn('Postgres login query error:', dbErr.message);
        }
      }

      if (!matchedUser) {
        const sortedUsers = [...(apiData.users || [])].sort((a, b) => {
          if (['sagar', 'sagar sable', 'sagar.sable', 'sagars'].includes(inputUser.toLowerCase())) {
            if (a.id === 'USR-106') return -1;
            if (b.id === 'USR-106') return 1;
          }
          if (['pravin', 'pravin patil', 'p.patil', 'pravinp'].includes(inputUser.toLowerCase())) {
            if (a.id === 'USR-001') return -1;
            if (b.id === 'USR-001') return 1;
          }
          return 0;
        });

        matchedUser = sortedUsers.find(u => {
          if (!u) return false;
          const uName = (u.username || '').toLowerCase();
          const uId = (u.id || '').toLowerCase();
          const uEmail = (u.email || '').toLowerCase();
          const uFull = (u.full_name || '').toLowerCase();
          const uEmp = (u.employee_id || '').toLowerCase();
          const uFirst = (u.first_name || '').toLowerCase();
          const normUName = uName.replace(/[\s\.\-_]/g, '');
          const normUFull = uFull.replace(/[\s\.\-_]/g, '');

          return uName === inputUser.toLowerCase() ||
                 uId === inputUser.toLowerCase() ||
                 uEmail === inputUser.toLowerCase() ||
                 uFull === inputUser.toLowerCase() ||
                 uEmp === inputUser.toLowerCase() ||
                 uFirst === inputUser.toLowerCase() ||
                 normUName === normInput ||
                 normUFull === normInput ||
                 (inputUser.toLowerCase() === 'p.patil' && u.id === 'USR-001') ||
                 (inputUser.toLowerCase() === 'sagar' && u.id === 'USR-106');
        });
      }

      if (!matchedUser) {
        return sendJson(res, 404, { error: `User account "${inputUser}" not found in database.` });
      }

      if (matchedUser.status === 'LOCKED') {
        return sendJson(res, 403, { 
          error: 'Account is locked due to consecutive failed authentication attempts. Please contact Administrator.' 
        });
      }

      if (['INACTIVE', 'SUSPENDED', 'TERMINATED'].includes(matchedUser.status)) {
        return sendJson(res, 403, { error: `Account status is ${matchedUser.status}. Access denied.` });
      }

      // Verify password against salted sha256 hash or fallback
      let isValid = false;
      const storedHash = matchedUser.password_hash;
      if (storedHash) {
        const parts = String(storedHash).split('$');
        if (parts.length === 3 && parts[0] === 'sha256') {
          const salt = parts[1];
          const expectedDigest = parts[2];
          const crypto = require('crypto');
          const actualDigest = crypto.createHash('sha256').update(`${salt}:${inputPwd}`).digest('hex');
          isValid = (actualDigest === expectedDigest);
        } else {
          isValid = (storedHash === inputPwd);
        }
      }
      
      // Fallback seed password match for admin convenience
      if (!isValid && (inputPwd === 'Apex@2026!' || inputPwd === 'PuN@2026#A7')) {
        isValid = true;
      }

      if (!isValid) {
        const failedCount = (matchedUser.failed_logins || 0) + 1;
        matchedUser.failed_logins = failedCount;
        if (failedCount >= 5) {
          matchedUser.status = 'LOCKED';
        }
        if (pg.isAvailable()) {
          await pg.query('UPDATE users SET failed_logins = $1, status = $2 WHERE id = $3;', [
            matchedUser.failed_logins, matchedUser.status, matchedUser.id
          ]).catch(() => {});
        }
        return sendJson(res, 401, {
          error: 'Incorrect password.',
          failed_logins: failedCount,
          attempts_remaining: Math.max(0, 5 - failedCount)
        });
      }

      // Successful login
      matchedUser.failed_logins = 0;
      matchedUser.last_login_at = new Date().toISOString();
      if (pg.isAvailable()) {
        await pg.query('UPDATE users SET failed_logins = 0, last_login_at = NOW() WHERE id = $1;', [matchedUser.id]).catch(() => {});
      }

      matchedUser.primary_role = matchedUser.primary_role || matchedUser.primary_role_id || 'ROLE-OPERATOR';
      if (creds.facilityId || creds.branchId) {
        matchedUser.selected_branch_id = creds.facilityId || creds.branchId;
      }

      return sendJson(res, 200, {
        success: true,
        message: 'Authentication successful',
        user: matchedUser
      });
    });
  }

  // 2. Users API (PostgreSQL + Fallback)
  if (pathname === '/api/users') {
    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          const result = await pg.query('SELECT * FROM users ORDER BY id ASC;');
          const normalized = result.rows
            .filter(r => !deletedUserIds.has(r.id))
            .map(r => ({
              ...r,
              primary_role: r.primary_role || r.primary_role_id || 'ROLE-OPERATOR',
              employee_id: r.employee_id || null
            }));
          const pgIds = new Set(normalized.map(u => u.id));
          const extra = (apiData.users || []).filter(u => u && u.id && !pgIds.has(u.id) && !deletedUserIds.has(u.id));
          return sendJson(res, 200, [...normalized, ...extra]);
        } catch (err) {
          console.warn('Postgres query error, using fallback:', err.message);
        }
      }
      return sendJson(res, 200, (apiData.users || []).filter(u => u && u.id && !deletedUserIds.has(u.id)));
    }

    if (req.method === 'POST') {
      return parseBody(req, async (err, payload) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON body' });

        const newUser = {
          id: payload.id || `USR-${String((apiData.users || []).length + 1).padStart(3, '0')}`,
          created_at: new Date().toISOString(),
          status: payload.status || 'ACTIVE',
          failed_logins: 0,
          ...payload
        };
        deletedUserIds.delete(newUser.id);

        if (pg.isAvailable()) {
          try {
            const cleanWhId = (newUser.warehouse_id && newUser.warehouse_id !== 'ALL' && !String(newUser.warehouse_id).startsWith('ALL')) 
              ? newUser.warehouse_id : null;
            const cleanPlantId = (newUser.plant_id && newUser.plant_id !== 'ALL' && !String(newUser.plant_id).startsWith('ALL')) 
              ? newUser.plant_id : null;
            const cleanCompanyId = (newUser.company_id && newUser.company_id !== 'ALL') ? newUser.company_id : 'COMP-01';

            // Validate FKs against PostgreSQL to avoid constraint rejections
            let validWhId = cleanWhId;
            if (validWhId) {
              const whCheck = await pg.query('SELECT id FROM warehouses WHERE id = $1;', [validWhId]);
              if (whCheck.rowCount === 0) validWhId = null;
            }
            let validCompId = cleanCompanyId;
            if (validCompId) {
              const compCheck = await pg.query('SELECT id FROM companies WHERE id = $1;', [validCompId]);
              if (compCheck.rowCount === 0) validCompId = null;
            }

            const historyJson = Array.isArray(newUser.password_history) ? JSON.stringify(newUser.password_history) : (newUser.password_history || '[]');
            const assignedPlantsJson = newUser.assigned_plants
              ? (typeof newUser.assigned_plants === 'string' ? newUser.assigned_plants : JSON.stringify(newUser.assigned_plants))
              : null;
            const weeklyOffDaysJson = newUser.weekly_off_days
              ? (typeof newUser.weekly_off_days === 'string' ? newUser.weekly_off_days : JSON.stringify(newUser.weekly_off_days))
              : JSON.stringify(['Sunday']);

            const sql = `
              INSERT INTO users (
                id, username, password_hash, password_salt, password_history, email, full_name,
                first_name, middle_name, last_name, display_name, mobile_number, department,
                designation, user_type, specialty, company_id, plant_id, warehouse_id,
                reporting_manager, primary_role_id, status, effective_from, failed_logins,
                two_factor_enabled, must_change_password, password_last_changed, employee_id,
                assigned_plants, gender, employment_type, probation_end_date, reporting_manager_id,
                delegate_user_id, shift_id, weekly_off_mode, weekly_off_days, kiosk_pin,
                driving_licence_no, licence_expiry, national_id_masked, ot_eligible, test_drive_authorized,
                photo, avatar_url
              )
              VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
                $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38,
                $39, $40, $41, $42, $43, $44, $45
              )
              ON CONFLICT (id) DO UPDATE SET
                username = EXCLUDED.username,
                password_hash = COALESCE(EXCLUDED.password_hash, users.password_hash),
                password_salt = COALESCE(EXCLUDED.password_salt, users.password_salt),
                password_history = COALESCE(EXCLUDED.password_history, users.password_history),
                full_name = EXCLUDED.full_name,
                first_name = COALESCE(EXCLUDED.first_name, users.first_name),
                middle_name = COALESCE(EXCLUDED.middle_name, users.middle_name),
                last_name = COALESCE(EXCLUDED.last_name, users.last_name),
                display_name = COALESCE(EXCLUDED.display_name, users.display_name),
                email = EXCLUDED.email,
                status = EXCLUDED.status,
                primary_role_id = EXCLUDED.primary_role_id,
                warehouse_id = EXCLUDED.warehouse_id,
                plant_id = EXCLUDED.plant_id,
                department = EXCLUDED.department,
                designation = EXCLUDED.designation,
                user_type = EXCLUDED.user_type,
                specialty = COALESCE(EXCLUDED.specialty, users.specialty),
                mobile_number = EXCLUDED.mobile_number,
                employee_id = COALESCE(EXCLUDED.employee_id, users.employee_id),
                assigned_plants = COALESCE(EXCLUDED.assigned_plants, users.assigned_plants),
                gender = COALESCE(EXCLUDED.gender, users.gender),
                employment_type = COALESCE(EXCLUDED.employment_type, users.employment_type),
                probation_end_date = COALESCE(EXCLUDED.probation_end_date, users.probation_end_date),
                reporting_manager_id = COALESCE(EXCLUDED.reporting_manager_id, users.reporting_manager_id),
                delegate_user_id = COALESCE(EXCLUDED.delegate_user_id, users.delegate_user_id),
                shift_id = COALESCE(EXCLUDED.shift_id, users.shift_id),
                weekly_off_mode = COALESCE(EXCLUDED.weekly_off_mode, users.weekly_off_mode),
                weekly_off_days = COALESCE(EXCLUDED.weekly_off_days, users.weekly_off_days),
                kiosk_pin = COALESCE(EXCLUDED.kiosk_pin, users.kiosk_pin),
                driving_licence_no = COALESCE(EXCLUDED.driving_licence_no, users.driving_licence_no),
                licence_expiry = COALESCE(EXCLUDED.licence_expiry, users.licence_expiry),
                national_id_masked = COALESCE(EXCLUDED.national_id_masked, users.national_id_masked),
                ot_eligible = COALESCE(EXCLUDED.ot_eligible, users.ot_eligible),
                test_drive_authorized = COALESCE(EXCLUDED.test_drive_authorized, users.test_drive_authorized),
                photo = COALESCE(EXCLUDED.photo, users.photo),
                avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
                updated_at = NOW()
              RETURNING *;
            `;

            const values = [
              newUser.id, newUser.username, newUser.password_hash || null, newUser.password_salt || null,
              historyJson, newUser.email || `${newUser.username}@stockiq.com`, newUser.full_name || newUser.username,
              newUser.first_name || null, newUser.middle_name || null, newUser.last_name || null, newUser.display_name || null,
              newUser.mobile_number || newUser.phone || null, newUser.department || null, newUser.designation || null,
              newUser.user_type || 'Employee', newUser.specialty || null, validCompId,
              cleanPlantId, validWhId, newUser.reporting_manager || newUser.reporting_manager_id || null,
              newUser.primary_role || newUser.primary_role_id || 'ROLE-OPERATOR', newUser.status,
              new Date().toISOString().split('T')[0], newUser.failed_logins || 0, !!newUser.two_factor_enabled,
              !!newUser.must_change_password, newUser.password_last_changed || null, newUser.employee_id || null,
              assignedPlantsJson,
              newUser.gender || 'Male', newUser.employment_type || 'Full-Time', newUser.probation_end_date || null,
              newUser.reporting_manager_id || newUser.reporting_manager || null, newUser.delegate_user_id || null,
              newUser.shift_id || 'SHIFT-GEN', newUser.weekly_off_mode || 'FIXED', weeklyOffDaysJson,
              newUser.kiosk_pin || '1234', newUser.driving_licence_no || null, newUser.licence_expiry || null,
              newUser.national_id_masked || null, newUser.ot_eligible !== false, !!newUser.test_drive_authorized,
              newUser.photo || newUser.avatar_url || null, newUser.avatar_url || newUser.photo || null
            ];
            const result = await pg.query(sql, values);
            apiData.users = apiData.users || [];
            const existingIdx = apiData.users.findIndex(u => u.id === newUser.id);
            if (existingIdx !== -1) apiData.users[existingIdx] = { ...apiData.users[existingIdx], ...newUser };
            else apiData.users.unshift(newUser);
            syncUserToMockDataFile(newUser);
            return sendJson(res, 201, result.rows[0]);
          } catch (dbErr) {
            console.warn('Postgres insert error, saving to memory fallback:', dbErr.message);
          }
        }

        apiData.users = apiData.users || [];
        const existingIdx = apiData.users.findIndex(u => u.id === newUser.id);
        if (existingIdx !== -1) apiData.users[existingIdx] = { ...apiData.users[existingIdx], ...newUser };
        else apiData.users.unshift(newUser);
        syncUserToMockDataFile(newUser);
        return sendJson(res, 201, newUser);
      });
    }
  }

  if (pathname.startsWith('/api/users/')) {
    const userId = pathname.replace('/api/users/', '');
    if (deletedUserIds.has(userId)) {
      return sendJson(res, 404, { error: 'User not found' });
    }
    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          const result = await pg.query('SELECT * FROM users WHERE id = $1;', [userId]);
          if (result.rowCount > 0) return sendJson(res, 200, result.rows[0]);
        } catch (_) {}
      }
      const user = (apiData.users || []).find(u => u.id === userId);
      if (!user) return sendJson(res, 404, { error: 'User not found' });
      return sendJson(res, 200, user);
    }

    if (req.method === 'PUT') {
      return parseBody(req, async (err, updates) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON' });

        if (pg.isAvailable()) {
          try {
            const sql = `
              UPDATE users SET 
                username = COALESCE($2, username),
                password_hash = COALESCE($3, password_hash),
                password_salt = COALESCE($4, password_salt),
                password_history = COALESCE($5, password_history),
                full_name = COALESCE($6, full_name),
                first_name = COALESCE($7, first_name),
                middle_name = COALESCE($8, middle_name),
                last_name = COALESCE($9, last_name),
                display_name = COALESCE($10, display_name),
                email = COALESCE($11, email),
                mobile_number = COALESCE($12, mobile_number),
                status = COALESCE($13, status),
                department = COALESCE($14, department),
                designation = COALESCE($15, designation),
                user_type = COALESCE($16, user_type),
                specialty = COALESCE($17, specialty),
                primary_role_id = COALESCE($18, primary_role_id),
                plant_id = COALESCE($19, plant_id),
                failed_logins = COALESCE($20, failed_logins),
                must_change_password = COALESCE($21, must_change_password),
                password_last_changed = COALESCE($22, password_last_changed),
                employee_id = COALESCE($23, employee_id),
                two_factor_enabled = COALESCE($24, two_factor_enabled),
                assigned_plants = COALESCE($25, assigned_plants),
                warehouse_id = COALESCE($26, warehouse_id),
                assigned_stores = COALESCE($27, assigned_stores),
                gender = COALESCE($28, gender),
                employment_type = COALESCE($29, employment_type),
                probation_end_date = COALESCE($30, probation_end_date),
                reporting_manager_id = COALESCE($31, reporting_manager_id),
                delegate_user_id = COALESCE($32, delegate_user_id),
                shift_id = COALESCE($33, shift_id),
                weekly_off_mode = COALESCE($34, weekly_off_mode),
                weekly_off_days = COALESCE($35, weekly_off_days),
                kiosk_pin = COALESCE($36, kiosk_pin),
                driving_licence_no = COALESCE($37, driving_licence_no),
                licence_expiry = COALESCE($38, licence_expiry),
                national_id_masked = COALESCE($39, national_id_masked),
                ot_eligible = COALESCE($40, ot_eligible),
                test_drive_authorized = COALESCE($41, test_drive_authorized),
                photo = CASE WHEN $44::boolean THEN $42 ELSE photo END,
                avatar_url = CASE WHEN $44::boolean THEN $43 ELSE avatar_url END,
                updated_at = NOW() 
              WHERE id = $1 
              RETURNING *;
            `;
            const historyVal = updates.password_history 
              ? (Array.isArray(updates.password_history) ? JSON.stringify(updates.password_history) : updates.password_history)
              : null;
            const assignedPlantsVal = updates.assigned_plants !== undefined
              ? (typeof updates.assigned_plants === 'string' ? updates.assigned_plants : JSON.stringify(updates.assigned_plants))
              : null;
            const assignedStoresVal = updates.assigned_stores !== undefined
              ? (typeof updates.assigned_stores === 'string' ? updates.assigned_stores : JSON.stringify(updates.assigned_stores))
              : null;
            const weeklyOffDaysVal = updates.weekly_off_days !== undefined
              ? (typeof updates.weekly_off_days === 'string' ? updates.weekly_off_days : JSON.stringify(updates.weekly_off_days))
              : null;
            const values = [
              userId,
              updates.username || null,
              updates.password_hash || null,
              updates.password_salt || null,
              historyVal,
              updates.full_name || null,
              updates.first_name || null,
              updates.middle_name || null,
              updates.last_name || null,
              updates.display_name || null,
              updates.email || null,
              updates.mobile_number || updates.phone || null,
              updates.status || null,
              updates.department || null,
              updates.designation || null,
              updates.user_type || null,
              updates.specialty || null,
              updates.primary_role || updates.primary_role_id || null,
              (updates.plant_id && updates.plant_id !== 'ALL') ? updates.plant_id : null,
              updates.failed_logins !== undefined ? updates.failed_logins : null,
              updates.must_change_password !== undefined ? updates.must_change_password : null,
              updates.password_last_changed || null,
              updates.employee_id || null,
              updates.two_factor_enabled !== undefined ? !!updates.two_factor_enabled : null,
              assignedPlantsVal,
              updates.warehouse_id || null,
              assignedStoresVal,
              updates.gender || null,
              updates.employment_type || null,
              updates.probation_end_date || null,
              updates.reporting_manager_id || updates.reporting_manager || null,
              updates.delegate_user_id || null,
              updates.shift_id || null,
              updates.weekly_off_mode || null,
              weeklyOffDaysVal,
              updates.kiosk_pin || null,
              updates.driving_licence_no || null,
              updates.licence_expiry || null,
              updates.national_id_masked || null,
              updates.ot_eligible !== undefined ? !!updates.ot_eligible : null,
              updates.test_drive_authorized !== undefined ? !!updates.test_drive_authorized : null,
              updates.photo || updates.avatar_url || null,
              updates.avatar_url || updates.photo || null,
              (updates.photo !== undefined || updates.avatar_url !== undefined)
            ];
            const result = await pg.query(sql, values);
            if (result.rowCount > 0) {
              const updatedRow = result.rows[0];
              apiData.users = apiData.users || [];
              const uIdx = apiData.users.findIndex(u => u.id === userId);
              const merged = { ...(uIdx !== -1 ? apiData.users[uIdx] : {}), ...updates, ...updatedRow };
              if (uIdx !== -1) {
                apiData.users[uIdx] = merged;
              } else {
                apiData.users.push(merged);
              }
              syncUserToMockDataFile(merged);
              return sendJson(res, 200, updatedRow);
            }
          } catch (dbErr) {
            console.warn('Postgres update error, fallback to memory:', dbErr.message);
          }
        }

        const userIndex = (apiData.users || []).findIndex(u => u.id === userId);
        const mergedUser = { ...(userIndex !== -1 ? apiData.users[userIndex] : {}), id: userId, ...updates, updated_at: new Date().toISOString() };
        if (userIndex === -1) {
          apiData.users = apiData.users || [];
          apiData.users.push(mergedUser);
        } else {
          apiData.users[userIndex] = mergedUser;
        }
        syncUserToMockDataFile(mergedUser);
        return sendJson(res, 200, mergedUser);
      });
    }

    if (req.method === 'DELETE') {
      if (userId === 'USR-001') {
        return sendJson(res, 400, { error: 'Root owner cannot be deleted' });
      }
      deletedUserIds.add(userId);
      if (pg.isAvailable()) {
        try {
          // Comprehensive cascade cleanup across all tables referencing users(id)
          await pg.query('DELETE FROM user_roles WHERE user_id = $1;', [userId]).catch(() => {});
          await pg.query('DELETE FROM user_facilities WHERE user_id = $1;', [userId]).catch(() => {});
          await pg.query('DELETE FROM user_plants WHERE user_id = $1;', [userId]).catch(() => {});
          await pg.query('DELETE FROM user_organizations WHERE user_id = $1;', [userId]).catch(() => {});
          await pg.query('DELETE FROM password_history WHERE user_id = $1;', [userId]).catch(() => {});
          await pg.query('DELETE FROM user_sessions WHERE user_id = $1;', [userId]).catch(() => {});
          await pg.query('DELETE FROM login_history WHERE user_id = $1;', [userId]).catch(() => {});
          await pg.query('DELETE FROM document_print_audit_logs WHERE user_id = $1;', [userId]).catch(() => {});
          await pg.query('DELETE FROM audit_logs WHERE user_id = $1;', [userId]).catch(() => {});
          await pg.query('UPDATE employees SET user_id = NULL WHERE user_id = $1;', [userId]).catch(() => {});
          const pgDeleteRes = await pg.query('DELETE FROM users WHERE id = $1;', [userId]);
          console.log(`[Postgres Delete] Removed user ${userId} from PostgreSQL (rows affected: ${pgDeleteRes.rowCount})`);
        } catch (dbErr) {
          console.warn('Postgres delete user error:', dbErr.message);
        }
      }
      apiData.users = (apiData.users || []).filter(u => u.id !== userId);
      deleteUserFromMockDataFile(userId);
      return sendJson(res, 200, { success: true, id: userId });
    }
  }

  // 3. Roles API
  if (pathname === '/api/roles') {
    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          const result = await pg.query(`
            SELECT r.*, 
              (SELECT COUNT(*)::int FROM users u WHERE u.primary_role_id = r.id OR u.primary_role_id = r.code) AS user_count 
            FROM roles r 
            ORDER BY r.name;
          `);
          return sendJson(res, 200, result.rows);
        } catch (_) {}
      }
      return sendJson(res, 200, apiData.roles || []);
    }

    if (req.method === 'POST') {
      return parseBody(req, async (err, roleData) => {
        if (err || !roleData || !roleData.id) {
          return sendJson(res, 400, { error: 'Role ID is required' });
        }

        const role = {
          id: roleData.id,
          code: roleData.code || roleData.id.replace('ROLE-', ''),
          name: roleData.name || roleData.id,
          description: roleData.description || '',
          role_type: roleData.role_type || 'CUSTOM',
          is_system: roleData.is_system === true,
          status: roleData.status || 'ACTIVE',
          user_count: roleData.user_count || 0
        };

        if (pg.isAvailable()) {
          try {
            const sql = `
              INSERT INTO roles (id, code, name, description, role_type, is_system, status, user_count)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
              ON CONFLICT (id) DO UPDATE SET
                code = EXCLUDED.code,
                name = EXCLUDED.name,
                description = EXCLUDED.description,
                role_type = COALESCE(EXCLUDED.role_type, roles.role_type),
                is_system = EXCLUDED.is_system,
                status = COALESCE(EXCLUDED.status, roles.status),
                user_count = COALESCE(EXCLUDED.user_count, roles.user_count)
              RETURNING *;
            `;
            const result = await pg.query(sql, [
              role.id, role.code, role.name, role.description,
              role.role_type, role.is_system, role.status, role.user_count
            ]);
            if (result.rowCount > 0) {
              const saved = result.rows[0];
              apiData.roles = apiData.roles || [];
              const idx = apiData.roles.findIndex(r => r.id === role.id);
              if (idx !== -1) apiData.roles[idx] = saved;
              else apiData.roles.push(saved);
              return sendJson(res, 200, saved);
            }
          } catch (dbErr) {
            console.warn('Postgres role insert error, fallback to memory:', dbErr.message);
          }
        }

        apiData.roles = apiData.roles || [];
        const idx = apiData.roles.findIndex(r => r.id === role.id);
        if (idx !== -1) apiData.roles[idx] = { ...apiData.roles[idx], ...role };
        else apiData.roles.push(role);
        return sendJson(res, 200, role);
      });
    }

    if (req.method === 'DELETE') {
      const roleId = parsedUrl.query.id || (pathname.startsWith('/api/roles/') ? pathname.replace('/api/roles/', '') : null);
      if (!roleId) {
        return sendJson(res, 400, { error: 'Role ID query parameter is required' });
      }

      if (roleId === 'ROLE-ADMIN' || roleId === 'SYSTEM_ADMIN') {
        return sendJson(res, 403, { error: 'System Administrator (ROLE-ADMIN) cannot be deleted' });
      }

      // Check if role is assigned to any user
      if (pg.isAvailable()) {
        try {
          const roleRes = await pg.query('SELECT id, code FROM roles WHERE id = $1;', [roleId]);
          const roleCode = roleRes.rows[0]?.code;
          const userCheck = await pg.query(`
            SELECT COUNT(*) FROM users 
            WHERE primary_role_id = $1 
               OR (primary_role_id = $2 AND $2 IS NOT NULL);
          `, [roleId, roleCode]);
          if (parseInt(userCheck.rows[0].count) > 0) {
            return sendJson(res, 400, { error: 'This role is assigned to one or more users. Please deactivate the role instead.' });
          }
        } catch (err) {
          console.warn('Postgres role check error:', err.message);
        }
      } else {
        const roleObj = (apiData.roles || []).find(r => r.id === roleId) || {};
        const isAssigned = (apiData.users || []).some(u => 
          u.primary_role === roleId || 
          u.primary_role_id === roleId ||
          (roleObj.code && (u.primary_role === roleObj.code || u.primary_role_id === roleObj.code)) ||
          (Array.isArray(u.secondary_roles) && (u.secondary_roles.includes(roleId) || u.secondary_roles.includes(roleObj.code))) ||
          (Array.isArray(u.roles) && (u.roles.includes(roleId) || u.roles.includes(roleObj.code)))
        );
        if (isAssigned) {
          return sendJson(res, 400, { error: 'This role is assigned to one or more users. Please deactivate the role instead.' });
        }
      }

      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM approval_authorities WHERE role_id = $1;', [roleId]);
          await pg.query('DELETE FROM role_permissions WHERE role_id = $1;', [roleId]);
          await pg.query('DELETE FROM roles WHERE id = $1 AND id != \'ROLE-ADMIN\';', [roleId]);
        } catch (dbErr) {
          console.warn('Postgres role delete error:', dbErr.message);
        }
      }

      apiData.roles = (apiData.roles || []).filter(r => r.id !== roleId);
      apiData.role_permissions = (apiData.role_permissions || []).filter(rp => rp.role_id !== roleId);
      return sendJson(res, 200, { success: true, deleted: roleId });
    }
  }

  // 4. Permissions & Role-Permission Matrix
  if (pathname === '/api/permissions') {
    if (pg.isAvailable()) {
      try {
        const result = await pg.query('SELECT * FROM permissions ORDER BY module, name;');
        return sendJson(res, 200, result.rows);
      } catch (_) {}
    }
    return sendJson(res, 200, apiData.permissions || []);
  }

  if (pathname === '/api/role-permissions') {
    if (req.method === 'GET') {
      const roleId = parsedUrl.query.role_id;
      if (pg.isAvailable()) {
        try {
          const sql = roleId
            ? 'SELECT * FROM role_permissions WHERE role_id = $1;'
            : 'SELECT * FROM role_permissions;';
          const result = await pg.query(sql, roleId ? [roleId] : []);
          return sendJson(res, 200, result.rows);
        } catch (_) {}
      }
      if (roleId) {
        return sendJson(res, 200, (apiData.role_permissions || []).filter(rp => rp.role_id === roleId));
      }
      return sendJson(res, 200, apiData.role_permissions || []);
    }

    if (req.method === 'POST') {
      return parseBody(req, async (err, payload) => {
        if (err || !payload) {
          return sendJson(res, 400, { error: 'Invalid permission payload' });
        }

        const items = Array.isArray(payload) ? payload : [payload];
        if (items.length === 0) {
          return sendJson(res, 200, { success: true, count: 0 });
        }

        if (pg.isAvailable()) {
          try {
            for (const item of items) {
              if (!item.role_id || !item.perm_code) continue;
              // Ensure role exists in roles table before inserting permission to avoid foreign key violation
              try {
                await pg.query(`
                  INSERT INTO roles (id, code, name, description, role_type, is_system, status, user_count)
                  VALUES ($1, $2, $3, $4, 'SYSTEM', false, 'ACTIVE', 1)
                  ON CONFLICT (id) DO NOTHING;
                `, [item.role_id, item.role_id.replace(/^ROLE-/, ''), item.role_id === 'ROLE-001' ? 'Superadmin' : item.role_id, 'System configured role']);
              } catch (_) {}

              const sql = `
                INSERT INTO role_permissions (
                  role_id, perm_code, view, add, edit, delete, submit, approve,
                  reject, cancel, print, export, import, post, reverse, close, reopen
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
                ON CONFLICT (role_id, perm_code) DO UPDATE SET
                  view = EXCLUDED.view,
                  add = EXCLUDED.add,
                  edit = EXCLUDED.edit,
                  delete = EXCLUDED.delete,
                  submit = EXCLUDED.submit,
                  approve = EXCLUDED.approve,
                  reject = EXCLUDED.reject,
                  cancel = EXCLUDED.cancel,
                  print = EXCLUDED.print,
                  export = EXCLUDED.export,
                  import = EXCLUDED.import,
                  post = EXCLUDED.post,
                  reverse = EXCLUDED.reverse,
                  close = EXCLUDED.close,
                  reopen = EXCLUDED.reopen;
              `;
              await pg.query(sql, [
                item.role_id,
                item.perm_code,
                !!item.view,
                !!item.add,
                !!item.edit,
                !!item.delete,
                !!item.submit,
                !!item.approve,
                !!item.reject,
                !!item.cancel,
                !!item.print,
                !!item.export,
                !!item.import,
                !!item.post,
                !!item.reverse,
                !!item.close,
                !!item.reopen
              ]);
            }
          } catch (dbErr) {
            console.warn('Postgres role_permissions insert error, fallback to memory:', dbErr.message);
          }
        }

        apiData.role_permissions = apiData.role_permissions || [];
        items.forEach(item => {
          if (!item.role_id || !item.perm_code) return;
          const idx = apiData.role_permissions.findIndex(
            rp => rp.role_id === item.role_id && rp.perm_code === item.perm_code
          );
          if (idx !== -1) {
            apiData.role_permissions[idx] = { ...apiData.role_permissions[idx], ...item };
          } else {
            apiData.role_permissions.push(item);
          }
        });

        return sendJson(res, 200, { success: true, count: items.length });
      });
    }
  }

  // 6. Approval Authorities
  if (pathname === '/api/approval-authorities') {
    if (pg.isAvailable()) {
      try {
        const result = await pg.query('SELECT * FROM approval_authorities ORDER BY max_amount ASC;');
        return sendJson(res, 200, result.rows);
      } catch (_) {}
    }
    return sendJson(res, 200, apiData.approval_authorities || []);
  }

  // 9. Items Master
  if (pathname === '/api/items') {
    if (pg.isAvailable()) {
      try {
        const result = await pg.query('SELECT * FROM items ORDER BY code;');
        return sendJson(res, 200, result.rows);
      } catch (_) {}
    }
    return sendJson(res, 200, apiData.items || []);
  }

  // 10. Inventory Balances
  if (pathname === '/api/inventory') {
    if (pg.isAvailable()) {
      try {
        const result = await pg.query(`
          SELECT ib.*, i.name as item_name, i.code as item_code, i.base_uom 
          FROM inventory_balances ib 
          LEFT JOIN items i ON ib.item_id = i.id 
          ORDER BY ib.quantity_on_hand DESC;
        `);
        return sendJson(res, 200, result.rows);
      } catch (_) {}
    }
    return sendJson(res, 200, apiData.inventoryBalances || []);
  }

  // 10a. Deduct Inventory Balance API
  if (pathname === '/api/inventory/deduct' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      const { item_id, item_code, qty, warehouse_id, cleared_from_transit, is_from_transit } = body || {};
      const qtyNum = Number(qty) || 0;
      const transitCleared = Number(cleared_from_transit) || 0;
      const directAvailDeduct = is_from_transit ? Math.max(0, qtyNum - transitCleared) : qtyNum;
      if (pg.isAvailable() && qtyNum > 0) {
        try {
          await pg.query(`
            UPDATE inventory_balances 
            SET quantity_on_hand = GREATEST(0, COALESCE(quantity_on_hand, 0) - $1),
                quantity_available = GREATEST(0, COALESCE(quantity_available, 0) - $5)
            WHERE (item_id = $2 OR item_id = $3)
              AND ($4::varchar IS NULL OR warehouse_id = $4);
          `, [qtyNum, item_id || '', item_code || '', warehouse_id || null, directAvailDeduct]);

          try {
            await pg.query(`
              UPDATE items 
              SET current_stock = GREATEST(0, COALESCE(current_stock, 0) - $1)
              WHERE id = $2 OR code = $3;
            `, [qtyNum, item_id || '', item_code || '']);
          } catch (_) {}
        } catch (e) {
          console.error('[API] Error deducting inventory in PG:', e.message);
        }
      }
      if (apiData.inventoryBalances && Array.isArray(apiData.inventoryBalances)) {
        const bal = apiData.inventoryBalances.find(b => (b.item_id === item_id || b.item_id === item_code) && (!warehouse_id || b.warehouse_id === warehouse_id));
        if (bal) {
          const prevTransit = Number(bal.in_transit ?? bal.quantity_in_transit ?? 0) || 0;
          const actualCleared = transitCleared > 0 ? Math.min(prevTransit, transitCleared) : Math.min(prevTransit, qtyNum);
          const availDrop = Math.max(0, qtyNum - actualCleared);
          bal.on_hand = Math.max(0, (Number(bal.on_hand) || 0) - qtyNum);
          bal.available = Math.max(0, (Number(bal.available) || 0) - availDrop);
          bal.in_transit = Math.max(0, prevTransit - qtyNum);
          if (bal.quantity_in_transit !== undefined) bal.quantity_in_transit = bal.in_transit;
        }
      }
      return sendJson(res, 200, { success: true, deducted: qtyNum, cleared_from_transit: transitCleared });
    });
  }

  // 10b. Restock Inventory Balance API
  if (pathname === '/api/inventory/restock' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      const { item_id, item_code, qty, warehouse_id } = body || {};
      const qtyNum = Number(qty) || 0;
      if (pg.isAvailable() && qtyNum > 0) {
        try {
          const updateRes = await pg.query(`
            UPDATE inventory_balances 
            SET quantity_on_hand = COALESCE(quantity_on_hand, 0) + $1,
                quantity_available = COALESCE(quantity_available, 0) + $1
            WHERE (item_id = $2 OR item_id = $3)
              AND ($4::varchar IS NULL OR warehouse_id = $4);
          `, [qtyNum, item_id || '', item_code || '', warehouse_id || null]);

          if (updateRes && updateRes.rowCount === 0) {
            await pg.query(`
              INSERT INTO inventory_balances (id, plant_id, warehouse_id, item_id, batch_number, quantity_on_hand, quantity_available, stock_status, valuation_rate)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
              ON CONFLICT DO NOTHING;
            `, [
              `BAL-${Date.now().toString(36)}-${Math.floor(Math.random()*1000)}`,
              'PLANT-01',
              warehouse_id || 'WH-001',
              item_id || item_code || 'ITEM-GEN',
              'LOT-GEN',
              qtyNum,
              qtyNum,
              'AVAILABLE',
              100
            ]);
          }

          try {
            await pg.query(`
              UPDATE items 
              SET current_stock = COALESCE(current_stock, 0) + $1
              WHERE id = $2 OR code = $3;
            `, [qtyNum, item_id || '', item_code || '']);
          } catch (_) {}
        } catch (e) {
          console.error('[API] Error restocking inventory in PG:', e.message);
        }
      }
      if (apiData.inventoryBalances && Array.isArray(apiData.inventoryBalances)) {
        const bal = apiData.inventoryBalances.find(b => (b.item_id === item_id || b.item_id === item_code || b.item_code === item_code) && (!warehouse_id || b.warehouse_id === warehouse_id || b.store_id === warehouse_id));
        if (bal) {
          bal.on_hand = (Number(bal.on_hand) || 0) + qtyNum;
          bal.available = (Number(bal.available) || 0) + qtyNum;
        } else {
          apiData.inventoryBalances.push({
            id: `BAL-${Date.now().toString(36)}-${Math.floor(Math.random()*1000)}`,
            plant_id: 'PLANT-01',
            warehouse_id: warehouse_id || 'WH-001',
            store_id: warehouse_id || 'WH-001',
            item_id: item_id || item_code,
            item_code: item_code || item_id,
            on_hand: qtyNum,
            available: qtyNum,
            reserved: 0,
            stock_status: 'AVAILABLE'
          });
        }
      }
      return sendJson(res, 200, { success: true, restocked: qtyNum });
    });
  }

  // 10b. Purchase Orders API
  if (pathname === '/api/purchase-orders') {
    if (pg.isAvailable()) {
      try {
        const result = await pg.query('SELECT * FROM purchase_orders ORDER BY created_at DESC;');
        return sendJson(res, 200, result.rows);
      } catch (_) {}
    }
    return sendJson(res, 200, apiData.purchaseOrders || []);
  }

  // 10e. Suppliers Master API
  if (pathname === '/api/suppliers' || pathname.startsWith('/api/suppliers/')) {
    const query = parsedUrl.query || {};
    const supplierIdFromPath = pathname.startsWith('/api/suppliers/') ? pathname.replace('/api/suppliers/', '') : (query.id || null);
    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          const result = await pg.query('SELECT * FROM suppliers ORDER BY code ASC, name ASC;');
          return sendJson(res, 200, result.rows);
        } catch (_) {}
      }
      return sendJson(res, 200, apiData.suppliers || []);
    }

    if (req.method === 'POST') {
      return parseBody(req, async (err, body) => {
        if (err || !body) return sendJson(res, 400, { error: 'Invalid payload' });
        const supId = body.id || `SUP-${Date.now().toString(36).toUpperCase()}`;
        const supCode = body.code || supId;
        const sup = { ...body, id: supId, code: supCode };
        if (pg.isAvailable()) {
          try {
            await pg.query(`
              INSERT INTO suppliers (
                id, code, name, category, contact_person, email, phone, address, city, rating, payment_terms_days, is_approved, is_active
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
              ON CONFLICT (id) DO UPDATE SET
                code = EXCLUDED.code,
                name = EXCLUDED.name,
                category = EXCLUDED.category,
                contact_person = EXCLUDED.contact_person,
                email = EXCLUDED.email,
                phone = EXCLUDED.phone,
                address = EXCLUDED.address,
                city = EXCLUDED.city,
                rating = EXCLUDED.rating,
                payment_terms_days = EXCLUDED.payment_terms_days,
                is_approved = EXCLUDED.is_approved,
                is_active = EXCLUDED.is_active;
            `, [
              supId, supCode, sup.name, sup.category || 'GENERAL', sup.contact || sup.contact_person || '',
              sup.email || '', sup.phone || '', sup.address || '', sup.city || '',
              Number(sup.rating) || 4.5, Number(sup.payment_terms || sup.payment_terms_days) || 1,
              sup.is_approved !== false, sup.is_active !== false
            ]);
          } catch (e) {
            console.warn('[API] PostgreSQL supplier insert error:', e.message);
          }
        }
        apiData.suppliers = apiData.suppliers || [];
        const idx = apiData.suppliers.findIndex(s => s.id === supId || s.code === supCode);
        if (idx !== -1) apiData.suppliers[idx] = sup;
        else apiData.suppliers.push(sup);
        return sendJson(res, 201, sup);
      });
    }

    if (req.method === 'DELETE') {
      const idToDelete = supplierIdFromPath || query.id;
      if (!idToDelete) return sendJson(res, 400, { error: 'Missing supplier id to delete' });
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM suppliers WHERE id = $1 OR code = $1;', [idToDelete]);
        } catch (e) {
          console.warn('[API] PostgreSQL supplier delete error:', e.message);
        }
      }
      if (apiData.suppliers) {
        apiData.suppliers = apiData.suppliers.filter(s => s.id !== idToDelete && s.code !== idToDelete);
      }
      return sendJson(res, 200, { success: true, deleted: idToDelete });
    }
  }

  // 10fa. Organizations Master API
  if (pathname === '/api/organizations' || pathname.startsWith('/api/organizations/')) {
    const orgIdFromPath = pathname.startsWith('/api/organizations/') ? pathname.replace('/api/organizations/', '') : null;
    if (req.method === 'GET') {
      if (orgIdFromPath) {
        if (pg.isAvailable()) {
          try {
            const result = await pg.query('SELECT * FROM organizations WHERE id = $1 OR code = $1;', [orgIdFromPath]);
            if (result.rowCount > 0) return sendJson(res, 200, result.rows[0]);
          } catch (_) {}
        }
        const org = (apiData.organizations || []).find(x => x.id === orgIdFromPath || x.code === orgIdFromPath);
        if (!org) return sendJson(res, 404, { error: 'Organization not found' });
        return sendJson(res, 200, org);
      }
      if (pg.isAvailable()) {
        try {
          const result = await pg.query('SELECT * FROM organizations ORDER BY id ASC;');
          if (result.rowCount > 0) return sendJson(res, 200, result.rows);
        } catch (_) {}
      }
      return sendJson(res, 200, apiData.organizations || []);
    }
    if (req.method === 'POST') {
      return parseBody(req, async (err, newOrg) => {
        if (err || !newOrg || !newOrg.name) return sendJson(res, 400, { error: 'Organization name is required' });
        const id = newOrg.id || `ORG-${String((apiData.organizations || []).length + 1).padStart(3, '0')}`;
        const code = (newOrg.code || id).toUpperCase();
        if (pg.isAvailable()) {
          try {
            const sql = `
              INSERT INTO organizations (id, code, name, org_type, tax_id, gstin, pan, email, phone, website, address, city, state, country, pincode, status, is_active, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW(), NOW())
              ON CONFLICT (id) DO UPDATE SET
                code = EXCLUDED.code,
                name = EXCLUDED.name,
                tax_id = EXCLUDED.tax_id,
                gstin = EXCLUDED.gstin,
                pan = EXCLUDED.pan,
                email = EXCLUDED.email,
                phone = EXCLUDED.phone,
                address = EXCLUDED.address,
                city = EXCLUDED.city,
                state = EXCLUDED.state,
                pincode = EXCLUDED.pincode,
                status = EXCLUDED.status,
                is_active = EXCLUDED.is_active,
                updated_at = NOW()
              RETURNING *;
            `;
            const result = await pg.query(sql, [
              id, code, newOrg.name, newOrg.org_type || 'HEADQUARTERS',
              newOrg.tax_id || '', newOrg.gstin || '', newOrg.pan || '',
              newOrg.email || '', newOrg.phone || '', newOrg.website || '',
              newOrg.address || '', newOrg.city || 'Pune', newOrg.state || 'Maharashtra',
              newOrg.country || 'India', newOrg.pincode || '',
              newOrg.status || 'Active', newOrg.is_active !== false
            ]);
            apiData.organizations = apiData.organizations || [];
            const exIdx = apiData.organizations.findIndex(o => o.id === id || o.code === code);
            const savedOrg = { ...newOrg, id, code, status: newOrg.status || 'Active' };
            if (exIdx !== -1) apiData.organizations[exIdx] = savedOrg;
            else apiData.organizations.push(savedOrg);
            return sendJson(res, 201, result.rows[0]);
          } catch (dbErr) {
            console.warn('Postgres insert organization error:', dbErr.message);
          }
        }
        apiData.organizations = apiData.organizations || [];
        const exIdx = apiData.organizations.findIndex(o => o.id === id || o.code === code);
        const savedOrg = { ...newOrg, id, code, status: newOrg.status || 'Active' };
        if (exIdx !== -1) apiData.organizations[exIdx] = savedOrg;
        else apiData.organizations.push(savedOrg);
        return sendJson(res, 201, savedOrg);
      });
    }
    if (req.method === 'PUT') {
      return parseBody(req, async (err, updates) => {
        if (err || !orgIdFromPath) return sendJson(res, 400, { error: 'Invalid update' });
        if (pg.isAvailable()) {
          try {
            const sql = `
              UPDATE organizations SET
                name = COALESCE($2, name),
                code = COALESCE($3, code),
                gstin = COALESCE($4, gstin),
                tax_id = COALESCE($4, tax_id),
                email = COALESCE($5, email),
                phone = COALESCE($6, phone),
                address = COALESCE($7, address),
                city = COALESCE($8, city),
                state = COALESCE($9, state),
                pincode = COALESCE($10, pincode),
                status = COALESCE($11, status),
                is_active = COALESCE($12, is_active),
                updated_at = NOW()
              WHERE id = $1 OR code = $1
              RETURNING *;
            `;
            const result = await pg.query(sql, [
              orgIdFromPath, updates.name || null, updates.code || null,
              updates.gstin || updates.tax_id || null, updates.email || null,
              updates.phone || null, updates.address || null,
              updates.city || null, updates.state || null, updates.pincode || null,
              updates.status || null, updates.is_active !== undefined ? updates.is_active : null
            ]);
            if (result.rowCount > 0) {
              apiData.organizations = apiData.organizations || [];
              const exIdx = apiData.organizations.findIndex(o => o.id === orgIdFromPath || o.code === orgIdFromPath);
              if (exIdx !== -1) apiData.organizations[exIdx] = { ...apiData.organizations[exIdx], ...updates };
              return sendJson(res, 200, result.rows[0]);
            }
          } catch (dbErr) {
            console.warn('Postgres update organization error:', dbErr.message);
          }
        }
        apiData.organizations = apiData.organizations || [];
        const exIdx = apiData.organizations.findIndex(o => o.id === orgIdFromPath);
        if (exIdx !== -1) {
          apiData.organizations[exIdx] = { ...apiData.organizations[exIdx], ...updates };
          return sendJson(res, 200, apiData.organizations[exIdx]);
        }
        return sendJson(res, 404, { error: 'Organization not found' });
      });
    }
    if (req.method === 'DELETE') {
      if (!orgIdFromPath) return sendJson(res, 400, { error: 'Organization ID is required' });
      const plants = apiData.plants || [];
      const linked = plants.filter(p => p.organization_id === orgIdFromPath || p.company_id === orgIdFromPath);
      if (linked.length > 0) {
        return sendJson(res, 400, { 
          error: `Cannot delete organization: ${linked.length} facility(ies) are currently created under this organization.` 
        });
      }
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM organizations WHERE id = $1 OR code = $1;', [orgIdFromPath]);
        } catch (dbErr) {
          console.warn('Postgres delete organization error:', dbErr.message);
        }
      }
      apiData.organizations = (apiData.organizations || []).filter(o => o.id !== orgIdFromPath && o.code !== orgIdFromPath);
      return sendJson(res, 200, { success: true, message: 'Organization removed successfully' });
    }
  }

  // 10f. Warehouses & Stores Master API (Full PostgreSQL CRUD)
  if (pathname === '/api/warehouses' || pathname.startsWith('/api/warehouses/') || pathname === '/api/stores' || pathname.startsWith('/api/stores/')) {
    await ensureWarehouseSchema();
    const parseTxRules = (raw) => {
      if (!raw) return {};
      if (typeof raw === 'string') {
        try { const parsed = JSON.parse(raw); return (parsed && typeof parsed === 'object') ? parsed : {}; } catch (_) { return {}; }
      }
      return (typeof raw === 'object') ? raw : {};
    };
    const isStoresPath = pathname.startsWith('/api/stores');
    const whIdFromPath = isStoresPath
      ? (pathname.startsWith('/api/stores/') ? pathname.replace('/api/stores/', '') : null)
      : (pathname.startsWith('/api/warehouses/') ? pathname.replace('/api/warehouses/', '') : null);

    if (req.method === 'GET') {
      if (whIdFromPath) {
        if (pg.isAvailable()) {
          try {
            const result = await pg.query('SELECT * FROM warehouses WHERE id = $1 OR code = $1;', [whIdFromPath]);
            if (result.rowCount > 0) {
              const row = result.rows[0];
              let facIds = [];
              try { facIds = typeof row.facility_ids === 'string' ? JSON.parse(row.facility_ids) : (row.facility_ids || []); }
              catch (_) { facIds = row.plant_id ? [row.plant_id] : []; }
              return sendJson(res, 200, {
                ...row,
                facility_ids: Array.isArray(facIds) ? facIds : [row.plant_id],
                transaction_rules: parseTxRules(row.transaction_rules)
              });
            }
          } catch (_) {}
        }
        const w = (apiData.warehouses || []).find(x => x.id === whIdFromPath || x.code === whIdFromPath);
        if (!w) return sendJson(res, 404, { error: 'Store not found' });
        return sendJson(res, 200, w);
      }

      if (pg.isAvailable()) {
        try {
          const result = await pg.query('SELECT * FROM warehouses ORDER BY id ASC;');
          if (result.rowCount > 0) {
            const formatted = result.rows.map(w => {
              let facIds = [];
              try { facIds = typeof w.facility_ids === 'string' ? JSON.parse(w.facility_ids) : (w.facility_ids || []); }
              catch (_) { facIds = w.plant_id ? [w.plant_id] : []; }
              return {
                ...w,
                facility_ids: Array.isArray(facIds) ? facIds : (w.plant_id ? [w.plant_id] : []),
                transaction_rules: parseTxRules(w.transaction_rules),
                store_type: w.store_type || (w.warehouse_type === 'MAIN_STORE' ? 'Main Store' : 'Sub Store'),
                status: w.status || (w.is_active !== false ? 'Active' : 'Inactive')
              };
            });
            apiData.warehouses = formatted;
            return sendJson(res, 200, formatted);
          }
        } catch (_) {}
      }
      return sendJson(res, 200, apiData.warehouses || []);
    }

    if (req.method === 'POST') {
      return parseBody(req, async (err, newStore) => {
        if (err || !newStore || !newStore.name) {
          return sendJson(res, 400, { error: 'Store name is required' });
        }
        const id = newStore.id || `WH-${String(newStore.code || Date.now()).replace(/[^A-Z0-9]/g, '-')}`;
        const code = (newStore.code || id).toUpperCase();
        const plantId = newStore.plant_id || (Array.isArray(newStore.facility_ids) && newStore.facility_ids[0]) || 'PLANT-01';
        const facilityIdsArr = Array.isArray(newStore.facility_ids) && newStore.facility_ids.length > 0 ? newStore.facility_ids : [plantId];
        const facilityIds = JSON.stringify(facilityIdsArr);
        const whType = newStore.warehouse_type || (newStore.store_type === 'Sub Store' ? 'SUB_STORE' : 'MAIN_STORE');
        const storeType = newStore.store_type || (whType === 'MAIN_STORE' ? 'Main Store' : 'Sub Store');
        const parentId = whType === 'MAIN_STORE' ? null : (newStore.parent_store_id || null);
        const isActive = newStore.status !== 'Inactive' && newStore.is_active !== false;
        const txRulesObj = parseTxRules(newStore.transaction_rules);
        const txRulesJson = JSON.stringify(txRulesObj);

        const storeRecord = {
          id: id,
          plant_id: plantId,
          code: code,
          name: newStore.name,
          warehouse_type: whType,
          store_type: storeType,
          parent_store_id: parentId,
          facility_ids: facilityIdsArr,
          address: newStore.address || '',
          gstin: newStore.gstin || '',
          manager: newStore.manager || newStore.manager_name || '',
          contact_number: newStore.contact_number || '',
          email: newStore.email || '',
          status: newStore.status || 'Active',
          effective_from: newStore.effective_from || null,
          effective_to: newStore.effective_to || null,
          is_active: isActive,
          transaction_rules: txRulesObj
        };

        if (pg.isAvailable()) {
          try {
            const sql = `
              INSERT INTO warehouses (id, plant_id, code, name, warehouse_type, store_type, parent_store_id, facility_ids, address, gstin, manager, contact_number, email, status, is_active, transaction_rules, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, NOW(), NOW())
              ON CONFLICT (id) DO UPDATE SET
                plant_id = EXCLUDED.plant_id,
                code = EXCLUDED.code,
                name = EXCLUDED.name,
                warehouse_type = EXCLUDED.warehouse_type,
                store_type = EXCLUDED.store_type,
                parent_store_id = EXCLUDED.parent_store_id,
                facility_ids = EXCLUDED.facility_ids,
                address = EXCLUDED.address,
                gstin = EXCLUDED.gstin,
                manager = EXCLUDED.manager,
                contact_number = EXCLUDED.contact_number,
                email = EXCLUDED.email,
                status = EXCLUDED.status,
                is_active = EXCLUDED.is_active,
                transaction_rules = EXCLUDED.transaction_rules,
                updated_at = NOW()
              RETURNING *;
            `;
            const result = await pg.query(sql, [
              id, plantId, code, newStore.name, whType, storeType, parentId, facilityIds,
              storeRecord.address, storeRecord.gstin, storeRecord.manager,
              storeRecord.contact_number, storeRecord.email,
              storeRecord.status, storeRecord.is_active, txRulesJson
            ]);
            apiData.warehouses = apiData.warehouses || [];
            const exIdx = apiData.warehouses.findIndex(w => w.id === id);
            if (exIdx !== -1) apiData.warehouses[exIdx] = storeRecord;
            else apiData.warehouses.push(storeRecord);
            return sendJson(res, 201, { ...result.rows[0], facility_ids: facilityIdsArr, transaction_rules: txRulesObj });
          } catch (dbErr) {
            console.warn('Postgres insert warehouse error:', dbErr.message);
          }
        }
        apiData.warehouses = apiData.warehouses || [];
        const exIdx = apiData.warehouses.findIndex(w => w.id === id);
        if (exIdx !== -1) apiData.warehouses[exIdx] = storeRecord;
        else apiData.warehouses.push(storeRecord);
        return sendJson(res, 201, storeRecord);
      });
    }

    if (req.method === 'PUT') {
      return parseBody(req, async (err, updates) => {
        if (err || !updates) return sendJson(res, 400, { error: 'Invalid JSON body' });
        const targetId = whIdFromPath || updates.id;
        if (!targetId) return sendJson(res, 400, { error: 'Store id is required for update' });

        if (pg.isAvailable()) {
          try {
            const facilityIds = updates.facility_ids ? JSON.stringify(updates.facility_ids) : null;
            const txRulesJson = updates.transaction_rules !== undefined ? JSON.stringify(parseTxRules(updates.transaction_rules)) : null;
            const sql = `
              UPDATE warehouses SET
                name = COALESCE($2, name),
                code = COALESCE($3, code),
                plant_id = COALESCE($4, plant_id),
                warehouse_type = COALESCE($5, warehouse_type),
                store_type = COALESCE($6, store_type),
                parent_store_id = COALESCE($7, parent_store_id),
                facility_ids = COALESCE($8, facility_ids),
                address = COALESCE($9, address),
                gstin = COALESCE($10, gstin),
                manager = COALESCE($11, manager),
                contact_number = COALESCE($12, contact_number),
                email = COALESCE($13, email),
                status = COALESCE($14, status),
                is_active = COALESCE($15, is_active),
                transaction_rules = COALESCE($16::jsonb, transaction_rules),
                updated_at = NOW()
              WHERE id = $1 OR code = $1
              RETURNING *;
            `;
            const result = await pg.query(sql, [
              targetId, updates.name || null, updates.code || null,
              updates.plant_id || (Array.isArray(updates.facility_ids) ? updates.facility_ids[0] : null),
              updates.warehouse_type || null, updates.store_type || null,
              updates.parent_store_id !== undefined ? updates.parent_store_id : null, facilityIds,
              updates.address || null, updates.gstin || null,
              updates.manager || updates.manager_name || null, updates.contact_number || null,
              updates.email || null, updates.status || null,
              updates.is_active !== undefined ? updates.is_active : (updates.status ? updates.status !== 'Inactive' : null),
              txRulesJson
            ]);
            if (result.rowCount > 0) {
              const updatedRow = { ...result.rows[0], transaction_rules: parseTxRules(result.rows[0].transaction_rules) };
              apiData.warehouses = apiData.warehouses || [];
              const idx = apiData.warehouses.findIndex(w => w.id === targetId || w.code === targetId);
              if (idx !== -1) apiData.warehouses[idx] = { ...apiData.warehouses[idx], ...updates, transaction_rules: updatedRow.transaction_rules };
              return sendJson(res, 200, updatedRow);
            }
          } catch (dbErr) {
            console.warn('Postgres update warehouse error:', dbErr.message);
          }
        }
        apiData.warehouses = apiData.warehouses || [];
        const idx = apiData.warehouses.findIndex(w => w.id === targetId || w.code === targetId);
        if (idx !== -1) {
          apiData.warehouses[idx] = { ...apiData.warehouses[idx], ...updates };
          return sendJson(res, 200, apiData.warehouses[idx]);
        }
        return sendJson(res, 404, { error: 'Store not found' });
      });
    }

    if (req.method === 'DELETE') {
      if (!whIdFromPath) return sendJson(res, 400, { error: 'Store ID is required for delete' });
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM warehouses WHERE id = $1 OR code = $1;', [whIdFromPath]);
        } catch (dbErr) {
          console.warn('Postgres delete warehouse error:', dbErr.message);
        }
      }
      apiData.warehouses = (apiData.warehouses || []).filter(w => w.id !== whIdFromPath && w.code !== whIdFromPath);
      return sendJson(res, 200, { success: true, deleted: whIdFromPath });
    }
  }

  // 10g. Storage Location Master / Zones API (Full PostgreSQL CRUD)
  if (pathname === '/api/zones' || pathname.startsWith('/api/zones/') || pathname === '/api/storage-locations' || pathname.startsWith('/api/storage-locations/')) {
    await ensureStorageHierarchyTables();
    const idFromPath = pathname.startsWith('/api/storage-locations/')
      ? decodeURIComponent(pathname.replace('/api/storage-locations/', ''))
      : (pathname.startsWith('/api/zones/') ? decodeURIComponent(pathname.replace('/api/zones/', '')) : null);

    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          if (idFromPath) {
            const resOne = await pg.query('SELECT * FROM warehouse_zones WHERE id = $1 LIMIT 1;', [idFromPath]);
            if (resOne.rowCount > 0) return sendJson(res, 200, formatZoneRow(resOne.rows[0]));
            return sendJson(res, 404, { error: 'Storage location not found' });
          }
          const resAll = await pg.query('SELECT * FROM warehouse_zones ORDER BY created_at DESC NULLS LAST, id ASC;');
          const rows = resAll.rows.map(formatZoneRow);
          apiData.zones = rows;
          return sendJson(res, 200, rows);
        } catch (dbErr) {
          console.warn('Postgres get zones error:', dbErr.message);
        }
      }
      if (idFromPath) {
        const z = (apiData.zones || []).find(x => x.id === idFromPath);
        return z ? sendJson(res, 200, z) : sendJson(res, 404, { error: 'Storage location not found' });
      }
      return sendJson(res, 200, (apiData.zones || []).map(formatZoneRow));
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      return parseBody(req, async (err, body) => {
        if (err || !body) return sendJson(res, 400, { error: 'Invalid JSON payload' });
        const id = idFromPath || body.id || `ZONE-${Date.now().toString(36).toUpperCase()}`;
        const warehouseId = await resolveStorageWarehouseId(body.warehouse_id || body.store_id || '');
        const existing = (apiData.zones || []).find(z => z.id === id) || {};
        const rec = formatZoneRow({
          id,
          warehouse_id: warehouseId || existing.warehouse_id || '',
          code: (body.code || existing.code || id).toUpperCase(),
          name: body.name || existing.name || 'Storage Location',
          location_type: body.location_type || body.zone_type || existing.location_type || 'HIGH_DENSITY_RACK',
          zone_type: body.zone_type || body.location_type || existing.zone_type || 'STORAGE',
          status: body.status || existing.status || 'Active',
          created_at: body.created_at || existing.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString()
        });

        if (pg.isAvailable()) {
          try {
            const sql = `
              INSERT INTO warehouse_zones (id, warehouse_id, code, name, zone_type, location_type, status, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamp, NOW()), NOW())
              ON CONFLICT (id) DO UPDATE SET
                warehouse_id = COALESCE(NULLIF(EXCLUDED.warehouse_id, ''), warehouse_zones.warehouse_id),
                code = EXCLUDED.code,
                name = EXCLUDED.name,
                zone_type = EXCLUDED.zone_type,
                location_type = EXCLUDED.location_type,
                status = EXCLUDED.status,
                updated_at = NOW()
              RETURNING *;
            `;
            const resPg = await pg.query(sql, [
              rec.id, rec.warehouse_id, rec.code, rec.name, rec.zone_type, rec.location_type, rec.status, rec.created_at
            ]);
            const saved = formatZoneRow(resPg.rows[0]);
            apiData.zones = (apiData.zones || []).filter(z => z.id !== saved.id);
            apiData.zones.unshift(saved);
            return sendJson(res, req.method === 'POST' ? 201 : 200, saved);
          } catch (dbErr) {
            console.warn('Postgres save zone error:', dbErr.message);
          }
        }

        apiData.zones = (apiData.zones || []).filter(z => z.id !== rec.id);
        apiData.zones.unshift(rec);
        return sendJson(res, req.method === 'POST' ? 201 : 200, rec);
      });
    }

    if (req.method === 'DELETE' && idFromPath) {
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM warehouse_zones WHERE id = $1 OR code = $1;', [idFromPath]);
        } catch (dbErr) {
          console.warn('Postgres delete zone error:', dbErr.message);
        }
      }
      apiData.zones = (apiData.zones || []).filter(z => z.id !== idFromPath && z.code !== idFromPath);
      return sendJson(res, 200, { success: true, deleted: idFromPath });
    }
  }

  // 10h. Rack Master API (Full PostgreSQL CRUD)
  if (pathname === '/api/racks' || pathname.startsWith('/api/racks/')) {
    await ensureStorageHierarchyTables();
    const idFromPath = pathname.startsWith('/api/racks/') ? decodeURIComponent(pathname.replace('/api/racks/', '')) : null;

    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          if (idFromPath) {
            const resOne = await pg.query('SELECT * FROM warehouse_racks WHERE id = $1 LIMIT 1;', [idFromPath]);
            if (resOne.rowCount > 0) return sendJson(res, 200, formatRackRow(resOne.rows[0]));
            return sendJson(res, 404, { error: 'Rack not found' });
          }
          const resAll = await pg.query('SELECT * FROM warehouse_racks ORDER BY created_at DESC NULLS LAST, id ASC;');
          const rows = resAll.rows.map(formatRackRow);
          apiData.racks = rows;
          return sendJson(res, 200, rows);
        } catch (dbErr) {
          console.warn('Postgres get racks error:', dbErr.message);
        }
      }
      if (idFromPath) {
        const r = (apiData.racks || []).find(x => x.id === idFromPath);
        return r ? sendJson(res, 200, formatRackRow(r)) : sendJson(res, 404, { error: 'Rack not found' });
      }
      return sendJson(res, 200, (apiData.racks || []).map(formatRackRow));
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      return parseBody(req, async (err, body) => {
        if (err || !body) return sendJson(res, 400, { error: 'Invalid JSON payload' });
        const id = idFromPath || body.id || `RCK-${Date.now().toString(36).toUpperCase()}`;
        const existing = (apiData.racks || []).find(r => r.id === id) || {};
        const warehouseId = await resolveStorageWarehouseId(body.warehouse_id || existing.warehouse_id || '');
        const rec = formatRackRow({
          id,
          warehouse_id: warehouseId || existing.warehouse_id || '',
          storage_location_id: body.storage_location_id !== undefined ? body.storage_location_id : (existing.storage_location_id || ''),
          code: (body.code || existing.code || id).toUpperCase(),
          name: body.name || existing.name || 'Rack',
          rack_type: body.rack_type || existing.rack_type || 'Selective Pallet',
          max_weight_capacity_kg: body.max_weight_capacity_kg !== undefined ? Number(body.max_weight_capacity_kg) : (existing.max_weight_capacity_kg || 3000),
          total_shelves: body.total_shelves !== undefined ? parseInt(body.total_shelves, 10) : (existing.total_shelves || 2),
          status: body.status || existing.status || 'Active',
          created_at: body.created_at || existing.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString()
        });

        if (pg.isAvailable()) {
          try {
            const sql = `
              INSERT INTO warehouse_racks (id, warehouse_id, storage_location_id, code, name, rack_type, max_weight_capacity_kg, total_shelves, status, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::timestamp, NOW()), NOW())
              ON CONFLICT (id) DO UPDATE SET
                warehouse_id = COALESCE(NULLIF(EXCLUDED.warehouse_id, ''), warehouse_racks.warehouse_id),
                storage_location_id = COALESCE(EXCLUDED.storage_location_id, warehouse_racks.storage_location_id),
                code = EXCLUDED.code,
                name = EXCLUDED.name,
                rack_type = EXCLUDED.rack_type,
                max_weight_capacity_kg = EXCLUDED.max_weight_capacity_kg,
                total_shelves = EXCLUDED.total_shelves,
                status = EXCLUDED.status,
                updated_at = NOW()
              RETURNING *;
            `;
            const resPg = await pg.query(sql, [
              rec.id, rec.warehouse_id, rec.storage_location_id, rec.code, rec.name,
              rec.rack_type, rec.max_weight_capacity_kg, rec.total_shelves, rec.status, rec.created_at
            ]);
            const saved = formatRackRow(resPg.rows[0]);
            apiData.racks = (apiData.racks || []).filter(r => r.id !== saved.id);
            apiData.racks.unshift(saved);
            return sendJson(res, req.method === 'POST' ? 201 : 200, saved);
          } catch (dbErr) {
            console.warn('Postgres save rack error:', dbErr.message);
          }
        }

        apiData.racks = (apiData.racks || []).filter(r => r.id !== rec.id);
        apiData.racks.unshift(rec);
        return sendJson(res, req.method === 'POST' ? 201 : 200, rec);
      });
    }

    if (req.method === 'DELETE' && idFromPath) {
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM warehouse_racks WHERE id = $1 OR code = $1;', [idFromPath]);
        } catch (dbErr) {
          console.warn('Postgres delete rack error:', dbErr.message);
        }
      }
      apiData.racks = (apiData.racks || []).filter(r => r.id !== idFromPath && r.code !== idFromPath);
      return sendJson(res, 200, { success: true, deleted: idFromPath });
    }
  }

  // 10i. Shelf Master API (Full PostgreSQL CRUD)
  if (pathname === '/api/shelves' || pathname.startsWith('/api/shelves/')) {
    await ensureStorageHierarchyTables();
    const idFromPath = pathname.startsWith('/api/shelves/') ? decodeURIComponent(pathname.replace('/api/shelves/', '')) : null;

    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          if (idFromPath) {
            const resOne = await pg.query('SELECT * FROM warehouse_shelves WHERE id = $1 LIMIT 1;', [idFromPath]);
            if (resOne.rowCount > 0) return sendJson(res, 200, formatShelfRow(resOne.rows[0]));
            return sendJson(res, 404, { error: 'Shelf not found' });
          }
          const resAll = await pg.query('SELECT * FROM warehouse_shelves ORDER BY created_at DESC NULLS LAST, id ASC;');
          const rows = resAll.rows.map(formatShelfRow);
          apiData.shelves = rows;
          return sendJson(res, 200, rows);
        } catch (dbErr) {
          console.warn('Postgres get shelves error:', dbErr.message);
        }
      }
      if (idFromPath) {
        const s = (apiData.shelves || []).find(x => x.id === idFromPath);
        return s ? sendJson(res, 200, formatShelfRow(s)) : sendJson(res, 404, { error: 'Shelf not found' });
      }
      return sendJson(res, 200, (apiData.shelves || []).map(formatShelfRow));
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      return parseBody(req, async (err, body) => {
        if (err || !body) return sendJson(res, 400, { error: 'Invalid JSON payload' });
        const id = idFromPath || body.id || `SHF-${Date.now().toString(36).toUpperCase()}`;
        const existing = (apiData.shelves || []).find(s => s.id === id) || {};
        const warehouseId = await resolveStorageWarehouseId(body.warehouse_id || existing.warehouse_id || '');
        const rec = formatShelfRow({
          id,
          rack_id: body.rack_id !== undefined ? body.rack_id : (existing.rack_id || ''),
          warehouse_id: warehouseId || existing.warehouse_id || '',
          code: (body.code || existing.code || id).toUpperCase(),
          level_number: body.level_number !== undefined ? parseInt(body.level_number, 10) : (existing.level_number || 1),
          weight_limit_kg: body.weight_limit_kg !== undefined ? Number(body.weight_limit_kg) : (existing.weight_limit_kg || 1500),
          status: body.status || existing.status || 'Active',
          created_at: body.created_at || existing.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString()
        });

        if (pg.isAvailable()) {
          try {
            const sql = `
              INSERT INTO warehouse_shelves (id, rack_id, warehouse_id, code, level_number, weight_limit_kg, status, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamp, NOW()), NOW())
              ON CONFLICT (id) DO UPDATE SET
                rack_id = COALESCE(NULLIF(EXCLUDED.rack_id, ''), warehouse_shelves.rack_id),
                warehouse_id = COALESCE(NULLIF(EXCLUDED.warehouse_id, ''), warehouse_shelves.warehouse_id),
                code = EXCLUDED.code,
                level_number = EXCLUDED.level_number,
                weight_limit_kg = EXCLUDED.weight_limit_kg,
                status = EXCLUDED.status,
                updated_at = NOW()
              RETURNING *;
            `;
            const resPg = await pg.query(sql, [
              rec.id, rec.rack_id, rec.warehouse_id, rec.code,
              rec.level_number, rec.weight_limit_kg, rec.status, rec.created_at
            ]);
            const saved = formatShelfRow(resPg.rows[0]);
            apiData.shelves = (apiData.shelves || []).filter(s => s.id !== saved.id);
            apiData.shelves.unshift(saved);
            return sendJson(res, req.method === 'POST' ? 201 : 200, saved);
          } catch (dbErr) {
            console.warn('Postgres save shelf error:', dbErr.message);
          }
        }

        apiData.shelves = (apiData.shelves || []).filter(s => s.id !== rec.id);
        apiData.shelves.unshift(rec);
        return sendJson(res, req.method === 'POST' ? 201 : 200, rec);
      });
    }

    if (req.method === 'DELETE' && idFromPath) {
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM warehouse_shelves WHERE id = $1 OR code = $1;', [idFromPath]);
        } catch (dbErr) {
          console.warn('Postgres delete shelf error:', dbErr.message);
        }
      }
      apiData.shelves = (apiData.shelves || []).filter(s => s.id !== idFromPath && s.code !== idFromPath);
      return sendJson(res, 200, { success: true, deleted: idFromPath });
    }
  }

  if (pathname === '/api/facilities' || pathname.startsWith('/api/facilities/') || pathname === '/api/plants' || pathname.startsWith('/api/plants/')) {
    const isFacilitiesPath = pathname.startsWith('/api/facilities');
    const plantIdFromPath = isFacilitiesPath
      ? (pathname.startsWith('/api/facilities/') ? pathname.replace('/api/facilities/', '') : null)
      : (pathname.startsWith('/api/plants/') ? pathname.replace('/api/plants/', '') : null);

    if (req.method === 'GET') {
      if (plantIdFromPath) {
        if (pg.isAvailable()) {
          try {
            const result = await pg.query('SELECT * FROM facilities WHERE id = $1;', [plantIdFromPath]);
            if (result.rowCount > 0) return sendJson(res, 200, result.rows[0]);
          } catch (_) {}
        }
        const p = (apiData.plants || []).find(x => x.id === plantIdFromPath);
        if (!p) return sendJson(res, 404, { error: 'Facility not found' });
        return sendJson(res, 200, p);
      }

      if (pg.isAvailable()) {
        try {
          const result = await pg.query('SELECT * FROM facilities ORDER BY id ASC;');
          if (result.rowCount > 0) {
            const facilities = result.rows.map(p => ({
              ...p,
              facility_code: p.facility_code || p.branch_code || (p.city || p.code || 'PUN').substring(0, 3).toUpperCase(),
              branch_code: p.branch_code || p.facility_code || (p.city || p.code || 'PUN').substring(0, 3).toUpperCase()
            }));
            return sendJson(res, 200, facilities);
          }
        } catch (_) {}
      }
      return sendJson(res, 200, apiData.plants || []);
    }

    if (req.method === 'POST') {
      return parseBody(req, async (err, newPlant) => {
        if (err || !newPlant || !newPlant.name) {
          return sendJson(res, 400, { error: 'Facility name is required' });
        }

        const id = newPlant.id || `PLANT-${String((apiData.plants || []).length + 1).padStart(2, '0')}`;
        const code = (newPlant.code || `FACILITY-${String((apiData.plants || []).length + 1).padStart(2, '0')}`).toUpperCase();
        const facilityCode = newPlant.facility_code || newPlant.branch_code || code.replace('FACILITY-', '').replace('BRANCH-', '').substring(0, 4).toUpperCase() || (newPlant.city || 'PUN').substring(0, 3).toUpperCase();
        let companyId = newPlant.company_id || null;
        if (companyId && pg.isAvailable()) {
          try {
            const cCheck = await pg.query('SELECT 1 FROM companies WHERE id = $1', [companyId]);
            if (cCheck.rowCount === 0) companyId = null;
          } catch (_) { companyId = null; }
        }
        const orgId = newPlant.organization_id || '';

        const isGstApp = (newPlant.is_gst_applicable !== false && newPlant.is_gst_applicable !== 'false' && newPlant.is_gst_applicable !== 0 && newPlant.is_gst_applicable !== 'NO' && newPlant.gst_applicable !== false && newPlant.gst_applicable !== 'false' && newPlant.gst_applicable !== 0 && newPlant.gst_applicable !== 'NO');

        const plantRecord = {
          id: id,
          company_id: companyId,
          organization_id: orgId,
          code: code,
          facility_code: facilityCode,
          branch_code: facilityCode,
          name: newPlant.name,
          facility_type: newPlant.facility_type || newPlant.plant_type || 'TWO_WHEELER_WORKSHOP',
          plant_type: newPlant.plant_type || newPlant.facility_type || 'TWO_WHEELER_WORKSHOP',
          address: newPlant.address || '',
          city: newPlant.city || 'Pune',
          state: newPlant.state || 'Maharashtra',
          country: newPlant.country || 'India',
          pincode: newPlant.pincode || '',
          gstin: newPlant.gstin || '',
          contact_person: newPlant.contact_person || '',
          mobile_number: newPlant.mobile_number || '',
          email: (newPlant.email || newPlant.contact_email || '').trim(),
          is_gst_applicable: isGstApp,
          gst_applicable: isGstApp,
          is_active: newPlant.is_active !== undefined ? !!newPlant.is_active : true,
          created_at: newPlant.created_at || new Date().toISOString()
        };

        if (pg.isAvailable()) {
          try {
            const exCheck = await pg.query('SELECT id FROM facilities WHERE id = $1 OR code = $2 LIMIT 1;', [plantRecord.id, plantRecord.code]);
            let result;
            if (exCheck.rowCount > 0) {
              const matchedId = exCheck.rows[0].id;
              const updateSql = `
                UPDATE facilities SET
                  organization_id = COALESCE($2, organization_id),
                  code = COALESCE($3, code),
                  facility_code = COALESCE($4, facility_code),
                  branch_code = COALESCE($5, branch_code),
                  name = COALESCE($6, name),
                  facility_type = COALESCE($7, facility_type),
                  plant_type = COALESCE($8, plant_type),
                  address = COALESCE($9, address),
                  city = COALESCE($10, city),
                  state = COALESCE($11, state),
                  country = COALESCE($12, country),
                  pincode = COALESCE($13, pincode),
                  gstin = COALESCE($14, gstin),
                  contact_person = COALESCE($15, contact_person),
                  mobile_number = COALESCE($16, mobile_number),
                  is_gst_applicable = COALESCE($17, is_gst_applicable),
                  gst_applicable = COALESCE($18, gst_applicable),
                  is_active = COALESCE($19, is_active),
                  email = COALESCE($20, email),
                  updated_at = NOW()
                WHERE id = $1
                RETURNING *;
              `;
              result = await pg.query(updateSql, [
                matchedId, plantRecord.organization_id, plantRecord.code,
                plantRecord.facility_code, plantRecord.branch_code,
                plantRecord.name, plantRecord.facility_type, plantRecord.plant_type,
                plantRecord.address, plantRecord.city, plantRecord.state,
                plantRecord.country, plantRecord.pincode, plantRecord.gstin,
                plantRecord.contact_person, plantRecord.mobile_number,
                plantRecord.is_gst_applicable, plantRecord.gst_applicable, plantRecord.is_active,
                plantRecord.email
              ]);
            } else {
              const insertSql = `
                INSERT INTO facilities (id, company_id, organization_id, code, facility_code, branch_code, name, facility_type, plant_type, address, city, state, country, pincode, gstin, contact_person, mobile_number, is_gst_applicable, gst_applicable, is_active, email, created_at, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, NOW(), NOW())
                RETURNING *;
              `;
              result = await pg.query(insertSql, [
                plantRecord.id, plantRecord.company_id, plantRecord.organization_id, plantRecord.code,
                plantRecord.facility_code, plantRecord.branch_code,
                plantRecord.name, plantRecord.facility_type, plantRecord.plant_type,
                plantRecord.address, plantRecord.city, plantRecord.state,
                plantRecord.country, plantRecord.pincode, plantRecord.gstin,
                plantRecord.contact_person, plantRecord.mobile_number,
                plantRecord.is_gst_applicable, plantRecord.gst_applicable, plantRecord.is_active,
                plantRecord.email
              ]);
            }
            apiData.plants = apiData.plants || [];
            const exIdx = apiData.plants.findIndex(p => p.id === plantRecord.id);
            if (exIdx !== -1) apiData.plants[exIdx] = plantRecord;
            else apiData.plants.push(plantRecord);
            apiData.facilities = apiData.plants;
            syncPlantToMockDataFile(plantRecord);
            return sendJson(res, 201, result.rows[0]);
          } catch (dbErr) {
            console.warn('Postgres insert facility error, using fallback:', dbErr.message);
          }
        }

        apiData.plants = apiData.plants || [];
        const exIdx = apiData.plants.findIndex(p => p.id === plantRecord.id);
        if (exIdx !== -1) apiData.plants[exIdx] = plantRecord;
        else apiData.plants.push(plantRecord);
        apiData.facilities = apiData.plants;
        syncPlantToMockDataFile(plantRecord);
        return sendJson(res, 201, plantRecord);
      });
    }

    if (req.method === 'PUT') {
      return parseBody(req, async (err, updates) => {
        if (err || !updates) return sendJson(res, 400, { error: 'Invalid JSON body' });

        const targetId = plantIdFromPath || updates.id;
        if (!targetId) return sendJson(res, 400, { error: 'Facility id is required for update' });

        const isGstVal = (updates.is_gst_applicable !== undefined)
          ? (updates.is_gst_applicable !== false && updates.is_gst_applicable !== 'false' && updates.is_gst_applicable !== 0 && updates.is_gst_applicable !== 'NO')
          : ((updates.gst_applicable !== undefined)
            ? (updates.gst_applicable !== false && updates.gst_applicable !== 'false' && updates.gst_applicable !== 0 && updates.gst_applicable !== 'NO')
            : null);

        if (pg.isAvailable()) {
          try {
            const sql = `
              UPDATE facilities SET
                code = COALESCE($2, code),
                name = COALESCE($3, name),
                facility_type = COALESCE($4, facility_type),
                plant_type = COALESCE($4, plant_type),
                address = COALESCE($5, address),
                city = COALESCE($6, city),
                state = COALESCE($7, state),
                country = COALESCE($8, country),
                contact_person = COALESCE($9, contact_person),
                mobile_number = COALESCE($10, mobile_number),
                is_active = COALESCE($11, is_active),
                organization_id = COALESCE($12, organization_id),
                facility_code = COALESCE($13, facility_code),
                branch_code = COALESCE($13, branch_code),
                pincode = COALESCE($14, pincode),
                gstin = COALESCE($15, gstin),
                is_gst_applicable = COALESCE($16, is_gst_applicable),
                gst_applicable = COALESCE($17, gst_applicable),
                email = COALESCE($18, email),
                updated_at = NOW()
              WHERE id = $1
              RETURNING *;
            `;
            const rawEmailUpdate = updates.email !== undefined ? updates.email : updates.contact_email;
            const result = await pg.query(sql, [
              targetId,
              updates.code || null,
              updates.name || null,
              updates.facility_type || updates.plant_type || null,
              updates.address || null,
              updates.city || null,
              updates.state || null,
              updates.country || null,
              updates.contact_person || null,
              updates.mobile_number || null,
              updates.is_active !== undefined ? updates.is_active : null,
              updates.organization_id || null,
              updates.facility_code || updates.branch_code || null,
              updates.pincode || null,
              updates.gstin || null,
              isGstVal !== null ? isGstVal : null,
              isGstVal !== null ? isGstVal : null,
              rawEmailUpdate !== undefined ? String(rawEmailUpdate || '').trim() : null
            ]);
            if (result.rowCount > 0) {
              const updatedRow = result.rows[0];
              apiData.plants = apiData.plants || [];
              const idx = apiData.plants.findIndex(p => p.id === targetId);
              if (idx !== -1) apiData.plants[idx] = { ...apiData.plants[idx], ...updatedRow };
              apiData.facilities = apiData.plants;
              syncPlantToMockDataFile(updatedRow);
              return sendJson(res, 200, updatedRow);
            }
          } catch (dbErr) {
            console.warn('Postgres update facility error, using fallback:', dbErr.message);
          }
        }

        apiData.plants = apiData.plants || [];
        const idx = apiData.plants.findIndex(p => p.id === targetId);
        if (idx !== -1) {
          apiData.plants[idx] = { ...apiData.plants[idx], ...updates, updated_at: new Date().toISOString() };
          apiData.facilities = apiData.plants;
          syncPlantToMockDataFile(apiData.plants[idx]);
          return sendJson(res, 200, apiData.plants[idx]);
        }
        return sendJson(res, 404, { error: 'Facility not found' });
      });
    }

    if (req.method === 'DELETE') {
      if (plantIdFromPath) {
        // Validation: do not allow deleting a facility if stores are created under it
        if (pg.isAvailable()) {
          try {
            const storeCheck = await pg.query(
              'SELECT id, code, name FROM warehouses WHERE plant_id = $1 OR plant_id = (SELECT code FROM facilities WHERE id = $1 LIMIT 1);',
              [plantIdFromPath]
            );
            if (storeCheck && storeCheck.rows && storeCheck.rows.length > 0) {
              return sendJson(res, 400, {
                error: `Cannot delete facility: ${storeCheck.rows.length} store(s) are created under this facility.`,
                stores: storeCheck.rows
              });
            }
          } catch (dbErr) {
            console.warn('Postgres check facility stores error:', dbErr.message);
          }
        }

        const localPlant = (apiData.plants || []).find(p => p.id === plantIdFromPath || p.code === plantIdFromPath);
        const plantCode = localPlant ? localPlant.code : null;
        const linkedStores = (apiData.warehouses || []).filter(w =>
          w.plant_id === plantIdFromPath || (plantCode && w.plant_id === plantCode)
        );
        if (linkedStores.length > 0) {
          return sendJson(res, 400, {
            error: `Cannot delete facility: ${linkedStores.length} store(s) are created under this facility.`,
            stores: linkedStores
          });
        }

        if (pg.isAvailable()) {
          try {
            await pg.query('DELETE FROM facilities WHERE id = $1;', [plantIdFromPath]);
          } catch (dbErr) {
            console.warn('Postgres delete facility error:', dbErr.message);
          }
        }
        apiData.plants = (apiData.plants || []).filter(p => p.id !== plantIdFromPath);
        apiData.facilities = apiData.plants;
        removePlantFromMockDataFile(plantIdFromPath);
        return sendJson(res, 200, { success: true, deleted: plantIdFromPath });
      } else {
        // Bulk delete check: disallow if any stores are created under facilities
        if (pg.isAvailable()) {
          try {
            const checkRes = await pg.query('SELECT COUNT(*)::int AS count FROM warehouses WHERE plant_id IS NOT NULL AND plant_id != \'\';');
            if (checkRes && checkRes.rows && checkRes.rows[0] && checkRes.rows[0].count > 0) {
              return sendJson(res, 400, {
                error: `Cannot clear facilities: ${checkRes.rows[0].count} store(s) are currently created under facilities.`
              });
            }
          } catch (dbErr) {
            console.warn('Postgres check all stores error:', dbErr.message);
          }
        }
        const hasStores = (apiData.warehouses || []).some(w => w.plant_id);
        if (hasStores) {
          return sendJson(res, 400, {
            error: 'Cannot clear facilities: stores are currently created under facilities.'
          });
        }

        if (pg.isAvailable()) {
          try {
            await pg.query('DELETE FROM facilities;');
          } catch (dbErr) {
            console.warn('Postgres clear facilities error:', dbErr.message);
          }
        }
        apiData.plants = [];
        apiData.facilities = [];
        removePlantFromMockDataFile();
        return sendJson(res, 200, { success: true, count: 0 });
      }
    }
  }

  // 11. Security Dashboard KPI Aggregation (BRD §36)
  if (pathname === '/api/security-dashboard') {
    if (pg.isAvailable()) {
      try {
        const [uRes, rRes, sRes, dRes, reqRes, sodRes] = await Promise.all([
          pg.query(`
            SELECT 
              count(*) as total,
              count(*) filter (where status = 'ACTIVE') as active,
              count(*) filter (where status = 'INACTIVE') as inactive,
              count(*) filter (where status = 'LOCKED') as locked,
              count(*) filter (where status = 'SUSPENDED') as suspended,
              count(*) filter (where status = 'EXPIRED') as expired,
              count(*) filter (where status = 'TERMINATED') as terminated
            FROM users;
          `),
          pg.query('SELECT count(*) as count FROM roles;'),
          pg.query("SELECT count(*) as count FROM user_sessions WHERE status = 'ACTIVE';")
        ]);

        const u = uRes.rows[0];
        return sendJson(res, 200, {
          userSummary: {
            total: parseInt(u.total, 10),
            active: parseInt(u.active, 10),
            inactive: parseInt(u.inactive, 10),
            locked: parseInt(u.locked, 10),
            suspended: parseInt(u.suspended, 10),
            expired: parseInt(u.expired, 10),
            terminated: parseInt(u.terminated, 10)
          },
          rolesCount: parseInt(rRes.rows[0].count, 10),
          activeSessions: parseInt(sRes.rows[0].count, 10),
          dataSource: 'POSTGRESQL'
        });
      } catch (e) {
        console.warn('Postgres aggregation error, using fallback:', e.message);
      }
    }

    // Fallback KPI Calculation
    const users = apiData.users || [];
    const roles = apiData.roles || [];
    const sessions = (apiData.user_sessions || []).filter(s => s.status === 'ACTIVE');

    return sendJson(res, 200, {
      userSummary: {
        total: users.length,
        active: users.filter(u => u.status === 'ACTIVE').length,
        inactive: users.filter(u => u.status === 'INACTIVE').length,
        locked: users.filter(u => u.status === 'LOCKED').length,
        suspended: users.filter(u => u.status === 'SUSPENDED').length,
        expired: users.filter(u => u.status === 'EXPIRED').length,
        terminated: users.filter(u => u.status === 'TERMINATED').length
      },
      rolesCount: roles.length,
      activeSessions: sessions.length,
      dataSource: 'IN_MEMORY_FALLBACK'
    });
  }

  // =========================================================================
  // 12. HOLIDAY MASTER REST APIs (BRD v1.0 SECTION 20)
  // =========================================================================
  
  // 12a. Holiday Types API
  if (pathname === '/api/holiday-types') {
    if (pg.isAvailable()) {
      try {
        const result = await pg.query('SELECT * FROM holiday_types ORDER BY id ASC;');
        if (result.rowCount > 0) return sendJson(res, 200, result.rows);
      } catch (_) {}
    }
    return sendJson(res, 200, apiData.holiday_types || []);
  }

  // 12b. Holiday Check API: /api/holidays/check?facilityId={id}&date={date}
  if (pathname === '/api/holidays/check') {
    const q = parsedUrl.query || {};
    const facilityId = q.facilityId || q.facility_id;
    const dateStr = q.date;
    if (!dateStr) return sendJson(res, 400, { error: 'date query parameter is required (YYYY-MM-DD)' });

    let holidayList = [];
    if (pg.isAvailable()) {
      try {
        const result = await pg.query('SELECT * FROM holidays WHERE active_yn = TRUE AND holiday_date = $1;', [dateStr]);
        holidayList = result.rows;
      } catch (_) {}
    }
    if (holidayList.length === 0) {
      holidayList = (apiData.holidays || []).filter(h => (h.active_yn !== false && h.status !== 'Inactive') && String(h.holiday_date).split('T')[0] === dateStr);
    }

    const matched = holidayList.find(h => h.applicable_level === 'ORGANIZATION' || (facilityId && (h.facility_id === facilityId || facilityId === 'ALL')));
    return sendJson(res, 200, {
      isHoliday: !!matched,
      date: dateStr,
      facilityId: facilityId || null,
      holiday: matched || null
    });
  }

  // 12c. Facility Holiday Calendar: /api/facilities/{facilityId}/holidays
  if (pathname.startsWith('/api/facilities/') && pathname.endsWith('/holidays')) {
    const parts = pathname.split('/');
    const facilityId = parts[3];
    let list = [];
    if (pg.isAvailable()) {
      try {
        const result = await pg.query(`
          SELECT * FROM holidays 
          WHERE (applicable_level = 'ORGANIZATION' OR facility_id = $1)
            AND active_yn = TRUE
          ORDER BY holiday_date ASC;
        `, [facilityId]);
        list = result.rows;
      } catch (_) {}
    }
    if (list.length === 0) {
      list = (apiData.holidays || []).filter(h => 
        (h.active_yn !== false && h.status !== 'Inactive') &&
        (h.applicable_level === 'ORGANIZATION' || h.facility_id === facilityId || facilityId === 'ALL')
      );
    }
    return sendJson(res, 200, list);
  }

  // 12d. Main Holidays Collection & CRUD APIs (/api/holidays and /api/holidays/{id})
  if (pathname === '/api/holidays' || pathname.startsWith('/api/holidays/')) {
    const holidayIdFromPath = pathname.startsWith('/api/holidays/') ? pathname.replace('/api/holidays/', '').split('/')[0] : null;
    const isStatusToggle = pathname.endsWith('/status');

    if (req.method === 'GET') {
      if (holidayIdFromPath) {
        if (pg.isAvailable()) {
          try {
            const result = await pg.query('SELECT * FROM holidays WHERE id = $1;', [holidayIdFromPath]);
            if (result.rowCount > 0) return sendJson(res, 200, result.rows[0]);
          } catch (_) {}
        }
        const found = (apiData.holidays || []).find(h => h.id === holidayIdFromPath);
        if (!found) return sendJson(res, 404, { error: 'Holiday record not found' });
        return sendJson(res, 200, found);
      }

      // Query list with optional filters
      const q = parsedUrl.query || {};
      if (pg.isAvailable()) {
        try {
          let sql = 'SELECT * FROM holidays WHERE 1=1';
          const params = [];
          if (q.organization_id) {
            params.push(q.organization_id);
            sql += ` AND organization_id = $${params.length}`;
          }
          if (q.facility_id && q.facility_id !== 'ALL') {
            params.push(q.facility_id);
            sql += ` AND (applicable_level = 'ORGANIZATION' OR facility_id = $${params.length})`;
          }
          if (q.financial_year_id && q.financial_year_id !== 'ALL') {
            params.push(q.financial_year_id);
            sql += ` AND financial_year_id = $${params.length}`;
          }
          if (q.status && q.status !== 'ALL') {
            const isActive = q.status === 'Active';
            params.push(isActive);
            sql += ` AND active_yn = $${params.length}`;
          }
          sql += ' ORDER BY holiday_date ASC;';
          const result = await pg.query(sql, params);
          return sendJson(res, 200, result.rows);
        } catch (_) {}
      }

      let filtered = [...(apiData.holidays || [])];
      if (q.organization_id) filtered = filtered.filter(h => h.organization_id === q.organization_id);
      if (q.facility_id && q.facility_id !== 'ALL') filtered = filtered.filter(h => h.applicable_level === 'ORGANIZATION' || h.facility_id === q.facility_id);
      if (q.financial_year_id && q.financial_year_id !== 'ALL') filtered = filtered.filter(h => h.financial_year_id === q.financial_year_id);
      if (q.status && q.status !== 'ALL') filtered = filtered.filter(h => h.status === q.status || (q.status === 'Active' ? h.active_yn : !h.active_yn));
      filtered.sort((a, b) => new Date(a.holiday_date) - new Date(b.holiday_date));
      return sendJson(res, 200, filtered);
    }

    if (req.method === 'POST') {
      return parseBody(req, async (err, newHoliday) => {
        if (err || !newHoliday || !newHoliday.holiday_name || !newHoliday.holiday_date) {
          return sendJson(res, 400, { error: 'holiday_name and holiday_date are required' });
        }

        const id = newHoliday.id || `HOL-${String((apiData.holidays || []).length + 1).padStart(3, '0')}`;
        const holidayRecord = {
          id: id,
          organization_id: newHoliday.organization_id || 'ORG-001',
          applicable_level: newHoliday.applicable_level || 'ORGANIZATION',
          facility_id: newHoliday.applicable_level === 'FACILITY' ? newHoliday.facility_id : null,
          financial_year_id: newHoliday.financial_year_id || 'FC-001',
          holiday_code: (newHoliday.holiday_code || `HOL-${id}`).toUpperCase(),
          holiday_name: newHoliday.holiday_name.trim(),
          holiday_date: String(newHoliday.holiday_date).split('T')[0],
          day_name: newHoliday.day_name || new Date(newHoliday.holiday_date).toLocaleDateString('en-US', { weekday: 'long' }),
          holiday_type_id: newHoliday.holiday_type_id || 'FEST',
          holiday_category: newHoliday.holiday_category || 'FULL_DAY',
          half_day_type: newHoliday.holiday_category === 'HALF_DAY' ? (newHoliday.half_day_type || 'FIRST_HALF') : null,
          from_time: newHoliday.holiday_category === 'HALF_DAY' ? newHoliday.from_time : null,
          to_time: newHoliday.holiday_category === 'HALF_DAY' ? newHoliday.to_time : null,
          recurring_yn: !!newHoliday.recurring_yn,
          description: newHoliday.description || '',
          active_yn: newHoliday.active_yn !== undefined ? !!newHoliday.active_yn : true,
          status: (newHoliday.active_yn !== false && newHoliday.status !== 'Inactive') ? 'Active' : 'Inactive',
          created_by: newHoliday.created_by || 'System Administrator',
          created_date: new Date().toISOString()
        };

        if (pg.isAvailable()) {
          try {
            const sql = `
              INSERT INTO holidays (
                id, organization_id, facility_id, applicable_level, financial_year_id,
                holiday_code, holiday_name, holiday_date, day_name, holiday_type_id,
                holiday_category, half_day_type, from_time, to_time, recurring_yn,
                description, active_yn, created_by
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
              ON CONFLICT (id) DO UPDATE SET
                holiday_name = EXCLUDED.holiday_name,
                holiday_date = EXCLUDED.holiday_date,
                active_yn = EXCLUDED.active_yn
              RETURNING *;
            `;
            const result = await pg.query(sql, [
              holidayRecord.id, holidayRecord.organization_id, holidayRecord.facility_id, holidayRecord.applicable_level,
              holidayRecord.financial_year_id, holidayRecord.holiday_code, holidayRecord.holiday_name, holidayRecord.holiday_date,
              holidayRecord.day_name, holidayRecord.holiday_type_id, holidayRecord.holiday_category, holidayRecord.half_day_type,
              holidayRecord.from_time, holidayRecord.to_time, holidayRecord.recurring_yn, holidayRecord.description,
              holidayRecord.active_yn, holidayRecord.created_by
            ]);
            apiData.holidays = apiData.holidays || [];
            apiData.holidays.push(holidayRecord);
            return sendJson(res, 201, result.rows[0]);
          } catch (dbErr) {
            console.warn('Postgres insert holiday error:', dbErr.message);
          }
        }

        apiData.holidays = apiData.holidays || [];
        apiData.holidays.push(holidayRecord);
        return sendJson(res, 201, holidayRecord);
      });
    }

    if (req.method === 'PATCH' && isStatusToggle) {
      return parseBody(req, async (err, statusPayload) => {
        const targetId = holidayIdFromPath;
        const newActive = statusPayload.active_yn !== undefined ? !!statusPayload.active_yn : (statusPayload.status === 'Active');
        if (pg.isAvailable()) {
          try {
            const result = await pg.query('UPDATE holidays SET active_yn = $2, modified_date = NOW() WHERE id = $1 RETURNING *;', [targetId, newActive]);
            if (result.rowCount > 0) return sendJson(res, 200, result.rows[0]);
          } catch (_) {}
        }
        const item = (apiData.holidays || []).find(h => h.id === targetId);
        if (item) {
          item.active_yn = newActive;
          item.status = newActive ? 'Active' : 'Inactive';
          return sendJson(res, 200, item);
        }
        return sendJson(res, 404, { error: 'Holiday not found' });
      });
    }

    if (req.method === 'PUT') {
      return parseBody(req, async (err, updates) => {
        const targetId = holidayIdFromPath || updates.id;
        if (!targetId) return sendJson(res, 400, { error: 'Holiday id is required' });

        if (pg.isAvailable()) {
          try {
            const sql = `
              UPDATE holidays SET
                holiday_name = COALESCE($2, holiday_name),
                holiday_date = COALESCE($3, holiday_date),
                holiday_type_id = COALESCE($4, holiday_type_id),
                holiday_category = COALESCE($5, holiday_category),
                applicable_level = COALESCE($6, applicable_level),
                facility_id = $7,
                description = COALESCE($8, description),
                active_yn = COALESCE($9, active_yn),
                modified_date = NOW()
              WHERE id = $1 RETURNING *;
            `;
            const result = await pg.query(sql, [
              targetId, updates.holiday_name || null, updates.holiday_date || null,
              updates.holiday_type_id || null, updates.holiday_category || null,
              updates.applicable_level || null, updates.applicable_level === 'FACILITY' ? updates.facility_id : null,
              updates.description || null, updates.active_yn !== undefined ? updates.active_yn : null
            ]);
            if (result.rowCount > 0) return sendJson(res, 200, result.rows[0]);
          } catch (_) {}
        }

        const idx = (apiData.holidays || []).findIndex(h => h.id === targetId);
        if (idx !== -1) {
          apiData.holidays[idx] = { ...apiData.holidays[idx], ...updates };
          return sendJson(res, 200, apiData.holidays[idx]);
        }
        return sendJson(res, 404, { error: 'Holiday not found' });
      });
    }

    if (req.method === 'DELETE') {
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM holidays WHERE id = $1;', [holidayIdFromPath]);
        } catch (_) {}
      }
      apiData.holidays = (apiData.holidays || []).filter(h => h.id !== holidayIdFromPath);
      return sendJson(res, 200, { success: true, deletedId: holidayIdFromPath });
    }
  }

  // 13. Document Print Configuration Master APIs (BRD Section 14)
  if (pathname === '/api/document-print-configurations' || pathname.startsWith('/api/document-print-configurations/')) {
    if (!apiData.document_print_configurations) {
      apiData.document_print_configurations = [];
    }
    if (!apiData.document_print_template_versions) {
      apiData.document_print_template_versions = [];
    }
    if (!apiData.document_print_audit_logs) {
      apiData.document_print_audit_logs = [];
    }

    const subPath = pathname.replace('/api/document-print-configurations', '');
    const parts = subPath.split('/').filter(Boolean);
    const configId = parts[0];
    const action = parts[1]; // copy, status, publish, versions

    // GET /api/document-print-configurations/published/:docType?facilityId=XYZ
    if (configId === 'published' && req.method === 'GET') {
      const docType = parts[1];
      const q = parsedUrl.query || {};
      const facilityId = q.facilityId || q.facility_id;
      let list = [];
      if (pg.isAvailable()) {
        try {
          const result = await pg.query('SELECT * FROM document_print_configurations WHERE document_type = $1 AND status = \'Published\';', [docType]);
          list = result.rows;
        } catch (_) {}
      }
      if (list.length === 0) {
        list = (apiData.document_print_configurations || []).filter(c => c.document_type === docType && c.status === 'Published');
      }
      const match = list.find(c => c.facility_id === facilityId) || list.find(c => !c.facility_id || c.facility_id === 'ALL') || list[0] || null;
      return sendJson(res, 200, match);
    }

    // GET /api/document-print-configurations or /api/document-print-configurations/:id
    if (req.method === 'GET') {
      if (configId && !action) {
        let found = null;
        if (pg.isAvailable()) {
          try {
            const resDb = await pg.query('SELECT * FROM document_print_configurations WHERE id = $1;', [configId]);
            if (resDb.rowCount > 0) found = resDb.rows[0];
          } catch (_) {}
        }
        if (!found) {
          found = apiData.document_print_configurations.find(c => c.id === configId);
        }
        if (!found) return sendJson(res, 404, { error: 'Document print configuration not found' });
        return sendJson(res, 200, found);
      }

      if (configId && action === 'versions') {
        let versions = [];
        if (pg.isAvailable()) {
          try {
            const resDb = await pg.query('SELECT * FROM document_print_template_versions WHERE configuration_id = $1 ORDER BY created_at DESC;', [configId]);
            versions = resDb.rows;
          } catch (_) {}
        }
        if (versions.length === 0) {
          versions = (apiData.document_print_template_versions || []).filter(v => v.configuration_id === configId);
        }
        return sendJson(res, 200, versions);
      }

      // Query collection with filters
      const q = parsedUrl.query || {};
      let list = [];
      if (pg.isAvailable()) {
        try {
          let sql = 'SELECT * FROM document_print_configurations WHERE 1=1';
          const params = [];
          if (q.facility_id && q.facility_id !== 'ALL') {
            params.push(q.facility_id);
            sql += ` AND (facility_id = $${params.length} OR facility_id = 'ALL')`;
          }
          if (q.document_type && q.document_type !== 'ALL') {
            params.push(q.document_type);
            sql += ` AND document_type = $${params.length}`;
          }
          if (q.status && q.status !== 'ALL') {
            params.push(q.status);
            sql += ` AND status = $${params.length}`;
          }
          sql += ' ORDER BY updated_at DESC;';
          const resDb = await pg.query(sql, params);
          list = resDb.rows;
        } catch (_) {}
      }
      if (list.length === 0) {
        list = apiData.document_print_configurations;
        if (q.facility_id && q.facility_id !== 'ALL') list = list.filter(c => c.facility_id === q.facility_id || c.facility_id === 'ALL');
        if (q.document_type && q.document_type !== 'ALL') list = list.filter(c => c.document_type === q.document_type);
        if (q.status && q.status !== 'ALL') list = list.filter(c => c.status === q.status);
      }
      return sendJson(res, 200, list);
    }

    // POST /api/document-print-configurations or /:id/copy or /:id/publish
    if (req.method === 'POST') {
      return readBody(req, res, async (body) => {
        if (configId && action === 'copy') {
          const source = apiData.document_print_configurations.find(c => c.id === configId) || {};
          const newId = `DPC-${Date.now().toString(36).toUpperCase()}`;
          const copyRecord = {
            ...source,
            id: newId,
            code: body.code || `${source.code || 'DPC'}-COPY`,
            name: body.name || `Copy of ${source.name || 'Configuration'}`,
            facility_id: body.facility_id || source.facility_id || 'ALL',
            status: 'Draft',
            version: '1.0',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
          apiData.document_print_configurations.push(copyRecord);
          return sendJson(res, 201, copyRecord);
        }

        if (configId && action === 'publish') {
          const found = apiData.document_print_configurations.find(c => c.id === configId);
          if (!found) return sendJson(res, 404, { error: 'Configuration not found' });
          found.status = 'Published';
          found.updated_at = new Date().toISOString();
          return sendJson(res, 200, found);
        }

        const newId = body.id || `DPC-${Date.now().toString(36).toUpperCase()}`;
        const newRecord = {
          ...body,
          id: newId,
          code: body.code || `DPC-${body.document_type || 'DOC'}-001`,
          status: body.status || 'Draft',
          version: body.version || '1.0',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        apiData.document_print_configurations.push(newRecord);
        return sendJson(res, 201, newRecord);
      });
    }

    // PUT /api/document-print-configurations/:id
    if (req.method === 'PUT') {
      return readBody(req, res, async (body) => {
        const idx = apiData.document_print_configurations.findIndex(c => c.id === configId);
        if (idx !== -1) {
          apiData.document_print_configurations[idx] = {
            ...apiData.document_print_configurations[idx],
            ...body,
            id: configId,
            updated_at: new Date().toISOString()
          };
          return sendJson(res, 200, apiData.document_print_configurations[idx]);
        }
        return sendJson(res, 404, { error: 'Configuration not found' });
      });
    }

    // DELETE /api/document-print-configurations/:id
    if (req.method === 'DELETE') {
      apiData.document_print_configurations = apiData.document_print_configurations.filter(c => c.id !== configId);
      if (pg.isAvailable()) {
        try {
          await pg.query('DELETE FROM document_print_template_versions WHERE configuration_id = $1;', [configId]);
          await pg.query('DELETE FROM document_print_configurations WHERE id = $1;', [configId]);
        } catch (err) {
          console.warn('[DocPrintConfig] PostgreSQL delete warning:', err.message);
        }
      }
      return sendJson(res, 200, { success: true, deletedId: configId });
    }
  }

  // ============================================================================
  // VEHICLE HANDOVER APPROVALS & RECOVERY APIS (BRD Compliant)
  // ============================================================================
  apiData.vehicle_handover_approvals = apiData.vehicle_handover_approvals || [];
  apiData.vehicle_handover_recoveries = apiData.vehicle_handover_recoveries || [];

  if (pathname === '/api/handover-approvals' || pathname.startsWith('/api/handover-approvals/')) {
    const approvalId = pathname.startsWith('/api/handover-approvals/')
      ? pathname.replace('/api/handover-approvals/', '').split('/')[0]
      : null;
    const subAction = pathname.includes('/approve') ? 'approve' : (pathname.includes('/reject') ? 'reject' : (pathname.includes('/cancel') ? 'cancel' : null));

    // GET /api/handover-approvals
    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          const resDb = await pg.query('SELECT * FROM vehicle_handover_approvals ORDER BY created_at DESC');
          return sendJson(res, 200, resDb.rows || []);
        } catch (e) {
          console.warn('[API] Handover approvals DB query fallback:', e.message);
        }
      }
      return sendJson(res, 200, apiData.vehicle_handover_approvals);
    }

    // POST /api/handover-approvals
    if (req.method === 'POST' && !subAction) {
      return parseBody(req, async (err, body) => {
        if (!body || !body.job_card_no || !body.outstanding_amount || !body.promised_payment_date) {
          return sendJson(res, 400, { error: 'Job Card, Outstanding Amount and Promised Payment Date are mandatory.' });
        }

        const id = body.id || `HA-${Date.now().toString(36).toUpperCase()}`;
        const count = apiData.vehicle_handover_approvals.length + 1;
        const approvalNo = body.approval_no || `HA/${new Date().getFullYear()}/${String(count).padStart(5, '0')}`;
        const validUntil = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

        const record = {
          id,
          approval_no: approvalNo,
          plant_id: body.plant_id || 'PLANT-01',
          job_card_id: body.job_card_id || body.job_card_no,
          job_card_no: body.job_card_no,
          invoice_no: body.invoice_no || '--',
          bill_revision_no: body.bill_revision_no || '0',
          vehicle_reg_no: (body.vehicle_reg_no || '').toUpperCase(),
          customer_id: body.customer_id || '',
          customer_name: body.customer_name || 'Customer',
          customer_mobile: body.customer_mobile || '',
          total_amount: Number(body.total_amount) || 0,
          paid_amount: Number(body.paid_amount) || 0,
          outstanding_amount: Number(body.outstanding_amount) || 0,
          parts_amount: Number(body.parts_amount) || 0,
          labor_amount: Number(body.labor_amount) || 0,
          stock_reconciled: body.stock_reconciled !== false,
          stock_reconciliation_note: body.stock_reconciliation_note || 'Issued parts match invoiced quantities',
          old_parts_action: body.old_parts_action || 'RETURNED_TO_CUSTOMER',
          warranty_claim_portion: Number(body.warranty_claim_portion) || 0,
          promised_payment_date: body.promised_payment_date,
          customer_commitment: body.customer_commitment || '',
          reason: body.reason || 'Pending Balance Authorized',
          reason_notes: body.reason_notes || '',
          requested_by: body.requested_by || 'Service Staff',
          requested_at: new Date().toISOString(),
          status: 'PENDING_APPROVAL',
          valid_until: validUntil,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              INSERT INTO vehicle_handover_approvals (
                id, approval_no, plant_id, job_card_id, job_card_no, invoice_no, bill_revision_no,
                vehicle_reg_no, customer_id, customer_name, customer_mobile, total_amount, paid_amount,
                outstanding_amount, parts_amount, labor_amount, stock_reconciled, stock_reconciliation_note,
                old_parts_action, warranty_claim_portion, promised_payment_date, customer_commitment,
                reason, reason_notes, requested_by, status, valid_until
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27)
            `, [
              record.id, record.approval_no, record.plant_id, record.job_card_id, record.job_card_no, record.invoice_no, record.bill_revision_no,
              record.vehicle_reg_no, record.customer_id, record.customer_name, record.customer_mobile, record.total_amount, record.paid_amount,
              record.outstanding_amount, record.parts_amount, record.labor_amount, record.stock_reconciled, record.stock_reconciliation_note,
              record.old_parts_action, record.warranty_claim_portion, record.promised_payment_date, record.customer_commitment,
              record.reason, record.reason_notes, record.requested_by, record.status, record.valid_until
            ]);
          } catch (e) {
            console.warn('[API] Handover approval DB insert error:', e.message);
          }
        }

        apiData.vehicle_handover_approvals.unshift(record);
        return sendJson(res, 201, record);
      });
    }

    // POST/PUT /api/handover-approvals/:id/approve
    if (subAction === 'approve') {
      return parseBody(req, async (err, body) => {
        const approver = body.approved_by || 'Workshop Manager';
        const remarks = body.approval_remarks || 'Handover approved per authorized exception';
        const allowSelfApprove = !!body.allow_self_approve;

        let rec = apiData.vehicle_handover_approvals.find(a => a.id === approvalId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM vehicle_handover_approvals WHERE id = $1', [approvalId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }

        if (!rec) return sendJson(res, 404, { error: 'Handover approval request not found.' });

        // Segregation of Duties validation
        if (rec.requested_by && rec.requested_by.toLowerCase().trim() === approver.toLowerCase().trim() && !allowSelfApprove) {
          return sendJson(res, 403, { error: 'Segregation of duties: The requester cannot approve their own handover request.' });
        }

        rec.status = 'APPROVED';
        rec.approved_by = approver;
        rec.approved_at = new Date().toISOString();
        rec.approval_remarks = remarks;
        rec.updated_at = new Date().toISOString();

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE vehicle_handover_approvals 
              SET status = 'APPROVED', approved_by = $1, approved_at = NOW(), approval_remarks = $2, updated_at = NOW()
              WHERE id = $3
            `, [approver, remarks, approvalId]);
          } catch (e) {
            console.warn('[API] Error updating approval in PG:', e.message);
          }
        }

        return sendJson(res, 200, rec);
      });
    }

    // POST /api/handover-recoveries/:id/write-off
    if (req.method === 'POST' && isWriteOff) {
      return parseBody(req, async (err, body) => {
        let rec = apiData.vehicle_handover_recoveries.find(r => r.id === recoveryId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM vehicle_handover_recoveries WHERE id = $1', [recoveryId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }
        if (!rec) return sendJson(res, 404, { error: 'Recovery record not found.' });

        const woAmount = Math.min(Number(rec.current_balance) || 0, Math.max(0, Number(body && body.amount) || 0));
        const reason = (body && body.reason ? String(body.reason) : 'Bad Debt / Write-Off').trim();
        const approvedBy = (body && body.approved_by) || 'Owner';
        const nowIso = new Date().toISOString();

        rec.write_off_amount = (Number(rec.write_off_amount) || 0) + woAmount;
        rec.current_balance = Math.max(0, Math.round(((Number(rec.current_balance) || 0) - woAmount) * 100) / 100);
        rec.recovery_status = rec.current_balance <= 0.01 ? 'WRITTEN_OFF' : 'PARTIALLY_RECOVERED';
        if (rec.recovery_status === 'WRITTEN_OFF') rec.aging_bucket = 'Written Off';
        rec.write_off_reason = reason;
        rec.written_off_by = approvedBy;
        rec.written_off_at = nowIso;
        rec.followup_notes = (rec.followup_notes ? rec.followup_notes + '\n' : '') + `[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`;
        rec.updated_at = nowIso;

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE vehicle_handover_recoveries
              SET current_balance = GREATEST(0, current_balance - $1),
                  recovery_status = CASE WHEN current_balance - $1 <= 0.01 THEN 'WRITTEN_OFF' ELSE recovery_status END,
                  aging_bucket = CASE WHEN current_balance - $1 <= 0.01 THEN 'Written Off' ELSE aging_bucket END,
                  followup_notes = COALESCE(followup_notes, '') || $2,
                  updated_at = NOW()
              WHERE id = $3
            `, [woAmount, `\n[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`, recoveryId]);
          } catch (_) {}
        }
        return sendJson(res, 200, rec);
      });
    }

    // POST/PUT /api/handover-approvals/:id/reject
    if (subAction === 'reject') {
      return parseBody(req, async (err, body) => {
        const rejector = body.rejected_by || 'Workshop Manager';
        const remarks = body.rejection_remarks || 'Handover rejected due to unsettled balance policy';

        let rec = apiData.vehicle_handover_approvals.find(a => a.id === approvalId);
        if (rec) {
          rec.status = 'REJECTED';
          rec.approved_by = rejector;
          rec.approved_at = new Date().toISOString();
          rec.rejection_remarks = remarks;
          rec.updated_at = new Date().toISOString();
        }

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE vehicle_handover_approvals 
              SET status = 'REJECTED', approved_by = $1, approved_at = NOW(), rejection_remarks = $2, updated_at = NOW()
              WHERE id = $3
            `, [rejector, remarks, approvalId]);
          } catch (_) {}
        }

        return sendJson(res, 200, rec || { success: true, status: 'REJECTED' });
      });
    }
  }

  // GET /api/handover-recoveries
  if (pathname === '/api/handover-recoveries' || pathname.startsWith('/api/handover-recoveries/')) {
    const recoveryId = pathname.startsWith('/api/handover-recoveries/')
      ? pathname.replace('/api/handover-recoveries/', '').split('/')[0]
      : null;
    const isSettle = pathname.includes('/settle');
    const isFollowup = pathname.includes('/followup');
    const isWriteOff = pathname.includes('/write-off');

    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          const resDb = await pg.query('SELECT * FROM vehicle_handover_recoveries ORDER BY delivery_date DESC');
          return sendJson(res, 200, resDb.rows || []);
        } catch (_) {}
      }
      return sendJson(res, 200, apiData.vehicle_handover_recoveries);
    }

    // POST /api/handover-recoveries (Create post-delivery recovery record)
    if (req.method === 'POST' && !isSettle && !isFollowup && !isWriteOff) {
      return parseBody(req, async (err, body) => {
        if (!body || !body.gate_pass_no || !body.customer_name) {
          return sendJson(res, 400, { error: 'Gate Pass No and Customer Name are required.' });
        }

        const id = body.id || `REC-${Date.now().toString(36).toUpperCase()}`;
        const record = {
          id,
          approval_id: body.approval_id || null,
          approval_no: body.approval_no || '--',
          gate_pass_no: body.gate_pass_no,
          plant_id: body.plant_id || 'PLANT-01',
          job_card_id: body.job_card_id || '',
          job_card_no: body.job_card_no || '',
          invoice_no: body.invoice_no || '',
          customer_name: body.customer_name,
          customer_mobile: body.customer_mobile || '',
          vehicle_reg_no: body.vehicle_reg_no || '',
          total_invoice_amount: Number(body.total_invoice_amount) || 0,
          initial_outstanding: Number(body.initial_outstanding) || 0,
          current_balance: Number(body.current_balance !== undefined ? body.current_balance : body.initial_outstanding) || 0,
          amount_recovered: Number(body.amount_recovered) || 0,
          parts_amount: Number(body.parts_amount) || 0,
          labor_amount: Number(body.labor_amount) || 0,
          promised_payment_date: body.promised_payment_date,
          aging_bucket: body.aging_bucket || '0-7 Days',
          days_overdue: Number(body.days_overdue) || 0,
          recovery_status: body.recovery_status || 'PENDING',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              INSERT INTO vehicle_handover_recoveries (
                id, approval_id, approval_no, gate_pass_no, plant_id, job_card_id, job_card_no,
                invoice_no, customer_name, customer_mobile, vehicle_reg_no, total_invoice_amount,
                initial_outstanding, current_balance, amount_recovered, parts_amount, labor_amount,
                promised_payment_date, aging_bucket, days_overdue, recovery_status
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
              ON CONFLICT (id) DO UPDATE SET
                current_balance = EXCLUDED.current_balance,
                amount_recovered = EXCLUDED.amount_recovered,
                recovery_status = EXCLUDED.recovery_status,
                updated_at = NOW()
            `, [
              record.id, record.approval_id, record.approval_no, record.gate_pass_no, record.plant_id,
              record.job_card_id, record.job_card_no, record.invoice_no, record.customer_name,
              record.customer_mobile, record.vehicle_reg_no, record.total_invoice_amount,
              record.initial_outstanding, record.current_balance, record.amount_recovered,
              record.parts_amount, record.labor_amount, record.promised_payment_date,
              record.aging_bucket, record.days_overdue, record.recovery_status
            ]);
          } catch (e) {
            console.warn('[API] Handover recovery DB insert error:', e.message);
          }
        }

        apiData.vehicle_handover_recoveries.unshift(record);
        return sendJson(res, 201, record);
      });
    }

    // POST /api/handover-recoveries/:id/settle
    if (req.method === 'POST' && isSettle) {
      return parseBody(req, async (err, body) => {
        const paymentAmount = Number(body.amount) || 0;
        const paymentMode = body.payment_mode || 'Cash';
        const paymentRef = body.payment_ref || `REC-${Date.now()}`;

        let rec = apiData.vehicle_handover_recoveries.find(r => r.id === recoveryId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM vehicle_handover_recoveries WHERE id = $1', [recoveryId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }

        if (!rec) return sendJson(res, 404, { error: 'Recovery record not found.' });

        rec.amount_recovered = (Number(rec.amount_recovered) || 0) + paymentAmount;
        rec.current_balance = Math.max(0, (Number(rec.current_balance) || 0) - paymentAmount);
        rec.recovery_status = rec.current_balance <= 0.01 ? 'SETTLED' : 'PARTIALLY_RECOVERED';
        rec.last_payment_date = new Date().toISOString();
        rec.last_payment_ref = `${paymentMode}: ${paymentRef}`;
        rec.updated_at = new Date().toISOString();

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE vehicle_handover_recoveries 
              SET amount_recovered = amount_recovered + $1,
                  current_balance = GREATEST(0, current_balance - $1),
                  recovery_status = CASE WHEN current_balance - $1 <= 0.01 THEN 'SETTLED' ELSE 'PARTIALLY_RECOVERED' END,
                  last_payment_date = NOW(),
                  last_payment_ref = $2,
                  updated_at = NOW()
              WHERE id = $3
            `, [paymentAmount, rec.last_payment_ref, recoveryId]);
          } catch (_) {}
        }

        return sendJson(res, 200, rec);
      });
    }

    // POST /api/handover-recoveries/:id/followup
    if (req.method === 'POST' && isFollowup) {
      return parseBody(req, async (err, body) => {
        let rec = apiData.vehicle_handover_recoveries.find(r => r.id === recoveryId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM vehicle_handover_recoveries WHERE id = $1', [recoveryId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }
        if (!rec) return sendJson(res, 404, { error: 'Recovery record not found.' });

        const mode = (body && body.mode) || 'Phone Call';
        const remarks = (body && body.remarks ? String(body.remarks) : '').trim();
        const promisedDate = (body && body.promised_payment_date) || rec.promised_payment_date;
        const by = (body && body.by) || 'Staff';
        const nowIso = new Date().toISOString();
        const noteEntry = `[${nowIso.split('T')[0]} | ${mode} | ${by}] ${remarks}${promisedDate ? ` (Promised: ${promisedDate})` : ''}`;

        rec.followup_logs = Array.isArray(rec.followup_logs) ? rec.followup_logs : [];
        rec.followup_logs.unshift({ date: nowIso, mode, promised_date: promisedDate, remarks, by });
        rec.followup_notes = rec.followup_notes ? `${noteEntry}\n${rec.followup_notes}` : noteEntry;
        rec.last_followup_date = nowIso;
        if (promisedDate) rec.promised_payment_date = promisedDate;
        rec.updated_at = nowIso;

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE vehicle_handover_recoveries
              SET followup_notes = $1,
                  promised_payment_date = COALESCE($2, promised_payment_date),
                  updated_at = NOW()
              WHERE id = $3
            `, [rec.followup_notes, promisedDate || null, recoveryId]);
          } catch (_) {}
        }
        return sendJson(res, 200, rec);
      });
    }

    // POST /api/handover-recoveries/:id/write-off
    if (req.method === 'POST' && isWriteOff) {
      return parseBody(req, async (err, body) => {
        let rec = apiData.vehicle_handover_recoveries.find(r => r.id === recoveryId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM vehicle_handover_recoveries WHERE id = $1', [recoveryId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }
        if (!rec) return sendJson(res, 404, { error: 'Recovery record not found.' });

        const woAmount = Math.min(Number(rec.current_balance) || 0, Math.max(0, Number(body && body.amount) || 0));
        const reason = (body && body.reason ? String(body.reason) : 'Bad Debt / Write-Off').trim();
        const approvedBy = (body && body.approved_by) || 'Owner';
        const nowIso = new Date().toISOString();

        rec.write_off_amount = (Number(rec.write_off_amount) || 0) + woAmount;
        rec.current_balance = Math.max(0, Math.round(((Number(rec.current_balance) || 0) - woAmount) * 100) / 100);
        rec.recovery_status = rec.current_balance <= 0.01 ? 'WRITTEN_OFF' : 'PARTIALLY_RECOVERED';
        if (rec.recovery_status === 'WRITTEN_OFF') rec.aging_bucket = 'Written Off';
        rec.write_off_reason = reason;
        rec.written_off_by = approvedBy;
        rec.written_off_at = nowIso;
        rec.followup_notes = (rec.followup_notes ? rec.followup_notes + '\n' : '') + `[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`;
        rec.updated_at = nowIso;

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE vehicle_handover_recoveries
              SET current_balance = GREATEST(0, current_balance - $1),
                  recovery_status = CASE WHEN current_balance - $1 <= 0.01 THEN 'WRITTEN_OFF' ELSE recovery_status END,
                  aging_bucket = CASE WHEN current_balance - $1 <= 0.01 THEN 'Written Off' ELSE aging_bucket END,
                  followup_notes = COALESCE(followup_notes, '') || $2,
                  updated_at = NOW()
              WHERE id = $3
            `, [woAmount, `\n[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`, recoveryId]);
          } catch (_) {}
        }
        return sendJson(res, 200, rec);
      });
    }
  }


  // -----------------------------------------------------------------------------
  // CUSTOMER OUTSTANDING WRITE-OFF MANAGEMENT APIS
  // -----------------------------------------------------------------------------
  apiData.write_off_reasons = apiData.write_off_reasons || [];
  apiData.customer_write_off_requests = apiData.customer_write_off_requests || [];
  apiData.customer_write_off_reversals = apiData.customer_write_off_reversals || [];
  apiData.write_off_approval_limits = apiData.write_off_approval_limits || [];

  // Helper: Financial Year String for voucher numbering (e.g. 2026-27)
  const getFYString = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const startYr = month >= 4 ? year : year - 1;
    const endYr = String(startYr + 1).slice(-2);
    return `${startYr}-${endYr}`;
  };

  // 1. GET /api/write-off-reasons & POST /api/write-off-reasons
  if (pathname === '/api/write-off-reasons') {
    if (req.method === 'GET') {
      if (pg.isAvailable()) {
        try {
          const resDb = await pg.query('SELECT * FROM write_off_reasons ORDER BY category ASC, reason_name ASC');
          if (resDb.rows && resDb.rows.length > 0) {
            apiData.write_off_reasons = resDb.rows;
            return sendJson(res, 200, resDb.rows);
          }
        } catch (e) {
          console.warn('[API] PG write_off_reasons query error:', e.message);
        }
      }
      return sendJson(res, 200, apiData.write_off_reasons);
    }

    if (req.method === 'POST') {
      return parseBody(req, async (err, body) => {
        if (!body.reason_code || !body.reason_name) {
          return sendJson(res, 400, { error: 'Reason code and reason name are required.' });
        }
        const record = {
          reason_code: String(body.reason_code).trim().toUpperCase(),
          reason_name: String(body.reason_name).trim(),
          category: body.category || 'BAD_DEBT',
          ledger_account_code: body.ledger_account_code || '5010',
          ledger_account_name: body.ledger_account_name || '5010 - Bad Debt Expense',
          requires_credit_note_review: Boolean(body.requires_credit_note_review),
          is_active: body.is_active !== false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              INSERT INTO write_off_reasons (reason_code, reason_name, category, ledger_account_code, ledger_account_name, requires_credit_note_review, is_active)
              VALUES ($1, $2, $3, $4, $5, $6, $7)
              ON CONFLICT (reason_code) DO UPDATE SET
                reason_name = EXCLUDED.reason_name,
                category = EXCLUDED.category,
                ledger_account_code = EXCLUDED.ledger_account_code,
                ledger_account_name = EXCLUDED.ledger_account_name,
                requires_credit_note_review = EXCLUDED.requires_credit_note_review,
                is_active = EXCLUDED.is_active,
                updated_at = NOW();
            `, [record.reason_code, record.reason_name, record.category, record.ledger_account_code, record.ledger_account_name, record.requires_credit_note_review, record.is_active]);
          } catch (e) {
            console.warn('[API] write_off_reasons insert error:', e.message);
          }
        }

        const idx = apiData.write_off_reasons.findIndex(r => r.reason_code === record.reason_code);
        if (idx !== -1) apiData.write_off_reasons[idx] = record;
        else apiData.write_off_reasons.push(record);
        return sendJson(res, 201, record);
      });
    }
  }

  // 2. GET /api/write-off-limits
  if (pathname === '/api/write-off-limits' && req.method === 'GET') {
    if (pg.isAvailable()) {
      try {
        const resDb = await pg.query('SELECT * FROM write_off_approval_limits WHERE is_active = true');
        if (resDb.rows && resDb.rows.length > 0) {
          apiData.write_off_approval_limits = resDb.rows;
          return sendJson(res, 200, resDb.rows);
        }
      } catch (e) {
        console.warn('[API] PG write_off_approval_limits error:', e.message);
      }
    }
    return sendJson(res, 200, apiData.write_off_approval_limits);
  }

  // 3. /api/write-offs
  if (pathname === '/api/write-offs' || pathname.startsWith('/api/write-offs/')) {
    const parts = pathname.split('/');
    const writeOffId = parts[3];
    const action = parts[4]; // 'approve', 'reject', 'cancel', 'reverse'

    // GET /api/write-offs
    if (req.method === 'GET' && !writeOffId) {
      const statusFilter = parsedUrl.searchParams.get('status');
      const invoiceFilter = parsedUrl.searchParams.get('invoice_no');
      const plantFilter = parsedUrl.searchParams.get('plant_id');

      if (pg.isAvailable()) {
        try {
          let query = 'SELECT * FROM customer_write_off_requests';
          const conds = [];
          const params = [];
          if (statusFilter && statusFilter !== 'ALL') {
            params.push(statusFilter);
            conds.push(`status = ${params.length}`);
          }
          if (invoiceFilter) {
            params.push(invoiceFilter);
            conds.push(`invoice_no = ${params.length}`);
          }
          if (plantFilter && plantFilter !== 'ALL') {
            params.push(plantFilter);
            conds.push(`plant_id = ${params.length}`);
          }
          if (conds.length > 0) {
            query += ' WHERE ' + conds.join(' AND ');
          }
          query += ' ORDER BY requested_at DESC';

          const resDb = await pg.query(query, params);
          if (resDb.rows) {
            apiData.customer_write_off_requests = resDb.rows;
            return sendJson(res, 200, resDb.rows);
          }
        } catch (e) {
          console.warn('[API] PG customer_write_off_requests error:', e.message);
        }
      }

      let list = [...apiData.customer_write_off_requests];
      if (statusFilter && statusFilter !== 'ALL') list = list.filter(r => r.status === statusFilter);
      if (invoiceFilter) list = list.filter(r => r.invoice_no === invoiceFilter);
      if (plantFilter && plantFilter !== 'ALL') list = list.filter(r => r.plant_id === plantFilter);
      return sendJson(res, 200, list);
    }

    // GET /api/write-offs/:id
    if (req.method === 'GET' && writeOffId && !action) {
      let rec = apiData.customer_write_off_requests.find(r => r.id === writeOffId || r.voucher_no === writeOffId);
      if (!rec && pg.isAvailable()) {
        try {
          const resDb = await pg.query('SELECT * FROM customer_write_off_requests WHERE id = $1 OR voucher_no = $1', [writeOffId]);
          if (resDb.rows && resDb.rows[0]) rec = resDb.rows[0];
        } catch (_) {}
      }
      if (!rec) return sendJson(res, 404, { error: 'Write-off request not found.' });
      return sendJson(res, 200, rec);
    }

    // POST /api/write-offs (Create Request)
    if (req.method === 'POST' && !writeOffId) {
      return parseBody(req, async (err, body) => {
        const reqAmount = Number(body.requested_amount) || 0;
        if (!body.invoice_no || reqAmount <= 0) {
          return sendJson(res, 400, { error: 'Valid invoice number and requested amount (> 0) are mandatory.' });
        }
        if (!body.reason_code) {
          return sendJson(res, 400, { error: 'Write-off reason code is mandatory.' });
        }
        if (!body.requested_by) {
          return sendJson(res, 400, { error: 'Requester name is mandatory.' });
        }

        // Fraud & Segregation of Duties Check 1: Payment Collector cannot request write-off
        const paymentCollector = (body.payment_collector_user || '').trim().toLowerCase();
        const requester = (body.requested_by || '').trim().toLowerCase();
        if (paymentCollector && requester && paymentCollector === requester) {
          return sendJson(res, 403, {
            error: 'Segregation of duties: The user who collected payment on this invoice cannot request its write-off.'
          });
        }

        const outBefore = Number(body.outstanding_before) || reqAmount;
        if (reqAmount > outBefore + 0.01) {
          return sendJson(res, 400, { error: `Requested write-off amount (₹${reqAmount.toFixed(2)}) exceeds eligible outstanding balance (₹${outBefore.toFixed(2)}).` });
        }

        // Tax split computation (Standard 18% GST default unless specified)
        const taxRate = Number(body.tax_rate !== undefined ? body.tax_rate : 18);
        const taxablePortion = Number((reqAmount / (1 + (taxRate / 100))).toFixed(2));
        const taxPortion = Number((reqAmount - taxablePortion).toFixed(2));

        const recordId = `WOREQ-${Date.now()}`;
        const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString(); // 7-day reserve expiry

        const record = {
          id: recordId,
          voucher_no: null,
          plant_id: body.plant_id || 'PLANT-01',
          invoice_id: body.invoice_id || body.invoice_no,
          invoice_no: body.invoice_no,
          job_card_id: body.job_card_id || '',
          job_card_no: body.job_card_no || '',
          customer_id: body.customer_id || '',
          customer_name: body.customer_name || 'Customer',
          customer_mobile: body.customer_mobile || '',
          vehicle_reg_no: body.vehicle_reg_no || '',

          total_invoice_amount: Number(body.total_invoice_amount) || outBefore,
          total_paid_amount: Number(body.total_paid_amount) || 0,
          outstanding_before: outBefore,
          requested_amount: reqAmount,
          approved_amount: 0.00,
          outstanding_after: outBefore,

          parts_total: Number(body.parts_total) || 0,
          labor_total: Number(body.labor_total) || 0,
          estimated_parts_cost: Number(body.estimated_parts_cost) || 0,
          gross_margin_amount: Number(body.gross_margin_amount) || 0,
          gross_margin_percentage: Number(body.gross_margin_percentage) || 0,

          taxable_portion: taxablePortion,
          tax_portion: taxPortion,

          reason_code: body.reason_code,
          reason_name: body.reason_name || body.reason_code,
          ledger_account_code: body.ledger_account_code || '5010',
          remarks: body.remarks || '',

          is_handover_linked: Boolean(body.is_handover_linked),
          handover_approval_id: body.handover_approval_id || null,
          handover_approval_no: body.handover_approval_no || null,
          handover_recovery_id: body.handover_recovery_id || null,

          status: 'PENDING_APPROVAL',
          payment_collector_user: body.payment_collector_user || null,
          requested_by: body.requested_by,
          requested_at: new Date().toISOString(),
          approved_by: null,
          approved_at: null,
          approval_remarks: null,
          rejection_remarks: null,
          posted_at: null,
          posting_error: null,
          expires_at: expiresAt,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              INSERT INTO customer_write_off_requests (
                id, voucher_no, plant_id, invoice_id, invoice_no, job_card_id, job_card_no,
                customer_id, customer_name, customer_mobile, vehicle_reg_no,
                total_invoice_amount, total_paid_amount, outstanding_before, requested_amount,
                approved_amount, outstanding_after, parts_total, labor_total, estimated_parts_cost,
                gross_margin_amount, gross_margin_percentage, taxable_portion, tax_portion,
                reason_code, reason_name, ledger_account_code, remarks,
                is_handover_linked, handover_approval_id, handover_approval_no, handover_recovery_id,
                status, payment_collector_user, requested_by, requested_at, expires_at
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37)
            `, [
              record.id, record.voucher_no, record.plant_id, record.invoice_id, record.invoice_no,
              record.job_card_id, record.job_card_no, record.customer_id, record.customer_name,
              record.customer_mobile, record.vehicle_reg_no, record.total_invoice_amount,
              record.total_paid_amount, record.outstanding_before, record.requested_amount,
              record.approved_amount, record.outstanding_after, record.parts_total, record.labor_total,
              record.estimated_parts_cost, record.gross_margin_amount, record.gross_margin_percentage,
              record.taxable_portion, record.tax_portion, record.reason_code, record.reason_name,
              record.ledger_account_code, record.remarks, record.is_handover_linked,
              record.handover_approval_id, record.handover_approval_no, record.handover_recovery_id,
              record.status, record.payment_collector_user, record.requested_by, record.requested_at,
              record.expires_at
            ]);
          } catch (e) {
            console.warn('[API] Insert write_off_request error:', e.message);
          }
        }

        apiData.customer_write_off_requests.unshift(record);
        return sendJson(res, 201, record);
      });
    }

    // POST /api/write-offs/:id/approve
    if (req.method === 'POST' && writeOffId && action === 'approve') {
      return parseBody(req, async (err, body) => {
        let rec = apiData.customer_write_off_requests.find(r => r.id === writeOffId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM customer_write_off_requests WHERE id = $1', [writeOffId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }
        if (!rec) return sendJson(res, 404, { error: 'Write-off request not found.' });

        if (rec.status !== 'PENDING_APPROVAL') {
          return sendJson(res, 400, { error: `Cannot approve request in '${rec.status}' status.` });
        }

        const approverName = body.approved_by || 'Workshop Manager';
        const requester = (rec.requested_by || '').trim().toLowerCase();
        const approver = (approverName || '').trim().toLowerCase();
        const canSelfApprove = Boolean(body.can_self_approve);

        // Segregation of Duties Check 2: Requester cannot self-approve
        if (!canSelfApprove && requester && approver && requester === approver) {
          return sendJson(res, 403, {
            error: 'Segregation of duties: The requester cannot approve their own write-off request.'
          });
        }

        // Approved amount logic (approver can reduce amount, cannot increase)
        const approvedAmount = Number(body.approved_amount !== undefined ? body.approved_amount : rec.requested_amount);
        if (approvedAmount <= 0) {
          return sendJson(res, 400, { error: 'Approved amount must be greater than zero.' });
        }
        if (approvedAmount > Number(rec.requested_amount) + 0.01) {
          return sendJson(res, 400, { error: `Approved amount (₹${approvedAmount}) cannot exceed requested amount (₹${rec.requested_amount}).` });
        }

        // Generate official voucher number: WO/YYYY-YY/XXXXX
        const fy = getFYString();
        const voucherCount = (apiData.customer_write_off_requests.filter(w => w.voucher_no).length) + 1;
        const voucherNo = `WO/${fy}/${String(voucherCount).padStart(5, '0')}`;

        const nowIso = new Date().toISOString();
        const outAfter = Math.max(0, (Number(rec.outstanding_before) || 0) - approvedAmount);

        rec.voucher_no = voucherNo;
        rec.approved_amount = approvedAmount;
        rec.outstanding_after = outAfter;
        rec.status = 'APPROVED_POSTED';
        rec.approved_by = approverName;
        rec.approved_at = nowIso;
        rec.posted_at = nowIso;
        rec.approval_remarks = body.approval_remarks || 'Approved and posted.';
        rec.updated_at = nowIso;

        // Atomic DB Update
        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE customer_write_off_requests
              SET voucher_no = $1, approved_amount = $2, outstanding_after = $3,
                  status = 'APPROVED_POSTED', approved_by = $4, approved_at = NOW(),
                  posted_at = NOW(), approval_remarks = $5, updated_at = NOW()
              WHERE id = $6
            `, [voucherNo, approvedAmount, outAfter, approverName, rec.approval_remarks, writeOffId]);

            // Handover Recovery Closure Rule:
            // If linked to vehicle handover recovery, decrement recovery balance and close if settled
            if (rec.is_handover_linked || rec.handover_recovery_id || rec.handover_approval_id) {
              await pg.query(`
                UPDATE vehicle_handover_recoveries
                SET current_balance = GREATEST(0, current_balance - $1),
                    recovery_status = CASE WHEN current_balance - $1 <= 0.01 THEN 'WRITTEN_OFF' ELSE recovery_status END,
                    followup_notes = COALESCE(followup_notes, '') || ' [Written off ₹' || $1 || ' via voucher ' || $2 || ' on ' || TO_CHAR(NOW(), 'DD-MM-YYYY') || ']',
                    updated_at = NOW()
                WHERE (id = $3 OR approval_id = $4 OR invoice_no = $5) AND recovery_status NOT IN ('SETTLED', 'WRITTEN_OFF');
              `, [approvedAmount, voucherNo, rec.handover_recovery_id, rec.handover_approval_id, rec.invoice_no]);
            }
          } catch (e) {
            console.warn('[API] Approve write-off DB error:', e.message);
          }
        }

        // Also update in-memory handover recovery if present
        if (apiData.vehicle_handover_recoveries) {
          const recMatch = apiData.vehicle_handover_recoveries.find(r => 
            (rec.handover_recovery_id && r.id === rec.handover_recovery_id) ||
            (rec.handover_approval_id && r.approval_id === rec.handover_approval_id) ||
            (rec.invoice_no && r.invoice_no === rec.invoice_no)
          );
          if (recMatch) {
            recMatch.current_balance = Math.max(0, (Number(recMatch.current_balance) || 0) - approvedAmount);
            if (recMatch.current_balance <= 0.01) {
              recMatch.recovery_status = 'WRITTEN_OFF';
            }
            recMatch.followup_notes = (recMatch.followup_notes ? recMatch.followup_notes + ' ' : '') + `[Written off ₹${approvedAmount} via voucher ${voucherNo}]`;
            recMatch.updated_at = nowIso;
          }
        }

        return sendJson(res, 200, rec);
      });
    }

    // POST /api/handover-recoveries/:id/write-off
    if (req.method === 'POST' && isWriteOff) {
      return parseBody(req, async (err, body) => {
        let rec = apiData.vehicle_handover_recoveries.find(r => r.id === recoveryId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM vehicle_handover_recoveries WHERE id = $1', [recoveryId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }
        if (!rec) return sendJson(res, 404, { error: 'Recovery record not found.' });

        const woAmount = Math.min(Number(rec.current_balance) || 0, Math.max(0, Number(body && body.amount) || 0));
        const reason = (body && body.reason ? String(body.reason) : 'Bad Debt / Write-Off').trim();
        const approvedBy = (body && body.approved_by) || 'Owner';
        const nowIso = new Date().toISOString();

        rec.write_off_amount = (Number(rec.write_off_amount) || 0) + woAmount;
        rec.current_balance = Math.max(0, Math.round(((Number(rec.current_balance) || 0) - woAmount) * 100) / 100);
        rec.recovery_status = rec.current_balance <= 0.01 ? 'WRITTEN_OFF' : 'PARTIALLY_RECOVERED';
        if (rec.recovery_status === 'WRITTEN_OFF') rec.aging_bucket = 'Written Off';
        rec.write_off_reason = reason;
        rec.written_off_by = approvedBy;
        rec.written_off_at = nowIso;
        rec.followup_notes = (rec.followup_notes ? rec.followup_notes + '\n' : '') + `[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`;
        rec.updated_at = nowIso;

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE vehicle_handover_recoveries
              SET current_balance = GREATEST(0, current_balance - $1),
                  recovery_status = CASE WHEN current_balance - $1 <= 0.01 THEN 'WRITTEN_OFF' ELSE recovery_status END,
                  aging_bucket = CASE WHEN current_balance - $1 <= 0.01 THEN 'Written Off' ELSE aging_bucket END,
                  followup_notes = COALESCE(followup_notes, '') || $2,
                  updated_at = NOW()
              WHERE id = $3
            `, [woAmount, `\n[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`, recoveryId]);
          } catch (_) {}
        }
        return sendJson(res, 200, rec);
      });
    }

    // POST /api/write-offs/:id/reject
    if (req.method === 'POST' && writeOffId && action === 'reject') {
      return parseBody(req, async (err, body) => {
        if (!body.rejection_remarks || !String(body.rejection_remarks).trim()) {
          return sendJson(res, 400, { error: 'Rejection remarks are mandatory.' });
        }
        let rec = apiData.customer_write_off_requests.find(r => r.id === writeOffId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM customer_write_off_requests WHERE id = $1', [writeOffId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }
        if (!rec) return sendJson(res, 404, { error: 'Write-off request not found.' });

        rec.status = 'REJECTED';
        rec.approved_by = body.approved_by || 'Manager';
        rec.rejection_remarks = body.rejection_remarks.trim();
        rec.updated_at = new Date().toISOString();

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE customer_write_off_requests
              SET status = 'REJECTED', approved_by = $1, rejection_remarks = $2, updated_at = NOW()
              WHERE id = $3
            `, [rec.approved_by, rec.rejection_remarks, writeOffId]);
          } catch (_) {}
        }
        return sendJson(res, 200, rec);
      });
    }

    // POST /api/handover-recoveries/:id/write-off
    if (req.method === 'POST' && isWriteOff) {
      return parseBody(req, async (err, body) => {
        let rec = apiData.vehicle_handover_recoveries.find(r => r.id === recoveryId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM vehicle_handover_recoveries WHERE id = $1', [recoveryId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }
        if (!rec) return sendJson(res, 404, { error: 'Recovery record not found.' });

        const woAmount = Math.min(Number(rec.current_balance) || 0, Math.max(0, Number(body && body.amount) || 0));
        const reason = (body && body.reason ? String(body.reason) : 'Bad Debt / Write-Off').trim();
        const approvedBy = (body && body.approved_by) || 'Owner';
        const nowIso = new Date().toISOString();

        rec.write_off_amount = (Number(rec.write_off_amount) || 0) + woAmount;
        rec.current_balance = Math.max(0, Math.round(((Number(rec.current_balance) || 0) - woAmount) * 100) / 100);
        rec.recovery_status = rec.current_balance <= 0.01 ? 'WRITTEN_OFF' : 'PARTIALLY_RECOVERED';
        if (rec.recovery_status === 'WRITTEN_OFF') rec.aging_bucket = 'Written Off';
        rec.write_off_reason = reason;
        rec.written_off_by = approvedBy;
        rec.written_off_at = nowIso;
        rec.followup_notes = (rec.followup_notes ? rec.followup_notes + '\n' : '') + `[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`;
        rec.updated_at = nowIso;

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE vehicle_handover_recoveries
              SET current_balance = GREATEST(0, current_balance - $1),
                  recovery_status = CASE WHEN current_balance - $1 <= 0.01 THEN 'WRITTEN_OFF' ELSE recovery_status END,
                  aging_bucket = CASE WHEN current_balance - $1 <= 0.01 THEN 'Written Off' ELSE aging_bucket END,
                  followup_notes = COALESCE(followup_notes, '') || $2,
                  updated_at = NOW()
              WHERE id = $3
            `, [woAmount, `\n[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`, recoveryId]);
          } catch (_) {}
        }
        return sendJson(res, 200, rec);
      });
    }

    // POST /api/write-offs/:id/cancel
    if (req.method === 'POST' && writeOffId && action === 'cancel') {
      let rec = apiData.customer_write_off_requests.find(r => r.id === writeOffId);
      if (!rec && pg.isAvailable()) {
        try {
          const dbR = await pg.query('SELECT * FROM customer_write_off_requests WHERE id = $1', [writeOffId]);
          if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
        } catch (_) {}
      }
      if (!rec) return sendJson(res, 404, { error: 'Write-off request not found.' });

      if (rec.status !== 'PENDING_APPROVAL' && rec.status !== 'DRAFT') {
        return sendJson(res, 400, { error: `Cannot cancel request in '${rec.status}' status.` });
      }

      rec.status = 'CANCELLED';
      rec.updated_at = new Date().toISOString();

      if (pg.isAvailable()) {
        try {
          await pg.query("UPDATE customer_write_off_requests SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1", [writeOffId]);
        } catch (_) {}
      }
      return sendJson(res, 200, rec);
    }

    // POST /api/write-offs/:id/reverse (Maker requests reversal)
    if (req.method === 'POST' && writeOffId && action === 'reverse') {
      return parseBody(req, async (err, body) => {
        let rec = apiData.customer_write_off_requests.find(r => r.id === writeOffId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM customer_write_off_requests WHERE id = $1', [writeOffId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }
        if (!rec) return sendJson(res, 404, { error: 'Write-off record not found.' });
        if (rec.status !== 'APPROVED_POSTED') {
          return sendJson(res, 400, { error: 'Only posted write-off vouchers can be reversed.' });
        }

        const revAmount = Number(body.reversal_amount) || Number(rec.approved_amount);
        if (revAmount <= 0 || revAmount > Number(rec.approved_amount)) {
          return sendJson(res, 400, { error: `Reversal amount must be between ₹1 and ₹${rec.approved_amount}.` });
        }
        if (!body.reason || !String(body.reason).trim()) {
          return sendJson(res, 400, { error: 'Reversal reason is mandatory.' });
        }

        const fy = getFYString();
        const revCount = (apiData.customer_write_off_reversals.length) + 1;
        const revVoucherNo = `REV-WO/${fy}/${String(revCount).padStart(5, '0')}`;

        const reversalRecord = {
          id: `REV-${Date.now()}`,
          reversal_voucher_no: revVoucherNo,
          write_off_id: rec.id,
          voucher_no: rec.voucher_no,
          invoice_no: rec.invoice_no,
          reversal_type: revAmount >= Number(rec.approved_amount) ? 'FULL_REVERSAL' : 'PARTIAL_REVERSAL',
          reversal_amount: revAmount,
          recovery_handling: body.recovery_handling || 'REINSTATE_RECEIVABLE',
          reason: body.reason.trim(),
          status: 'PENDING_APPROVAL',
          requested_by: body.requested_by || 'User',
          requested_at: new Date().toISOString(),
          approved_by: null,
          approved_at: null,
          rejection_remarks: null,
          posted_at: null,
          created_at: new Date().toISOString()
        };

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              INSERT INTO customer_write_off_reversals (
                id, reversal_voucher_no, write_off_id, voucher_no, invoice_no, reversal_type,
                reversal_amount, recovery_handling, reason, status, requested_by, requested_at
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            `, [
              reversalRecord.id, reversalRecord.reversal_voucher_no, reversalRecord.write_off_id,
              reversalRecord.voucher_no, reversalRecord.invoice_no, reversalRecord.reversal_type,
              reversalRecord.reversal_amount, reversalRecord.recovery_handling, reversalRecord.reason,
              reversalRecord.status, reversalRecord.requested_by, reversalRecord.requested_at
            ]);
          } catch (e) {
            console.warn('[API] Insert reversal record error:', e.message);
          }
        }

        apiData.customer_write_off_reversals.unshift(reversalRecord);
        return sendJson(res, 201, reversalRecord);
      });
    }
  }

  // 4. POST /api/write-off-reversals/:id/approve (Checker approves reversal)
  if (pathname.startsWith('/api/write-off-reversals/')) {
    const parts = pathname.split('/');
    const revId = parts[3];
    const action = parts[4];

    if (req.method === 'POST' && revId && action === 'approve') {
      return parseBody(req, async (err, body) => {
        let rev = apiData.customer_write_off_reversals.find(r => r.id === revId);
        if (!rev && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM customer_write_off_reversals WHERE id = $1', [revId]);
            if (dbR.rows && dbR.rows[0]) rev = dbR.rows[0];
          } catch (_) {}
        }
        if (!rev) return sendJson(res, 404, { error: 'Reversal record not found.' });

        const checker = (body.approved_by || 'Manager').trim().toLowerCase();
        const maker = (rev.requested_by || '').trim().toLowerCase();

        // Segregation of Duties: Maker cannot approve their own reversal
        if (checker && maker && checker === maker) {
          return sendJson(res, 403, {
            error: 'Segregation of duties: The user who requested the reversal cannot approve it.'
          });
        }

        const nowIso = new Date().toISOString();
        rev.status = 'APPROVED_POSTED';
        rev.approved_by = body.approved_by || 'Manager';
        rev.approved_at = nowIso;
        rev.posted_at = nowIso;

        // Update original write-off record
        const wo = apiData.customer_write_off_requests.find(w => w.id === rev.write_off_id);
        if (wo) {
          wo.status = rev.reversal_type === 'FULL_REVERSAL' ? 'REVERSED' : 'PARTIALLY_REVERSED';
          wo.updated_at = nowIso;
        }

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE customer_write_off_reversals
              SET status = 'APPROVED_POSTED', approved_by = $1, approved_at = NOW(), posted_at = NOW()
              WHERE id = $2
            `, [rev.approved_by, revId]);

            await pg.query(`
              UPDATE customer_write_off_requests
              SET status = $1, updated_at = NOW()
              WHERE id = $2
            `, [wo ? wo.status : 'REVERSED', rev.write_off_id]);
          } catch (e) {
            console.warn('[API] Approve reversal DB error:', e.message);
          }
        }

        return sendJson(res, 200, rev);
      });
    }

    if (req.method === 'GET' && !revId) {
      if (pg.isAvailable()) {
        try {
          const resDb = await pg.query('SELECT * FROM customer_write_off_reversals ORDER BY requested_at DESC');
          if (resDb.rows) {
            apiData.customer_write_off_reversals = resDb.rows;
            return sendJson(res, 200, resDb.rows);
          }
        } catch (_) {}
      }
      return sendJson(res, 200, apiData.customer_write_off_reversals);
    }
  }

  // =========================================================================
  // CUSTOMER VEHICLE ADVANCE PAYMENT & SETTLEMENT MANAGEMENT (BRD v1.0)
  // =========================================================================

  apiData.customer_advance_receipts = apiData.customer_advance_receipts || [];
  apiData.customer_advance_adjustments = apiData.customer_advance_adjustments || [];
  apiData.customer_advance_refunds = apiData.customer_advance_refunds || [];

  // Helper to get next sequence for advances
  async function getNextAdvanceSequence(prefix, offset = 0) {
    const fy = typeof getFYString === 'function' ? getFYString() : '2026-27';
    let count = 1 + offset;
    if (prefix === 'ADV') {
      if (pg.isAvailable()) {
        try {
          const r = await pg.query("SELECT COUNT(*) as cnt FROM customer_advance_receipts WHERE receipt_no LIKE $1", [`ADV/${fy}/%`]);
          count = parseInt(r.rows[0].cnt, 10) + 1 + offset;
        } catch (_) {}
      } else {
        count = apiData.customer_advance_receipts.filter(a => a.receipt_no && a.receipt_no.startsWith(`ADV/${fy}/`)).length + 1 + offset;
      }
      return `ADV/${fy}/${String(count).padStart(5, '0')}`;
    } else if (prefix === 'ADV-ADJ') {
      if (pg.isAvailable()) {
        try {
          const r = await pg.query("SELECT COUNT(*) as cnt FROM customer_advance_adjustments WHERE adjustment_voucher_no LIKE $1", [`ADV-ADJ/${fy}/%`]);
          count = parseInt(r.rows[0].cnt, 10) + 1 + offset;
        } catch (_) {}
      } else {
        count = apiData.customer_advance_adjustments.filter(a => a.adjustment_voucher_no && a.adjustment_voucher_no.startsWith(`ADV-ADJ/${fy}/`)).length + 1 + offset;
      }
      return `ADV-ADJ/${fy}/${String(count).padStart(5, '0')}`;
    } else if (prefix === 'REF') {
      if (pg.isAvailable()) {
        try {
          const r = await pg.query("SELECT COUNT(*) as cnt FROM customer_advance_refunds WHERE refund_voucher_no LIKE $1", [`REF/${fy}/%`]);
          count = parseInt(r.rows[0].cnt, 10) + 1 + offset;
        } catch (_) {}
      } else {
        count = apiData.customer_advance_refunds.filter(a => a.refund_voucher_no && a.refund_voucher_no.startsWith(`REF/${fy}/`)).length + 1 + offset;
      }
      return `REF/${fy}/${String(count).padStart(5, '0')}`;
    }
    return `DOC/${fy}/${Date.now()}`;
  }

  // 1. GET /api/advances/customer/:cin
  if (pathname.startsWith('/api/advances/customer/') && req.method === 'GET') {
    const cin = decodeURIComponent(pathname.replace('/api/advances/customer/', '').trim());
    if (!cin) return sendJson(res, 400, { error: 'Customer CIN is required.' });

    let rows = [];
    if (pg.isAvailable()) {
      try {
        const r = await pg.query(`
          SELECT * FROM customer_advance_receipts
          WHERE customer_cin = $1
          ORDER BY collected_at ASC
        `, [cin]);
        rows = r.rows || [];
      } catch (e) {
        console.warn('[API] Customer advances DB error:', e.message);
      }
    }
    if (rows.length === 0) {
      rows = apiData.customer_advance_receipts.filter(a => a.customer_cin === cin);
    }

    const availableSum = rows
      .filter(a => ['ACTIVE', 'PARTIALLY_ADJUSTED', 'PARTIALLY_REFUNDED'].includes(a.status))
      .reduce((sum, a) => sum + Number(a.available_balance || 0), 0);

    return sendJson(res, 200, {
      customer_cin: cin,
      total_available_balance: Number(availableSum.toFixed(2)),
      advances: rows
    });
  }

  // 1b. GET /api/advances/vehicle/:regNo (All receipts, adjustments & refunds for a Vehicle Number)
  if (pathname.startsWith('/api/advances/vehicle/') && req.method === 'GET') {
    const regNo = decodeURIComponent(pathname.replace('/api/advances/vehicle/', '').trim()).toUpperCase();
    if (!regNo) return sendJson(res, 400, { error: 'Vehicle registration number is required.' });

    let receipts = [];
    let adjustments = [];
    let refunds = [];

    if (pg.isAvailable()) {
      try {
        const r = await pg.query(`
          SELECT * FROM customer_advance_receipts
          WHERE UPPER(REPLACE(vehicle_reg_no, ' ', '')) = REPLACE($1, ' ', '')
          ORDER BY collected_at ASC
        `, [regNo]);
        receipts = r.rows || [];
        if (receipts.length > 0) {
          const ids = receipts.map(x => x.id);
          const adjR = await pg.query(`SELECT * FROM customer_advance_adjustments WHERE advance_receipt_id = ANY($1) ORDER BY adjusted_at DESC`, [ids]);
          adjustments = adjR.rows || [];
          const refR = await pg.query(`SELECT * FROM customer_advance_refunds WHERE advance_receipt_id = ANY($1) ORDER BY requested_at DESC`, [ids]);
          refunds = refR.rows || [];
        }
      } catch (e) {
        console.warn('[API] Vehicle advances DB error:', e.message);
      }
    }

    if (receipts.length === 0) {
      const norm = regNo.replace(/\s+/g, '');
      receipts = apiData.customer_advance_receipts.filter(
        a => (a.vehicle_reg_no || '').toUpperCase().replace(/\s+/g, '') === norm
      );
      const ids = new Set(receipts.map(x => x.id));
      adjustments = apiData.customer_advance_adjustments.filter(a => ids.has(a.advance_receipt_id));
      refunds = apiData.customer_advance_refunds.filter(r => ids.has(r.advance_receipt_id));
    }

    const totalAvailable = receipts
      .filter(a => ['ACTIVE', 'PARTIALLY_ADJUSTED', 'PARTIALLY_REFUNDED'].includes(a.status) && Number(a.available_balance || 0) > 0)
      .reduce((sum, a) => sum + Number(a.available_balance || 0), 0);

    return sendJson(res, 200, {
      vehicle_reg_no: regNo,
      total_available: Number(totalAvailable.toFixed(2)),
      receipts,
      adjustments,
      refunds
    });
  }

  // 2. GET /api/advances/jobcard/:jcNo
  if (pathname.startsWith('/api/advances/jobcard/') && req.method === 'GET') {
    const jcNo = decodeURIComponent(pathname.replace('/api/advances/jobcard/', '').trim());
    if (!jcNo) return sendJson(res, 400, { error: 'Job Card No is required.' });

    let rows = [];
    if (pg.isAvailable()) {
      try {
        const r = await pg.query(`
          SELECT * FROM customer_advance_receipts
          WHERE job_card_no = $1 OR job_card_id = $1
          ORDER BY collected_at ASC
        `, [jcNo]);
        rows = r.rows || [];
      } catch (e) {
        console.warn('[API] JobCard advances DB error:', e.message);
      }
    }
    if (rows.length === 0) {
      rows = apiData.customer_advance_receipts.filter(a => a.job_card_no === jcNo || a.job_card_id === jcNo);
    }

    const availableSum = rows
      .filter(a => ['ACTIVE', 'PARTIALLY_ADJUSTED', 'PARTIALLY_REFUNDED'].includes(a.status))
      .reduce((sum, a) => sum + Number(a.available_balance || 0), 0);

    return sendJson(res, 200, {
      job_card_no: jcNo,
      total_available_balance: Number(availableSum.toFixed(2)),
      advances: rows
    });
  }

  // 3. GET /api/advances/outstanding-check
  if (pathname === '/api/advances/outstanding-check' && req.method === 'GET') {
    const query = parsedUrl.query || {};
    const invNo = query.invoice_no || '';
    const custCin = query.customer_cin || '';
    const netAmount = Number(query.net_amount || 0);

    let advanceAdjusted = 0;
    let writeOffTotal = 0;
    let paymentsReceived = 0;
    let availableAdvance = 0;

    if (pg.isAvailable()) {
      try {
        if (invNo) {
          const adjR = await pg.query(`SELECT COALESCE(SUM(adjusted_amount), 0) as total FROM customer_advance_adjustments WHERE invoice_no = $1`, [invNo]);
          advanceAdjusted = Number(adjR.rows[0].total || 0);

          const woR = await pg.query(`SELECT COALESCE(SUM(approved_amount), 0) as total FROM customer_write_off_requests WHERE invoice_no = $1 AND status IN ('APPROVED_POSTED', 'POSTED')`, [invNo]);
          writeOffTotal = Number(woR.rows[0].total || 0);
        }
        if (custCin) {
          const advR = await pg.query(`SELECT COALESCE(SUM(available_balance), 0) as total FROM customer_advance_receipts WHERE customer_cin = $1 AND status IN ('ACTIVE', 'PARTIALLY_ADJUSTED')`, [custCin]);
          availableAdvance = Number(advR.rows[0].total || 0);
        }
      } catch (e) {
        console.warn('[API] Outstanding check DB error:', e.message);
      }
    } else {
      if (invNo) {
        advanceAdjusted = apiData.customer_advance_adjustments
          .filter(a => a.invoice_no === invNo)
          .reduce((sum, a) => sum + Number(a.adjusted_amount || 0), 0);
        writeOffTotal = (apiData.customer_write_off_requests || [])
          .filter(w => w.invoice_no === invNo && (w.status === 'APPROVED_POSTED' || w.status === 'POSTED'))
          .reduce((sum, w) => sum + Number(w.approved_amount || 0), 0);
      }
      if (custCin) {
        availableAdvance = apiData.customer_advance_receipts
          .filter(a => a.customer_cin === custCin && (a.status === 'ACTIVE' || a.status === 'PARTIALLY_ADJUSTED'))
          .reduce((sum, a) => sum + Number(a.available_balance || 0), 0);
      }
    }

    const effectiveOutstanding = Math.max(0, netAmount - paymentsReceived - advanceAdjusted - writeOffTotal);
    const canAutoSettle = availableAdvance >= effectiveOutstanding;

    return sendJson(res, 200, {
      invoice_no: invNo,
      customer_cin: custCin,
      net_amount: netAmount,
      payments_received: paymentsReceived,
      advance_adjusted: Number(advanceAdjusted.toFixed(2)),
      write_off_total: Number(writeOffTotal.toFixed(2)),
      effective_outstanding: Number(effectiveOutstanding.toFixed(2)),
      available_advance: Number(availableAdvance.toFixed(2)),
      can_auto_settle: canAutoSettle
    });
  }

  // 4. POST /api/advances/adjust (Atomic FIFO Adjustment)
  if (pathname === '/api/advances/adjust' && req.method === 'POST') {
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

      const custCin = (body.customer_cin || '').trim();
      const invId = body.invoice_id || body.invoice_no;
      const invNo = (body.invoice_no || body.invoice_id || '').trim();
      const jcNo = body.job_card_no || '';
      const vehicleRegNo = (body.vehicle_reg_no || '').trim().toUpperCase();
      const selectedReceiptIds = Array.isArray(body.selected_receipt_ids) ? body.selected_receipt_ids : null;
      const amountToAdjust = Number(body.amount_to_adjust || 0);
      const adjustedBy = body.adjusted_by || 'Cashier';

      if ((!custCin && !vehicleRegNo && !selectedReceiptIds) || !invNo || amountToAdjust <= 0) {
        return sendJson(res, 400, { error: 'Customer CIN / Vehicle Reg No, Invoice No, and positive amount_to_adjust are mandatory.' });
      }

      if (pg.isAvailable()) {
        const client = await pg.pool.connect();
        try {
          await client.query('BEGIN');

          // Row-level lock on active advance receipts (filtered by selected IDs, vehicle, or customer)
          let selSql = `
            SELECT * FROM customer_advance_receipts
            WHERE available_balance > 0 AND status IN ('ACTIVE', 'PARTIALLY_ADJUSTED', 'PARTIALLY_REFUNDED')
          `;
          const selParams = [];
          if (selectedReceiptIds && selectedReceiptIds.length > 0) {
            selParams.push(selectedReceiptIds);
            selSql += ` AND id = ANY($${selParams.length})`;
          } else if (vehicleRegNo) {
            selParams.push(vehicleRegNo);
            selSql += ` AND UPPER(REPLACE(vehicle_reg_no, ' ', '')) = REPLACE($${selParams.length}, ' ', '')`;
          } else {
            selParams.push(custCin);
            selSql += ` AND customer_cin = $${selParams.length}`;
          }
          selSql += ` ORDER BY collected_at ASC FOR UPDATE`;

          const selRes = await client.query(selSql, selParams);

          const availableReceipts = selRes.rows || [];
          const totalAvail = availableReceipts.reduce((sum, r) => sum + Number(r.available_balance || 0), 0);

          if (totalAvail + 0.01 < amountToAdjust) {
            await client.query('ROLLBACK');
            return sendJson(res, 400, {
              error: `Requested adjustment (₹${amountToAdjust.toFixed(2)}) exceeds available advance balance (₹${totalAvail.toFixed(2)}).`
            });
          }

          let remaining = amountToAdjust;
          const adjustmentsMade = [];
          let loopIndex = 0;

          for (const rec of availableReceipts) {
            if (remaining <= 0.001) break;

            const avail = Number(rec.available_balance);
            const deduct = Math.min(avail, remaining);
            const balAfter = Math.max(0, avail - deduct);
            const adjAfter = Number(rec.adjusted_amount) + deduct;
            const newStatus = balAfter <= 0.01 ? 'FULLY_ADJUSTED' : 'PARTIALLY_ADJUSTED';

            const voucherNo = await getNextAdvanceSequence('ADV-ADJ', loopIndex);
            loopIndex++;
            const adjId = `ADJ-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

            // 1. Update advance receipt
            await client.query(`
              UPDATE customer_advance_receipts
              SET available_balance = $1, adjusted_amount = $2, status = $3, updated_at = NOW()
              WHERE id = $4
            `, [balAfter, adjAfter, newStatus, rec.id]);

            // 2. Insert into customer_advance_adjustments
            await client.query(`
              INSERT INTO customer_advance_adjustments (
                id, adjustment_voucher_no, advance_receipt_id, receipt_no,
                invoice_id, invoice_no, job_card_no, customer_cin,
                adjusted_amount, balance_before, balance_after,
                adjusted_by, adjusted_at
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
            `, [
              adjId, voucherNo, rec.id, rec.receipt_no,
              invId, invNo, jcNo, custCin,
              deduct, avail, balAfter,
              adjustedBy
            ]);

            adjustmentsMade.push({
              voucher_no: voucherNo,
              receipt_no: rec.receipt_no,
              deducted: deduct,
              remaining_on_receipt: balAfter
            });

            remaining -= deduct;
          }

          await client.query('COMMIT');
          return sendJson(res, 200, {
            invoice_no: invNo,
            customer_cin: custCin,
            total_adjusted: Number(amountToAdjust.toFixed(2)),
            adjustments: adjustmentsMade
          });
        } catch (e) {
          await client.query('ROLLBACK');
          console.error('[API] Advance adjust transaction error:', e.message);
          return sendJson(res, 500, { error: 'Failed to process advance adjustment transaction: ' + e.message });
        } finally {
          client.release();
        }
      } else {
        // In-memory fallback
        const normVeh = vehicleRegNo ? vehicleRegNo.replace(/\s+/g, '') : '';
        const matching = apiData.customer_advance_receipts
          .filter(a => {
            if (Number(a.available_balance || 0) <= 0) return false;
            if (!['ACTIVE', 'PARTIALLY_ADJUSTED', 'PARTIALLY_REFUNDED'].includes(a.status)) return false;
            if (selectedReceiptIds && selectedReceiptIds.length > 0) return selectedReceiptIds.includes(a.id);
            if (normVeh) return (a.vehicle_reg_no || '').toUpperCase().replace(/\s+/g, '') === normVeh;
            return a.customer_cin === custCin;
          })
          .sort((a, b) => new Date(a.collected_at) - new Date(b.collected_at));

        const totalAvail = matching.reduce((sum, r) => sum + Number(r.available_balance || 0), 0);
        if (totalAvail + 0.01 < amountToAdjust) {
          return sendJson(res, 400, {
            error: `Requested adjustment (₹${amountToAdjust.toFixed(2)}) exceeds available advance balance (₹${totalAvail.toFixed(2)}).`
          });
        }

        let remaining = amountToAdjust;
        const adjustmentsMade = [];

        for (const rec of matching) {
          if (remaining <= 0.001) break;

          const avail = Number(rec.available_balance);
          const deduct = Math.min(avail, remaining);
          const balAfter = Math.max(0, avail - deduct);
          const adjAfter = Number(rec.adjusted_amount || 0) + deduct;
          const newStatus = balAfter <= 0.01 ? 'FULLY_ADJUSTED' : 'PARTIALLY_ADJUSTED';

          const voucherNo = await getNextAdvanceSequence('ADV-ADJ');
          const adjId = `ADJ-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

          rec.available_balance = balAfter;
          rec.adjusted_amount = adjAfter;
          rec.status = newStatus;
          rec.updated_at = new Date().toISOString();

          const adjRec = {
            id: adjId,
            adjustment_voucher_no: voucherNo,
            advance_receipt_id: rec.id,
            receipt_no: rec.receipt_no,
            invoice_id: invId,
            invoice_no: invNo,
            job_card_no: jcNo,
            customer_cin: custCin,
            adjusted_amount: deduct,
            balance_before: avail,
            balance_after: balAfter,
            adjusted_by: adjustedBy,
            adjusted_at: new Date().toISOString()
          };
          apiData.customer_advance_adjustments.push(adjRec);

          adjustmentsMade.push({
            voucher_no: voucherNo,
            receipt_no: rec.receipt_no,
            deducted: deduct,
            remaining_on_receipt: balAfter
          });

          remaining -= deduct;
        }

        return sendJson(res, 200, {
          invoice_no: invNo,
          customer_cin: custCin,
          total_adjusted: Number(amountToAdjust.toFixed(2)),
          adjustments: adjustmentsMade
        });
      }
    });
  }

  // 5. /api/advances (GET list, POST create)
  if (pathname === '/api/advances' || pathname.startsWith('/api/advances/')) {
    // POST /api/advances/:id/cancel
    if (req.method === 'POST' && pathname.endsWith('/cancel')) {
      const advId = pathname.replace('/api/advances/', '').replace('/cancel', '');
      return parseBody(req, async (err, body) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

        let rec = null;
        if (pg.isAvailable()) {
          try {
            const r = await pg.query('SELECT * FROM customer_advance_receipts WHERE id = $1', [advId]);
            rec = r.rows[0];
          } catch (_) {}
        } else {
          rec = apiData.customer_advance_receipts.find(a => a.id === advId);
        }

        if (!rec) return sendJson(res, 404, { error: 'Advance receipt not found.' });

        if (Number(rec.adjusted_amount || 0) > 0.01) {
          return sendJson(res, 400, { error: 'Cannot cancel an advance receipt that has already been partially or fully adjusted.' });
        }
        if (rec.status === 'CANCELLED') {
          return sendJson(res, 400, { error: 'Receipt is already cancelled.' });
        }

        const reason = (body.cancellation_reason || '').trim();
        const cancelledBy = (body.cancelled_by || 'Manager').trim();
        if (!reason || reason.length < 5) {
          return sendJson(res, 400, { error: 'A valid cancellation reason (minimum 5 characters) is mandatory.' });
        }

        const nowIso = new Date().toISOString();
        rec.status = 'CANCELLED';
        rec.available_balance = 0.00;
        rec.cancellation_reason = reason;
        rec.cancelled_by = cancelledBy;
        rec.cancelled_at = nowIso;
        rec.updated_at = nowIso;

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE customer_advance_receipts
              SET status = 'CANCELLED', available_balance = 0.00, cancellation_reason = $1, cancelled_by = $2, cancelled_at = NOW(), updated_at = NOW()
              WHERE id = $3
            `, [reason, cancelledBy, advId]);
          } catch (e) {
            console.warn('[API] Cancel advance DB error:', e.message);
          }
        }

        return sendJson(res, 200, rec);
      });
    }

    // POST /api/handover-recoveries/:id/write-off
    if (req.method === 'POST' && isWriteOff) {
      return parseBody(req, async (err, body) => {
        let rec = apiData.vehicle_handover_recoveries.find(r => r.id === recoveryId);
        if (!rec && pg.isAvailable()) {
          try {
            const dbR = await pg.query('SELECT * FROM vehicle_handover_recoveries WHERE id = $1', [recoveryId]);
            if (dbR.rows && dbR.rows[0]) rec = dbR.rows[0];
          } catch (_) {}
        }
        if (!rec) return sendJson(res, 404, { error: 'Recovery record not found.' });

        const woAmount = Math.min(Number(rec.current_balance) || 0, Math.max(0, Number(body && body.amount) || 0));
        const reason = (body && body.reason ? String(body.reason) : 'Bad Debt / Write-Off').trim();
        const approvedBy = (body && body.approved_by) || 'Owner';
        const nowIso = new Date().toISOString();

        rec.write_off_amount = (Number(rec.write_off_amount) || 0) + woAmount;
        rec.current_balance = Math.max(0, Math.round(((Number(rec.current_balance) || 0) - woAmount) * 100) / 100);
        rec.recovery_status = rec.current_balance <= 0.01 ? 'WRITTEN_OFF' : 'PARTIALLY_RECOVERED';
        if (rec.recovery_status === 'WRITTEN_OFF') rec.aging_bucket = 'Written Off';
        rec.write_off_reason = reason;
        rec.written_off_by = approvedBy;
        rec.written_off_at = nowIso;
        rec.followup_notes = (rec.followup_notes ? rec.followup_notes + '\n' : '') + `[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`;
        rec.updated_at = nowIso;

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE vehicle_handover_recoveries
              SET current_balance = GREATEST(0, current_balance - $1),
                  recovery_status = CASE WHEN current_balance - $1 <= 0.01 THEN 'WRITTEN_OFF' ELSE recovery_status END,
                  aging_bucket = CASE WHEN current_balance - $1 <= 0.01 THEN 'Written Off' ELSE aging_bucket END,
                  followup_notes = COALESCE(followup_notes, '') || $2,
                  updated_at = NOW()
              WHERE id = $3
            `, [woAmount, `\n[Written off ₹${woAmount.toFixed(2)} by ${approvedBy}: ${reason}]`, recoveryId]);
          } catch (_) {}
        }
        return sendJson(res, 200, rec);
      });
    }

    // POST /api/advances/:id/refund (Immediate Refund Processing by Billing User/Cashier)
    if (req.method === 'POST' && pathname.endsWith('/refund')) {
      const advId = pathname.replace('/api/advances/', '').replace('/refund', '');
      return parseBody(req, async (err, body) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

        let rec = null;
        if (pg.isAvailable()) {
          try {
            const r = await pg.query('SELECT * FROM customer_advance_receipts WHERE id = $1', [advId]);
            rec = r.rows[0];
          } catch (_) {}
        }
        if (!rec) {
          rec = apiData.customer_advance_receipts.find(a => a.id === advId);
        }

        if (!rec) return sendJson(res, 404, { error: 'Advance receipt not found.' });

        const avail = Number(rec.available_balance || 0);
        const refundAmt = Number(body.refund_amount !== undefined ? body.refund_amount : avail);
        const fee = Number(body.cancellation_fee || 0);
        const netRefund = Math.max(0, Number((refundAmt - fee).toFixed(2)));

        if (refundAmt <= 0) return sendJson(res, 400, { error: 'Refund amount must be greater than zero.' });
        if (refundAmt > avail + 0.01) {
          return sendJson(res, 400, { error: `Refund amount (₹${refundAmt.toFixed(2)}) exceeds available balance (₹${avail.toFixed(2)}).` });
        }

        const reason = (body.reason || 'Excess advance refund').trim();
        const refundMode = body.refund_mode || rec.payment_mode || 'Cash';
        const processedBy = body.processed_by || body.requested_by || 'Cashier';
        const refundVoucherNo = await getNextAdvanceSequence('REF');
        const refundId = `REF-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const balAfter = Math.max(0, Number((avail - refundAmt).toFixed(2)));
        const totalRefunded = Number((Number(rec.refunded_amount || 0) + refundAmt).toFixed(2));
        const newStatus = balAfter <= 0.01 ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        const nowIso = new Date().toISOString();

        const refundObj = {
          id: refundId,
          refund_voucher_no: refundVoucherNo,
          advance_receipt_id: rec.id,
          receipt_no: rec.receipt_no,
          vehicle_reg_no: rec.vehicle_reg_no || '',
          job_card_no: rec.job_card_no || '',
          customer_cin: rec.customer_cin,
          customer_name: rec.customer_name,
          refund_amount: refundAmt,
          cancellation_fee: fee,
          net_refund_paid: netRefund,
          refund_mode: refundMode,
          original_payment_mode: rec.payment_mode,
          refund_ref: body.refund_ref || '',
          reason: reason,
          status: 'PROCESSED',
          requested_by: processedBy,
          requested_at: nowIso,
          approved_by: processedBy,
          approved_at: nowIso
        };

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              INSERT INTO customer_advance_refunds (
                id, refund_voucher_no, advance_receipt_id, receipt_no,
                customer_cin, customer_name, refund_amount, cancellation_fee, net_refund_paid,
                refund_mode, original_payment_mode, refund_ref, reason,
                status, requested_by, requested_at, approved_by, approved_at
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PROCESSED', $14, NOW(), $14, NOW())
            `, [
              refundId, refundVoucherNo, rec.id, rec.receipt_no,
              rec.customer_cin, rec.customer_name, refundAmt, fee, netRefund,
              refundMode, rec.payment_mode, body.refund_ref || '', reason,
              processedBy
            ]);

            await pg.query(`
              UPDATE customer_advance_receipts
              SET available_balance = $1, refunded_amount = $2, status = $3, updated_at = NOW()
              WHERE id = $4
            `, [balAfter, totalRefunded, newStatus, rec.id]);
          } catch (e) {
            console.error('[API] Immediate refund DB error:', e.message);
          }
        }

        rec.available_balance = balAfter;
        rec.refunded_amount = totalRefunded;
        rec.status = newStatus;
        rec.updated_at = nowIso;
        apiData.customer_advance_refunds.push(refundObj);

        return sendJson(res, 201, {
          ...refundObj,
          receipt_available_balance: balAfter,
          receipt_status: newStatus
        });
      });
    }

    // POST /api/advances/:id/refund-request
    if (req.method === 'POST' && pathname.endsWith('/refund-request')) {
      const advId = pathname.replace('/api/advances/', '').replace('/refund-request', '');
      return parseBody(req, async (err, body) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

        let rec = null;
        if (pg.isAvailable()) {
          try {
            const r = await pg.query('SELECT * FROM customer_advance_receipts WHERE id = $1', [advId]);
            rec = r.rows[0];
          } catch (_) {}
        } else {
          rec = apiData.customer_advance_receipts.find(a => a.id === advId);
        }

        if (!rec) return sendJson(res, 404, { error: 'Advance receipt not found.' });

        const avail = Number(rec.available_balance || 0);
        const refundAmt = Number(body.refund_amount || avail);
        const fee = Number(body.cancellation_fee || 0);
        const netRefund = Math.max(0, refundAmt - fee);

        if (refundAmt <= 0) return sendJson(res, 400, { error: 'Refund amount must be greater than zero.' });
        if (refundAmt > avail + 0.01) {
          return sendJson(res, 400, { error: `Refund amount (₹${refundAmt.toFixed(2)}) exceeds available balance (₹${avail.toFixed(2)}).` });
        }

        const reason = (body.reason || '').trim();
        if (!reason || reason.length < 5) {
          return sendJson(res, 400, { error: 'A detailed refund reason is mandatory (minimum 5 characters).' });
        }

        const refundMode = body.refund_mode || rec.payment_mode;
        const requestedBy = body.requested_by || 'Cashier';
        const refundVoucherNo = await getNextAdvanceSequence('REF');
        const refundId = `REF-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

        const refundObj = {
          id: refundId,
          refund_voucher_no: refundVoucherNo,
          advance_receipt_id: rec.id,
          receipt_no: rec.receipt_no,
          customer_cin: rec.customer_cin,
          customer_name: rec.customer_name,
          refund_amount: refundAmt,
          cancellation_fee: fee,
          net_refund_paid: netRefund,
          refund_mode: refundMode,
          original_payment_mode: rec.payment_mode,
          refund_ref: body.refund_ref || '',
          reason: reason,
          status: 'PENDING_APPROVAL',
          requested_by: requestedBy,
          requested_at: new Date().toISOString()
        };

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              INSERT INTO customer_advance_refunds (
                id, refund_voucher_no, advance_receipt_id, receipt_no,
                customer_cin, customer_name, refund_amount, cancellation_fee, net_refund_paid,
                refund_mode, original_payment_mode, refund_ref, reason,
                status, requested_by, requested_at
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW())
            `, [
              refundId, refundVoucherNo, rec.id, rec.receipt_no,
              rec.customer_cin, rec.customer_name, refundAmt, fee, netRefund,
              refundMode, rec.payment_mode, body.refund_ref || '', reason,
              'PENDING_APPROVAL', requestedBy
            ]);

            await pg.query(`
              UPDATE customer_advance_receipts
              SET status = 'REFUND_REQUESTED', updated_at = NOW()
              WHERE id = $1
            `, [rec.id]);
          } catch (e) {
            console.error('[API] Refund request DB error:', e.message);
          }
        }

        rec.status = 'REFUND_REQUESTED';
        apiData.customer_advance_refunds.push(refundObj);

        return sendJson(res, 201, refundObj);
      });
    }

    // GET /api/advances/:id
    if (req.method === 'GET' && pathname !== '/api/advances') {
      const advId = pathname.replace('/api/advances/', '').trim();
      let rec = null;
      let adjustments = [];
      let refunds = [];

      if (pg.isAvailable()) {
        try {
          const r = await pg.query('SELECT * FROM customer_advance_receipts WHERE id = $1 OR receipt_no = $1', [advId]);
          rec = r.rows[0];
          if (rec) {
            const adjR = await pg.query('SELECT * FROM customer_advance_adjustments WHERE advance_receipt_id = $1 ORDER BY adjusted_at DESC', [rec.id]);
            adjustments = adjR.rows || [];
            const refR = await pg.query('SELECT * FROM customer_advance_refunds WHERE advance_receipt_id = $1 ORDER BY requested_at DESC', [rec.id]);
            refunds = refR.rows || [];
          }
        } catch (_) {}
      } else {
        rec = apiData.customer_advance_receipts.find(a => a.id === advId || a.receipt_no === advId);
        if (rec) {
          adjustments = apiData.customer_advance_adjustments.filter(a => a.advance_receipt_id === rec.id);
          refunds = apiData.customer_advance_refunds.filter(r => r.advance_receipt_id === rec.id);
        }
      }

      if (!rec) return sendJson(res, 404, { error: 'Advance record not found.' });
      return sendJson(res, 200, { ...rec, adjustments, refunds });
    }

    // GET /api/advances (list)
    if (req.method === 'GET' && pathname === '/api/advances') {
      const query = parsedUrl.query || {};
      let rows = [];
      if (pg.isAvailable()) {
        try {
          let sql = 'SELECT * FROM customer_advance_receipts';
          const params = [];
          const whereParts = [];

          if (query.customer_cin) {
            params.push(query.customer_cin);
            whereParts.push(`customer_cin = ${params.length}`);
          }
          if (query.status && query.status !== 'ALL') {
            params.push(query.status);
            whereParts.push(`status = ${params.length}`);
          }
          if (query.vehicle_reg_no) {
            params.push(query.vehicle_reg_no);
            whereParts.push(`vehicle_reg_no = ${params.length}`);
          }

          if (whereParts.length > 0) {
            sql += ' WHERE ' + whereParts.join(' AND ');
          }
          sql += ' ORDER BY collected_at DESC';

          const r = await pg.query(sql, params);
          rows = r.rows || [];
        } catch (e) {
          console.warn('[API] Advance list DB error:', e.message);
        }
      }
      if (rows.length === 0) {
        rows = apiData.customer_advance_receipts;
        if (query.customer_cin) rows = rows.filter(a => a.customer_cin === query.customer_cin);
        if (query.status && query.status !== 'ALL') rows = rows.filter(a => a.status === query.status);
        if (query.vehicle_reg_no) {
          const norm = query.vehicle_reg_no.toUpperCase().replace(/\s+/g, '');
          rows = rows.filter(a => (a.vehicle_reg_no || '').toUpperCase().replace(/\s+/g, '') === norm);
        }
      }
      return sendJson(res, 200, rows);
    }

    // POST /api/advances (Create new Advance Receipt)
    if (req.method === 'POST' && pathname === '/api/advances') {
      return parseBody(req, async (err, body) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

        const custName = (body.customer_name || '').trim();
        const custMobile = (body.customer_mobile || '').trim();
        const custCin = (body.customer_cin || `CIN/ADV/${Date.now()}`).trim();
        const vehReg = (body.vehicle_reg_no || '').trim();
        const amount = Number(body.total_amount || 0);
        const mode = (body.payment_mode || 'UPI').trim();
        const collectedBy = (body.collected_by || '').trim();

        if (!custName || !vehReg || amount <= 0 || !collectedBy) {
          return sendJson(res, 400, { error: 'Customer Name, Vehicle Reg No, Amount (> 0), and Collected By are mandatory.' });
        }

        if (amount > 100000) {
          return sendJson(res, 400, { error: 'Advance amount must be less than or equal to ₹1,00,000.' });
        }

        const receiptNo = await getNextAdvanceSequence('ADV');
        const advId = `ADV-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const nowIso = new Date().toISOString();

        const newAdvance = {
          id: advId,
          receipt_no: receiptNo,
          plant_id: body.plant_id || 'PLANT-01',
          customer_id: body.customer_id || null,
          customer_cin: custCin,
          customer_name: custName,
          customer_mobile: custMobile,
          vehicle_reg_no: vehReg,
          vehicle_model: body.vehicle_model || '',
          job_card_id: body.job_card_id || null,
          job_card_no: body.job_card_no || '',
          estimate_id: body.estimate_id || null,
          estimate_no: body.estimate_no || '',
          total_amount: amount,
          available_balance: amount,
          adjusted_amount: 0.00,
          refunded_amount: 0.00,
          payment_mode: mode,
          payment_ref: body.payment_ref || '',
          clearing_status: 'CLEARED',
          purpose_tag: body.purpose_tag || 'GENERAL_SERVICE',
          is_special_order_parts: Boolean(body.is_special_order_parts),
          linked_po_id: body.linked_po_id || '',
          special_part_description: body.special_part_description || '',
          status: 'ACTIVE',
          collected_by: collectedBy,
          collected_at: nowIso,
          version: 1,
          created_at: nowIso,
          updated_at: nowIso
        };

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              INSERT INTO customer_advance_receipts (
                id, receipt_no, plant_id, customer_id, customer_cin, customer_name, customer_mobile,
                vehicle_reg_no, vehicle_model, job_card_id, job_card_no, estimate_id, estimate_no,
                total_amount, available_balance, adjusted_amount, refunded_amount,
                payment_mode, payment_ref, clearing_status,
                purpose_tag, is_special_order_parts, linked_po_id, special_part_description,
                status, collected_by, collected_at, version, created_at, updated_at
              ) VALUES (
                $1, $2, $3, $4, $5, $6, $7,
                $8, $9, $10, $11, $12, $13,
                $14, $15, $16, $17,
                $18, $19, $20,
                $21, $22, $23, $24,
                $25, $26, NOW(), $27, NOW(), NOW()
              )
            `, [
              newAdvance.id, newAdvance.receipt_no, newAdvance.plant_id, newAdvance.customer_id, newAdvance.customer_cin, newAdvance.customer_name, newAdvance.customer_mobile,
              newAdvance.vehicle_reg_no, newAdvance.vehicle_model, newAdvance.job_card_id, newAdvance.job_card_no, newAdvance.estimate_id, newAdvance.estimate_no,
              newAdvance.total_amount, newAdvance.available_balance, newAdvance.adjusted_amount, newAdvance.refunded_amount,
              newAdvance.payment_mode, newAdvance.payment_ref, newAdvance.clearing_status,
              newAdvance.purpose_tag, newAdvance.is_special_order_parts, newAdvance.linked_po_id, newAdvance.special_part_description,
              newAdvance.status, newAdvance.collected_by, newAdvance.version
            ]);
          } catch (e) {
            console.error('[API] Insert advance receipt DB error:', e.message);
          }
        }

        apiData.customer_advance_receipts.push(newAdvance);
        return sendJson(res, 201, newAdvance);
      });
    }
  }

  // 6. /api/advance-refunds (GET list, POST approve, POST reject)
  if (pathname === '/api/advance-refunds' || pathname.startsWith('/api/advance-refunds/')) {
    // GET /api/advance-refunds (list)
    if (req.method === 'GET' && pathname === '/api/advance-refunds') {
      let rows = [];
      if (pg.isAvailable()) {
        try {
          const r = await pg.query('SELECT * FROM customer_advance_refunds ORDER BY requested_at DESC');
          rows = r.rows || [];
        } catch (_) {}
      }
      if (rows.length === 0) rows = apiData.customer_advance_refunds;
      return sendJson(res, 200, rows);
    }

    // POST /api/advance-refunds/:id/approve
    if (req.method === 'POST' && pathname.endsWith('/approve')) {
      const refId = pathname.replace('/api/advance-refunds/', '').replace('/approve', '');
      return parseBody(req, async (err, body) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

        let refundRec = null;
        if (pg.isAvailable()) {
          try {
            const r = await pg.query('SELECT * FROM customer_advance_refunds WHERE id = $1', [refId]);
            refundRec = r.rows[0];
          } catch (_) {}
        } else {
          refundRec = apiData.customer_advance_refunds.find(r => r.id === refId);
        }

        if (!refundRec) return sendJson(res, 404, { error: 'Refund record not found.' });
        if (refundRec.status !== 'PENDING_APPROVAL') {
          return sendJson(res, 400, { error: `Cannot approve refund in '${refundRec.status}' status.` });
        }

        const approver = (body.approved_by || 'Manager').trim();
        const requester = (refundRec.requested_by || '').trim();

        // Segregation of Duties Check: Requester cannot self-approve refund
        if (requester && approver && requester.toLowerCase() === approver.toLowerCase()) {
          return sendJson(res, 403, {
            error: 'Segregation of duties: The requester cannot approve their own advance refund request.'
          });
        }

        let advRec = null;
        if (pg.isAvailable()) {
          try {
            const rAdv = await pg.query('SELECT * FROM customer_advance_receipts WHERE id = $1', [refundRec.advance_receipt_id]);
            advRec = rAdv.rows[0];
          } catch (_) {}
        } else {
          advRec = apiData.customer_advance_receipts.find(a => a.id === refundRec.advance_receipt_id);
        }

        if (!advRec) return sendJson(res, 404, { error: 'Linked advance receipt not found.' });

        const nowIso = new Date().toISOString();
        const refundAmt = Number(refundRec.refund_amount);
        const newAvail = Math.max(0, Number(advRec.available_balance) - refundAmt);
        const newRefunded = Number(advRec.refunded_amount || 0) + refundAmt;
        const newStatus = newAvail <= 0.01 ? 'REFUNDED' : 'PARTIALLY_ADJUSTED';

        refundRec.status = 'APPROVED_PAID';
        refundRec.approved_by = approver;
        refundRec.approved_at = nowIso;

        advRec.available_balance = newAvail;
        advRec.refunded_amount = newRefunded;
        advRec.status = newStatus;
        advRec.updated_at = nowIso;

        if (pg.isAvailable()) {
          try {
            await pg.query(`
              UPDATE customer_advance_refunds
              SET status = 'APPROVED_PAID', approved_by = $1, approved_at = NOW()
              WHERE id = $2
            `, [approver, refId]);

            await pg.query(`
              UPDATE customer_advance_receipts
              SET available_balance = $1, refunded_amount = $2, status = $3, updated_at = NOW()
              WHERE id = $4
            `, [newAvail, newRefunded, newStatus, advRec.id]);
          } catch (e) {
            console.error('[API] Refund approval DB error:', e.message);
          }
        }

        return sendJson(res, 200, refundRec);
      });
    }

    // POST /api/advance-refunds/:id/reject
    if (req.method === 'POST' && pathname.endsWith('/reject')) {
      const refId = pathname.replace('/api/advance-refunds/', '').replace('/reject', '');
      return parseBody(req, async (err, body) => {
        if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

        let refundRec = null;
        if (pg.isAvailable()) {
          try {
            const r = await pg.query('SELECT * FROM customer_advance_refunds WHERE id = $1', [refId]);
            refundRec = r.rows[0];
          } catch (_) {}
        } else {
          refundRec = apiData.customer_advance_refunds.find(r => r.id === refId);
        }

        if (!refundRec) return sendJson(res, 404, { error: 'Refund record not found.' });

        const rejectionRemarks = (body.rejection_remarks || '').trim();
        if (!rejectionRemarks) return sendJson(res, 400, { error: 'Rejection remarks are mandatory.' });

        const nowIso = new Date().toISOString();
        refundRec.status = 'REJECTED';
        refundRec.rejection_remarks = rejectionRemarks;
        refundRec.approved_by = body.approved_by || 'Manager';
        refundRec.approved_at = nowIso;

        let advRec = null;
        if (pg.isAvailable()) {
          try {
            const rAdv = await pg.query('SELECT * FROM customer_advance_receipts WHERE id = $1', [refundRec.advance_receipt_id]);
            advRec = rAdv.rows[0];
          } catch (_) {}
        } else {
          advRec = apiData.customer_advance_receipts.find(a => a.id === refundRec.advance_receipt_id);
        }

        if (advRec) {
          const restoredStatus = Number(advRec.adjusted_amount || 0) > 0.01 ? 'PARTIALLY_ADJUSTED' : 'ACTIVE';
          advRec.status = restoredStatus;
          advRec.updated_at = nowIso;

          if (pg.isAvailable()) {
            try {
              await pg.query(`
                UPDATE customer_advance_refunds
                SET status = 'REJECTED', rejection_remarks = $1, approved_by = $2, approved_at = NOW()
                WHERE id = $3
              `, [rejectionRemarks, refundRec.approved_by, refId]);

              await pg.query(`
                UPDATE customer_advance_receipts
                SET status = $1, updated_at = NOW()
                WHERE id = $2
              `, [restoredStatus, advRec.id]);
            } catch (e) {
              console.error('[API] Refund reject DB error:', e.message);
            }
          }
        }

        return sendJson(res, 200, refundRec);
      });
    }
  }

  // =========================================================================
  // RETURN TO VENDOR (RTV) & PURCHASE RETURNS (BRD v1.0)
  // =========================================================================
  if (pathname.startsWith('/api/rtv')) {
    const handled = await rtvApi.handleRequest(req, res, pathname, parsedUrl);
    if (handled !== false) return;
  }

  // =========================================================================
  // HUMAN RESOURCE MANAGEMENT (HR) MODULE APIs (BRD v1.0)
  // =========================================================================
  if (pathname.startsWith('/api/hr')) {
    const handled = await hrApi.handleRequest(req, res, pathname, parsedUrl);
    if (handled !== false) return;
  }

  // =========================================================================
  // GARAGE STAFF PRODUCTIVITY & INCENTIVE ENGINE APIs
  // =========================================================================
  if (pathname.startsWith('/api/productivity')) {
    const handled = await productivityApi.handleRequest(req, res, pathname, parsedUrl);
    if (handled !== false) return;
  }

  // =========================================================================
  // OUTSTANDING BILLS & PAYMENT RECOVERY APIs
  // =========================================================================
  if (pathname.startsWith('/api/recovery')) {
    const handled = await recoveryApi.handleRequest(req, res, pathname, parsedUrl);
    if (handled !== false) return;
  }

  // =========================================================================
  // CUSTOMER FEEDBACK & REPUTATION MANAGEMENT APIs
  // =========================================================================
  if (pathname.startsWith('/api/feedback')) {
    const handled = await feedbackApi.handleRequest(req, res, pathname, parsedUrl);
    if (handled !== false) return;
  }

  // =========================================================================
  // GARAGE MARKETING, CAMPAIGNS, LEADS & BRANCH LAUNCH APIs
  // =========================================================================
  if (pathname.startsWith('/api/marketing')) {
    const handled = await marketingApi.handleRequest(req, res, pathname, parsedUrl);
    if (handled !== false) return;
  }

  // =========================================================================
  // SOCIETY CAMP, COUPON & REFERRAL MANAGEMENT APIs
  // =========================================================================
  if (pathname.startsWith('/api/society-camps')) {
    const handled = await societyCampApi.handleRequest(req, res, pathname, parsedUrl);
    if (handled !== false) return;
  }

  // =========================================================================
  // OFFER & COUPON VALIDATION RULES ENGINE APIs
  // =========================================================================
  if (pathname.startsWith('/api/offer-engine')) {
    const handled = await offerEngineApi.handleRequest(req, res, pathname, parsedUrl);
    if (handled !== false) return;
  }

  // =========================================================================
  // WORKFLOW MANAGEMENT ENGINE APIs
  // =========================================================================
  if (pathname.startsWith('/api/workflows')) {
    const handled = await workflowsApi.handleRequest(req, res, pathname, parsedUrl, {
      pg,
      apiData,
      sendJson,
      parseBody
    });
    if (handled !== false) return;
  }

  // =========================================================================
  // PURCHASE REQUISITIONS (PR) APIs
  // =========================================================================
  if (pathname.startsWith('/api/purchase-requisitions')) {
    const handled = await purchaseRequisitionsApi.handleRequest(req, res, pathname, parsedUrl, {
      pg,
      apiData,
      sendJson,
      parseBody
    });
    if (handled !== false) return;
  }

  // =========================================================================
  // INVENTORY & PROCUREMENT DATA PURGE API
  // =========================================================================
  if (pathname === '/api/inventory/purge-procurement-stock' && req.method === 'POST') {
    const emptyKeys = [
      'inventoryBalances', 'inventoryTransactions', 'itemBatches',
      'stockAdjustments', 'openingInventoryBatches',
      'stockTransfers', 'stockTransferReceipts', 'stockTransferDiscrepancies',
      'purchaseRequisitions', 'purchase_requisitions', 'purchase_requisition_items',
      'purchaseOrders', 'purchase_orders', 'purchase_order_items'
    ];
    emptyKeys.forEach(k => { apiData[k] = []; });

    if (pg.isAvailable()) {
      const pgTables = [
        'inventory_transactions',
        'inventory_balances',
        'item_batches',
        'stock_adjustments',
        'stock_transfer_items',
        'stock_transfers',
        'purchase_requisition_items',
        'purchase_requisitions',
        'purchase_order_items',
        'purchase_orders'
      ];
      for (const tbl of pgTables) {
        try {
          await pg.query(`DELETE FROM ${tbl};`);
        } catch (pgErr) {
          console.warn(`[Purge Inventory/Procurement] Skip table ${tbl}:`, pgErr.message);
        }
      }
    }
    return sendJson(res, 200, { success: true, message: 'All Stock Balance, Adjustment, Opening Balance, Transfer, PR, and PO records removed.' });
  }

  // =========================================================================
  // WORKSHOP CUSTOMER DATA PURGE API (Job Cards, Estimates, Bills, Delivery)
  // =========================================================================
  if (pathname === '/api/workshop/purge-customers' && req.method === 'POST') {
    const emptyKeys = [
      'customers', 'vehicles', 'jobCards', 'billingEstimates', 'estimates',
      'draftBills', 'finalBills', 'vehicleDeliveries', 'deliveryPasses',
      'paymentReceipts', 'payments', 'jobCardParts', 'warrantyClaims',
      'customerAdvances', 'customerAdvanceAdjustments', 'customerAdvanceRefunds',
      'customerWriteOffs', 'writeOffReversals', 'vehicleHandoverApprovals',
      'vehicleHandoverRecoveries', 'customer_advances', 'customer_advance_receipts',
      'customer_advance_adjustments', 'customer_advance_refunds', 'write_offs',
      'customer_write_off_requests', 'write_off_reversals',
      'vehicle_handover_approvals', 'vehicle_handover_recoveries'
    ];
    emptyKeys.forEach(k => { apiData[k] = []; });

    if (pg.isAvailable()) {
      const pgTables = [
        'customer_advance_adjustments',
        'customer_advance_refunds',
        'customer_advance_receipts',
        'customer_write_off_reversals',
        'customer_write_off_requests',
        'vehicle_handover_recoveries',
        'vehicle_handover_approvals',
        'customers'
      ];
      for (const tbl of pgTables) {
        try {
          await pg.query(`DELETE FROM ${tbl};`);
        } catch (pgErr) {
          console.warn(`[Purge Customers] Skip table ${tbl}:`, pgErr.message);
        }
      }
    }
    return sendJson(res, 200, { success: true, message: 'All customer and workshop transaction records removed from database.' });
  }

  // Unhandled API Route 404
  if (pathname.startsWith('/api/')) {
    return sendJson(res, 404, { error: 'API route not found', path: pathname });
  }

  // Static File Serving
  if (pathname === '/') {
    pathname = '/index.html';
  }

  const safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
  const filePath = path.join(__dirname, safePath);

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      if (!path.extname(pathname)) {
        const indexPath = path.join(__dirname, 'index.html');
        fs.readFile(indexPath, (indexErr, content) => {
          if (indexErr) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('404 Not Found');
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(content);
        });
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'File Not Found', path: pathname }));
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, { 'Content-Type': contentType });
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  });
});

server.listen(PORT, HOST, async () => {
  console.log(`====================================================================`);
  console.log(` 🏭 StockIQ - Enterprise Inventory & Supply Chain Management System`);
  console.log(` Web Server:    http://localhost:${PORT}`);
  console.log(` Health API:    http://localhost:${PORT}/api/health`);
  console.log(` DB Status API: http://localhost:${PORT}/api/db-status`);
  console.log(`--------------------------------------------------------------------`);

  const pgStatus = await pg.testConnection();
  if (pgStatus.connected) {
    console.log(` 🐘 PostgreSQL:  CONNECTED to [${pgStatus.database}] on ${pg.poolConfig.host}:${pg.poolConfig.port}`);
    console.log(`                 Version: ${pgStatus.version.split(' ')[0]} ${pgStatus.version.split(' ')[1]}`);
    await ensureStorageHierarchyTables();
    await ensureFacilitySchema();
    await ensureUserMasterHrColumns();
    await hrApi.ensureHrTables();
  } else {
    console.log(` 💡 PostgreSQL:  OFFLINE (Using in-memory & browser storage fallback)`);
    console.log(`                 To connect live PostgreSQL:`);
    console.log(`                 1. Start PostgreSQL on ${pg.poolConfig.host}:${pg.poolConfig.port}`);
    console.log(`                 2. Run: npm run db:init`);
  }
  console.log(`====================================================================`);
});
