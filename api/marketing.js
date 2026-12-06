/* ==========================================================================
   ENTERPRISE ISCM - GARAGE MARKETING, CAMPAIGNS, LEADS & BRANCH LAUNCH API
   Covers:
   - Consent Manager & Suppression
   - Campaigns with Holdout Group Uplift & Incremental ROI
   - Capped Offers (First 100 Bikes / 7 per day)
   - Field Camps (Written Permission + Measured Health Cards) & Leads CRM
   - Fleet Agreements
   - Random Referral Codes & Append-Only Wallet Ledger
   ========================================================================== */

const pg = require('../database/pg');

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

function generateRandomCode(len = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

let _mktTablesEnsured = false;
async function ensureMarketingTables() {
  if (_mktTablesEnsured) return;
  try {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS marketing_config (
        id VARCHAR(30) PRIMARY KEY DEFAULT 'DEFAULT',
        require_marketing_consent BOOLEAN NOT NULL DEFAULT TRUE,
        max_marketing_messages_per_30_days INT NOT NULL DEFAULT 3,
        default_holdout_percent INT NOT NULL DEFAULT 10,
        pause_if_bay_util_above_pct INT NOT NULL DEFAULT 85,
        wallet_credit_expiry_days INT NOT NULL DEFAULT 180,
        max_wallet_share_of_bill_pct INT NOT NULL DEFAULT 30,
        referral_friend_discount NUMERIC(10,2) NOT NULL DEFAULT 100,
        referral_referrer_reward NUMERIC(10,2) NOT NULL DEFAULT 100,
        launch_max_total_redemptions INT NOT NULL DEFAULT 100,
        launch_max_redemptions_per_day INT NOT NULL DEFAULT 7,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      INSERT INTO marketing_config (id) VALUES ('DEFAULT') ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS customer_consents (
        id VARCHAR(60) PRIMARY KEY,
        customer_id VARCHAR(60) NOT NULL,
        customer_name VARCHAR(150),
        customer_phone VARCHAR(30),
        channel VARCHAR(20) NOT NULL DEFAULT 'WHATSAPP',
        purpose VARCHAR(30) NOT NULL DEFAULT 'MARKETING',
        granted BOOLEAN NOT NULL DEFAULT TRUE,
        source VARCHAR(40) NOT NULL DEFAULT 'JOB_CARD_FORM',
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS marketing_offers (
        id VARCHAR(60) PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        discount_type VARCHAR(20) NOT NULL DEFAULT 'FIXED_PRICE',
        discount_value NUMERIC(10,2) DEFAULT 299,
        min_bill_amount NUMERIC(10,2) DEFAULT 0,
        generic_code VARCHAR(30) UNIQUE,
        max_redemptions INT DEFAULT 100,
        daily_cap INT DEFAULT 7,
        redemptions_used INT DEFAULT 0,
        valid_from DATE NOT NULL,
        valid_until DATE NOT NULL,
        branch_id VARCHAR(50),
        terms TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS campaigns (
        id VARCHAR(60) PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        objective VARCHAR(200),
        channel VARCHAR(30) NOT NULL DEFAULT 'WHATSAPP',
        target_branch_id VARCHAR(50),
        offer_id VARCHAR(60),
        status VARCHAR(30) NOT NULL DEFAULT 'RUNNING',
        holdout_percent SMALLINT NOT NULL DEFAULT 10,
        audience_total INT DEFAULT 0,
        messaged_count INT DEFAULT 0,
        delivered_count INT DEFAULT 0,
        holdout_count INT DEFAULT 0,
        messaged_visits INT DEFAULT 0,
        holdout_visits INT DEFAULT 0,
        avg_revenue_per_visit NUMERIC(10,2) DEFAULT 935,
        gross_margin_pct NUMERIC(5,2) DEFAULT 45,
        budget_amount NUMERIC(12,2) DEFAULT 0,
        actual_cost NUMERIC(12,2) DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS field_activities (
        id VARCHAR(60) PRIMARY KEY,
        branch_id VARCHAR(50) NOT NULL DEFAULT 'PLANT-02',
        activity_type VARCHAR(30) NOT NULL DEFAULT 'SOCIETY_CAMP',
        location_name VARCHAR(200) NOT NULL,
        pincode VARCHAR(10),
        permission_obtained BOOLEAN NOT NULL DEFAULT FALSE,
        permission_ref TEXT,
        activity_date DATE NOT NULL,
        bikes_checked INT DEFAULT 0,
        leads_captured INT DEFAULT 0,
        cost_amount NUMERIC(10,2) DEFAULT 0,
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS marketing_leads (
        id VARCHAR(60) PRIMARY KEY,
        source VARCHAR(30) NOT NULL DEFAULT 'SOCIETY_CAMP',
        target_branch_id VARCHAR(50) DEFAULT 'PLANT-02',
        name VARCHAR(150) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        vehicle_reg_no VARCHAR(20),
        vehicle_model VARCHAR(80),
        pincode VARCHAR(10),
        marketing_consent BOOLEAN NOT NULL DEFAULT TRUE,
        status VARCHAR(20) NOT NULL DEFAULT 'NEW',
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fleet_agreements (
        id VARCHAR(60) PRIMARY KEY,
        customer_name VARCHAR(150) NOT NULL,
        billing_model VARCHAR(30) NOT NULL DEFAULT 'MONTHLY_CREDIT',
        labor_discount_percent NUMERIC(4,1) DEFAULT 15,
        parts_discount_percent NUMERIC(4,1) DEFAULT 5,
        priority_target_minutes INT DEFAULT 30,
        max_priority_bikes_per_day INT DEFAULT 10,
        gst_number VARCHAR(20),
        valid_from DATE NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS referral_codes (
        customer_id VARCHAR(60) PRIMARY KEY,
        customer_name VARCHAR(150),
        code VARCHAR(16) UNIQUE NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS wallet_ledger (
        id VARCHAR(60) PRIMARY KEY,
        customer_id VARCHAR(60) NOT NULL,
        customer_name VARCHAR(150),
        entry_type VARCHAR(30) NOT NULL,
        amount NUMERIC(10,2) NOT NULL,
        expires_at DATE,
        note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const cnt = await pg.query('SELECT COUNT(*)::int AS c FROM campaigns');
    if (Number(cnt.rows[0]?.c || 0) === 0) {
      const today = new Date().toISOString().split('T')[0];
      const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
      const expDate = new Date(Date.now() + 180 * 86400000).toISOString().split('T')[0];

      await pg.query(`
        INSERT INTO marketing_offers (id, name, discount_type, discount_value, min_bill_amount, generic_code, max_redemptions, daily_cap, redemptions_used, valid_from, valid_until, branch_id, terms)
        VALUES
          ('OFF-B2-299', 'Branch 2 Launch: General Service Labor + Foam Wash @ ₹299', 'FIXED_PRICE', 299, 0, 'B2OPEN299', 100, 7, 18, $1, $2, 'PLANT-02', 'Parts & Engine Oil extra. One per vehicle. Max 7 bikes/day.'),
          ('OFF-B3-100', 'Branch 3 Pre-Launch: First 100 Bikes Free Engine Oil Top-Up', 'FREE_ITEM', 180, 500, 'B3FIRST100', 100, 7, 0, $1, $2, 'PLANT-03', 'Valid for first 100 booked slots. Daily cap 7 bikes.')
        ON CONFLICT (id) DO NOTHING
      `, [today, nextMonth]);

      await pg.query(`
        INSERT INTO campaigns (id, name, objective, channel, target_branch_id, offer_id, status, holdout_percent, audience_total, messaged_count, delivered_count, holdout_count, messaged_visits, holdout_visits, avg_revenue_per_visit, gross_margin_pct, budget_amount, actual_cost)
        VALUES
          ('CMP-B2-LAUNCH', 'Branch 2 Launch - Existing Customers Near Kothrud', 'Drive repeat visits to Branch 2 with 10% holdout', 'WHATSAPP', 'PLANT-02', 'OFF-B2-299', 'COMPLETED', 10, 500, 450, 418, 50, 52, 3, 935, 45, 2000, 1500)
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO field_activities (id, branch_id, activity_type, location_name, pincode, permission_obtained, permission_ref, activity_date, bikes_checked, leads_captured, cost_amount, notes)
        VALUES
          ('FA-CAMP-01', 'PLANT-02', 'SOCIETY_CAMP', 'Kothrud Woodland Society 10-Point Health Camp', '411038', TRUE, 'Society Chairman Letter #WS-2026-14', $1, 38, 24, 1200, 'Measured brake wear & tyre pressure; no on-site oil draining')
        ON CONFLICT (id) DO NOTHING
      `, [today]);

      await pg.query(`
        INSERT INTO marketing_leads (id, source, target_branch_id, name, phone, vehicle_reg_no, vehicle_model, pincode, marketing_consent, status, notes)
        VALUES
          ('LD-SEED-1', 'SOCIETY_CAMP', 'PLANT-02', 'Rohan Kulkarni', '9822055443', 'MH12PQ4521', 'Honda Activa 6G', '411038', TRUE, 'BOOKED', 'Measured brake lining 1.4mm (Red alert)'),
          ('LD-SEED-2', 'GOOGLE_PROFILE', 'PLANT-02', 'Sneha Joshi', '9890122334', 'MH14AB7788', 'TVS Jupiter', '411038', TRUE, 'CONVERTED', 'Clicked Google Maps booking link')
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO fleet_agreements (id, customer_name, billing_model, labor_discount_percent, parts_discount_percent, priority_target_minutes, max_priority_bikes_per_day, gst_number, valid_from)
        VALUES
          ('FLT-SEED-1', 'Kothrud Local Delivery Hub Fleet', 'MONTHLY_CREDIT', 15, 5, 30, 8, '27AABCF1234K1Z2', $1)
        ON CONFLICT (id) DO NOTHING
      `, [today]);

      await pg.query(`
        INSERT INTO customer_consents (id, customer_id, customer_name, customer_phone, channel, purpose, granted, source)
        VALUES
          ('CON-SEED-1', 'CUST-01', 'Snehal Patil', '9874534533', 'WHATSAPP', 'MARKETING', TRUE, 'JOB_CARD_FORM'),
          ('CON-SEED-2', 'CUST-02', 'Rahul Jadhav', '9822011223', 'WHATSAPP', 'MARKETING', TRUE, 'QR_FORM')
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO referral_codes (customer_id, customer_name, code)
        VALUES ('CUST-01', 'Snehal Patil', 'K7Q2M9XD')
        ON CONFLICT (customer_id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO wallet_ledger (id, customer_id, customer_name, entry_type, amount, expires_at, note)
        VALUES ('WAL-SEED-1', 'CUST-01', 'Snehal Patil', 'REFERRAL_REWARD', 100, $1, 'Friend paid first invoice INV-G1-1042')
        ON CONFLICT (id) DO NOTHING
      `, [expDate]);
    }
    _mktTablesEnsured = true;
  } catch (e) {
    console.warn('[Marketing ensureTables Warn]', e.message);
  }
}

async function handleRequest(req, res, pathname, parsedUrl) {
  if (!pathname.startsWith('/api/marketing')) return false;
  await ensureMarketingTables();

  // 1. GET /api/marketing/dashboard
  if (req.method === 'GET' && pathname === '/api/marketing/dashboard') {
    try {
      const cfg = (await pg.query("SELECT * FROM marketing_config WHERE id = 'DEFAULT'")).rows[0] || {};
      const offers = (await pg.query('SELECT * FROM marketing_offers ORDER BY created_at DESC')).rows;
      const camps = (await pg.query('SELECT * FROM campaigns ORDER BY created_at DESC')).rows;
      const fieldActs = (await pg.query('SELECT * FROM field_activities ORDER BY activity_date DESC')).rows;
      const leads = (await pg.query('SELECT * FROM marketing_leads ORDER BY created_at DESC')).rows;
      const fleets = (await pg.query('SELECT * FROM fleet_agreements ORDER BY created_at DESC')).rows;
      const consents = (await pg.query('SELECT * FROM customer_consents ORDER BY captured_at DESC LIMIT 50')).rows;
      const referrals = (await pg.query('SELECT * FROM referral_codes ORDER BY created_at DESC')).rows;
      const wallet = (await pg.query('SELECT * FROM wallet_ledger ORDER BY created_at DESC LIMIT 50')).rows;

      // Enrich campaigns with Holdout Uplift & Incremental ROI
      const enrichedCampaigns = camps.map(c => {
        const msgRate = c.messaged_count > 0 ? (c.messaged_visits / c.messaged_count) : 0;
        const holdRate = c.holdout_count > 0 ? (c.holdout_visits / c.holdout_count) : 0;
        const uplift = Math.max(0, msgRate - holdRate);
        const incVisits = Math.round(c.messaged_count * uplift);
        const incRev = Math.round(incVisits * Number(c.avg_revenue_per_visit || 0));
        const incMargin = Math.round(incRev * (Number(c.gross_margin_pct || 45) / 100));
        const cost = Number(c.actual_cost || c.budget_amount || 1);
        const netReturn = incMargin - cost;
        const roi = cost > 0 ? Math.round((netReturn / cost) * 10) / 10 : 0;
        return {
          ...c,
          messaged_visit_rate_pct: Math.round(msgRate * 1000) / 10,
          holdout_visit_rate_pct: Math.round(holdRate * 1000) / 10,
          uplift_pct: Math.round(uplift * 1000) / 10,
          incremental_visits: incVisits,
          incremental_revenue: incRev,
          incremental_margin: incMargin,
          net_return: netReturn,
          roi_x: roi
        };
      });

      return sendJson(res, 200, {
        config: cfg,
        campaigns: enrichedCampaigns,
        offers,
        field_activities: fieldActs,
        leads,
        fleets,
        referrals,
        wallet_ledger: wallet,
        consents
      });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 2. POST /api/marketing/campaigns
  if (req.method === 'POST' && pathname === '/api/marketing/campaigns') {
    return parseBody(req, async (err, body) => {
      try {
        if (!body.name) return sendJson(res, 400, { error: 'Campaign name is required.' });
        const id = 'CMP-' + Date.now();
        const aud = Math.max(10, Number(body.audience_total || 100));
        const holdPct = Math.min(50, Math.max(0, Number(body.holdout_percent ?? 10)));
        const holdCnt = Math.round(aud * (holdPct / 100));
        const msgCnt = aud - holdCnt;
        await pg.query(`
          INSERT INTO campaigns (id, name, objective, channel, target_branch_id, status, holdout_percent, audience_total, messaged_count, delivered_count, holdout_count, budget_amount, actual_cost)
          VALUES ($1,$2,$3,$4,$5,'RUNNING',$6,$7,$8,$8,$9,$10,$10)
        `, [id, body.name, body.objective || 'Branch Growth', body.channel || 'WHATSAPP', body.target_branch_id || 'PLANT-02', holdPct, aud, msgCnt, holdCnt, Number(body.budget_amount || 1000)]);
        return sendJson(res, 201, { message: `Campaign "${body.name}" launched with ${holdPct}% holdout (${holdCnt} held out).`, id });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 3. POST /api/marketing/field-activities (Enforces written permission!)
  if (req.method === 'POST' && pathname === '/api/marketing/field-activities') {
    return parseBody(req, async (err, body) => {
      try {
        if (!body.location_name) return sendJson(res, 400, { error: 'Location name is required.' });
        if (!body.permission_obtained || !body.permission_ref) {
          return sendJson(res, 400, { error: 'Governance Rule: Written society/building permission reference is mandatory before logging a field camp.' });
        }
        const id = 'FA-' + Date.now();
        await pg.query(`
          INSERT INTO field_activities (id, branch_id, activity_type, location_name, pincode, permission_obtained, permission_ref, activity_date, bikes_checked, leads_captured, cost_amount, notes)
          VALUES ($1,$2,$3,$4,$5,TRUE,$6,$7,$8,$9,$10,$11)
        `, [id, body.branch_id || 'PLANT-02', body.activity_type || 'SOCIETY_CAMP', body.location_name, body.pincode || '411038', body.permission_ref, body.activity_date || new Date().toISOString().split('T')[0], Number(body.bikes_checked || 0), Number(body.leads_captured || 0), Number(body.cost_amount || 0), body.notes || null]);
        return sendJson(res, 201, { message: `Field activity "${body.location_name}" logged with permission ${body.permission_ref}.`, id });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 4. POST /api/marketing/leads
  if (req.method === 'POST' && pathname === '/api/marketing/leads') {
    return parseBody(req, async (err, body) => {
      try {
        if (!body.name || !body.phone) return sendJson(res, 400, { error: 'Name and phone are mandatory.' });
        const id = 'LD-' + Date.now();
        await pg.query(`
          INSERT INTO marketing_leads (id, source, target_branch_id, name, phone, vehicle_reg_no, vehicle_model, pincode, marketing_consent, status, notes)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'NEW',$10)
        `, [id, body.source || 'SOCIETY_CAMP', body.target_branch_id || 'PLANT-02', body.name, body.phone, body.vehicle_reg_no || null, body.vehicle_model || null, body.pincode || null, Boolean(body.marketing_consent), body.notes || null]);
        return sendJson(res, 201, { message: `Lead "${body.name}" captured (${body.source}).`, id });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 5. POST /api/marketing/referrals/generate
  if (req.method === 'POST' && pathname === '/api/marketing/referrals/generate') {
    return parseBody(req, async (err, body) => {
      try {
        const custId = body.customer_id || ('CUST-' + Date.now());
        const code = generateRandomCode(8);
        await pg.query(`
          INSERT INTO referral_codes (customer_id, customer_name, code) VALUES ($1,$2,$3)
          ON CONFLICT (customer_id) DO UPDATE SET code = EXCLUDED.code
        `, [custId, body.customer_name || 'Customer', code]);
        return sendJson(res, 201, { message: `Generated random referral code ${code}.`, code });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 6. POST /api/marketing/wallet
  if (req.method === 'POST' && pathname === '/api/marketing/wallet') {
    return parseBody(req, async (err, body) => {
      try {
        const custId = body.customer_id || 'CUST-01';
        const amt = Number(body.amount || 0);
        const type = body.entry_type || 'REFERRAL_REWARD';
        if (amt === 0) return sendJson(res, 400, { error: 'Non-zero amount required.' });
        if (type === 'REDEMPTION' && amt > 0) {
          const balRes = await pg.query('SELECT COALESCE(SUM(amount), 0) AS bal FROM wallet_ledger WHERE customer_id = $1', [custId]);
          const curBal = Number(balRes.rows[0]?.bal || 0);
          if (amt > curBal) return sendJson(res, 400, { error: `Insufficient wallet balance (₹${curBal.toFixed(2)}).` });
        }
        const signedAmt = (type === 'REDEMPTION' || type === 'EXPIRY') ? -Math.abs(amt) : Math.abs(amt);
        const expDate = new Date(Date.now() + 180 * 86400000).toISOString().split('T')[0];
        await pg.query(`
          INSERT INTO wallet_ledger (id, customer_id, customer_name, entry_type, amount, expires_at, note)
          VALUES ($1,$2,$3,$4,$5,$6,$7)
        `, ['WAL-' + Date.now(), custId, body.customer_name || custId, type, signedAmt, expDate, body.note || type]);
        return sendJson(res, 201, { message: `Wallet ledger entry (${type}: ₹${signedAmt}) posted.` });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  return false;
}

module.exports = { handleRequest };
