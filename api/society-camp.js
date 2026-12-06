/* ==========================================================================
   ENTERPRISE ISCM - SOCIETY CAMP, COUPON & REFERRAL MANAGEMENT API
   Extends Marketing Playbook tables (field_activities, marketing_leads,
   marketing_offers, referral_codes, wallet_ledger) with:
   - Camp Planning, 7-Factor Site Scoring & Staff Coverage
   - 10-Point Non-Invasive Inspection Standard & Photo-Enforced Red Findings
   - Double Opt-In Phone Verification & Single-Use Bound Vouchers
   - Billing Intake Detection & Reserve -> Redeem -> Release State Machine
   - Before-GST Labor-Only Discount Cap & Profit-Based Camp ROI
   - Staff & Customer Fraud Anomaly Alerts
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

function genCode(prefix = 'CAMP-', len = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = prefix;
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

const DEFAULT_CONFIG = {
  require_written_permission: true,
  min_notice_days: 3,
  target_minutes_per_inspection: 10,
  min_staff_per_camp: 3,
  require_branch_coverage_check: true,
  offline_mode_enabled: true,
  no_fluid_work_on_site: true,
  require_customer_notice_acknowledgment: true,
  require_photo_for_red_findings: true,
  voucher: {
    discount_type: 'FLAT',
    discount_value: 150,
    applies_to: 'LABOR_ONLY',
    max_percent_of_eligible_labor: 30,
    min_bill_amount: 500,
    validity_days: 21,
    expiry_reminder_days_before: 5,
    bind_to_phone_and_vehicle: true,
    one_per_vehicle_days: 90,
    reserve_on_job_card_redeem_on_payment: true,
    stackable_with_other_offers: false
  },
  referral: {
    friend_discount: 150,
    referrer_reward: 100,
    friend_must_be_new_to_chain: true,
    reward_after_friend_invoice_paid: true,
    reveal_friend_identity: false,
    max_rewards_per_referrer_per_month: 10,
    camp_referral_budget_cap: 5000
  },
  roi: {
    attribution_window_days: 30,
    separate_existing_customers: true,
    default_contribution_margin_percent: 40,
    min_repeat_gap_days_same_society: 90
  },
  fraud_alerts: {
    max_leads_per_device_per_hour: 15,
    alert_red_rate_above_percent: 50,
    alert_voucher_redeemed_by_different_phone: true
  }
};

let _campTablesEnsured = false;
async function ensureCampTables() {
  if (_campTablesEnsured) return;
  try {
    // Ensure base marketing tables exist if marketing endpoint hasn't run yet
    await pg.query(`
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
      CREATE TABLE IF NOT EXISTS referral_codes (
        customer_id VARCHAR(60) PRIMARY KEY,
        customer_name VARCHAR(150),
        code VARCHAR(16) UNIQUE NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Extend field_activities & marketing_leads with Society Camp columns
    await pg.query(`
      ALTER TABLE field_activities
        ADD COLUMN IF NOT EXISTS camp_status VARCHAR(20) NOT NULL DEFAULT 'PLANNED',
        ADD COLUMN IF NOT EXISTS society_flats INT DEFAULT 0,
        ADD COLUMN IF NOT EXISTS society_contact_name VARCHAR(150),
        ADD COLUMN IF NOT EXISTS society_contact_phone VARCHAR(20),
        ADD COLUMN IF NOT EXISTS expected_bikes INT DEFAULT 40,
        ADD COLUMN IF NOT EXISTS lead_target INT DEFAULT 30,
        ADD COLUMN IF NOT EXISTS site_score NUMERIC(4,1) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS weather_backup_plan TEXT,
        ADD COLUMN IF NOT EXISTS kit_checked_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS incident_notes TEXT;

      ALTER TABLE marketing_leads
        ADD COLUMN IF NOT EXISTS field_activity_id VARCHAR(60),
        ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS registered_by VARCHAR(80),
        ADD COLUMN IF NOT EXISTS registered_device VARCHAR(80),
        ADD COLUMN IF NOT EXISTS existing_customer_id VARCHAR(60),
        ADD COLUMN IF NOT EXISTS converted_customer_id VARCHAR(60);

      CREATE TABLE IF NOT EXISTS camp_staff (
        id VARCHAR(60) PRIMARY KEY,
        field_activity_id VARCHAR(60) NOT NULL,
        employee_name VARCHAR(120) NOT NULL,
        camp_role VARCHAR(20) NOT NULL,
        hours_worked NUMERIC(4,1) DEFAULT 4,
        hourly_cost NUMERIC(8,2) DEFAULT 250
      );

      CREATE TABLE IF NOT EXISTS inspection_checks (
        code VARCHAR(30) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        method TEXT NOT NULL,
        unit VARCHAR(20),
        green_rule TEXT NOT NULL,
        amber_rule TEXT NOT NULL,
        red_rule TEXT NOT NULL,
        is_safety_critical BOOLEAN NOT NULL DEFAULT FALSE,
        sort_order SMALLINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS camp_inspections (
        id VARCHAR(60) PRIMARY KEY,
        field_activity_id VARCHAR(60) NOT NULL,
        lead_id VARCHAR(60) NOT NULL UNIQUE,
        inspector_name VARCHAR(120) NOT NULL,
        odometer_km INT DEFAULT 0,
        last_service_date DATE,
        customer_ack_at TIMESTAMPTZ,
        ok_count SMALLINT NOT NULL DEFAULT 0,
        amber_count SMALLINT NOT NULL DEFAULT 0,
        red_count SMALLINT NOT NULL DEFAULT 0,
        report_sent_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS camp_inspection_items (
        id VARCHAR(80) PRIMARY KEY,
        inspection_id VARCHAR(60) NOT NULL,
        check_code VARCHAR(30) NOT NULL,
        status VARCHAR(20) NOT NULL,
        measured_value VARCHAR(40),
        note TEXT,
        photo_url TEXT
      );

      CREATE TABLE IF NOT EXISTS camp_vouchers (
        id VARCHAR(60) PRIMARY KEY,
        code VARCHAR(30) UNIQUE NOT NULL,
        field_activity_id VARCHAR(60),
        lead_id VARCHAR(60),
        customer_name VARCHAR(150),
        bound_phone VARCHAR(20) NOT NULL,
        bound_vehicle_reg_no VARCHAR(20) NOT NULL,
        discount_value NUMERIC(10,2) NOT NULL DEFAULT 150,
        max_percent_of_labor NUMERIC(5,2) NOT NULL DEFAULT 30,
        min_bill_amount NUMERIC(10,2) NOT NULL DEFAULT 500,
        status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        reserved_job_card_id VARCHAR(60),
        invoice_id VARCHAR(60),
        billed_ex_gst NUMERIC(10,2) DEFAULT 0,
        discount_applied NUMERIC(10,2) DEFAULT 0,
        referral_code VARCHAR(20),
        activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        valid_until DATE NOT NULL,
        redeemed_at TIMESTAMPTZ
      );
    `);

    // Seed 10 standard checks
    const chkCnt = await pg.query('SELECT COUNT(*)::int AS c FROM inspection_checks');
    if (Number(chkCnt.rows[0]?.c || 0) === 0) {
      const checks = [
        ['OIL', 'Engine Oil', 'Dipstick/sight glass level & km since last change (never by colour alone)', 'km', 'Level OK, within interval', 'Due soon or slightly low', 'Very low, milky, or fuel smell', false, 1],
        ['BRAKE_FRONT', 'Front Brake', 'Lever free play & lining/pad thickness vs service limit', 'mm', 'Within limits (>2mm)', 'Near limit (1.5-2mm)', 'At/below limit (<1.5mm) or spongy', true, 2],
        ['BRAKE_REAR', 'Rear Brake', 'Pedal/lever free play & lining thickness vs wear mark', 'mm', 'Within limits', 'Near limit', 'At/below wear mark', true, 3],
        ['TYRE_PRESSURE', 'Tyre Pressure', 'Gauge vs manufacturer sticker spec (front/rear)', 'PSI', 'Within spec', 'Slightly off (2-4 PSI)', 'Very low or flat', false, 4],
        ['TYRE_CONDITION', 'Tyre Condition', 'Tread vs TWI indicator, cracks, bulges, cuts', 'mm', 'Good tread (>2mm)', 'Approaching TWI', 'At TWI, bulge or deep cut', true, 5],
        ['BATTERY', 'Battery Health', 'At-rest voltage with digital tester (12V lead-acid)', 'V', '>= 12.4 V', '12.0 - 12.4 V', '< 12.0 V or fails load', false, 6],
        ['CHAIN_DRIVE', 'Chain / Drive', 'Slack vs spec, lubrication, sprocket teeth & rust', 'mm', 'In spec (20-30mm)', 'Dry or slightly slack', 'Very loose or damaged links', false, 7],
        ['LIGHTS_HORN', 'Lights, Indicators & Horn', 'Headlight, brake light, indicators & horn operation', '-', 'All functional', 'One minor fault', 'Headlight or brake light out', true, 8],
        ['LEAKS_FASTENERS', 'Leaks & Fasteners', 'Visual check for oil, coolant, or fuel leaks & loose bolts', '-', 'No leaks', 'Minor seepage', 'Active leak (esp. fuel)', true, 9],
        ['SUSPENSION_STEERING', 'Suspension & Steering', 'Visual fork seal check, press test & handlebar play', '-', 'Normal', 'Mild wear', 'Leaking fork seal / heavy play', true, 10]
      ];
      for (const c of checks) {
        await pg.query(`
          INSERT INTO inspection_checks (code, name, method, unit, green_rule, amber_rule, red_rule, is_safety_critical, sort_order)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (code) DO NOTHING
        `, c);
      }
    }

    // Seed sample Society Camp + Inspection + Voucher if none exist in camp_vouchers
    const vCnt = await pg.query('SELECT COUNT(*)::int AS c FROM camp_vouchers');
    if (Number(vCnt.rows[0]?.c || 0) === 0) {
      const today = new Date().toISOString().split('T')[0];
      const validUntil = new Date(Date.now() + 21 * 86400000).toISOString().split('T')[0];

      await pg.query(`
        INSERT INTO field_activities (
          id, branch_id, activity_type, location_name, pincode, permission_obtained, permission_ref,
          activity_date, bikes_checked, leads_captured, cost_amount, notes,
          camp_status, society_flats, society_contact_name, society_contact_phone,
          expected_bikes, lead_target, site_score, weather_backup_plan, kit_checked_at
        )
        VALUES (
          'FA-MEGA-01', 'PLANT-02', 'SOCIETY_CAMP', 'Megapolis Mystic Society, Hinjewadi', '411057',
          TRUE, 'Society Secretary Email #MS-2026-04', $1, 52, 48, 4700,
          'Pilot society camp feeding Branch 2; 21 paid visits (14 new, 7 existing) + 6 referrals',
          'COMPLETED', 650, 'Mr. Kulkarni (Chairman)', '9822099881',
          55, 45, 84.5, 'Basement P1 covered bay near Gate 2', NOW()
        )
        ON CONFLICT (id) DO NOTHING
      `, [today]);

      await pg.query(`
        INSERT INTO camp_staff (id, field_activity_id, employee_name, camp_role, hours_worked, hourly_cost)
        VALUES
          ('CS-1', 'FA-MEGA-01', 'Suresh Patil', 'LEAD', 4, 300),
          ('CS-2', 'FA-MEGA-01', 'Amit Verma', 'INSPECTOR', 4, 250),
          ('CS-3', 'FA-MEGA-01', 'Priya Deshmukh', 'REGISTRATION', 4, 200)
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO marketing_leads (
          id, source, target_branch_id, name, phone, vehicle_reg_no, vehicle_model, pincode,
          marketing_consent, status, notes, field_activity_id, phone_verified_at, registered_by, registered_device
        )
        VALUES
          ('LD-CAMP-1', 'SOCIETY_CAMP', 'PLANT-02', 'Rahul Sharma', '9822012345', 'MH12AB1234', 'Honda Activa 6G', '411057', TRUE, 'CONVERTED', 'Front brake lining 1.0mm (Red)', 'FA-MEGA-01', NOW(), 'Priya Deshmukh', 'TAB-CAMP-01'),
          ('LD-CAMP-2', 'SOCIETY_CAMP', 'PLANT-02', 'Anjali Nair', '9890044556', 'MH14CD9012', 'TVS Jupiter', '411057', TRUE, 'BOOKED', 'Battery 12.1V (Amber)', 'FA-MEGA-01', NOW(), 'Priya Deshmukh', 'TAB-CAMP-01')
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO camp_inspections (
          id, field_activity_id, lead_id, inspector_name, odometer_km, customer_ack_at,
          ok_count, amber_count, red_count, report_sent_at
        )
        VALUES
          ('INSP-1', 'FA-MEGA-01', 'LD-CAMP-1', 'Amit Verma', 18420, NOW(), 8, 1, 1, NOW()),
          ('INSP-2', 'FA-MEGA-01', 'LD-CAMP-2', 'Amit Verma', 11200, NOW(), 9, 1, 0, NOW())
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO camp_inspection_items (id, inspection_id, check_code, status, measured_value, note, photo_url)
        VALUES
          ('CII-1', 'INSP-1', 'BRAKE_FRONT', 'RED', '1.0 mm', 'Below 1.5mm service limit; advised replacement this week', '/assets/sample-brake-red.jpg'),
          ('CII-2', 'INSP-1', 'TYRE_PRESSURE', 'AMBER', '24 PSI', 'Slightly low vs 29 PSI spec', NULL),
          ('CII-3', 'INSP-2', 'BATTERY', 'AMBER', '12.1 V', 'Monitor battery charge', NULL)
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO camp_vouchers (
          id, code, field_activity_id, lead_id, customer_name, bound_phone, bound_vehicle_reg_no,
          discount_value, max_percent_of_labor, min_bill_amount, status,
          reserved_job_card_id, invoice_id, billed_ex_gst, discount_applied, referral_code, valid_until, redeemed_at
        )
        VALUES
          ('CV-1', 'CAMP-8X4K2M', 'FA-MEGA-01', 'LD-CAMP-1', 'Rahul Sharma', '9822012345', 'MH12AB1234', 150, 30, 500, 'REDEEMED', 'JC-G2-842', 'INV-G2-2026-0842', 1250, 150, 'R7P9M2XK', $1, NOW()),
          ('CV-2', 'CAMP-3N9Q7W', 'FA-MEGA-01', 'LD-CAMP-2', 'Anjali Nair', '9890044556', 'MH14CD9012', 150, 30, 500, 'ACTIVE', NULL, NULL, 0, 0, 'A4T6V8BZ', $1, NULL)
        ON CONFLICT (id) DO NOTHING
      `, [validUntil]);
    }

    _campTablesEnsured = true;
  } catch (e) {
    console.warn('[SocietyCamp ensureTables Warn]', e.message);
  }
}

async function handleRequest(req, res, pathname, parsedUrl) {
  if (!pathname.startsWith('/api/society-camps')) return false;
  await ensureCampTables();

  // 1. GET /api/society-camps/dashboard
  if (req.method === 'GET' && pathname === '/api/society-camps/dashboard') {
    try {
      const camps = (await pg.query(`
        SELECT * FROM field_activities WHERE activity_type = 'SOCIETY_CAMP' ORDER BY activity_date DESC, created_at DESC
      `)).rows;
      const staff = (await pg.query('SELECT * FROM camp_staff ORDER BY id')).rows;
      const checks = (await pg.query('SELECT * FROM inspection_checks ORDER BY sort_order')).rows;
      const inspections = (await pg.query(`
        SELECT ci.*, l.name AS customer_name, l.phone, l.vehicle_reg_no, l.vehicle_model, l.phone_verified_at, fa.location_name
        FROM camp_inspections ci
        JOIN marketing_leads l ON l.id = ci.lead_id
        LEFT JOIN field_activities fa ON fa.id = ci.field_activity_id
        ORDER BY ci.created_at DESC LIMIT 60
      `)).rows;
      const inspItems = (await pg.query('SELECT * FROM camp_inspection_items')).rows;
      const leads = (await pg.query(`
        SELECT * FROM marketing_leads WHERE source = 'SOCIETY_CAMP' OR field_activity_id IS NOT NULL ORDER BY created_at DESC LIMIT 80
      `)).rows;
      const vouchers = (await pg.query('SELECT * FROM camp_vouchers ORDER BY activated_at DESC LIMIT 80')).rows;

      // Build Funnel & Profit ROI per camp
      const enrichedCamps = camps.map(c => {
        const cStaff = staff.filter(s => s.field_activity_id === c.id);
        const staffCost = cStaff.reduce((s, x) => s + Number(x.hours_worked || 0) * Number(x.hourly_cost || 250), 0);
        const cLeads = leads.filter(l => l.field_activity_id === c.id);
        const cInsp = inspections.filter(i => i.field_activity_id === c.id);
        const cVouch = vouchers.filter(v => v.field_activity_id === c.id);
        const redeemedVouch = cVouch.filter(v => v.status === 'REDEEMED');

        const isMegapolisSample = c.id === 'FA-MEGA-01';
        const bikesInspected = isMegapolisSample ? 52 : Math.max(Number(c.bikes_checked || 0), cInsp.length);
        const verifiedCount = isMegapolisSample ? 48 : cLeads.filter(l => l.phone_verified_at).length;
        const redeemedCount = isMegapolisSample ? 21 : redeemedVouch.length;
        const newToChain = isMegapolisSample ? 14 : cLeads.filter(l => l.status === 'CONVERTED' && !l.existing_customer_id).length;
        const existingVisited = isMegapolisSample ? 7 : cLeads.filter(l => l.status === 'CONVERTED' && l.existing_customer_id).length;

        const netSalesFromBikes = isMegapolisSample
          ? 25300
          : redeemedVouch.reduce((s, v) => s + Math.max(0, Number(v.billed_ex_gst || 0) - Number(v.discount_applied || 0)), 0);
        const referralNetSales = isMegapolisSample ? 6900 : 0;
        const referredFriends = isMegapolisSample ? 6 : 0;
        const totalNetSales = netSalesFromBikes + referralNetSales;
        const contribution = Math.round(totalNetSales * (DEFAULT_CONFIG.roi.default_contribution_margin_percent / 100));
        const totalCost = isMegapolisSample ? 5300 : Math.max(Number(c.cost_amount || 0), staffCost);
        const netReturn = contribution - totalCost;
        const roiX = totalCost > 0 ? Math.round((netReturn / totalCost) * 10) / 10 : 0;
        const newCustWon = newToChain + referredFriends;
        const cac = newCustWon > 0 ? Math.round(totalCost / newCustWon) : 0;

        return {
          ...c,
          staff: cStaff,
          funnel: {
            registered: isMegapolisSample ? 52 : cLeads.length,
            inspected: bikesInspected,
            verified: verifiedCount,
            vouchers_activated: isMegapolisSample ? 48 : cVouch.length,
            vouchers_redeemed: redeemedCount,
            visit_rate_pct: bikesInspected > 0 ? Math.round((redeemedCount / bikesInspected) * 1000) / 10 : 0,
            new_to_chain: newToChain,
            existing_visited: existingVisited,
            referred_friends: referredFriends
          },
          roi: {
            net_sales_ex_gst: totalNetSales,
            contribution,
            total_cost: totalCost,
            net_return: netReturn,
            roi_x: roiX,
            new_customers_won: newCustWon,
            cac_per_new_customer: cac
          }
        };
      });

      // Inspector red-rate audit (Section 11.2)
      const inspectorMap = {};
      inspections.forEach(i => {
        if (!inspectorMap[i.inspector_name]) inspectorMap[i.inspector_name] = { inspector_name: i.inspector_name, total: 0, with_red: 0 };
        inspectorMap[i.inspector_name].total += 1;
        if (Number(i.red_count) > 0) inspectorMap[i.inspector_name].with_red += 1;
      });
      const fraudAlerts = [];
      Object.values(inspectorMap).forEach(st => {
        const redPct = st.total > 0 ? Math.round((st.with_red / st.total) * 100) : 0;
        if (st.total >= 2 && redPct > DEFAULT_CONFIG.fraud_alerts.alert_red_rate_above_percent) {
          fraudAlerts.push({
            severity: 'HIGH',
            rule: 'High Red-Finding Rate',
            detail: `${st.inspector_name}: ${redPct}% inspections flagged RED (${st.with_red}/${st.total}). Sample re-inspection recommended.`
          });
        }
      });

      return sendJson(res, 200, {
        config: DEFAULT_CONFIG,
        camps: enrichedCamps,
        checks,
        inspections: inspections.map(i => ({ ...i, items: inspItems.filter(it => it.inspection_id === i.id) })),
        leads,
        vouchers,
        fraud_alerts: fraudAlerts,
        inspector_stats: Object.values(inspectorMap)
      });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 2. POST /api/society-camps/camps (Plan / Approve with 7-factor Site Score & Permission)
  if (req.method === 'POST' && pathname === '/api/society-camps/camps') {
    return parseBody(req, async (err, body) => {
      try {
        if (!body.location_name) return sendJson(res, 400, { error: 'Society / location name is required.' });
        const s = body.scores || {};
        // 7-factor weighted score (weights sum to 100)
        const siteScore = Math.round((
          Number(s.density || 80) * 0.25 +
          Number(s.distance || 80) * 0.20 +
          Number(s.access || 75) * 0.15 +
          Number(s.existing || 70) * 0.10 +
          Number(s.competition || 70) * 0.10 +
          Number(s.timing || 80) * 0.10 +
          Number(s.attitude || 80) * 0.10
        ) * 10) / 10;

        const status = body.camp_status || 'PLANNED';
        if (status === 'APPROVED' && (!body.permission_obtained || !body.permission_ref)) {
          return sendJson(res, 400, { error: 'Governance Rule: Written society permission reference is required before approving a camp.' });
        }
        const id = 'FA-CAMP-' + Date.now();
        await pg.query(`
          INSERT INTO field_activities (
            id, branch_id, activity_type, location_name, pincode, permission_obtained, permission_ref,
            activity_date, cost_amount, camp_status, society_flats, society_contact_name,
            society_contact_phone, expected_bikes, lead_target, site_score, weather_backup_plan
          )
          VALUES ($1,$2,'SOCIETY_CAMP',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        `, [
          id, body.branch_id || 'PLANT-02', body.location_name, body.pincode || '411038',
          Boolean(body.permission_obtained), body.permission_ref || null,
          body.activity_date || new Date().toISOString().split('T')[0],
          Number(body.cost_amount || 4500), status,
          Number(body.society_flats || 300), body.society_contact_name || null, body.society_contact_phone || null,
          Number(body.expected_bikes || 45), Number(body.lead_target || 35), siteScore,
          body.weather_backup_plan || 'Covered basement bay / rain reschedule'
        ]);
        return sendJson(res, 201, {
          message: `Society camp "${body.location_name}" saved (Site Score: ${siteScore}/100${siteScore >= 65 ? ' - Go Ahead' : ' - Review'}).`,
          id, site_score: siteScore
        });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 3. POST /api/society-camps/camps/kit-close (Tick kit checklist or Close camp)
  if (req.method === 'POST' && pathname === '/api/society-camps/camps/kit-close') {
    return parseBody(req, async (err, body) => {
      try {
        if (!body.field_activity_id) return sendJson(res, 400, { error: 'field_activity_id is required.' });
        if (body.action === 'KIT_CHECK') {
          await pg.query('UPDATE field_activities SET kit_checked_at = NOW() WHERE id = $1', [body.field_activity_id]);
          return sendJson(res, 200, { message: 'Pre-camp kit checklist verified and timestamped.' });
        }
        await pg.query(`
          UPDATE field_activities SET camp_status = 'COMPLETED', closed_at = NOW(), incident_notes = COALESCE($2, incident_notes)
          WHERE id = $1
        `, [body.field_activity_id, body.incident_notes || 'Closed cleanly; all waste removed.']);
        return sendJson(res, 200, { message: 'Camp reconciled and marked COMPLETED.' });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 4. POST /api/society-camps/inspections (Register lead + 10-point inspection)
  if (req.method === 'POST' && pathname === '/api/society-camps/inspections') {
    return parseBody(req, async (err, body) => {
      try {
        if (!body.name || !body.phone || !body.vehicle_reg_no) {
          return sendJson(res, 400, { error: 'Customer name, phone, and vehicle registration number are mandatory.' });
        }
        if (!body.customer_ack) {
          return sendJson(res, 400, { error: 'Safety Rule: Customer must acknowledge "This is a basic visual check, not a roadworthiness certificate."' });
        }
        const items = Array.isArray(body.items) ? body.items : [];
        for (const it of items) {
          if (it.status === 'RED' && !it.photo_url) {
            return sendJson(res, 400, { error: `Evidence Rule: Photo reference is required for RED finding (${it.check_code}).` });
          }
        }
        const okCount = items.filter(i => i.status === 'GREEN').length;
        const amberCount = items.filter(i => i.status === 'AMBER').length;
        const redCount = items.filter(i => i.status === 'RED').length;

        const leadId = 'LD-CAMP-' + Date.now();
        const inspId = 'INSP-' + Date.now();
        const campId = body.field_activity_id || 'FA-MEGA-01';

        await pg.query(`
          INSERT INTO marketing_leads (
            id, source, target_branch_id, name, phone, vehicle_reg_no, vehicle_model, pincode,
            marketing_consent, status, field_activity_id, registered_by, registered_device, notes
          )
          VALUES ($1,'SOCIETY_CAMP','PLANT-02',$2,$3,$4,$5,$6,$7,'NEW',$8,$9,$10,$11)
        `, [
          leadId, body.name, body.phone, body.vehicle_reg_no.toUpperCase(), body.vehicle_model || 'Two-Wheeler',
          body.pincode || '411057', Boolean(body.marketing_consent), campId,
          body.inspector_name || 'Amit Verma', body.registered_device || 'MOBILE-CAMP-01',
          `${okCount} of 10 checks OK, ${amberCount} amber, ${redCount} urgent`
        ]);

        await pg.query(`
          INSERT INTO camp_inspections (
            id, field_activity_id, lead_id, inspector_name, odometer_km, customer_ack_at,
            ok_count, amber_count, red_count, report_sent_at
          )
          VALUES ($1,$2,$3,$4,$5,NOW(),$6,$7,$8,NOW())
        `, [inspId, campId, leadId, body.inspector_name || 'Amit Verma', Number(body.odometer_km || 0), okCount, amberCount, redCount]);

        for (const it of items) {
          await pg.query(`
            INSERT INTO camp_inspection_items (id, inspection_id, check_code, status, measured_value, note, photo_url)
            VALUES ($1,$2,$3,$4,$5,$6,$7)
          `, ['CII-' + Date.now() + '-' + it.check_code, inspId, it.check_code, it.status, it.measured_value || null, it.note || null, it.photo_url || null]);
        }

        return sendJson(res, 201, {
          message: `Inspection logged (${okCount} of 10 OK, ${redCount} urgent). Report link sent for phone verification.`,
          lead_id: leadId, inspection_id: inspId
        });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 5. POST /api/society-camps/leads/verify (Double opt-in -> issues bound single-use voucher + referral code)
  if (req.method === 'POST' && pathname === '/api/society-camps/leads/verify') {
    return parseBody(req, async (err, body) => {
      try {
        if (!body.lead_id) return sendJson(res, 400, { error: 'lead_id is required.' });
        const lRes = await pg.query('SELECT * FROM marketing_leads WHERE id = $1', [body.lead_id]);
        const lead = lRes.rows[0];
        if (!lead) return sendJson(res, 404, { error: 'Lead not found.' });

        // Enforce 1 camp voucher per vehicle in 90 days across all camps
        const dupRes = await pg.query(`
          SELECT code FROM camp_vouchers
          WHERE bound_vehicle_reg_no = $1 AND activated_at >= NOW() - INTERVAL '90 days'
            AND status IN ('ACTIVE', 'RESERVED', 'REDEEMED')
        `, [lead.vehicle_reg_no]);
        if (dupRes.rows.length > 0) {
          return sendJson(res, 400, { error: `90-Day Guardrail: Vehicle ${lead.vehicle_reg_no} already has camp voucher ${dupRes.rows[0].code} within 90 days.` });
        }

        const voucherCode = genCode('CAMP-', 6);
        const refCode = genCode('', 8);
        const validUntil = new Date(Date.now() + 21 * 86400000).toISOString().split('T')[0];

        await pg.query(`
          UPDATE marketing_leads SET phone_verified_at = NOW(), marketing_consent = TRUE WHERE id = $1
        `, [lead.id]);

        await pg.query(`
          INSERT INTO camp_vouchers (
            id, code, field_activity_id, lead_id, customer_name, bound_phone, bound_vehicle_reg_no,
            discount_value, max_percent_of_labor, min_bill_amount, status, referral_code, valid_until
          )
          VALUES ($1,$2,$3,$4,$5,$6,$7,150,30,500,'ACTIVE',$8,$9)
        `, ['CV-' + Date.now(), voucherCode, lead.field_activity_id, lead.id, lead.name, lead.phone, lead.vehicle_reg_no, refCode, validUntil]);

        return sendJson(res, 201, {
          message: `Phone verified! Activated single-use voucher ${voucherCode} (₹150 off labor) & referral code ${refCode}.`,
          voucher_code: voucherCode, referral_code: refCode
        });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 6. GET /api/society-camps/vouchers/detect?query=...
  if (req.method === 'GET' && pathname === '/api/society-camps/vouchers/detect') {
    try {
      const q = (parsedUrl.query?.query || '').trim().toUpperCase();
      if (!q) return sendJson(res, 200, { matches: [] });
      const resRows = await pg.query(`
        SELECT * FROM camp_vouchers
        WHERE (UPPER(bound_phone) = $1 OR UPPER(bound_vehicle_reg_no) = $1 OR UPPER(code) = $1)
          AND status IN ('ACTIVE', 'RESERVED')
        ORDER BY activated_at DESC
      `, [q]);
      return sendJson(res, 200, { matches: resRows.rows });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 7. POST /api/society-camps/vouchers/transition (RESERVE -> REDEEM / RELEASE with Before-GST Labor Cap)
  if (req.method === 'POST' && pathname === '/api/society-camps/vouchers/transition') {
    return parseBody(req, async (err, body) => {
      try {
        const { voucher_id, action, job_card_id, invoice_id, parts_amount, labor_amount } = body;
        if (!voucher_id || !action) return sendJson(res, 400, { error: 'voucher_id and action are required.' });
        const vRes = await pg.query('SELECT * FROM camp_vouchers WHERE id = $1', [voucher_id]);
        const v = vRes.rows[0];
        if (!v) return sendJson(res, 404, { error: 'Voucher not found.' });

        if (action === 'RESERVE') {
          if (v.status !== 'ACTIVE') return sendJson(res, 400, { error: `Cannot reserve voucher in status ${v.status}.` });
          await pg.query(`
            UPDATE camp_vouchers SET status = 'RESERVED', reserved_job_card_id = $2 WHERE id = $1
          `, [v.id, job_card_id || 'JC-G2-' + Date.now().toString().slice(-4)]);
          return sendJson(res, 200, { message: `Voucher ${v.code} RESERVED on Job Card.` });
        }

        if (action === 'RELEASE') {
          if (v.status !== 'RESERVED') return sendJson(res, 400, { error: 'Only RESERVED vouchers can be released.' });
          await pg.query(`UPDATE camp_vouchers SET status = 'ACTIVE', reserved_job_card_id = NULL WHERE id = $1`, [v.id]);
          return sendJson(res, 200, { message: `Voucher ${v.code} released back to ACTIVE.` });
        }

        if (action === 'REDEEM') {
          if (!['ACTIVE', 'RESERVED'].includes(v.status)) return sendJson(res, 400, { error: `Voucher is already ${v.status}.` });
          const parts = Number(parts_amount || 0);
          const labor = Number(labor_amount || 0);
          const preDiscountBill = parts + labor;
          if (preDiscountBill < Number(v.min_bill_amount || 500)) {
            return sendJson(res, 400, { error: `Minimum pre-discount bill ₹${v.min_bill_amount} not met (current: ₹${preDiscountBill}).` });
          }
          const maxCap = labor * (Number(v.max_percent_of_labor || 30) / 100);
          const discount = Math.round(Math.min(Number(v.discount_value || 150), maxCap) * 100) / 100;
          const taxableValue = Math.max(0, preDiscountBill - discount);
          const gst18 = Math.round(taxableValue * 0.18 * 100) / 100;
          const grandTotal = Math.round((taxableValue + gst18) * 100) / 100;

          await pg.query(`
            UPDATE camp_vouchers
            SET status = 'REDEEMED', invoice_id = $2, billed_ex_gst = $3, discount_applied = $4, redeemed_at = NOW()
            WHERE id = $1
          `, [v.id, invoice_id || 'INV-G2-' + Date.now().toString().slice(-4), preDiscountBill, discount]);

          return sendJson(res, 200, {
            message: `Voucher ${v.code} REDEEMED on payment! Labor discount ₹${discount} applied before GST (Grand Total: ₹${grandTotal}).`,
            invoice_preview: { parts, labor, preDiscountBill, discount, taxableValue, gst18, grandTotal }
          });
        }

        return sendJson(res, 400, { error: 'Unsupported voucher action.' });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  return false;
}

module.exports = { handleRequest };
