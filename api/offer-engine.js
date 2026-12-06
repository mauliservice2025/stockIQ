/* ==========================================================================
   ENTERPRISE ISCM - OFFER & COUPON VALIDATION ENGINE API
   Implements Part B & Part C10 of Offer & Coupon Validation Specification:
   - Versioned Offers & Maker-Checker Approval (creator != approver)
   - Personal Bound Vouchers, Tiered Flat, Percentage, Flat & Free Service
   - Atomic PostgreSQL Transaction (FOR UPDATE) Check-and-Reserve
   - Reserve -> Confirm (Redeem on Payment) / Recalculate / Release
   - Append-Only Budget Ledger (80% Alert, 100% Auto-Close)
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

function normCode(c) {
  return String(c || '').trim().toUpperCase();
}

function normReg(r) {
  return String(r || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

const CASHIER_MESSAGES = {
  NOT_FOUND: 'This code was not found. Please check it or ask the customer for the original message.',
  EXPIRED: 'This voucher has expired.',
  NOT_STARTED: 'This offer has not started yet.',
  WRONG_BRANCH: 'This voucher is not valid at the selected branch.',
  WRONG_DAY: 'This voucher is not valid on this day or time window.',
  MIN_SPEND: 'Minimum eligible spend not met. Adding eligible service may qualify.',
  ALREADY_USED: 'This voucher has already been used for this vehicle or phone.',
  NOT_ELIGIBLE: 'This customer or vehicle is not eligible for this offer.',
  IDENTITY_MISMATCH: 'This voucher was issued to a different phone or vehicle.',
  BUDGET_EXHAUSTED: 'This offer has ended. Thank you for your interest.',
  NOT_COMBINABLE: 'This offer cannot be combined with the discount already on the bill.'
};

let _engineTablesEnsured = false;
async function ensureEngineTables() {
  if (_engineTablesEnsured) return;
  try {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS promo_campaigns (
        id VARCHAR(60) PRIMARY KEY,
        campaign_code VARCHAR(40) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        campaign_type VARCHAR(30) NOT NULL DEFAULT 'CAMP',
        budget_count INT DEFAULT 100,
        budget_amount NUMERIC(12,2) DEFAULT 15000,
        start_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        end_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '60 days'),
        status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        created_by VARCHAR(80) NOT NULL,
        approved_by VARCHAR(80),
        approved_at TIMESTAMPTZ,
        CHECK (approved_by IS NULL OR approved_by <> created_by)
      );

      CREATE TABLE IF NOT EXISTS promo_offers (
        id VARCHAR(60) PRIMARY KEY,
        campaign_id VARCHAR(60) NOT NULL,
        version INT NOT NULL DEFAULT 1,
        is_current BOOLEAN NOT NULL DEFAULT TRUE,
        status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
        title VARCHAR(255) NOT NULL,
        issuance_model VARCHAR(25) NOT NULL DEFAULT 'UNIQUE_PERSONAL',
        code_prefix VARCHAR(30),
        generic_code VARCHAR(50),
        discount_type VARCHAR(20) NOT NULL DEFAULT 'FLAT_AMOUNT',
        discount_value NUMERIC(10,2) DEFAULT 150,
        tiers JSONB DEFAULT '[]',
        max_discount_per_bill NUMERIC(10,2) DEFAULT 250,
        applies_to VARCHAR(25) NOT NULL DEFAULT 'LABOUR_ONLY',
        excluded_part_categories TEXT[] DEFAULT ARRAY['Engine Oil','Batteries','Tyres'],
        margin_override_approved BOOLEAN NOT NULL DEFAULT FALSE,
        min_spend_amount NUMERIC(10,2) NOT NULL DEFAULT 500,
        min_spend_basis VARCHAR(40) NOT NULL DEFAULT 'ELIGIBLE_EX_TAX_AFTER_DISCOUNTS',
        net_floor_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
        allowed_branches TEXT[] DEFAULT ARRAY['PLANT-02'],
        allowed_days INT[] DEFAULT ARRAY[1,2,3,4],
        time_start VARCHAR(10) DEFAULT '09:00',
        time_end VARCHAR(10) DEFAULT '19:00',
        validity_days_from_issue INT DEFAULT 21,
        max_total_redemptions INT DEFAULT 100,
        max_total_discount NUMERIC(12,2) DEFAULT 15000,
        daily_cap_per_branch INT DEFAULT 8,
        stack_mode VARCHAR(15) NOT NULL DEFAULT 'EXCLUSIVE',
        priority INT NOT NULL DEFAULT 10,
        terms_text TEXT NOT NULL DEFAULT 'Valid on eligible labour before GST. One use per vehicle/phone.',
        created_by VARCHAR(80) NOT NULL,
        approved_by VARCHAR(80),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (campaign_id, version)
      );

      CREATE TABLE IF NOT EXISTS coupon_issuances (
        id VARCHAR(60) PRIMARY KEY,
        offer_id VARCHAR(60) NOT NULL,
        code VARCHAR(50) NOT NULL UNIQUE,
        customer_name VARCHAR(150),
        phone_e164 VARCHAR(20),
        vehicle_reg VARCHAR(20),
        issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        status VARCHAR(15) NOT NULL DEFAULT 'ISSUED',
        issued_by VARCHAR(80)
      );

      CREATE TABLE IF NOT EXISTS coupon_redemptions (
        id VARCHAR(60) PRIMARY KEY,
        offer_id VARCHAR(60) NOT NULL,
        offer_version INT NOT NULL DEFAULT 1,
        issuance_id VARCHAR(60),
        code VARCHAR(50) NOT NULL,
        invoice_id VARCHAR(60) NOT NULL,
        branch_id VARCHAR(50) NOT NULL,
        phone_e164 VARCHAR(20),
        vehicle_reg VARCHAR(20),
        eligible_base_amount NUMERIC(12,2) NOT NULL,
        discount_amount NUMERIC(12,2) NOT NULL CHECK (discount_amount > 0),
        status VARCHAR(15) NOT NULL,
        reserved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        redeemed_at TIMESTAMPTZ,
        released_at TIMESTAMPTZ,
        reversal_reason TEXT,
        applied_by VARCHAR(80) NOT NULL,
        rule_snapshot JSONB NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS offer_budget_ledger (
        id VARCHAR(60) PRIMARY KEY,
        offer_id VARCHAR(60) NOT NULL,
        branch_id VARCHAR(50),
        entry_type VARCHAR(15) NOT NULL,
        amount NUMERIC(12,2) NOT NULL,
        count_delta INT NOT NULL,
        redemption_id VARCHAR(60),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const cnt = await pg.query('SELECT COUNT(*)::int AS c FROM promo_offers');
    if (Number(cnt.rows[0]?.c || 0) === 0) {
      await pg.query(`
        INSERT INTO promo_campaigns (id, campaign_code, name, campaign_type, budget_count, budget_amount, status, created_by, approved_by, approved_at)
        VALUES
          ('PCMP-MEGA', 'CAMP/G2/2026-27/007', 'Megapolis Society Camp 2026', 'CAMP', 100, 15000, 'ACTIVE', 'Marketing Manager', 'Owner', NOW()),
          ('PCMP-SLOW', 'SLOW/G2/2026-27/002', 'Slow-Day Bay Filler (Tue-Wed)', 'SLOW_DAY', 60, 12000, 'ACTIVE', 'Marketing Manager', 'Owner', NOW())
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO promo_offers (
          id, campaign_id, version, is_current, status, title, issuance_model, code_prefix, generic_code,
          discount_type, discount_value, tiers, max_discount_per_bill, applies_to,
          min_spend_amount, allowed_branches, allowed_days, time_start, time_end,
          validity_days_from_issue, max_total_redemptions, max_total_discount, daily_cap_per_branch,
          terms_text, created_by, approved_by
        )
        VALUES
          (
            'POFF-MEGA-V1', 'PCMP-MEGA', 1, TRUE, 'ACTIVE',
            'Camp Health-Check Tiered Labour Voucher', 'UNIQUE_PERSONAL', 'CAMP-MEGA', NULL,
            'TIERED_FLAT', 150, '[{"min_base":500,"discount":150},{"min_base":1500,"discount":250}]'::jsonb, 250, 'LABOUR_ONLY',
            500, ARRAY['PLANT-02'], ARRAY[1,2,3,4,5,6], '09:00', '20:00',
            21, 100, 15000, 8,
            'Valid on eligible labour before GST at Branch 2. ₹150 off ₹500-₹1,499; ₹250 off ₹1,500+. One per vehicle/phone.',
            'Marketing Manager', 'Owner'
          ),
          (
            'POFF-SLOW-V1', 'PCMP-SLOW', 1, TRUE, 'ACTIVE',
            'Slow-Day 20% Off Labour (Cap ₹300)', 'GENERIC_CODE', NULL, 'SLOWDAY20',
            'PERCENTAGE', 20, '[]'::jsonb, 300, 'LABOUR_ONLY',
            500, ARRAY['PLANT-01','PLANT-02'], ARRAY[2,3], '10:00', '17:00',
            30, 60, 12000, 6,
            '20% off labour up to ₹300 on Tue & Wed (10am-5pm). Min eligible labour ₹500.',
            'Marketing Manager', 'Owner'
          )
        ON CONFLICT (id) DO NOTHING
      `);

      const exp = new Date(Date.now() + 21 * 86400000).toISOString();
      await pg.query(`
        INSERT INTO coupon_issuances (id, offer_id, code, customer_name, phone_e164, vehicle_reg, expires_at, status, issued_by)
        VALUES
          ('CISS-1', 'POFF-MEGA-V1', 'CAMP-MEGA-7K3Q', 'Rahul Sharma', '9822012345', 'MH12AB1234', $1, 'ISSUED', 'Camp App'),
          ('CISS-2', 'POFF-MEGA-V1', 'CAMP-MEGA-9M4P', 'Sneha Joshi', '9890122334', 'MH14AB7788', $1, 'ISSUED', 'Camp App')
        ON CONFLICT (id) DO NOTHING
      `, [exp]);
    }
    _engineTablesEnsured = true;
  } catch (e) {
    console.warn('[OfferEngine ensureTables Warn]', e.message);
  }
}

function computeDiscount(offer, eligibleBase) {
  let raw = 0;
  if (offer.discount_type === 'FLAT_AMOUNT') {
    raw = Number(offer.discount_value || 0);
  } else if (offer.discount_type === 'PERCENTAGE') {
    raw = eligibleBase * (Number(offer.discount_value || 0) / 100);
  } else if (offer.discount_type === 'TIERED_FLAT') {
    const tiers = Array.isArray(offer.tiers) ? offer.tiers : [];
    const matched = tiers
      .filter(t => eligibleBase >= Number(t.min_base || 0))
      .sort((a, b) => Number(b.min_base) - Number(a.min_base))[0];
    raw = matched ? Number(matched.discount || 0) : Number(offer.discount_value || 0);
  } else if (offer.discount_type === 'FREE_SERVICE') {
    raw = Number(offer.discount_value || 0);
  }
  const cap = Number(offer.max_discount_per_bill || raw || 999999);
  const floorMax = Math.max(0, eligibleBase - Number(offer.net_floor_amount || 0));
  return Math.max(0, Math.round(Math.min(raw, cap, floorMax)));
}

async function handleRequest(req, res, pathname) {
  if (!pathname.startsWith('/api/offer-engine')) return false;
  await ensureEngineTables();

  // 1. GET /api/offer-engine/dashboard
  if (req.method === 'GET' && pathname === '/api/offer-engine/dashboard') {
    try {
      const campaigns = (await pg.query('SELECT * FROM promo_campaigns ORDER BY start_at DESC')).rows;
      const offers = (await pg.query('SELECT * FROM promo_offers ORDER BY created_at DESC, version DESC')).rows;
      const issuances = (await pg.query('SELECT * FROM coupon_issuances ORDER BY issued_at DESC LIMIT 80')).rows;
      const redemptions = (await pg.query('SELECT * FROM coupon_redemptions ORDER BY reserved_at DESC LIMIT 80')).rows;
      const ledger = (await pg.query('SELECT * FROM offer_budget_ledger ORDER BY created_at DESC LIMIT 100')).rows;

      const enrichedOffers = offers.map(o => {
        const oLed = ledger.filter(l => l.offer_id === o.id);
        const usedCount = oLed.reduce((s, l) => s + Number(l.count_delta || 0), 0);
        const usedAmount = oLed.reduce((s, l) => s + Number(l.amount || 0), 0);
        const maxAmt = Number(o.max_total_discount || 0);
        const burnPct = maxAmt > 0 ? Math.round((usedAmount / maxAmt) * 100) : 0;
        return {
          ...o,
          used_count: usedCount,
          used_amount: usedAmount,
          burn_pct: burnPct,
          budget_alert_80: burnPct >= 80
        };
      });

      return sendJson(res, 200, { campaigns, offers: enrichedOffers, issuances, redemptions, ledger });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 2. POST /api/offer-engine/offers (Create Draft Offer)
  if (req.method === 'POST' && pathname === '/api/offer-engine/offers') {
    return parseBody(req, async (err, body) => {
      try {
        if (!body.title) return sendJson(res, 400, { error: 'Offer title is required.' });
        const cmpId = body.campaign_id || 'PCMP-MEGA';
        const vRes = await pg.query('SELECT COALESCE(MAX(version), 0)::int AS mv FROM promo_offers WHERE campaign_id = $1', [cmpId]);
        const nextVer = Number(vRes.rows[0]?.mv || 0) + 1;
        const id = 'POFF-' + Date.now();
        await pg.query(`
          INSERT INTO promo_offers (
            id, campaign_id, version, is_current, status, title, issuance_model, code_prefix, generic_code,
            discount_type, discount_value, tiers, max_discount_per_bill, applies_to,
            min_spend_amount, allowed_branches, allowed_days, time_start, time_end,
            max_total_redemptions, max_total_discount, daily_cap_per_branch, terms_text, created_by
          )
          VALUES ($1,$2,$3,TRUE,'PENDING_APPROVAL',$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
        `, [
          id, cmpId, nextVer, body.title, body.issuance_model || 'UNIQUE_PERSONAL',
          body.code_prefix || 'CAMP-OFF', body.generic_code ? normCode(body.generic_code) : null,
          body.discount_type || 'FLAT_AMOUNT', Number(body.discount_value || 150),
          JSON.stringify(body.tiers || []), Number(body.max_discount_per_bill || 250),
          body.applies_to || 'LABOUR_ONLY', Number(body.min_spend_amount || 500),
          body.allowed_branches || ['PLANT-02'], body.allowed_days || [1, 2, 3, 4, 5, 6],
          body.time_start || '09:00', body.time_end || '19:00',
          Number(body.max_total_redemptions || 100), Number(body.max_total_discount || 15000),
          Number(body.daily_cap_per_branch || 8),
          body.terms_text || 'Valid on eligible labour before GST.',
          body.created_by || 'Marketing Manager'
        ]);
        return sendJson(res, 201, { message: `Offer "${body.title}" (v${nextVer}) created as PENDING_APPROVAL.`, id });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 3. POST /api/offer-engine/offers/approve (Maker-Checker: creator != approver)
  if (req.method === 'POST' && pathname === '/api/offer-engine/offers/approve') {
    return parseBody(req, async (err, body) => {
      try {
        const { offer_id, approver } = body;
        const oRes = await pg.query('SELECT * FROM promo_offers WHERE id = $1', [offer_id]);
        const off = oRes.rows[0];
        if (!off) return sendJson(res, 404, { error: 'Offer not found.' });
        if (String(off.created_by).toLowerCase() === String(approver || 'Owner').toLowerCase()) {
          return sendJson(res, 403, { error: 'Maker-Checker Rule: Offer creator cannot approve their own offer.' });
        }
        await pg.query('UPDATE promo_offers SET is_current = FALSE WHERE campaign_id = $1 AND id <> $2', [off.campaign_id, off.id]);
        await pg.query("UPDATE promo_offers SET status = 'ACTIVE', approved_by = $2, is_current = TRUE WHERE id = $1", [off.id, approver || 'Owner']);
        return sendJson(res, 200, { message: `Offer "${off.title}" v${off.version} approved & activated by ${approver || 'Owner'}.` });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 4. POST /api/offer-engine/validate-reserve (12-step Atomic Validation & Reservation)
  if (req.method === 'POST' && pathname === '/api/offer-engine/validate-reserve') {
    return parseBody(req, async (err, body) => {
      const client = await pg.pool.connect();
      try {
        await client.query('BEGIN');
        const code = normCode(body.code);
        const branchId = body.branch_id || 'PLANT-02';
        const phone = String(body.phone || '').trim();
        const vehicleReg = normReg(body.vehicle_reg);
        const weekday = Number(body.weekday || 2); // 1=Mon .. 7=Sun
        const timeStr = body.time_hhmm || '14:00';
        const partsAmt = Number(body.parts_amount || 0);
        const laborAmt = Number(body.labor_amount || 0);
        const roleLaborDiscount = Number(body.role_labor_discount || 0);
        const invoiceId = body.invoice_id || ('INV-DRAFT-' + Date.now().toString().slice(-5));

        const reject = async (reasonCode, customMsg) => {
          await client.query('ROLLBACK');
          return sendJson(res, 400, {
            valid: false,
            reason_code: reasonCode,
            error: customMsg || CASHIER_MESSAGES[reasonCode] || 'Coupon validation failed.'
          });
        };

        // Step 1: Find issuance or generic offer
        let issuance = null;
        let offer = null;
        const issRes = await client.query('SELECT * FROM coupon_issuances WHERE code = $1 FOR UPDATE', [code]);
        if (issRes.rows.length > 0) {
          issuance = issRes.rows[0];
          const offRes = await client.query('SELECT * FROM promo_offers WHERE id = $1 FOR UPDATE', [issuance.offer_id]);
          offer = offRes.rows[0];
        } else {
          const genRes = await client.query('SELECT * FROM promo_offers WHERE generic_code = $1 AND is_current = TRUE FOR UPDATE', [code]);
          offer = genRes.rows[0];
        }
        if (!offer) return reject('NOT_FOUND');

        // Step 2: Offer status & issuance expiry
        if (offer.status !== 'ACTIVE') return reject('BUDGET_EXHAUSTED', `Offer is currently ${offer.status}.`);
        if (issuance) {
          if (issuance.status !== 'ISSUED') return reject('ALREADY_USED', `Voucher status is ${issuance.status}.`);
          if (new Date(issuance.expires_at) < new Date()) return reject('EXPIRED');
        }

        // Step 3: Day & time window
        const allowedDays = offer.allowed_days || [1, 2, 3, 4, 5, 6, 7];
        if (!allowedDays.includes(weekday)) return reject('WRONG_DAY');
        if (timeStr < (offer.time_start || '00:00') || timeStr > (offer.time_end || '23:59')) return reject('WRONG_DAY');

        // Step 4: Branch allowed
        const allowedBranches = offer.allowed_branches || [];
        if (allowedBranches.length && !allowedBranches.includes(branchId)) return reject('WRONG_BRANCH');

        // Step 5: Identity match for personal vouchers
        if (offer.issuance_model === 'UNIQUE_PERSONAL' && issuance) {
          const phoneMatch = !issuance.phone_e164 || issuance.phone_e164 === phone;
          const vehMatch = !issuance.vehicle_reg || normReg(issuance.vehicle_reg) === vehicleReg;
          if (!phoneMatch || !vehMatch) return reject('IDENTITY_MISMATCH');
        }

        // Step 6: BLOCK_IF_ANY_IDENTITY_USED (phone or vehicle)
        if (phone || vehicleReg) {
          const dupRes = await client.query(`
            SELECT id FROM coupon_redemptions
            WHERE offer_id = $1 AND status IN ('RESERVED', 'REDEEMED')
              AND (($2 <> '' AND phone_e164 = $2) OR ($3 <> '' AND vehicle_reg = $3))
          `, [offer.id, phone, vehicleReg]);
          if (dupRes.rows.length > 0) return reject('ALREADY_USED');
        }

        // Step 7: Eligible base (tax-exclusive, after role labour discount) & minimum spend
        const eligibleLabor = Math.max(0, laborAmt - roleLaborDiscount);
        const eligibleBase = offer.applies_to === 'LABOUR_ONLY'
          ? eligibleLabor
          : (offer.applies_to === 'PARTS_ONLY' ? partsAmt : (partsAmt + eligibleLabor));

        if (eligibleBase < Number(offer.min_spend_amount || 0)) {
          return reject('MIN_SPEND', `Minimum eligible spend of ₹${offer.min_spend_amount} is needed (current ₹${eligibleBase}).`);
        }

        // Step 8: Compute discount
        const discountAmt = computeDiscount(offer, eligibleBase);
        if (discountAmt <= 0) return reject('MIN_SPEND', 'Computed discount is ₹0.');

        // Step 9: Atomic Budget Check (from append-only ledger)
        const ledRes = await client.query(`
          SELECT COALESCE(SUM(count_delta), 0)::int AS used_cnt, COALESCE(SUM(amount), 0)::numeric AS used_amt
          FROM offer_budget_ledger WHERE offer_id = $1
        `, [offer.id]);
        const usedCnt = Number(ledRes.rows[0]?.used_cnt || 0);
        const usedAmt = Number(ledRes.rows[0]?.used_amt || 0);
        if (offer.max_total_redemptions && usedCnt + 1 > Number(offer.max_total_redemptions)) {
          await client.query("UPDATE promo_offers SET status = 'EXHAUSTED' WHERE id = $1", [offer.id]);
          await client.query('COMMIT');
          return sendJson(res, 400, { valid: false, reason_code: 'BUDGET_EXHAUSTED', error: CASHIER_MESSAGES.BUDGET_EXHAUSTED });
        }
        if (offer.max_total_discount && usedAmt + discountAmt > Number(offer.max_total_discount)) {
          return reject('BUDGET_EXHAUSTED');
        }

        // Step 10: Reserve coupon + append ledger row
        const redId = 'CRED-' + Date.now();
        await client.query(`
          INSERT INTO coupon_redemptions (
            id, offer_id, offer_version, issuance_id, code, invoice_id, branch_id,
            phone_e164, vehicle_reg, eligible_base_amount, discount_amount, status, applied_by, rule_snapshot
          )
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'RESERVED',$12,$13::jsonb)
        `, [
          redId, offer.id, offer.version, issuance ? issuance.id : null, code, invoiceId, branchId,
          phone || null, vehicleReg || null, eligibleBase, discountAmt,
          body.applied_by || 'Cashier',
          JSON.stringify({ applies_to: offer.applies_to, discount_type: offer.discount_type, min_spend: offer.min_spend_amount, max_cap: offer.max_discount_per_bill })
        ]);

        if (issuance) {
          await client.query("UPDATE coupon_issuances SET status = 'RESERVED' WHERE id = $1", [issuance.id]);
        }

        await client.query(`
          INSERT INTO offer_budget_ledger (id, offer_id, branch_id, entry_type, amount, count_delta, redemption_id)
          VALUES ($1,$2,$3,'RESERVE',$4,1,$5)
        `, ['OBL-' + Date.now(), offer.id, branchId, discountAmt, redId]);

        const newBurnPct = offer.max_total_discount > 0 ? Math.round(((usedAmt + discountAmt) / Number(offer.max_total_discount)) * 100) : 0;
        if (offer.max_total_redemptions && usedCnt + 1 >= Number(offer.max_total_redemptions)) {
          await client.query("UPDATE promo_offers SET status = 'EXHAUSTED' WHERE id = $1", [offer.id]);
        }

        await client.query('COMMIT');

        const taxableTotal = Math.max(0, partsAmt + eligibleLabor - discountAmt);
        const gst18 = Math.round(taxableTotal * 0.18 * 100) / 100;
        return sendJson(res, 200, {
          valid: true,
          redemption_id: redId,
          offer_title: offer.title,
          eligible_base: eligibleBase,
          discount_amount: discountAmt,
          taxable_total: taxableTotal,
          gst18,
          grand_total: Math.round((taxableTotal + gst18) * 100) / 100,
          budget_alert_80: newBurnPct >= 80,
          message: `Reserved ${code}: -₹${discountAmt} on ${offer.applies_to} before GST.`
        });
      } catch (e) {
        await client.query('ROLLBACK');
        return sendJson(res, 500, { error: e.message });
      } finally {
        client.release();
      }
    });
  }

  // 5. POST /api/offer-engine/transition (CONFIRM -> REDEEMED | RELEASE -> RELEASED)
  if (req.method === 'POST' && pathname === '/api/offer-engine/transition') {
    return parseBody(req, async (err, body) => {
      const client = await pg.pool.connect();
      try {
        await client.query('BEGIN');
        const { redemption_id, action } = body;
        const rRes = await client.query('SELECT * FROM coupon_redemptions WHERE id = $1 FOR UPDATE', [redemption_id]);
        const red = rRes.rows[0];
        if (!red) {
          await client.query('ROLLBACK');
          return sendJson(res, 404, { error: 'Redemption record not found.' });
        }

        if (action === 'CONFIRM') {
          if (red.status !== 'RESERVED') {
            await client.query('ROLLBACK');
            return sendJson(res, 400, { error: `Cannot confirm redemption in status ${red.status}.` });
          }
          await client.query("UPDATE coupon_redemptions SET status = 'REDEEMED', redeemed_at = NOW() WHERE id = $1", [red.id]);
          if (red.issuance_id) {
            await client.query("UPDATE coupon_issuances SET status = 'REDEEMED' WHERE id = $1", [red.issuance_id]);
          }
          await client.query(`
            INSERT INTO offer_budget_ledger (id, offer_id, branch_id, entry_type, amount, count_delta, redemption_id)
            VALUES ($1,$2,$3,'CONFIRM',0,0,$4)
          `, ['OBL-' + Date.now(), red.offer_id, red.branch_id, red.id]);
          await client.query('COMMIT');
          return sendJson(res, 200, { message: `Coupon ${red.code} REDEEMED on final paid invoice.` });
        }

        if (action === 'RELEASE') {
          if (red.status !== 'RESERVED') {
            await client.query('ROLLBACK');
            return sendJson(res, 400, { error: `Only RESERVED coupons can be released (current: ${red.status}).` });
          }
          await client.query("UPDATE coupon_redemptions SET status = 'RELEASED', released_at = NOW(), reversal_reason = $2 WHERE id = $1", [red.id, body.reason || 'Draft bill cancelled']);
          if (red.issuance_id) {
            await client.query("UPDATE coupon_issuances SET status = 'ISSUED' WHERE id = $1", [red.issuance_id]);
          }
          await client.query(`
            INSERT INTO offer_budget_ledger (id, offer_id, branch_id, entry_type, amount, count_delta, redemption_id)
            VALUES ($1,$2,$3,'RELEASE',$4,-1,$5)
          `, ['OBL-' + Date.now(), red.offer_id, red.branch_id, -Number(red.discount_amount), red.id]);
          await client.query('COMMIT');
          return sendJson(res, 200, { message: `Reservation for ${red.code} RELEASED and budget restored.` });
        }

        await client.query('ROLLBACK');
        return sendJson(res, 400, { error: 'Unsupported action.' });
      } catch (e) {
        await client.query('ROLLBACK');
        return sendJson(res, 500, { error: e.message });
      } finally {
        client.release();
      }
    });
  }

  return false;
}

module.exports = { handleRequest };
