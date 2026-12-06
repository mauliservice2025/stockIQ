/* ==========================================================================
   ENTERPRISE ISCM - CUSTOMER FEEDBACK & REPUTATION MANAGEMENT CONTROLLER
   Policy-Safe (No Review Gating), SLA-Driven Service Recovery,
   Bayesian Staff Attribution, Google Reviews & Voucher Controls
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

let _fbTablesEnsured = false;
async function ensureFeedbackTables() {
  if (_fbTablesEnsured) return;
  try {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS feedback_config (
        id VARCHAR(30) PRIMARY KEY DEFAULT 'DEFAULT',
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        send_delay_hours INT NOT NULL DEFAULT 24,
        expire_after_days INT NOT NULL DEFAULT 7,
        show_public_review_link_to_all BOOLEAN NOT NULL DEFAULT TRUE,
        first_contact_minutes_critical INT NOT NULL DEFAULT 30,
        first_contact_minutes_high INT NOT NULL DEFAULT 120,
        first_contact_minutes_normal INT NOT NULL DEFAULT 480,
        escalate_to_owner_after_hours INT NOT NULL DEFAULT 48,
        closer_must_differ_from_rated_staff BOOLEAN NOT NULL DEFAULT TRUE,
        min_ratings_for_ranking INT NOT NULL DEFAULT 20,
        shrinkage_weight INT NOT NULL DEFAULT 10,
        incentive_min_adjusted_rating NUMERIC(3,1) NOT NULL DEFAULT 4.0,
        thank_you_voucher_amount NUMERIC(10,2) NOT NULL DEFAULT 100,
        thank_you_voucher_min_bill NUMERIC(10,2) NOT NULL DEFAULT 500,
        thank_you_voucher_valid_days INT NOT NULL DEFAULT 60,
        updated_by VARCHAR(100),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      INSERT INTO feedback_config (id) VALUES ('DEFAULT') ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS feedback_requests (
        id VARCHAR(60) PRIMARY KEY,
        job_card_id VARCHAR(60) NOT NULL,
        branch_id VARCHAR(50) NOT NULL DEFAULT 'PLANT-01',
        customer_id VARCHAR(60) NOT NULL,
        customer_name VARCHAR(150),
        customer_phone VARCHAR(30),
        vehicle_reg_no VARCHAR(40),
        channel VARCHAR(20) NOT NULL DEFAULT 'WHATSAPP',
        status VARCHAR(20) NOT NULL DEFAULT 'SENT',
        suppress_reason VARCHAR(50),
        scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        sent_at TIMESTAMPTZ,
        responded_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS service_feedback (
        id VARCHAR(60) PRIMARY KEY,
        request_id VARCHAR(60),
        job_card_id VARCHAR(60) NOT NULL,
        branch_id VARCHAR(50) NOT NULL DEFAULT 'PLANT-01',
        customer_id VARCHAR(60) NOT NULL,
        customer_name VARCHAR(150),
        vehicle_reg_no VARCHAR(40),
        channel VARCHAR(20) NOT NULL DEFAULT 'WHATSAPP',
        rating SMALLINT NOT NULL,
        would_recommend SMALLINT,
        tags_csv TEXT,
        comment TEXT,
        callback_requested BOOLEAN NOT NULL DEFAULT FALSE,
        public_link_shown BOOLEAN NOT NULL DEFAULT TRUE,
        public_link_clicked_at TIMESTAMPTZ,
        is_valid BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS feedback_attributions (
        feedback_id VARCHAR(60) NOT NULL REFERENCES service_feedback(id) ON DELETE CASCADE,
        employee_id VARCHAR(60) NOT NULL,
        employee_name VARCHAR(120),
        role VARCHAR(20) NOT NULL,
        PRIMARY KEY (feedback_id, employee_id, role)
      );

      CREATE TABLE IF NOT EXISTS feedback_cases (
        id VARCHAR(60) PRIMARY KEY,
        feedback_id VARCHAR(60) UNIQUE REFERENCES service_feedback(id) ON DELETE CASCADE,
        branch_id VARCHAR(50) NOT NULL DEFAULT 'PLANT-01',
        customer_name VARCHAR(150),
        vehicle_reg_no VARCHAR(40),
        rating SMALLINT,
        tags_csv TEXT,
        severity VARCHAR(20) NOT NULL DEFAULT 'NORMAL',
        status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
        assigned_to VARCHAR(100),
        first_contact_due_at TIMESTAMPTZ NOT NULL,
        first_contacted_at TIMESTAMPTZ,
        resolution VARCHAR(30),
        rework_job_card_id VARCHAR(60),
        resolution_notes TEXT,
        customer_confirmed_resolved BOOLEAN,
        resolved_by VARCHAR(100),
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS google_reviews (
        id VARCHAR(60) PRIMARY KEY,
        branch_id VARCHAR(50) NOT NULL DEFAULT 'PLANT-01',
        external_review_id VARCHAR(120) UNIQUE NOT NULL,
        star_rating SMALLINT NOT NULL,
        reviewer_display_name VARCHAR(150),
        review_text TEXT,
        reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reply_text TEXT,
        replied_by VARCHAR(100),
        replied_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS feedback_vouchers (
        id VARCHAR(60) PRIMARY KEY,
        code VARCHAR(30) UNIQUE NOT NULL,
        voucher_type VARCHAR(30) NOT NULL DEFAULT 'THANK_YOU',
        customer_id VARCHAR(60) NOT NULL,
        customer_name VARCHAR(150),
        source_feedback_id VARCHAR(60),
        discount_amount NUMERIC(10,2) NOT NULL DEFAULT 100,
        min_bill_amount NUMERIC(10,2) NOT NULL DEFAULT 500,
        valid_until DATE NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        redeemed_invoice_no VARCHAR(60),
        redeemed_at TIMESTAMPTZ,
        approved_by VARCHAR(100),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const cnt = await pg.query('SELECT COUNT(*)::int AS c FROM service_feedback');
    if (Number(cnt.rows[0]?.c || 0) === 0) {
      const validUntil = new Date(Date.now() + 60 * 86400000).toISOString().split('T')[0];
      await pg.query(`
        INSERT INTO feedback_requests (id, job_card_id, branch_id, customer_id, customer_name, customer_phone, vehicle_reg_no, channel, status, sent_at, responded_at)
        VALUES
          ('FBR-SEED-1', 'JC/MSC1/2026/000010', 'PLANT-01', 'CUST-01', 'Snehal Patil', '9874534533', 'MH14YU0934', 'WHATSAPP', 'RESPONDED', NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 day'),
          ('FBR-SEED-2', 'JC/MSC1/2026/000012', 'PLANT-01', 'CUST-02', 'Rahul Jadhav', '9822011223', 'MH12AB1234', 'WHATSAPP', 'RESPONDED', NOW() - INTERVAL '1 day', NOW() - INTERVAL '3 hours'),
          ('FBR-SEED-3', 'JC/MSC2/2026/000008', 'PLANT-02', 'CUST-03', 'Vikram Deshmukh', '9765433221', 'MH14XY3100', 'WHATSAPP', 'RESPONDED', NOW() - INTERVAL '1 day', NOW() - INTERVAL '5 hours'),
          ('FBR-SEED-4', 'JC/MSC1/2026/000015', 'PLANT-01', 'CUST-04', 'Neha Kulkarni', '9923177889', 'MH12CD4411', 'WHATSAPP', 'SENT', NOW() - INTERVAL '6 hours', NULL)
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO service_feedback (id, request_id, job_card_id, branch_id, customer_id, customer_name, vehicle_reg_no, channel, rating, would_recommend, tags_csv, comment, callback_requested, public_link_shown, public_link_clicked_at)
        VALUES
          ('FB-SEED-1', 'FBR-SEED-1', 'JC/MSC1/2026/000010', 'PLANT-01', 'CUST-01', 'Snehal Patil', 'MH14YU0934', 'WHATSAPP', 5, 10, '', 'Smooth pickup and clean wash!', FALSE, TRUE, NOW() - INTERVAL '1 day'),
          ('FB-SEED-2', 'FBR-SEED-2', 'JC/MSC1/2026/000012', 'PLANT-01', 'CUST-02', 'Rahul Jadhav', 'MH12AB1234', 'WHATSAPP', 2, 4, 'BRAKES', 'Brakes squeaking after delivery.', TRUE, TRUE, NULL),
          ('FB-SEED-3', 'FBR-SEED-3', 'JC/MSC2/2026/000008', 'PLANT-02', 'CUST-03', 'Vikram Deshmukh', 'MH14XY3100', 'WHATSAPP', 5, 9, '', 'Fast service, very satisfied.', FALSE, TRUE, NOW() - INTERVAL '4 hours')
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO feedback_attributions (feedback_id, employee_id, employee_name, role)
        VALUES
          ('FB-SEED-1', 'EMP-1004', 'Suresh Patil', 'MECHANIC'),
          ('FB-SEED-2', 'EMP-9112', 'Ramesh Shinde', 'MECHANIC'),
          ('FB-SEED-3', 'EMP-1005', 'Amit Verma', 'MECHANIC')
        ON CONFLICT DO NOTHING
      `);

      await pg.query(`
        INSERT INTO feedback_cases (id, feedback_id, branch_id, customer_name, vehicle_reg_no, rating, tags_csv, severity, status, assigned_to, first_contact_due_at)
        VALUES ('FBC-SEED-1', 'FB-SEED-2', 'PLANT-01', 'Rahul Jadhav', 'MH12AB1234', 2, 'BRAKES', 'CRITICAL', 'OPEN', 'Branch 1 Manager', NOW() + INTERVAL '30 minutes')
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO google_reviews (id, branch_id, external_review_id, star_rating, reviewer_display_name, review_text, reviewed_at)
        VALUES
          ('GRV-SEED-1', 'PLANT-01', 'G-REV-9901', 5, 'Snehal P.', 'Great two-wheeler service center in Pune. Prompt delivery!', NOW() - INTERVAL '1 day'),
          ('GRV-SEED-2', 'PLANT-02', 'G-REV-9902', 3, 'Anil K.', 'Service was good but waiting time at billing was 15 mins.', NOW() - INTERVAL '8 hours')
        ON CONFLICT (id) DO NOTHING
      `);

      await pg.query(`
        INSERT INTO feedback_vouchers (id, code, voucher_type, customer_id, customer_name, source_feedback_id, discount_amount, min_bill_amount, valid_until, status)
        VALUES
          ('VCH-SEED-1', 'THX-100-934', 'THANK_YOU', 'CUST-01', 'Snehal Patil', 'FB-SEED-1', 100, 500, $1, 'ACTIVE'),
          ('VCH-SEED-2', 'REF-SNH-100', 'REFERRAL_FRIEND', 'CUST-01', 'Snehal Patil', NULL, 100, 500, $1, 'ACTIVE')
        ON CONFLICT (id) DO NOTHING
      `, [validUntil]);
    }

    _fbTablesEnsured = true;
  } catch (e) {
    console.warn('[Feedback ensureTables Warn]', e.message);
  }
}

function determineSeverity(rating, tagsArr) {
  const safetyTags = ['BRAKES', 'STEERING', 'TYRE', 'CHAIN', 'OIL_LEAK', 'FUEL_LEAK'];
  if ((tagsArr || []).some(t => safetyTags.includes(String(t).toUpperCase()))) return 'CRITICAL';
  if (Number(rating) <= 2) return 'HIGH';
  return 'NORMAL';
}

async function handleRequest(req, res, pathname, parsedUrl) {
  if (!pathname.startsWith('/api/feedback')) return false;
  await ensureFeedbackTables();

  // 1. GET & POST /api/feedback/config
  if (pathname === '/api/feedback/config') {
    if (req.method === 'GET') {
      const cfg = (await pg.query("SELECT * FROM feedback_config WHERE id = 'DEFAULT'")).rows[0];
      return sendJson(res, 200, cfg || {});
    }
    if (req.method === 'POST') {
      return parseBody(req, async (err, body) => {
        try {
          await pg.query(`
            UPDATE feedback_config SET
              send_delay_hours = $1,
              first_contact_minutes_critical = $2,
              min_ratings_for_ranking = $3,
              thank_you_voucher_amount = $4,
              updated_by = $5,
              updated_at = NOW()
            WHERE id = 'DEFAULT'
          `, [
            Number(body.send_delay_hours || 24),
            Number(body.first_contact_minutes_critical || 30),
            Number(body.min_ratings_for_ranking || 20),
            Number(body.thank_you_voucher_amount || 100),
            body.updated_by || 'Owner'
          ]);
          const updated = (await pg.query("SELECT * FROM feedback_config WHERE id = 'DEFAULT'")).rows[0];
          return sendJson(res, 200, { message: 'Feedback & Reputation settings updated.', config: updated });
        } catch (e) {
          return sendJson(res, 500, { error: e.message });
        }
      });
    }
  }

  // 2. GET /api/feedback/dashboard
  if (req.method === 'GET' && pathname === '/api/feedback/dashboard') {
    try {
      const facilityId = parsedUrl.query.facility_id || 'ALL';
      const cfg = (await pg.query("SELECT * FROM feedback_config WHERE id = 'DEFAULT'")).rows[0] || {};
      const facSql = facilityId !== 'ALL' ? ' WHERE branch_id = $1' : '';
      const facParams = facilityId !== 'ALL' ? [facilityId] : [];

      const reqRes = await pg.query(`SELECT * FROM feedback_requests ${facSql}`, facParams);
      const fbRes = await pg.query(`SELECT * FROM service_feedback ${facSql} ORDER BY created_at DESC`, facParams);
      const caseRes = await pg.query(`SELECT * FROM feedback_cases ${facSql} ORDER BY CASE severity WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2 ELSE 3 END, created_at DESC`, facParams);
      const grvRes = await pg.query(`SELECT * FROM google_reviews ${facSql} ORDER BY reviewed_at DESC`, facParams);
      const vchRes = await pg.query(`SELECT * FROM feedback_vouchers ORDER BY created_at DESC LIMIT 50`);
      const attrRes = await pg.query(`
        SELECT a.employee_id, a.employee_name, a.role, f.rating, f.tags_csv
        FROM feedback_attributions a
        JOIN service_feedback f ON f.id = a.feedback_id
        WHERE f.is_valid = TRUE ${facilityId !== 'ALL' ? 'AND f.branch_id = $1' : ''}
      `, facParams);

      const delivered = reqRes.rows.filter(r => ['SENT', 'RESPONDED'].includes(r.status)).length;
      const validFbs = fbRes.rows.filter(f => f.is_valid);
      const responses = validFbs.length;
      const responseRate = delivered > 0 ? Math.round((responses / delivered) * 100) : 0;
      const avgRating = responses > 0 ? Math.round((validFbs.reduce((s, f) => s + Number(f.rating), 0) / responses) * 10) / 10 : 0;
      const csatPct = responses > 0 ? Math.round((validFbs.filter(f => Number(f.rating) >= 4).length / responses) * 100) : 0;
      const googleClicks = validFbs.filter(f => f.public_link_clicked_at).length;
      const awaitingReply = grvRes.rows.filter(g => !g.replied_at).length;

      // Bayesian Adjusted Staff Ratings
      const weight = Number(cfg.shrinkage_weight || 10);
      const staffMap = new Map();
      attrRes.rows.forEach(a => {
        const key = `${a.employee_id}_${a.role}`;
        if (!staffMap.has(key)) staffMap.set(key, { employee_id: a.employee_id, employee_name: a.employee_name, role: a.role, count: 0, sum: 0, themes: new Set() });
        const st = staffMap.get(key);
        st.count += 1;
        st.sum += Number(a.rating);
        if (a.tags_csv) a.tags_csv.split(',').filter(Boolean).forEach(t => st.themes.add(t));
      });
      const staffRatings = Array.from(staffMap.values()).map(s => {
        const rawAvg = Math.round((s.sum / s.count) * 100) / 100;
        const adjAvg = Math.round(((s.sum + weight * (avgRating || 4.5)) / (s.count + weight)) * 100) / 100;
        return {
          ...s,
          raw_avg: rawAvg,
          adjusted_avg: adjAvg,
          meets_min_sample: s.count >= Number(cfg.min_ratings_for_ranking || 20),
          themes: Array.from(s.themes).join(', ') || '—'
        };
      });

      return sendJson(res, 200, {
        config: cfg,
        kpis: {
          requests_delivered: delivered,
          responses,
          response_rate_pct: responseRate,
          avg_rating: avgRating,
          csat_pct: csatPct,
          unhappy_cases_open: caseRes.rows.filter(c => !['RESOLVED', 'CLOSED'].includes(c.status)).length,
          unhappy_cases_total: caseRes.rows.length,
          google_link_clicks: googleClicks,
          google_reviews_awaiting_reply: awaitingReply
        },
        feedbacks: fbRes.rows,
        cases: caseRes.rows,
        google_reviews: grvRes.rows,
        vouchers: vchRes.rows,
        staff_ratings: staffRatings
      });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 3. POST /api/feedback/submit - Policy-Safe Survey Submission (NO Review Gating!)
  if (req.method === 'POST' && pathname === '/api/feedback/submit') {
    return parseBody(req, async (err, body) => {
      try {
        const rating = Number(body.rating);
        if (!rating || rating < 1 || rating > 5) {
          return sendJson(res, 400, { error: 'Rating must be between 1 and 5 stars.' });
        }
        const cfg = (await pg.query("SELECT * FROM feedback_config WHERE id = 'DEFAULT'")).rows[0] || {};
        const fbId = 'FB-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
        const tagsArr = Array.isArray(body.tags) ? body.tags : (body.tags_csv ? String(body.tags_csv).split(',').filter(Boolean) : []);
        const tagsCsv = tagsArr.join(',');

        // Policy-safe rule: public_link_shown is ALWAYS true for every respondent!
        await pg.query(`
          INSERT INTO service_feedback (
            id, job_card_id, branch_id, customer_id, customer_name, vehicle_reg_no,
            channel, rating, would_recommend, tags_csv, comment, callback_requested, public_link_shown
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE)
        `, [
          fbId, body.job_card_id || 'JC-NEW', body.branch_id || 'PLANT-01',
          body.customer_id || 'CUST-NEW', body.customer_name || 'Customer', body.vehicle_reg_no || 'MH12AB1234',
          body.channel || 'WHATSAPP', rating, body.would_recommend ? Number(body.would_recommend) : null,
          tagsCsv, body.comment || '', Boolean(body.callback_requested)
        ]);

        if (body.mechanic_id) {
          await pg.query(`
            INSERT INTO feedback_attributions (feedback_id, employee_id, employee_name, role)
            VALUES ($1,$2,$3,'MECHANIC') ON CONFLICT DO NOTHING
          `, [fbId, body.mechanic_id, body.mechanic_name || body.mechanic_id]);
        }

        // Issue Thank-You Voucher for completing survey (NEVER conditional on Google review!)
        let voucherCode = null;
        if (cfg.thank_you_voucher_amount > 0) {
          voucherCode = 'THX-' + Math.floor(100000 + Math.random() * 900000);
          const validUntil = new Date(Date.now() + Number(cfg.thank_you_voucher_valid_days || 60) * 86400000).toISOString().split('T')[0];
          await pg.query(`
            INSERT INTO feedback_vouchers (id, code, voucher_type, customer_id, customer_name, source_feedback_id, discount_amount, min_bill_amount, valid_until, status)
            VALUES ($1,$2,'THANK_YOU',$3,$4,$5,$6,$7,$8,'ACTIVE')
          `, ['VCH-' + Date.now(), voucherCode, body.customer_id || 'CUST-NEW', body.customer_name || 'Customer', fbId, Number(cfg.thank_you_voucher_amount || 100), Number(cfg.thank_you_voucher_min_bill || 500), validUntil]);
        }

        // Auto-open Complaint / Follow-up Case for 1-3 stars
        let createdCase = null;
        if (rating <= 3) {
          const severity = determineSeverity(rating, tagsArr);
          const slaMins = severity === 'CRITICAL' ? Number(cfg.first_contact_minutes_critical || 30) : (severity === 'HIGH' ? Number(cfg.first_contact_minutes_high || 120) : Number(cfg.first_contact_minutes_normal || 480));
          const dueAt = new Date(Date.now() + slaMins * 60000).toISOString();
          const caseId = 'FBC-' + Date.now();
          await pg.query(`
            INSERT INTO feedback_cases (id, feedback_id, branch_id, customer_name, vehicle_reg_no, rating, tags_csv, severity, status, assigned_to, first_contact_due_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'OPEN',$9,$10)
          `, [caseId, fbId, body.branch_id || 'PLANT-01', body.customer_name || 'Customer', body.vehicle_reg_no || 'MH12AB1234', rating, tagsCsv, severity, 'Branch Manager', dueAt]);
          createdCase = { id: caseId, severity, first_contact_due_at: dueAt };
        }

        return sendJson(res, 201, {
          message: 'Thank you for your feedback! Optional Google review link is shown identically to all respondents.',
          feedback_id: fbId,
          voucher_code: voucherCode,
          case_created: createdCase,
          public_review_url: 'https://g.page/r/stockiq-garage/review'
        });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 4. POST /api/feedback/cases/:id/update - Contact / Resolve / Close Case (Maker-Checker)
  const caseMatch = pathname.match(/^\/api\/feedback\/cases\/([a-zA-Z0-9_\-]+)\/update$/);
  if (req.method === 'POST' && caseMatch) {
    const caseId = caseMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const c = (await pg.query('SELECT * FROM feedback_cases WHERE id = $1', [caseId])).rows[0];
        if (!c) return sendJson(res, 404, { error: 'Complaint case not found.' });

        const actor = (body.actor || 'Branch Manager').trim();
        const status = body.status || 'CONTACTED';

        // Rule: Attributed staff cannot close the case!
        if (['RESOLVED', 'CLOSED'].includes(status)) {
          const attrs = (await pg.query('SELECT employee_name, employee_id FROM feedback_attributions WHERE feedback_id = $1', [c.feedback_id])).rows;
          const isAttributed = attrs.some(a =>
            (a.employee_name && a.employee_name.trim().toLowerCase() === actor.toLowerCase()) ||
            (a.employee_id && a.employee_id.trim().toLowerCase() === actor.toLowerCase())
          );
          if (isAttributed) {
            return sendJson(res, 403, { error: 'Governance Violation: Staff attributed to this job card feedback cannot close the complaint case.' });
          }
        }

        await pg.query(`
          UPDATE feedback_cases SET
            status = $1,
            first_contacted_at = COALESCE(first_contacted_at, NOW()),
            resolution = COALESCE($2, resolution),
            resolution_notes = COALESCE($3, resolution_notes),
            customer_confirmed_resolved = COALESCE($4, customer_confirmed_resolved),
            resolved_by = CASE WHEN $1 IN ('RESOLVED','CLOSED') THEN $5 ELSE resolved_by END,
            resolved_at = CASE WHEN $1 IN ('RESOLVED','CLOSED') THEN NOW() ELSE resolved_at END
          WHERE id = $6
        `, [status, body.resolution || null, body.resolution_notes || null, body.customer_confirmed_resolved ?? null, actor, caseId]);

        return sendJson(res, 200, { message: `Case ${caseId} updated to ${status}.` });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 5. POST /api/feedback/google-reviews/reply - Reply to Google Review
  if (req.method === 'POST' && pathname === '/api/feedback/google-reviews/reply') {
    return parseBody(req, async (err, body) => {
      try {
        if (!body.id || !body.reply_text) return sendJson(res, 400, { error: 'Review ID and reply text required.' });
        await pg.query(`UPDATE google_reviews SET reply_text = $1, replied_by = $2, replied_at = NOW() WHERE id = $3`,
          [body.reply_text.trim(), body.replied_by || 'Manager', body.id]);
        return sendJson(res, 200, { message: 'Google review reply recorded.' });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  return false;
}

module.exports = { handleRequest };
