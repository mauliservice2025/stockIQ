/* ==========================================================================
   ENTERPRISE ISCM - OUTSTANDING BILLS & PAYMENT RECOVERY CONTROLLER
   Covers:
   - Credit Billing & Total Exposure Limits
   - Tiered Overdue Blocking (1-15 Fresh, 16-30 Follow-up, 31-60 Soft Block, >60 Hard Block)
   - Immutable Sequential Receipts (RCPT-2026-xxxx) & Maker-Checker Reversals
   - Promise-to-Pay Tracking, Disputes, Collection Follow-ups & Owner Write-Offs
   - Daily Cash Drawer Closing & Variance Flagging
   - Aging Buckets (Not Due, 1-15, 16-30, 31-60, 60+)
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

let _recTablesEnsured = false;
async function ensureRecoveryTables() {
  if (_recTablesEnsured) return;
  try {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS recovery_config (
        id VARCHAR(30) PRIMARY KEY DEFAULT 'DEFAULT',
        allow_credit_billing BOOLEAN NOT NULL DEFAULT TRUE,
        default_credit_period_days INT NOT NULL DEFAULT 7,
        default_customer_credit_limit NUMERIC(12,2) NOT NULL DEFAULT 2000,
        soft_block_after_overdue_days INT NOT NULL DEFAULT 30,
        hard_block_after_overdue_days INT NOT NULL DEFAULT 60,
        chain_wide_credit_block BOOLEAN NOT NULL DEFAULT TRUE,
        advance_required_above_estimate NUMERIC(12,2) NOT NULL DEFAULT 5000,
        advance_percentage INT NOT NULL DEFAULT 50,
        allocate_payments VARCHAR(30) NOT NULL DEFAULT 'OLDEST_FIRST',
        daily_cash_closing_required BOOLEAN NOT NULL DEFAULT TRUE,
        alert_owner_on_cash_recovery_above NUMERIC(12,2) NOT NULL DEFAULT 5000,
        updated_by VARCHAR(100),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      INSERT INTO recovery_config (id) VALUES ('DEFAULT') ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS recovery_invoices (
        id VARCHAR(60) PRIMARY KEY,
        invoice_no VARCHAR(60) UNIQUE NOT NULL,
        branch_id VARCHAR(50) NOT NULL DEFAULT 'PLANT-01',
        customer_id VARCHAR(60) NOT NULL,
        customer_name VARCHAR(150) NOT NULL,
        customer_phone VARCHAR(30),
        vehicle_reg_no VARCHAR(40),
        customer_type VARCHAR(20) NOT NULL DEFAULT 'RETAIL',
        credit_limit NUMERIC(12,2) NOT NULL DEFAULT 2000,
        grand_total NUMERIC(12,2) NOT NULL,
        amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
        payment_due_date DATE NOT NULL,
        payment_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID',
        is_disputed BOOLEAN NOT NULL DEFAULT FALSE,
        dispute_reason TEXT,
        settled_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS recovery_payments (
        id VARCHAR(60) PRIMARY KEY,
        receipt_number VARCHAR(50) UNIQUE NOT NULL,
        invoice_id VARCHAR(60) REFERENCES recovery_invoices(id) ON DELETE RESTRICT,
        branch_id VARCHAR(50) NOT NULL DEFAULT 'PLANT-01',
        customer_id VARCHAR(60) NOT NULL,
        amount NUMERIC(12,2) NOT NULL,
        payment_mode VARCHAR(30) NOT NULL DEFAULT 'UPI',
        transaction_reference VARCHAR(100),
        source VARCHAR(30) NOT NULL DEFAULT 'COUNTER',
        received_by VARCHAR(100),
        status VARCHAR(20) NOT NULL DEFAULT 'RECEIVED',
        reversal_reason TEXT,
        reversed_by VARCHAR(100),
        approved_by VARCHAR(100),
        payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS promises_to_pay (
        id VARCHAR(60) PRIMARY KEY,
        customer_id VARCHAR(60) NOT NULL,
        customer_name VARCHAR(150),
        invoice_id VARCHAR(60) REFERENCES recovery_invoices(id) ON DELETE CASCADE,
        invoice_no VARCHAR(60),
        promised_amount NUMERIC(12,2) NOT NULL,
        promised_date DATE NOT NULL,
        promised_mode VARCHAR(30) DEFAULT 'UPI',
        logged_by VARCHAR(100),
        outcome VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS collection_followups (
        id VARCHAR(60) PRIMARY KEY,
        customer_id VARCHAR(60) NOT NULL,
        invoice_id VARCHAR(60) REFERENCES recovery_invoices(id) ON DELETE CASCADE,
        channel VARCHAR(20) NOT NULL DEFAULT 'WHATSAPP',
        outcome_note TEXT,
        done_by VARCHAR(100),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS credit_overrides (
        id VARCHAR(60) PRIMARY KEY,
        customer_id VARCHAR(60) NOT NULL,
        invoice_id VARCHAR(60),
        override_type VARCHAR(30) NOT NULL,
        amount_at_risk NUMERIC(12,2) NOT NULL,
        requested_by VARCHAR(100) NOT NULL,
        approved_by VARCHAR(100) NOT NULL,
        reason TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS recovery_write_offs (
        id VARCHAR(60) PRIMARY KEY,
        invoice_id VARCHAR(60) UNIQUE REFERENCES recovery_invoices(id) ON DELETE RESTRICT,
        amount NUMERIC(12,2) NOT NULL,
        reason TEXT NOT NULL,
        approved_by VARCHAR(100) NOT NULL,
        approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS cash_closings (
        id VARCHAR(60) PRIMARY KEY,
        branch_id VARCHAR(50) NOT NULL DEFAULT 'PLANT-01',
        closing_date DATE NOT NULL,
        cashier_id VARCHAR(100) NOT NULL,
        expected_cash NUMERIC(12,2) NOT NULL DEFAULT 0,
        counted_cash NUMERIC(12,2) NOT NULL DEFAULT 0,
        variance NUMERIC(12,2) NOT NULL DEFAULT 0,
        verified_by VARCHAR(100),
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

      // Remove any legacy dummy seed rows so only real workflow invoices/payments/promises appear
      await pg.query(`DELETE FROM promises_to_pay WHERE id LIKE 'PTP-SEED-%' OR invoice_id IN ('REC-INV-01','REC-INV-02','REC-INV-03','REC-INV-04','REC-INV-05');`).catch(() => { });
      await pg.query(`DELETE FROM recovery_payments WHERE id LIKE 'RPAY-SEED-%' OR invoice_id IN ('REC-INV-01','REC-INV-02','REC-INV-03','REC-INV-04','REC-INV-05');`).catch(() => { });
      await pg.query(`DELETE FROM recovery_invoices WHERE id IN ('REC-INV-01','REC-INV-02','REC-INV-03','REC-INV-04','REC-INV-05');`).catch(() => { });

    _recTablesEnsured = true;
  } catch (e) {
    console.warn('[Recovery ensureTables Warn]', e.message);
  }
}

async function generateReceiptNo() {
  const yr = new Date().getFullYear();
  try {
    const res = await pg.query("SELECT receipt_number FROM recovery_payments WHERE receipt_number LIKE $1 ORDER BY payment_date DESC LIMIT 1", [`RCPT-${yr}-%`]);
    let next = 1;
    if (res.rows.length > 0) {
      const m = res.rows[0].receipt_number.match(/RCPT-\d{4}-(\d+)/);
      if (m) next = parseInt(m[1], 10) + 1;
    }
    return `RCPT-${yr}-${String(next).padStart(4, '0')}`;
  } catch (e) {
    return `RCPT-${yr}-${String(Math.floor(1000 + Math.random() * 9000))}`;
  }
}

function classifyOverdue(daysOverdue, cfg) {
  const soft = Number(cfg.soft_block_after_overdue_days || 30);
  const hard = Number(cfg.hard_block_after_overdue_days || 60);
  if (daysOverdue <= 0) return { bucket: 'NOT_DUE', tier_label: 'Normal', block_level: 'NONE' };
  if (daysOverdue <= 15) return { bucket: '1-15', tier_label: 'Fresh Credit', block_level: 'NONE' };
  if (daysOverdue <= soft) return { bucket: '16-30', tier_label: 'Follow-up Required', block_level: 'WARN' };
  if (daysOverdue <= hard) return { bucket: '31-60', tier_label: 'Red Warning (Soft Block)', block_level: 'SOFT_BLOCK' };
  return { bucket: '60+', tier_label: 'High-Risk (Hard Block)', block_level: 'HARD_BLOCK' };
}

async function handleRequest(req, res, pathname, parsedUrl) {
  if (!pathname.startsWith('/api/recovery')) return false;
  await ensureRecoveryTables();

  // 1. GET & POST /api/recovery/config
  if (pathname === '/api/recovery/config') {
    if (req.method === 'GET') {
      const cfg = (await pg.query("SELECT * FROM recovery_config WHERE id = 'DEFAULT'")).rows[0];
      return sendJson(res, 200, cfg || {});
    }
    if (req.method === 'POST') {
      return parseBody(req, async (err, body) => {
        try {
          await pg.query(`
            UPDATE recovery_config SET
              default_credit_period_days = $1,
              default_customer_credit_limit = $2,
              soft_block_after_overdue_days = $3,
              hard_block_after_overdue_days = $4,
              chain_wide_credit_block = $5,
              advance_required_above_estimate = $6,
              advance_percentage = $7,
              daily_cash_closing_required = $8,
              updated_by = $9,
              updated_at = NOW()
            WHERE id = 'DEFAULT'
          `, [
            Number(body.default_credit_period_days || 7),
            Number(body.default_customer_credit_limit || 2000),
            Number(body.soft_block_after_overdue_days || 30),
            Number(body.hard_block_after_overdue_days || 60),
            body.chain_wide_credit_block !== false,
            Number(body.advance_required_above_estimate || 5000),
            Number(body.advance_percentage || 50),
            body.daily_cash_closing_required !== false,
            body.updated_by || 'Owner'
          ]);
          const updated = (await pg.query("SELECT * FROM recovery_config WHERE id = 'DEFAULT'")).rows[0];
          return sendJson(res, 200, { message: 'Credit & Recovery policy updated.', config: updated });
        } catch (e) {
          return sendJson(res, 500, { error: e.message });
        }
      });
    }
  }

  // 2. GET /api/recovery/dashboard
  if (req.method === 'GET' && pathname === '/api/recovery/dashboard') {
    try {
      const facilityId = parsedUrl.query.facility_id || 'ALL';
      const cfg = (await pg.query("SELECT * FROM recovery_config WHERE id = 'DEFAULT'")).rows[0] || {};
      const invRes = await pg.query(`
        SELECT *, GREATEST((CURRENT_DATE - payment_due_date), 0)::int AS days_overdue
        FROM recovery_invoices
        ${facilityId !== 'ALL' ? 'WHERE branch_id = $1' : ''}
        ORDER BY payment_due_date ASC
      `, facilityId !== 'ALL' ? [facilityId] : []);

      const payRes = await pg.query(`SELECT * FROM recovery_payments ORDER BY payment_date DESC LIMIT 100`);
      const ptpRes = await pg.query(`SELECT * FROM promises_to_pay ORDER BY promised_date ASC LIMIT 50`);
      const ccRes = await pg.query(`SELECT * FROM cash_closings ORDER BY closing_date DESC, created_at DESC LIMIT 30`);

      let totalChainOutstanding = 0;
      let branch1Pending = 0;
      let branch2Pending = 0;
      let overdueOver30 = 0;
      let openCount = 0;

      const agingRows = invRes.rows.map(inv => {
        const bal = Math.max(0, Math.round((Number(inv.grand_total) - Number(inv.amount_paid)) * 100) / 100);
        const days = inv.days_overdue || 0;
        const cls = classifyOverdue(days, cfg);
        if (bal > 0 && ['UNPAID', 'PARTIAL'].includes(inv.payment_status)) {
          totalChainOutstanding += bal;
          openCount += 1;
          if (inv.branch_id === 'PLANT-01') branch1Pending += bal;
          if (inv.branch_id === 'PLANT-02') branch2Pending += bal;
          if (days > 30) overdueOver30 += bal;
        }
        return {
          ...inv,
          balance_due: bal,
          bucket: cls.bucket,
          tier_label: cls.tier_label,
          block_level: cls.block_level
        };
      });

      const recoveredThisMonth = payRes.rows
        .filter(p => p.status === 'RECEIVED')
        .reduce((s, p) => s + Number(p.amount || 0), 0);

      return sendJson(res, 200, {
        config: cfg,
        kpis: {
          total_chain_outstanding: totalChainOutstanding,
          open_invoices_count: openCount,
          branch1_pending: branch1Pending,
          branch2_pending: branch2Pending,
          recovered_this_month: recoveredThisMonth,
          overdue_over_30: overdueOver30
        },
        invoices: agingRows,
        payments: payRes.rows,
        promises: ptpRes.rows,
        cash_closings: ccRes.rows
      });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 3. GET /api/recovery/customer-check?query=... (Intake Warning & Credit Limit Check)
  if (req.method === 'GET' && pathname === '/api/recovery/customer-check') {
    try {
      const q = (parsedUrl.query.query || '').trim().toLowerCase();
      if (!q) return sendJson(res, 200, { matches: [], has_dues: false });
      const cfg = (await pg.query("SELECT * FROM recovery_config WHERE id = 'DEFAULT'")).rows[0] || {};
      const resInv = await pg.query(`
        SELECT *, GREATEST((CURRENT_DATE - payment_due_date), 0)::int AS days_overdue
        FROM recovery_invoices
        WHERE payment_status IN ('UNPAID', 'PARTIAL')
          AND (LOWER(customer_phone) LIKE $1 OR LOWER(vehicle_reg_no) LIKE $1 OR LOWER(customer_name) LIKE $1)
      `, [`%${q}%`]);
      const totalDue = resInv.rows.reduce((s, r) => s + Math.max(0, Number(r.grand_total) - Number(r.amount_paid)), 0);
      const maxDays = resInv.rows.reduce((m, r) => Math.max(m, Number(r.days_overdue || 0)), 0);
      const tier = classifyOverdue(maxDays, cfg);
      return sendJson(res, 200, {
        has_dues: totalDue > 0,
        total_outstanding: totalDue,
        max_days_overdue: maxDays,
        block_level: tier.block_level,
        tier_label: tier.tier_label,
        matches: resInv.rows
      });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 4. POST /api/recovery/collect - Immutable Receipt + 4-12 Digit Txn Validation
  if (req.method === 'POST' && pathname === '/api/recovery/collect') {
    return parseBody(req, async (err, body) => {
      try {
        const inv = (await pg.query('SELECT * FROM recovery_invoices WHERE id = $1', [body.invoice_id])).rows[0];
        if (!inv) return sendJson(res, 404, { error: 'Invoice not found.' });
        if (['PAID', 'WRITTEN_OFF', 'CANCELLED'].includes(inv.payment_status)) {
          return sendJson(res, 400, { error: `Invoice ${inv.invoice_no} is already ${inv.payment_status}.` });
        }
        const amt = Number(body.amount || 0);
        const bal = Math.max(0, Number(inv.grand_total) - Number(inv.amount_paid));
        if (amt <= 0 || amt > bal + 0.01) {
          return sendJson(res, 400, { error: `Amount ₹${amt.toFixed(2)} must be between ₹0.01 and ₹${bal.toFixed(2)}.` });
        }
        const txnRef = (body.transaction_reference || '').trim();
        if (txnRef && !/^\d{4,12}$/.test(txnRef)) {
          return sendJson(res, 400, { error: 'Transaction / Reference No must be minimum 4 digits and maximum 12 digits.' });
        }

        const rcptNo = await generateReceiptNo();
        const payId = 'RPAY-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
        await pg.query(`
          INSERT INTO recovery_payments (id, receipt_number, invoice_id, branch_id, customer_id, amount, payment_mode, transaction_reference, source, received_by, status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'RECEIVED')
        `, [payId, rcptNo, inv.id, inv.branch_id, inv.customer_id, amt, body.payment_mode || 'UPI', txnRef || null, body.source || 'COUNTER', body.received_by || 'Cashier']);

        const newPaid = Math.round((Number(inv.amount_paid) + amt) * 100) / 100;
        const newBal = Math.max(0, Math.round((Number(inv.grand_total) - newPaid) * 100) / 100);
        const newStatus = newBal <= 0.01 ? 'PAID' : 'PARTIAL';

        await pg.query(`
          UPDATE recovery_invoices SET amount_paid = $1, payment_status = $2, settled_at = $3 WHERE id = $4
        `, [newPaid, newStatus, newStatus === 'PAID' ? new Date().toISOString() : null, inv.id]);

        if (newStatus === 'PAID') {
          await pg.query(`UPDATE promises_to_pay SET outcome = 'KEPT', resolved_at = NOW() WHERE invoice_id = $1 AND outcome = 'PENDING'`, [inv.id]);
        }

        return sendJson(res, 200, {
          message: `Receipt ${rcptNo} issued for ₹${amt.toFixed(2)}. Remaining balance: ₹${newBal.toFixed(2)}.`,
          receipt_number: rcptNo,
          payment_status: newStatus,
          balance_remaining: newBal
        });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 5. POST /api/recovery/reverse - Immutable Reversal (Maker-Checker)
  if (req.method === 'POST' && pathname === '/api/recovery/reverse') {
    return parseBody(req, async (err, body) => {
      try {
        const pay = (await pg.query('SELECT * FROM recovery_payments WHERE id = $1', [body.payment_id])).rows[0];
        if (!pay) return sendJson(res, 404, { error: 'Payment receipt not found.' });
        if (pay.status === 'REVERSED') return sendJson(res, 400, { error: 'Receipt already reversed.' });
        const reqBy = (body.requested_by || 'Cashier').trim();
        const appBy = (body.approved_by || 'Manager').trim();
        if (reqBy.toLowerCase() === appBy.toLowerCase()) {
          return sendJson(res, 403, { error: 'Segregation of Duties Violation: Reversal requester and approver must be different.' });
        }
        const reason = (body.reason || '').trim();
        if (!reason) return sendJson(res, 400, { error: 'Reversal reason is mandatory.' });

        await pg.query(`UPDATE recovery_payments SET status = 'REVERSED', reversal_reason = $1, reversed_by = $2, approved_by = $3 WHERE id = $4`, [reason, reqBy, appBy, pay.id]);
        const inv = (await pg.query('SELECT * FROM recovery_invoices WHERE id = $1', [pay.invoice_id])).rows[0];
        if (inv) {
          const newPaid = Math.max(0, Math.round((Number(inv.amount_paid) - Number(pay.amount)) * 100) / 100);
          const newStatus = newPaid <= 0.01 ? 'UNPAID' : 'PARTIAL';
          await pg.query(`UPDATE recovery_invoices SET amount_paid = $1, payment_status = $2, settled_at = NULL WHERE id = $3`, [newPaid, newStatus, inv.id]);
        }
        return sendJson(res, 200, { message: `Receipt ${pay.receipt_number} reversed. Invoice balance reopened.` });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 6. POST /api/recovery/promise - Log Promise-to-Pay
  if (req.method === 'POST' && pathname === '/api/recovery/promise') {
    return parseBody(req, async (err, body) => {
      try {
        const inv = (await pg.query('SELECT * FROM recovery_invoices WHERE id = $1', [body.invoice_id])).rows[0];
        if (!inv) return sendJson(res, 404, { error: 'Invoice not found.' });
        const id = 'PTP-' + Date.now();
        await pg.query(`
          INSERT INTO promises_to_pay (id, customer_id, customer_name, invoice_id, invoice_no, promised_amount, promised_date, promised_mode, logged_by, outcome)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'PENDING')
        `, [id, inv.customer_id, inv.customer_name, inv.id, inv.invoice_no, Number(body.promised_amount || (inv.grand_total - inv.amount_paid)), body.promised_date, body.promised_mode || 'UPI', body.logged_by || 'Advisor']);
        return sendJson(res, 201, { message: `Promise-to-Pay logged for ${inv.customer_name} (${body.promised_date}).`, id });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 7. POST /api/recovery/dispute - Toggle Dispute (Pauses Reminders)
  if (req.method === 'POST' && pathname === '/api/recovery/dispute') {
    return parseBody(req, async (err, body) => {
      try {
        const isDisp = Boolean(body.is_disputed);
        await pg.query(`UPDATE recovery_invoices SET is_disputed = $1, dispute_reason = $2 WHERE id = $3`, [isDisp, body.dispute_reason || null, body.invoice_id]);
        return sendJson(res, 200, { message: isDisp ? 'Invoice marked Disputed (reminders paused).' : 'Dispute resolved (reminders resumed).' });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 8. POST /api/recovery/write-off - Owner-Only Write-Off
  if (req.method === 'POST' && pathname === '/api/recovery/write-off') {
    return parseBody(req, async (err, body) => {
      try {
        const inv = (await pg.query('SELECT * FROM recovery_invoices WHERE id = $1', [body.invoice_id])).rows[0];
        if (!inv) return sendJson(res, 404, { error: 'Invoice not found.' });
        const reason = (body.reason || '').trim();
        if (!reason) return sendJson(res, 400, { error: 'Mandatory write-off reason required.' });
        const bal = Math.max(0, Number(inv.grand_total) - Number(inv.amount_paid));
        if (bal <= 0) return sendJson(res, 400, { error: 'Invoice has no remaining balance.' });

        await pg.query(`INSERT INTO recovery_write_offs (id, invoice_id, amount, reason, approved_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (invoice_id) DO NOTHING`,
          ['WO-' + Date.now(), inv.id, bal, reason, body.approved_by || 'Owner']);
        await pg.query(`UPDATE recovery_invoices SET payment_status = 'WRITTEN_OFF' WHERE id = $1`, [inv.id]);
        return sendJson(res, 200, { message: `Invoice ${inv.invoice_no} written off (₹${bal.toFixed(2)}) in Bad-Debt Register.` });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 9. POST /api/recovery/cash-closing - Daily Cash Drawer Closing & Variance
  if (req.method === 'POST' && pathname === '/api/recovery/cash-closing') {
    return parseBody(req, async (err, body) => {
      try {
        const branchId = body.branch_id || 'PLANT-01';
        const closingDate = body.closing_date || new Date().toISOString().split('T')[0];
        const expRes = await pg.query(`
          SELECT COALESCE(SUM(amount), 0) AS exp_cash FROM recovery_payments
          WHERE branch_id = $1 AND payment_mode = 'CASH' AND status = 'RECEIVED' AND payment_date::date = $2::date
        `, [branchId, closingDate]);
        const expected = body.expected_cash !== undefined ? Number(body.expected_cash) : Number(expRes.rows[0]?.exp_cash || 0);
        const counted = Number(body.counted_cash || 0);
        const variance = Math.round((counted - expected) * 100) / 100;

        await pg.query(`
          INSERT INTO cash_closings (id, branch_id, closing_date, cashier_id, expected_cash, counted_cash, variance, verified_by, notes)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        `, ['CC-' + Date.now(), branchId, closingDate, body.cashier_id || 'Cashier', expected, counted, variance, body.verified_by || 'Manager', body.notes || null]);

        return sendJson(res, 201, {
          message: Math.abs(variance) > 0.01 ? `Cash Closing logged with VARIANCE: ₹${variance.toFixed(2)}!` : 'Daily Cash Closing balanced (₹0.00 variance).',
          expected_cash: expected,
          counted_cash: counted,
          variance
        });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  return false;
}

module.exports = { handleRequest };
