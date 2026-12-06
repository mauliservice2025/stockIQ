/* ==========================================================================
   ENTERPRISE ISCM - RETURN TO VENDOR (RTV) API ROUTER & CONTROLLER
   Full BRD v1.0 Implementation: Stock reservation, physical dispatch,
   Return-in-Transit clearing, vendor RMA, inspection & settlement.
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

function getFinancialYear(dateStr) {
  const d = dateStr ? new Date(dateStr) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1-12
  const startYear = month >= 4 ? year : year - 1;
  const endYear = (startYear + 1) % 100;
  return `${startYear}-${String(endYear).padStart(2, '0')}`;
}

async function generateRtvNumber() {
  const fy = getFinancialYear();
  try {
    const res = await pg.query(
      "SELECT rtv_number FROM rtv_headers WHERE rtv_number LIKE $1 ORDER BY created_at DESC LIMIT 1",
      [`RTV/${fy}/%`]
    );
    let nextNum = 1;
    if (res.rows.length > 0) {
      const match = res.rows[0].rtv_number.match(/RTV\/\d{4}-\d{2}\/(\d+)/);
      if (match) nextNum = parseInt(match[1], 10) + 1;
    }
    return `RTV/${fy}/${String(nextNum).padStart(5, '0')}`;
  } catch (err) {
    return `RTV/${fy}/${String(Math.floor(10000 + Math.random() * 90000))}`;
  }
}

async function generateChallanNumber() {
  const fy = getFinancialYear();
  try {
    const res = await pg.query(
      "SELECT challan_number FROM rtv_dispatches WHERE challan_number LIKE $1 ORDER BY created_at DESC LIMIT 1",
      [`DC/RTV/${fy}/%`]
    );
    let nextNum = 1;
    if (res.rows.length > 0) {
      const match = res.rows[0].challan_number.match(/DC\/RTV\/\d{4}-\d{2}\/(\d+)/);
      if (match) nextNum = parseInt(match[1], 10) + 1;
    }
    return `DC/RTV/${fy}/${String(nextNum).padStart(5, '0')}`;
  } catch (err) {
    return `DC/RTV/${fy}/${String(Math.floor(10000 + Math.random() * 90000))}`;
  }
}

async function logAudit(rtvId, action, actorId, actorName, actorRole, remarks, snapshot = null) {
  try {
    const auditId = 'AUD-RTV-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
    await pg.query(`
      INSERT INTO rtv_audit_trail (id, rtv_id, action, actor_id, actor_name, actor_role, remarks, snapshot, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
    `, [auditId, rtvId, action, actorId || null, actorName || 'System', actorRole || 'User', remarks, snapshot ? JSON.stringify(snapshot) : null]);
  } catch (e) {
    console.warn('[RTV Audit Error]', e.message);
  }
}

let _rtvTablesEnsured = false;
async function ensureRtvTables() {
  if (_rtvTablesEnsured) return;
  try {
    await pg.query(`
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS rma_agreed_settlement VARCHAR(50);
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS rma_restocking_fee_pct NUMERIC(5,2) DEFAULT 0;
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS rma_freight_payer VARCHAR(50);
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS rma_pickup_date DATE;
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS rma_notes TEXT;
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS rma_recorded_by VARCHAR(100);
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS rma_recorded_at TIMESTAMP;
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS cancelled_reason TEXT;
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS cancelled_by VARCHAR(100);
      ALTER TABLE rtv_headers ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP;
      ALTER TABLE rtv_dispatches ADD COLUMN IF NOT EXISTS print_count INT DEFAULT 0;

      CREATE TABLE IF NOT EXISTS vendor_credit_notes (
        id VARCHAR(50) PRIMARY KEY,
        internal_cn_number VARCHAR(50) UNIQUE NOT NULL,
        supplier_id VARCHAR(50) NOT NULL,
        supplier_name VARCHAR(150),
        vendor_cn_number VARCHAR(100) NOT NULL,
        cn_date DATE NOT NULL,
        rtv_id VARCHAR(50) REFERENCES rtv_headers(id) ON DELETE SET NULL,
        rtv_number VARCHAR(50),
        taxable_amount NUMERIC(15,2) DEFAULT 0,
        tax_amount NUMERIC(15,2) DEFAULT 0,
        restocking_fee NUMERIC(15,2) DEFAULT 0,
        total_credit_amount NUMERIC(15,2) NOT NULL,
        utilized_amount NUMERIC(15,2) DEFAULT 0,
        status VARCHAR(30) DEFAULT 'OPEN',
        created_by VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (supplier_id, vendor_cn_number)
      );

      CREATE TABLE IF NOT EXISTS vendor_credit_utilizations (
        id VARCHAR(50) PRIMARY KEY,
        credit_note_id VARCHAR(50) REFERENCES vendor_credit_notes(id) ON DELETE RESTRICT,
        vendor_invoice_no VARCHAR(100) NOT NULL,
        grn_id VARCHAR(50),
        applied_amount NUMERIC(15,2) NOT NULL,
        applied_date DATE NOT NULL,
        applied_by VARCHAR(100),
        approved_by VARCHAR(100),
        is_reversed BOOLEAN DEFAULT FALSE,
        reversed_at TIMESTAMP,
        reversed_by VARCHAR(100),
        reversal_reason TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    _rtvTablesEnsured = true;
  } catch (e) {
    console.warn('[RTV ensureRtvTables Warn]', e.message);
  }
}

async function generateVcnNumber() {
  const fy = getFinancialYear();
  try {
    const res = await pg.query(
      "SELECT internal_cn_number FROM vendor_credit_notes WHERE internal_cn_number LIKE $1 ORDER BY created_at DESC LIMIT 1",
      [`VCN/${fy}/%`]
    );
    let nextNum = 1;
    if (res.rows.length > 0) {
      const match = res.rows[0].internal_cn_number.match(/VCN\/\d{4}-\d{2}\/(\d+)/);
      if (match) nextNum = parseInt(match[1], 10) + 1;
    }
    return `VCN/${fy}/${String(nextNum).padStart(5, '0')}`;
  } catch (err) {
    return `VCN/${fy}/${String(Math.floor(10000 + Math.random() * 90000))}`;
  }
}

async function generateRrcNumber() {
  const fy = getFinancialYear();
  return `RRC/${fy}/${String(Math.floor(10000 + Math.random() * 90000))}`;
}

async function handleRequest(req, res, pathname, parsedUrl) {
  if (!pathname.startsWith('/api/rtv')) return false;
  await ensureRtvTables();

  // 0A. GET /api/rtv/credit-notes - Vendor Credit Note Register & Utilisation Trace
  if (req.method === 'GET' && pathname === '/api/rtv/credit-notes') {
    try {
      const supplierId = parsedUrl.query.supplier_id;
      let sql = `SELECT * FROM vendor_credit_notes WHERE 1=1`;
      const params = [];
      if (supplierId && supplierId !== 'ALL') {
        params.push(supplierId);
        sql += ` AND supplier_id = $${params.length}`;
      }
      sql += ` ORDER BY cn_date ASC, created_at ASC`;
      const cnRes = await pg.query(sql, params);
      const utilRes = await pg.query(`SELECT * FROM vendor_credit_utilizations ORDER BY created_at DESC`);
      const utilByCn = new Map();
      utilRes.rows.forEach(u => {
        if (!utilByCn.has(u.credit_note_id)) utilByCn.set(u.credit_note_id, []);
        utilByCn.get(u.credit_note_id).push(u);
      });
      const today = new Date();
      const rows = cnRes.rows.map(cn => {
        const total = Number(cn.total_credit_amount || 0);
        const used = Number(cn.utilized_amount || 0);
        const balance = Math.max(0, Math.round((total - used) * 100) / 100);
        const ageDays = cn.cn_date ? Math.max(0, Math.round((today - new Date(cn.cn_date)) / 86400000)) : 0;
        return {
          ...cn,
          balance_amount: balance,
          age_days: ageDays,
          is_ageing_alert: (balance > 0.01 && ageDays >= 30),
          utilizations: utilByCn.get(cn.id) || []
        };
      });
      return sendJson(res, 200, rows);
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 0B. POST /api/rtv/credit-notes/:cnId/apply - Apply Credit Note (Full or Partial) to Vendor Invoice
  const applyCnMatch = pathname.match(/^\/api\/rtv\/credit-notes\/([a-zA-Z0-9_\-]+)\/apply$/);
  if (req.method === 'POST' && applyCnMatch) {
    const cnId = applyCnMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const cnRes = await pg.query('SELECT * FROM vendor_credit_notes WHERE id = $1', [cnId]);
        if (cnRes.rows.length === 0) return sendJson(res, 404, { error: 'Vendor Credit Note not found.' });
        const cn = cnRes.rows[0];
        if (cn.status === 'CANCELLED' || cn.status === 'REFUNDED') {
          return sendJson(res, 400, { error: `Credit Note ${cn.vendor_cn_number} is ${cn.status} and cannot be applied.` });
        }
        const appliedAmount = Number(body.applied_amount || 0);
        const vendorInvoiceNo = (body.vendor_invoice_no || '').trim();
        if (!vendorInvoiceNo || appliedAmount <= 0) {
          return sendJson(res, 400, { error: 'Vendor invoice number and positive applied amount are required.' });
        }
        const avail = Math.max(0, Math.round((Number(cn.total_credit_amount) - Number(cn.utilized_amount || 0)) * 100) / 100);
        if (appliedAmount > avail + 0.01) {
          return sendJson(res, 400, { error: `Applied amount ₹${appliedAmount.toFixed(2)} exceeds available credit balance ₹${avail.toFixed(2)}.` });
        }
        const utilId = 'CNU-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
        await pg.query(`
          INSERT INTO vendor_credit_utilizations (id, credit_note_id, vendor_invoice_no, grn_id, applied_amount, applied_date, applied_by, approved_by)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `, [utilId, cnId, vendorInvoiceNo, body.grn_id || null, appliedAmount, body.applied_date || new Date().toISOString().split('T')[0], body.applied_by || 'Accounts Executive', body.approved_by || null]);

        const newUtilized = Math.round((Number(cn.utilized_amount || 0) + appliedAmount) * 100) / 100;
        const newBal = Math.max(0, Math.round((Number(cn.total_credit_amount) - newUtilized) * 100) / 100);
        const newStatus = newBal <= 0.01 ? 'FULLY_USED' : 'PARTIALLY_USED';
        await pg.query(`UPDATE vendor_credit_notes SET utilized_amount = $1, status = $2 WHERE id = $3`, [newUtilized, newStatus, cnId]);
        if (cn.rtv_id) {
          await logAudit(cn.rtv_id, 'CREDIT_APPLIED', null, body.applied_by || 'Accounts Executive', 'ACCOUNTS', `Applied ₹${appliedAmount.toFixed(2)} from Credit Note ${cn.vendor_cn_number} to Vendor Invoice ${vendorInvoiceNo}. Remaining balance: ₹${newBal.toFixed(2)}.`);
        }
        return sendJson(res, 200, { message: `Applied ₹${appliedAmount.toFixed(2)} to ${vendorInvoiceNo}. Remaining credit: ₹${newBal.toFixed(2)}.`, balance_remaining: newBal, status: newStatus });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 0C. POST /api/rtv/credit-notes/utilizations/:utilId/reverse - Reverse Credit Utilisation
  const reverseCnMatch = pathname.match(/^\/api\/rtv\/credit-notes\/utilizations\/([a-zA-Z0-9_\-]+)\/reverse$/);
  if (req.method === 'POST' && reverseCnMatch) {
    const utilId = reverseCnMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const uRes = await pg.query('SELECT * FROM vendor_credit_utilizations WHERE id = $1', [utilId]);
        if (uRes.rows.length === 0) return sendJson(res, 404, { error: 'Utilisation record not found.' });
        const util = uRes.rows[0];
        if (util.is_reversed) return sendJson(res, 400, { error: 'This credit application is already reversed.' });
        const reason = (body.reversal_reason || 'Vendor invoice disputed/cancelled').trim();

        await pg.query(`UPDATE vendor_credit_utilizations SET is_reversed = TRUE, reversed_at = NOW(), reversed_by = $1, reversal_reason = $2 WHERE id = $3`, [body.reversed_by || 'Accounts Executive', reason, utilId]);
        const cnRes = await pg.query('SELECT * FROM vendor_credit_notes WHERE id = $1', [util.credit_note_id]);
        if (cnRes.rows.length > 0) {
          const cn = cnRes.rows[0];
          const newUtilized = Math.max(0, Math.round((Number(cn.utilized_amount || 0) - Number(util.applied_amount || 0)) * 100) / 100);
          const newStatus = newUtilized <= 0.01 ? 'OPEN' : 'PARTIALLY_USED';
          await pg.query(`UPDATE vendor_credit_notes SET utilized_amount = $1, status = $2 WHERE id = $3`, [newUtilized, newStatus, cn.id]);
          if (cn.rtv_id) {
            await logAudit(cn.rtv_id, 'CREDIT_REVERSED', null, body.reversed_by || 'Accounts Executive', 'ACCOUNTS', `Reversed ₹${Number(util.applied_amount).toFixed(2)} credit application on ${util.vendor_invoice_no}. Reason: ${reason}`);
          }
        }
        return sendJson(res, 200, { message: 'Credit note application reversed and balance restored.' });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 0D. GET /api/rtv/vendor-warnings - Open RTVs & Unutilized Credit Warnings per Vendor
  if (req.method === 'GET' && pathname === '/api/rtv/vendor-warnings') {
    try {
      const supplierId = parsedUrl.query.supplier_id;
      const openRtvRes = await pg.query(`
        SELECT supplier_id, COUNT(*)::int as open_rtv_count, COALESCE(SUM(clearing_account_balance), 0) as open_clearing_balance
        FROM rtv_headers
        WHERE status NOT IN ('COMPLETED', 'REJECTED', 'CANCELLED', 'FORCE_CLOSED')
        ${supplierId && supplierId !== 'ALL' ? 'AND supplier_id = $1' : ''}
        GROUP BY supplier_id
      `, supplierId && supplierId !== 'ALL' ? [supplierId] : []);
      const openCnRes = await pg.query(`
        SELECT supplier_id, COUNT(*)::int as open_cn_count, COALESCE(SUM(total_credit_amount - utilized_amount), 0) as available_credit
        FROM vendor_credit_notes
        WHERE status IN ('OPEN', 'PARTIALLY_USED')
        ${supplierId && supplierId !== 'ALL' ? 'AND supplier_id = $1' : ''}
        GROUP BY supplier_id
      `, supplierId && supplierId !== 'ALL' ? [supplierId] : []);
      return sendJson(res, 200, { open_rtvs: openRtvRes.rows, open_credits: openCnRes.rows });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 1. GET /api/rtv/eligible-grns - List approved GRNs with remaining returnable quantities
  if (req.method === 'GET' && pathname === '/api/rtv/eligible-grns') {
    try {
      const plantId = parsedUrl.query.plant_id;
      const supplierId = parsedUrl.query.supplier_id;

      let sql = `
        SELECT g.id as grn_id, g.grn_number, g.received_date, g.supplier_id,
               COALESCE(s.name, g.supplier_name, g.supplier_id) as supplier_name,
               s.code as supplier_code,
               g.warehouse_id,
               COALESCE(w.name, g.warehouse_name, 'Main Warehouse') as warehouse_name,
               g.invoice_no, g.challan_no,
               gi.id as grn_item_id, gi.item_id, gi.item_code, gi.item_name, gi.uom, gi.batch_number,
               gi.accepted_qty as purchased_qty, gi.unit_cost, gi.tax_rate, gi.taxable_amount, gi.net_amount
        FROM goods_receipt_notes g
        JOIN grn_items gi ON g.id = gi.grn_id
        LEFT JOIN suppliers s ON g.supplier_id = s.id
        LEFT JOIN warehouses w ON g.warehouse_id = w.id
        WHERE g.status IN ('APPROVED', 'PENDING_APPROVAL')
      `;
      const params = [];

      if (supplierId && supplierId !== 'ALL') {
        params.push(supplierId);
        sql += ` AND g.supplier_id = $${params.length}`;
      }

      sql += ` ORDER BY g.received_date DESC, g.grn_number DESC LIMIT 100`;

      const grnRes = await pg.query(sql, params);

      // Get previously returned and open RTV quantities
      const rtvRes = await pg.query(`
        SELECT ri.item_id, ri.batch_number, rh.grn_id,
               SUM(CASE WHEN rh.status NOT IN ('REJECTED', 'CANCELLED') THEN ri.return_qty ELSE 0 END) as total_returned_qty
        FROM rtv_items ri
        JOIN rtv_headers rh ON ri.rtv_id = rh.id
        GROUP BY ri.item_id, ri.batch_number, rh.grn_id
      `);

      const returnMap = new Map();
      rtvRes.rows.forEach(r => {
        const key = `${r.grn_id || ''}_${r.item_id}_${r.batch_number || ''}`;
        returnMap.set(key, Number(r.total_returned_qty || 0));
      });

      const eligibleLines = grnRes.rows.map(line => {
        const key = `${line.grn_id}_${line.item_id}_${line.batch_number || ''}`;
        const returned = returnMap.get(key) || 0;
        const purchased = Number(line.purchased_qty || 0);
        const available = Math.max(0, purchased - returned);
        return {
          ...line,
          previously_returned_qty: returned,
          available_return_qty: available
        };
      }).filter(line => line.available_return_qty > 0);

      return sendJson(res, 200, eligibleLines);
    } catch (e) {
      console.error('[API /api/rtv/eligible-grns]', e.message);
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 2. GET /api/rtv - List all RTVs with their items, dispatches and settlements
  if (req.method === 'GET' && pathname === '/api/rtv') {
    try {
      const status = parsedUrl.query.status;
      const supplierId = parsedUrl.query.supplier_id;
      const search = (parsedUrl.query.search || '').trim().toLowerCase();

      let sql = `SELECT * FROM rtv_headers WHERE 1=1`;
      const params = [];

      if (status && status !== 'ALL') {
        params.push(status);
        sql += ` AND status = $${params.length}`;
      }
      if (supplierId && supplierId !== 'ALL') {
        params.push(supplierId);
        sql += ` AND supplier_id = $${params.length}`;
      }

      sql += ` ORDER BY created_at DESC LIMIT 200`;

      const headers = (await pg.query(sql, params)).rows;

      if (headers.length === 0) {
        return sendJson(res, 200, []);
      }

      const headerIds = headers.map(h => h.id);

      // Fetch items
      const items = (await pg.query(`
        SELECT * FROM rtv_items WHERE rtv_id = ANY($1) ORDER BY created_at ASC
      `, [headerIds])).rows;

      // Fetch dispatches
      const dispatches = (await pg.query(`
        SELECT * FROM rtv_dispatches WHERE rtv_id = ANY($1) ORDER BY dispatch_date DESC
      `, [headerIds])).rows;

      // Fetch settlements
      const settlements = (await pg.query(`
        SELECT * FROM rtv_settlements WHERE rtv_id = ANY($1) ORDER BY settlement_date DESC
      `, [headerIds])).rows;

      // Group together
      const result = headers.map(h => ({
        ...h,
        items: items.filter(i => i.rtv_id === h.id),
        dispatches: dispatches.filter(d => d.rtv_id === h.id),
        settlements: settlements.filter(s => s.rtv_id === h.id)
      }));

      // Filter by search if supplied
      if (search) {
        const filtered = result.filter(r => {
          const matchHeader = (r.rtv_number || '').toLowerCase().includes(search) ||
                              (r.supplier_name || '').toLowerCase().includes(search) ||
                              (r.grn_number || '').toLowerCase().includes(search) ||
                              (r.vendor_rma_number || '').toLowerCase().includes(search);
          const matchItem = r.items.some(i => (i.item_code || '').toLowerCase().includes(search) ||
                                              (i.item_name || '').toLowerCase().includes(search) ||
                                              (i.batch_number || '').toLowerCase().includes(search));
          return matchHeader || matchItem;
        });
        return sendJson(res, 200, filtered);
      }

      return sendJson(res, 200, result);
    } catch (e) {
      console.error('[API GET /api/rtv]', e.message);
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 3. GET /api/rtv/:id - Single RTV with full details and audit trail
  const singleMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)$/);
  if (req.method === 'GET' && singleMatch) {
    const id = singleMatch[1];
    try {
      const hRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
      if (hRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });

      const header = hRes.rows[0];
      const items = (await pg.query('SELECT * FROM rtv_items WHERE rtv_id = $1 ORDER BY created_at ASC', [id])).rows;
      const dispatches = (await pg.query('SELECT * FROM rtv_dispatches WHERE rtv_id = $1 ORDER BY dispatch_date DESC', [id])).rows;
      const settlements = (await pg.query('SELECT * FROM rtv_settlements WHERE rtv_id = $1 ORDER BY settlement_date DESC', [id])).rows;
      const auditTrail = (await pg.query('SELECT * FROM rtv_audit_trail WHERE rtv_id = $1 ORDER BY created_at DESC', [id])).rows;

      return sendJson(res, 200, {
        ...header,
        items,
        dispatches,
        settlements,
        auditTrail
      });
    } catch (e) {
      console.error('[API GET /api/rtv/:id]', e.message);
      return sendJson(res, 500, { error: e.message });
    }
  }

  // 4. POST /api/rtv - Create a new RTV voucher with line items
  if (req.method === 'POST' && pathname === '/api/rtv') {
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

      try {
        const {
          plant_id,
          warehouse_id,
          supplier_id,
          supplier_name,
          reference_type = 'GRN',
          grn_id,
          grn_number,
          invoice_no,
          adjustment_voucher_no,
          job_card_id,
          job_card_no,
          vehicle_no,
          customer_name,
          warranty_claim_no,
          vendor_rma_number,
          expected_settlement_basis = 'CREDIT_NOTE',
          reason_category,
          remarks,
          items = [],
          created_by = 'Storekeeper',
          created_by_role = 'STORE_EXECUTIVE',
          submit_now = false
        } = body;

        if (!supplier_id || !supplier_name) {
          return sendJson(res, 400, { error: 'Supplier / Vendor is mandatory.' });
        }
        if (!reason_category) {
          return sendJson(res, 400, { error: 'Reason category is mandatory.' });
        }
        if (!items || items.length === 0) {
          return sendJson(res, 400, { error: 'At least one material item line is required.' });
        }

        // Validate items and calculate totals
        let totalQty = 0;
        let totalVal = 0;
        let totalTax = 0;

        for (const it of items) {
          const qty = Number(it.return_qty);
          if (!qty || qty <= 0) {
            return sendJson(res, 400, { error: `Invalid return quantity for item ${it.item_code || it.item_name}` });
          }
          if (reference_type === 'GRN' && it.available_return_qty && qty > Number(it.available_return_qty)) {
            return sendJson(res, 400, { error: `Return quantity (${qty}) exceeds available GRN quantity (${it.available_return_qty}) for item ${it.item_code || it.item_name}` });
          }
          const cost = Number(it.unit_cost_rate || 0);
          const gst = Number(it.gst_rate !== undefined ? it.gst_rate : 18.0);
          const taxable = qty * cost;
          const tax = (taxable * gst) / 100;

          it._taxable = taxable;
          it._tax = tax;
          it._total = taxable + tax;

          totalQty += qty;
          totalVal += taxable;
          totalTax += tax;
        }

        const grandTotal = totalVal + totalTax;
        const rtvId = 'RTV-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
        const rtvNumber = await generateRtvNumber();
        const initialStatus = submit_now ? 'PENDING_APPROVAL' : 'DRAFT';

        // Insert Header
        await pg.query(`
          INSERT INTO rtv_headers (
            id, rtv_number, rtv_date, plant_id, warehouse_id, supplier_id, supplier_name,
            reference_type, grn_id, grn_number, invoice_no, adjustment_voucher_no, job_card_id, job_card_no,
            vehicle_no, customer_name, warranty_claim_no, vendor_rma_number, expected_settlement_basis,
            reason_category, remarks, status, dispatch_status, acceptance_status, settlement_status,
            total_return_qty, total_return_value, total_tax_value, grand_total_value,
            created_by, created_by_role, created_at
          ) VALUES (
            $1, $2, CURRENT_DATE, $3, $4, $5, $6,
            $7, $8, $9, $10, $11, $12, $13,
            $14, $15, $16, $17, $18,
            $19, $20, $21, 'NOT_DISPATCHED', 'PENDING_INSPECTION', 'PENDING_SETTLEMENT',
            $22, $23, $24, $25,
            $26, $27, NOW()
          )
        `, [
          rtvId, rtvNumber, plant_id || 'PLANT-01', warehouse_id || 'WH-MSC-001', supplier_id, supplier_name,
          reference_type, grn_id || null, grn_number || null, invoice_no || null, adjustment_voucher_no || null, job_card_id || null, job_card_no || null,
          vehicle_no || null, customer_name || null, warranty_claim_no || null, vendor_rma_number || null, expected_settlement_basis,
          reason_category, remarks || null, initialStatus,
          totalQty, totalVal, totalTax, grandTotal,
          created_by, created_by_role
        ]);

        // Insert Line Items
        for (const it of items) {
          const itemId = 'RTVI-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
          await pg.query(`
            INSERT INTO rtv_items (
              id, rtv_id, item_id, item_code, item_name, uom, batch_number, serial_number,
              stock_bucket, source_warehouse_id, source_bin_id, original_purchased_qty,
              previously_returned_qty, available_return_qty, return_qty, unit_cost_rate,
              gst_rate, taxable_amount, tax_amount, total_amount, item_reason, created_at
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8,
              $9, $10, $11, $12,
              $13, $14, $15, $16,
              $17, $18, $19, $20, $21, NOW()
            )
          `, [
            itemId, rtvId, it.item_id, it.item_code, it.item_name, it.uom || 'NOS', it.batch_number || null, it.serial_number || null,
            it.stock_bucket || 'SALEABLE', warehouse_id || null, it.source_bin_id || null, Number(it.original_purchased_qty || 0),
            Number(it.previously_returned_qty || 0), Number(it.available_return_qty || 0), Number(it.return_qty), Number(it.unit_cost_rate || 0),
            Number(it.gst_rate || 18.0), it._taxable, it._tax, it._total, it.item_reason || null
          ]);
        }

        await logAudit(
          rtvId,
          submit_now ? 'SUBMIT' : 'CREATE',
          null,
          created_by,
          created_by_role,
          `RTV ${rtvNumber} created (${totalQty} units, ₹${grandTotal.toFixed(2)}) for supplier ${supplier_name}. Status: ${initialStatus}`
        );

        return sendJson(res, 201, {
          id: rtvId,
          rtv_number: rtvNumber,
          status: initialStatus,
          total_return_qty: totalQty,
          grand_total_value: grandTotal,
          message: `RTV ${rtvNumber} successfully ${submit_now ? 'submitted for approval' : 'saved as draft'}.`
        });
      } catch (e) {
        console.error('[API POST /api/rtv]', e.message);
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 5. POST /api/rtv/:id/submit - Submit draft RTV for approval
  const submitMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/submit$/);
  if (req.method === 'POST' && submitMatch) {
    const id = submitMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });

        const rtv = rtvRes.rows[0];
        if (rtv.status !== 'DRAFT') {
          return sendJson(res, 400, { error: `Only DRAFT returns can be submitted. Current status: ${rtv.status}` });
        }

        await pg.query("UPDATE rtv_headers SET status = 'PENDING_APPROVAL' WHERE id = $1", [id]);
        await logAudit(id, 'SUBMIT', null, body.user_name || 'Storekeeper', body.role || 'STORE_EXECUTIVE', `Submitted RTV ${rtv.rtv_number} for manager approval.`);

        return sendJson(res, 200, { message: `RTV ${rtv.rtv_number} submitted for approval.` });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 6. POST /api/rtv/:id/approve - Approve RTV & reserve returnable quantity into RETURN_HOLD
  const approveMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/approve$/);
  if (req.method === 'POST' && approveMatch) {
    const id = approveMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });

        const rtv = rtvRes.rows[0];
        if (rtv.status !== 'PENDING_APPROVAL') {
          return sendJson(res, 400, { error: `Only PENDING_APPROVAL returns can be approved. Current status: ${rtv.status}` });
        }

        const approverName = body.approver_name || 'Inventory Manager';
        const approverRole = body.approver_role || 'INVENTORY_MANAGER';

        // FRD-02: Creator cannot approve own RTV
        if (rtv.created_by && approverName && rtv.created_by.trim().toLowerCase() === approverName.trim().toLowerCase() && body.allow_self_approve !== true) {
          return sendJson(res, 403, { error: 'Maker-Checker Violation: The creator of the RTV cannot approve their own request.' });
        }

        // Determine approval tier based on value
        const val = Number(rtv.grand_total_value || 0);
        let tier = 'TIER_1';
        if (val > 100000 || rtv.reference_type === 'NO_REFERENCE') tier = 'TIER_3';
        else if (val > 25000) tier = 'TIER_2';

        // Update items stock bucket to RETURN_HOLD
        await pg.query("UPDATE rtv_items SET stock_bucket = 'RETURN_HOLD' WHERE rtv_id = $1", [id]);

        await pg.query(`
          UPDATE rtv_headers 
          SET status = 'APPROVED', approved_by = $1, approved_at = NOW(), approval_tier = $2
          WHERE id = $3
        `, [approverName, tier, id]);

        await logAudit(
          id,
          'APPROVE',
          null,
          approverName,
          approverRole,
          `Approved RTV ${rtv.rtv_number} at ${tier} (Value: ₹${val.toFixed(2)}). Items placed on RETURN_HOLD.`
        );

        return sendJson(res, 200, { message: `RTV ${rtv.rtv_number} approved successfully. Stock reserved on Return Hold.` });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 7. POST /api/rtv/:id/reject - Reject RTV & release reservation
  const rejectMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/reject$/);
  if (req.method === 'POST' && rejectMatch) {
    const id = rejectMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });

        const rtv = rtvRes.rows[0];
        const reason = (body.rejection_reason || '').trim();
        if (!reason) {
          return sendJson(res, 400, { error: 'Rejection reason is mandatory.' });
        }

        // Release hold back to SALEABLE
        await pg.query("UPDATE rtv_items SET stock_bucket = 'SALEABLE' WHERE rtv_id = $1", [id]);

        await pg.query(`
          UPDATE rtv_headers 
          SET status = 'REJECTED', rejection_reason = $1
          WHERE id = $2
        `, [reason, id]);

        await logAudit(id, 'REJECT', null, body.user_name || 'Approver', body.role || 'INVENTORY_MANAGER', `Rejected RTV ${rtv.rtv_number}: ${reason}. Reservation released.`);

        return sendJson(res, 200, { message: `RTV ${rtv.rtv_number} has been rejected.` });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 7A. POST /api/rtv/:id/rma - Record Vendor Return Authorization (RMA) before Dispatch (Stage 4)
  const rmaMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/rma$/);
  if (req.method === 'POST' && rmaMatch) {
    const id = rmaMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });
        const rtv = rtvRes.rows[0];
        if (rtv.status !== 'APPROVED' && rtv.status !== 'PARTIALLY_DISPATCHED') {
          return sendJson(res, 400, { error: `RMA can only be recorded for APPROVED returns. Current status: ${rtv.status}` });
        }
        const rmaNumber = (body.vendor_rma_number || '').trim();
        if (!rmaNumber) return sendJson(res, 400, { error: 'Vendor RMA / Authorization number is mandatory.' });

        await pg.query(`
          UPDATE rtv_headers
          SET vendor_rma_number = $1,
              rma_agreed_settlement = $2,
              rma_restocking_fee_pct = $3,
              rma_freight_payer = $4,
              rma_pickup_date = $5,
              rma_notes = $6,
              rma_recorded_by = $7,
              rma_recorded_at = NOW()
          WHERE id = $8
        `, [
          rmaNumber,
          body.rma_agreed_settlement || rtv.expected_settlement_basis || 'CREDIT_NOTE',
          Number(body.rma_restocking_fee_pct || 0),
          body.rma_freight_payer || 'VENDOR',
          body.rma_pickup_date || null,
          body.rma_notes || null,
          body.recorded_by || 'Purchase Executive',
          id
        ]);

        await logAudit(id, 'RMA_RECORDED', null, body.recorded_by || 'Purchase Executive', 'PURCHASE_EXECUTIVE', `Recorded Vendor RMA ${rmaNumber} (Freight: ${body.rma_freight_payer || 'VENDOR'}, Restocking Fee: ${Number(body.rma_restocking_fee_pct || 0)}%).`);
        return sendJson(res, 200, { message: `Vendor RMA ${rmaNumber} recorded. Ready for physical dispatch.`, vendor_rma_number: rmaNumber });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 7B. POST /api/rtv/:id/cancel - Cancel RTV before Dispatch & release Return Hold
  const cancelMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/cancel$/);
  if (req.method === 'POST' && cancelMatch) {
    const id = cancelMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });
        const rtv = rtvRes.rows[0];
        if (!['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(rtv.status)) {
          return sendJson(res, 400, { error: `Cannot cancel RTV in status ${rtv.status}. Dispatched returns must use Return Receipt.` });
        }
        const reason = (body.cancelled_reason || body.reason || '').trim();
        if (!reason) return sendJson(res, 400, { error: 'Cancellation reason is mandatory.' });

        await pg.query("UPDATE rtv_items SET stock_bucket = 'SALEABLE' WHERE rtv_id = $1 AND stock_bucket = 'RETURN_HOLD'", [id]);
        await pg.query(`
          UPDATE rtv_headers
          SET status = 'CANCELLED', cancelled_reason = $1, cancelled_by = $2, cancelled_at = NOW()
          WHERE id = $3
        `, [reason, body.cancelled_by || 'User', id]);

        await logAudit(id, 'CANCEL', null, body.cancelled_by || 'User', 'MANAGER', `Cancelled RTV ${rtv.rtv_number} before dispatch. Hold released. Reason: ${reason}`);
        return sendJson(res, 200, { message: `RTV ${rtv.rtv_number} cancelled and Return Hold released.` });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 8. POST /api/rtv/:id/dispatch - Physical dispatch step: creates Delivery Challan, deducts stock, debits clearing
  const dispatchMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/dispatch$/);
  if (req.method === 'POST' && dispatchMatch) {
    const id = dispatchMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });

        const rtv = rtvRes.rows[0];
        if (rtv.status !== 'APPROVED' && rtv.status !== 'PARTIALLY_DISPATCHED') {
          return sendJson(res, 400, { error: `Only APPROVED returns can be dispatched. Current status: ${rtv.status}` });
        }

        const {
          transporter_name,
          vehicle_no,
          lr_tracking_no,
          eway_bill_no,
          driver_name,
          driver_contact,
          dispatch_items = [], // [{ item_id, dispatch_qty }]
          dispatched_by = 'Dispatch Officer',
          require_rma = true,
          allow_same_actor = false
        } = body;

        // B11 Segregation: Approver cannot post dispatch of the same RTV
        if (!allow_same_actor && rtv.approved_by && dispatched_by && rtv.approved_by.trim().toLowerCase() === dispatched_by.trim().toLowerCase()) {
          return sendJson(res, 403, { error: 'Segregation of Duties Violation: The approver of this RTV cannot post its physical dispatch.' });
        }

        // B5 Stage 4: Vendor RMA check before dispatch
        if (require_rma !== false && !rtv.vendor_rma_number) {
          return sendJson(res, 400, { error: 'Vendor Return Authorization (RMA) number is required before physical dispatch. Please record RMA first.' });
        }

        if (!transporter_name || !vehicle_no) {
          return sendJson(res, 400, { error: 'Transporter name and vehicle number are mandatory for physical dispatch.' });
        }

        const itemsRes = await pg.query('SELECT * FROM rtv_items WHERE rtv_id = $1', [id]);
        const existingItems = itemsRes.rows;

        let totalShipQty = 0;
        let totalShipVal = 0;

        for (const line of existingItems) {
          // If specific dispatch_items passed, use those; otherwise dispatch all remaining approved qty
          let reqQty = Number(line.return_qty) - Number(line.dispatched_qty || 0);
          if (dispatch_items && dispatch_items.length > 0) {
            const di = dispatch_items.find(d => d.item_id === line.item_id);
            if (di) reqQty = Number(di.dispatch_qty);
            else reqQty = 0;
          }

          if (reqQty > 0) {
            const remaining = Number(line.return_qty) - Number(line.dispatched_qty || 0);
            if (reqQty > remaining) {
              return sendJson(res, 400, { error: `Dispatch quantity ${reqQty} exceeds remaining returnable quantity ${remaining} for item ${line.item_code}` });
            }

            const lineVal = reqQty * Number(line.unit_cost_rate);
            totalShipQty += reqQty;
            totalShipVal += lineVal;

            // Update dispatched_qty on rtv_item
            await pg.query(`
              UPDATE rtv_items 
              SET dispatched_qty = dispatched_qty + $1 
              WHERE id = $2
            `, [reqQty, line.id]);

            // Deduct from physical inventory balances
            try {
              await pg.query(`
                UPDATE inventory_balances 
                SET quantity_on_hand = GREATEST(0, quantity_on_hand - $1), quantity_available = GREATEST(0, quantity_available - $1)
                WHERE item_id = $2 AND (batch_number = $3 OR $3 IS NULL)
              `, [reqQty, line.item_id, line.batch_number]);
            } catch (invErr) {
              console.warn('[RTV Inventory Deduction Warn]', invErr.message);
            }
          }
        }

        if (totalShipQty <= 0) {
          return sendJson(res, 400, { error: 'No quantities specified to dispatch.' });
        }

        // ACC-06: e-Way Bill mandatory if consignment value > ₹50,000
        if (totalShipVal > 50000 && !eway_bill_no) {
          return sendJson(res, 400, { error: 'Statutory GST Requirement: e-Way Bill number is mandatory for consignment value exceeding ₹50,000.' });
        }

        const challanNumber = await generateChallanNumber();
        const dispatchId = 'DISP-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
        const journalRef = `JV/RTV-CLR/${Date.now()}`;

        // Insert Dispatch Record
        await pg.query(`
          INSERT INTO rtv_dispatches (
            id, rtv_id, challan_number, dispatch_date, transporter_name, vehicle_no,
            lr_tracking_no, eway_bill_no, driver_name, driver_contact,
            dispatched_qty, dispatched_value, dispatched_by, status,
            clearing_account_debited, clearing_journal_ref, created_at
          ) VALUES (
            $1, $2, $3, CURRENT_DATE, $4, $5,
            $6, $7, $8, $9,
            $10, $11, $12, 'DISPATCHED',
            true, $13, NOW()
          )
        `, [
          dispatchId, id, challanNumber, transporter_name, vehicle_no,
          lr_tracking_no || null, eway_bill_no || null, driver_name || null, driver_contact || null,
          totalShipQty, totalShipVal, dispatched_by, journalRef
        ]);

        // Update RTV Header dispatched quantities and clearing account balance
        const updatedTotalDispatched = Number(rtv.total_dispatched_qty || 0) + totalShipQty;
        const fullyDispatched = updatedTotalDispatched >= Number(rtv.total_return_qty);
        const newStatus = fullyDispatched ? 'DISPATCHED' : 'PARTIALLY_DISPATCHED';
        const newDispatchStatus = fullyDispatched ? 'FULLY_DISPATCHED' : 'PARTIALLY_DISPATCHED';

        await pg.query(`
          UPDATE rtv_headers 
          SET status = $1, dispatch_status = $2,
              total_dispatched_qty = total_dispatched_qty + $3,
              clearing_account_balance = clearing_account_balance + $4
          WHERE id = $5
        `, [newStatus, newDispatchStatus, totalShipQty, totalShipVal, id]);

        await logAudit(
          id,
          'DISPATCH',
          null,
          dispatched_by,
          'DISPATCH_OFFICER',
          `Dispatched ${totalShipQty} units via Delivery Challan ${challanNumber} (${vehicle_no}, ${transporter_name}). Inventory credited; Return-in-Transit Clearing debited: ₹${totalShipVal.toFixed(2)}.`
        );

        return sendJson(res, 200, {
          message: `Delivery Challan ${challanNumber} generated. Physical stock deducted and clearing account debited.`,
          challan_number: challanNumber,
          dispatched_qty: totalShipQty,
          dispatched_value: totalShipVal,
          status: newStatus
        });
      } catch (e) {
        console.error('[API POST /api/rtv/:id/dispatch]', e.message);
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 9. POST /api/rtv/:id/acknowledge - Record vendor receipt / Proof of Delivery (POD)
  const ackMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/acknowledge$/);
  if (req.method === 'POST' && ackMatch) {
    const id = ackMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });

        const { acknowledgement_ref, challan_id, acknowledged_by = 'Logistics Officer' } = body;
        if (!acknowledgement_ref) {
          return sendJson(res, 400, { error: 'Proof of Delivery / Vendor Acknowledgement reference is mandatory.' });
        }

        if (challan_id) {
          await pg.query(`
            UPDATE rtv_dispatches 
            SET status = 'ACKNOWLEDGED', acknowledgement_ref = $1, acknowledged_at = NOW()
            WHERE id = $2
          `, [acknowledgement_ref, challan_id]);
        } else {
          await pg.query(`
            UPDATE rtv_dispatches 
            SET status = 'ACKNOWLEDGED', acknowledgement_ref = $1, acknowledged_at = NOW()
            WHERE rtv_id = $2
          `, [acknowledgement_ref, id]);
        }

        await pg.query("UPDATE rtv_headers SET status = 'DELIVERED_TO_VENDOR' WHERE id = $1", [id]);
        await logAudit(id, 'ACKNOWLEDGE', null, acknowledged_by, 'LOGISTICS', `Vendor acknowledged receipt of shipment. POD Reference: ${acknowledgement_ref}.`);

        return sendJson(res, 200, { message: 'Vendor acknowledgement recorded successfully. Status updated to DELIVERED_TO_VENDOR.' });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 10. POST /api/rtv/:id/inspect - Record vendor inspection (Accepted vs Rejected vs Transit Loss)
  const inspectMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/inspect$/);
  if (req.method === 'POST' && inspectMatch) {
    const id = inspectMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });

        const rtv = rtvRes.rows[0];
        const inspectorName = body.inspector_name || 'Purchase Executive';
        const inspectorRole = body.inspector_role || 'PURCHASE_EXECUTIVE';

        // FRD-03: Segregation: Dispatch officer cannot record acceptance
        if (body.dispatched_by && inspectorName && body.dispatched_by.trim().toLowerCase() === inspectorName.trim().toLowerCase()) {
          return sendJson(res, 403, { error: 'Segregation of Duties Violation: Dispatch Executive cannot confirm vendor receipt/acceptance.' });
        }

        const { inspection_lines = [] } = body;
        if (!inspection_lines || inspection_lines.length === 0) {
          return sendJson(res, 400, { error: 'Inspection lines breakdown is required.' });
        }

        let totalAccepted = 0;
        let totalRejected = 0;

        for (const line of inspection_lines) {
          const acc = Number(line.accepted_qty || 0);
          const rej = Number(line.rejected_qty || 0);
          const rejStatus = line.rejected_goods_status || (rej > 0 ? 'HELD_BY_VENDOR' : 'NONE');

          totalAccepted += acc;
          totalRejected += rej;

          await pg.query(`
            UPDATE rtv_items 
            SET accepted_qty = $1, rejected_qty = $2, rejected_goods_status = $3
            WHERE id = $4
          `, [acc, rej, rejStatus, line.item_id]);
        }

        const acceptanceStatus = totalRejected === 0 ? 'ACCEPTED' : (totalAccepted > 0 ? 'PARTIALLY_ACCEPTED' : 'REJECTED_BY_VENDOR');

        await pg.query(`
          UPDATE rtv_headers 
          SET acceptance_status = $1, total_accepted_qty = $2, total_rejected_qty = $3,
              status = 'ACCEPTED_BY_VENDOR'
          WHERE id = $4
        `, [acceptanceStatus, totalAccepted, totalRejected, id]);

        await logAudit(
          id,
          'INSPECT_ACCEPT',
          null,
          inspectorName,
          inspectorRole,
          `Vendor inspection recorded: ${totalAccepted} Accepted, ${totalRejected} Rejected. Acceptance Status: ${acceptanceStatus}.`
        );

        return sendJson(res, 200, {
          message: `Vendor inspection recorded (${totalAccepted} Accepted, ${totalRejected} Rejected).`,
          acceptance_status: acceptanceStatus
        });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 10A. POST /api/rtv/dispatches/:dispatchId/print - Log challan print & return DUPLICATE watermark flag
  const printDispatchMatch = pathname.match(/^\/api\/rtv\/dispatches\/([a-zA-Z0-9_\-]+)\/print$/);
  if (req.method === 'POST' && printDispatchMatch) {
    const dispatchId = printDispatchMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const dRes = await pg.query('UPDATE rtv_dispatches SET print_count = COALESCE(print_count, 0) + 1 WHERE id = $1 RETURNING *', [dispatchId]);
        if (dRes.rows.length === 0) return sendJson(res, 404, { error: 'Dispatch challan not found.' });
        const disp = dRes.rows[0];
        const isDuplicate = Number(disp.print_count || 1) > 1;
        await logAudit(disp.rtv_id, 'CHALLAN_PRINT', null, body.printed_by || 'User', 'DISPATCH', `Printed Delivery Challan ${disp.challan_number} (Copy #${disp.print_count}${isDuplicate ? ' - DUPLICATE' : ''}).`);
        return sendJson(res, 200, { print_count: disp.print_count, is_duplicate: isDuplicate, challan_number: disp.challan_number });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 10B. POST /api/rtv/:id/return-receipt - Stage 10 Return Receipt for Vendor-Rejected Goods Coming Back
  const returnReceiptMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/return-receipt$/);
  if (req.method === 'POST' && returnReceiptMatch) {
    const id = returnReceiptMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });
        const rtv = rtvRes.rows[0];
        const itemsRes = await pg.query('SELECT * FROM rtv_items WHERE rtv_id = $1', [id]);
        const rejectedItems = itemsRes.rows.filter(it => Number(it.rejected_qty || 0) > 0 && it.rejected_goods_status !== 'RECEIVED_BACK');
        if (rejectedItems.length === 0) {
          return sendJson(res, 400, { error: 'No pending vendor-rejected quantities found to receive back.' });
        }

        const rrcNo = await generateRrcNumber();
        let totalRecoveredVal = 0;
        let totalRecvQty = 0;
        const targetBucket = body.target_bucket || 'DEFECTIVE';

        for (const it of rejectedItems) {
          const qty = Number(it.rejected_qty || 0);
          const val = qty * Number(it.unit_cost_rate || 0);
          totalRecvQty += qty;
          totalRecoveredVal += val;

          await pg.query(`UPDATE rtv_items SET rejected_goods_status = 'RECEIVED_BACK' WHERE id = $1`, [it.id]);
          try {
            await pg.query(`
              UPDATE inventory_balances
              SET quantity_on_hand = quantity_on_hand + $1, quantity_available = quantity_available + $1
              WHERE item_id = $2 AND (batch_number = $3 OR $3 IS NULL)
            `, [qty, it.item_id, it.batch_number]);
          } catch (invErr) {
            console.warn('[RTV Return Receipt Stock Warn]', invErr.message);
          }
        }

        const newClearing = Math.max(0, Math.round((Number(rtv.clearing_account_balance || 0) - totalRecoveredVal) * 100) / 100);
        const isDone = newClearing <= 0.01;
        await pg.query(`
          UPDATE rtv_headers
          SET clearing_account_balance = $1,
              status = $2,
              settlement_status = CASE WHEN $3 THEN 'SETTLED' ELSE settlement_status END
          WHERE id = $4
        `, [newClearing, isDone ? 'COMPLETED' : rtv.status, isDone, id]);

        await logAudit(id, 'RETURN_RECEIPT', null, body.received_by || 'Store Executive', 'STORE_EXECUTIVE', `Return Receipt ${rrcNo} posted: ${totalRecvQty} rejected units received back into ${targetBucket} bucket at original cost (₹${totalRecoveredVal.toFixed(2)}).`);
        return sendJson(res, 200, { message: `Return Receipt ${rrcNo} posted. ${totalRecvQty} rejected units received back into ${targetBucket} bucket.`, rrc_number: rrcNo, clearing_balance_remaining: newClearing });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 11. POST /api/rtv/:id/settle - Record settlement: Credit Note, Replacement GRN, Bank Refund, Offset
  const settleMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/settle$/);
  if (req.method === 'POST' && settleMatch) {
    const id = settleMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });

        const rtv = rtvRes.rows[0];
        const {
          settlement_type, // CREDIT_NOTE, REPLACEMENT_GRN, BANK_REFUND, OFFSET_PAYABLE
          settlement_doc_no,
          settlement_date,
          settled_amount,
          expected_amount,
          variance_amount = 0,
          variance_reason,
          bank_reference,
          replacement_grn_number,
          notes,
          recorded_by = 'Accounts Executive'
        } = body;

        if (!settlement_type || !settlement_doc_no || !settled_amount) {
          return sendJson(res, 400, { error: 'Settlement type, document number, and settled amount are mandatory.' });
        }

        const settleId = 'SETTL-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
        const amountNum = Number(settled_amount);
        const expectedNum = Number(expected_amount || amountNum);
        const varianceNum = Number(variance_amount || (expectedNum - amountNum));

        // B12/B20 Test 16: Duplicate credit note number check per vendor
        if (settlement_type === 'CREDIT_NOTE') {
          const dupRes = await pg.query(
            `SELECT id, internal_cn_number FROM vendor_credit_notes WHERE supplier_id = $1 AND LOWER(vendor_cn_number) = LOWER($2)`,
            [rtv.supplier_id, settlement_doc_no.trim()]
          );
          if (dupRes.rows.length > 0) {
            return sendJson(res, 400, { error: `Duplicate Vendor Credit Note "${settlement_doc_no}" already exists for this supplier (${dupRes.rows[0].internal_cn_number}).` });
          }
        }

        // Insert settlement record
        await pg.query(`
          INSERT INTO rtv_settlements (
            id, rtv_id, settlement_type, settlement_doc_no, settlement_date,
            settled_amount, expected_amount, variance_amount, variance_reason,
            bank_reference, notes, recorded_by, created_at
          ) VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9,
            $10, $11, $12, NOW()
          )
        `, [
          settleId, id, settlement_type, settlement_doc_no, settlement_date || new Date().toISOString().split('T')[0],
          amountNum, expectedNum, varianceNum, variance_reason || null,
          bank_reference || null, notes || null, recorded_by
        ]);

        // Create Vendor Credit Note register entry when settled by CREDIT_NOTE
        if (settlement_type === 'CREDIT_NOTE') {
          const vcnId = 'VCN-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
          const internalCnNo = await generateVcnNumber();
          await pg.query(`
            INSERT INTO vendor_credit_notes (
              id, internal_cn_number, supplier_id, supplier_name, vendor_cn_number, cn_date,
              rtv_id, rtv_number, taxable_amount, tax_amount, restocking_fee, total_credit_amount, utilized_amount, status, created_by
            ) VALUES (
              $1, $2, $3, $4, $5, $6,
              $7, $8, $9, $10, $11, $12, 0, 'OPEN', $13
            )
          `, [
            vcnId, internalCnNo, rtv.supplier_id, rtv.supplier_name || rtv.supplier_id,
            settlement_doc_no.trim(), settlement_date || new Date().toISOString().split('T')[0],
            id, rtv.rtv_number,
            Number(body.taxable_amount || amountNum), Number(body.tax_amount || 0),
            Math.max(0, varianceNum), amountNum, recorded_by
          ]);
        }

        // ACC-07: If Replacement GRN, restore stock without creating vendor liability!
        if (settlement_type === 'REPLACEMENT_GRN') {
          try {
            // Restore inventory balances for accepted lines
            const items = (await pg.query('SELECT * FROM rtv_items WHERE rtv_id = $1', [id])).rows;
            for (const it of items) {
              const repQty = Number(it.accepted_qty || it.return_qty);
              await pg.query(`
                UPDATE inventory_balances 
                SET quantity_on_hand = quantity_on_hand + $1, quantity_available = quantity_available + $1 
                WHERE item_id = $2
              `, [repQty, it.item_id]);
            }
          } catch (repErr) {
            console.warn('[Replacement GRN Inventory Restock Warn]', repErr.message);
          }
        }

        // Update settled_value and clearing account balance on header
        const updatedSettledValue = Number(rtv.settled_value || 0) + amountNum;
        const newClearingBalance = Math.max(0, Number(rtv.clearing_account_balance || 0) - amountNum - Math.max(0, varianceNum));
        const isFullySettled = newClearingBalance <= 0.01;

        await pg.query(`
          UPDATE rtv_headers 
          SET settled_value = settled_value + $1,
              clearing_account_balance = $2,
              settlement_status = $3,
              status = $4
          WHERE id = $5
        `, [
          amountNum,
          newClearingBalance,
          isFullySettled ? 'SETTLED' : 'PARTIALLY_SETTLED',
          isFullySettled ? 'COMPLETED' : 'PARTIALLY_SETTLED',
          id
        ]);

        await logAudit(
          id,
          'SETTLE',
          null,
          recorded_by,
          'ACCOUNTS',
          `Settlement recorded via ${settlement_type} (${settlement_doc_no}): ₹${amountNum.toFixed(2)}. Return-in-Transit clearing reduced. RTV Status: ${isFullySettled ? 'COMPLETED' : 'PARTIALLY_SETTLED'}.`
        );

        return sendJson(res, 200, {
          message: `Settlement ${settlement_doc_no} recorded successfully.`,
          settled_amount: amountNum,
          clearing_balance_remaining: newClearingBalance,
          status: isFullySettled ? 'COMPLETED' : 'PARTIALLY_SETTLED'
        });
      } catch (e) {
        console.error('[API POST /api/rtv/:id/settle]', e.message);
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  // 12. POST /api/rtv/:id/force-close - Controlled write-off for disputed/lost goods
  const forceCloseMatch = pathname.match(/^\/api\/rtv\/([a-zA-Z0-9_\-]+)\/force-close$/);
  if (req.method === 'POST' && forceCloseMatch) {
    const id = forceCloseMatch[1];
    return parseBody(req, async (err, body) => {
      try {
        const rtvRes = await pg.query('SELECT * FROM rtv_headers WHERE id = $1', [id]);
        if (rtvRes.rows.length === 0) return sendJson(res, 404, { error: 'RTV voucher not found.' });

        const rtv = rtvRes.rows[0];
        const reason = (body.force_close_reason || '').trim();
        const closedBy = body.closed_by || 'General Manager';

        if (!reason || reason.length < 10) {
          return sendJson(res, 400, { error: 'A detailed force-close justification (minimum 10 characters) is required for write-off.' });
        }

        const unrecovered = Number(rtv.clearing_account_balance || 0);

        await pg.query(`
          UPDATE rtv_headers 
          SET status = 'FORCE_CLOSED', settlement_status = 'DISPUTE_WRITTEN_OFF',
              clearing_account_balance = 0.00,
              force_close_reason = $1, force_closed_by = $2, force_closed_at = NOW()
          WHERE id = $3
        `, [reason, closedBy, id]);

        await logAudit(
          id,
          'FORCE_CLOSE',
          null,
          closedBy,
          'MANAGER',
          `Controlled Force-Close authorized. Unrecovered balance ₹${unrecovered.toFixed(2)} written off to Stock Loss / Supplier Dispute. Justification: ${reason}.`
        );

        return sendJson(res, 200, {
          message: `RTV ${rtv.rtv_number} force-closed. In-transit clearing balance cleared to loss.`,
          written_off_amount: unrecovered
        });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    });
  }

  return false;
}

module.exports = {
  handleRequest
};

