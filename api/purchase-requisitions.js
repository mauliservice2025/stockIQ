/**
 * ============================================================================
 * PURCHASE REQUISITIONS (PR) API (api/purchase-requisitions.js)
 * ============================================================================
 * Standalone Purchase Request (PR) creation, approval, rejection & PO linking.
 * Works with PostgreSQL when available, with automatic apiData fallback.
 * ============================================================================
 */

let prSchemaEnsured = false;

async function ensurePrTables(pg, apiData) {
  apiData.purchase_requisitions = apiData.purchase_requisitions || [];
  apiData.purchase_requisition_items = apiData.purchase_requisition_items || [];

  if (prSchemaEnsured || !pg || !pg.isAvailable()) return;
  try {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS purchase_requisitions (
        id VARCHAR(50) PRIMARY KEY,
        pr_number VARCHAR(50) UNIQUE NOT NULL,
        plant_id VARCHAR(50) NOT NULL,
        warehouse_id VARCHAR(50),
        department_id VARCHAR(50) DEFAULT 'WORKSHOP',
        requested_by VARCHAR(100) NOT NULL,
        required_date DATE NOT NULL,
        priority VARCHAR(20) DEFAULT 'MEDIUM',
        status VARCHAR(30) DEFAULT 'PENDING_APPROVAL',
        justification TEXT,
        approved_by VARCHAR(100),
        approved_at TIMESTAMP,
        rejection_reason TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pg.query(`ALTER TABLE purchase_requisitions ADD COLUMN IF NOT EXISTS warehouse_id VARCHAR(50);`);
    await pg.query(`ALTER TABLE purchase_requisitions ADD COLUMN IF NOT EXISTS rejection_reason TEXT;`);
    await pg.query(`ALTER TABLE purchase_requisitions ADD COLUMN IF NOT EXISTS deleted_by VARCHAR(100);`);
    await pg.query(`ALTER TABLE purchase_requisitions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;`);
    await pg.query(`ALTER TABLE purchase_requisitions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;`);
    await pg.query(`ALTER TABLE purchase_requisitions DROP CONSTRAINT IF EXISTS purchase_requisitions_plant_id_fkey;`);
    await pg.query(`ALTER TABLE purchase_requisitions DROP CONSTRAINT IF EXISTS purchase_requisitions_department_id_fkey;`);

    await pg.query(`
      CREATE TABLE IF NOT EXISTS purchase_requisition_items (
        id VARCHAR(50) PRIMARY KEY,
        pr_id VARCHAR(50) NOT NULL,
        item_id VARCHAR(50) NOT NULL,
        item_code VARCHAR(50),
        item_name VARCHAR(200),
        quantity NUMERIC(12, 2) NOT NULL,
        uom VARCHAR(20) NOT NULL DEFAULT 'NOS',
        estimated_rate NUMERIC(14, 4) DEFAULT 0,
        suggested_supplier_id VARCHAR(50),
        status VARCHAR(30) DEFAULT 'OPEN'
      );
    `);
    await pg.query(`ALTER TABLE purchase_requisition_items ADD COLUMN IF NOT EXISTS item_code VARCHAR(50);`);
    await pg.query(`ALTER TABLE purchase_requisition_items ADD COLUMN IF NOT EXISTS item_name VARCHAR(200);`);
    await pg.query(`ALTER TABLE purchase_requisition_items DROP CONSTRAINT IF EXISTS purchase_requisition_items_item_id_fkey;`);
    await pg.query(`ALTER TABLE purchase_requisition_items DROP CONSTRAINT IF EXISTS purchase_requisition_items_suggested_supplier_id_fkey;`);

    prSchemaEnsured = true;
  } catch (err) {
    console.warn('[PurchaseRequisitions] Schema ensure warning:', err.message);
  }
}

async function getNextPrNumber(pg, apiData) {
  const year = new Date().getFullYear();
  let count = 1;
  if (pg && pg.isAvailable()) {
    try {
      const r = await pg.query('SELECT COUNT(*) as cnt FROM purchase_requisitions WHERE pr_number LIKE $1', [`PR-${year}-%`]);
      count = parseInt(r.rows[0].cnt, 10) + 1;
    } catch (_) {}
  } else {
    count = (apiData.purchase_requisitions || []).filter(p => p.pr_number && p.pr_number.startsWith(`PR-${year}-`)).length + 1;
  }
  return `PR-${year}-${String(count).padStart(4, '0')}`;
}

async function handleRequest(req, res, pathname, parsedUrl, ctx) {
  const { pg, apiData, sendJson, parseBody } = ctx;
  const query = parsedUrl.query || {};

  await ensurePrTables(pg, apiData);

  // GET /api/purchase-requisitions
  if (req.method === 'GET' && pathname === '/api/purchase-requisitions') {
    let prs = [];
    let prItems = [];

    if (pg && pg.isAvailable()) {
      try {
        let sql = 'SELECT * FROM purchase_requisitions';
        const params = [];
        if (query.status && query.status !== 'ALL') {
          params.push(query.status);
          sql += ` WHERE status = $1`;
        }
        sql += ' ORDER BY created_at DESC';
        const r = await pg.query(sql, params);
        prs = r.rows || [];
        if (prs.length > 0) {
          const ids = prs.map(p => p.id);
          const ir = await pg.query('SELECT * FROM purchase_requisition_items WHERE pr_id = ANY($1)', [ids]);
          prItems = ir.rows || [];
        }
      } catch (err) {
        console.warn('[PurchaseRequisitions] DB read error:', err.message);
      }
    }

    if (prs.length === 0) {
      prs = [...(apiData.purchase_requisitions || [])];
      if (query.status && query.status !== 'ALL') {
        prs = prs.filter(p => p.status === query.status);
      }
      prItems = apiData.purchase_requisition_items || [];
    }

    const enriched = prs.map(p => ({
      ...p,
      items: prItems.filter(it => it.pr_id === p.id)
    }));
    return sendJson(res, 200, enriched);
  }

  // POST /api/purchase-requisitions
  if (req.method === 'POST' && pathname === '/api/purchase-requisitions') {
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

      const plantId = (body.plant_id || 'PLANT-01').trim();
      const warehouseId = (body.warehouse_id || '').trim();
      const departmentId = (body.department_id || 'WORKSHOP').trim();
      const requestedBy = (body.requested_by || 'Staff').trim();
      const requiredDate = body.required_date || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
      const priority = (body.priority || 'MEDIUM').toUpperCase();
      const status = (body.status === 'DRAFT') ? 'DRAFT' : 'PENDING_APPROVAL';
      const justification = (body.justification || '').trim();
      const items = Array.isArray(body.items) ? body.items : [];

      if (items.length === 0) {
        return sendJson(res, 400, { error: 'At least one item is required in a Purchase Request.' });
      }

      const prId = body.id || `PR-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const prNumber = body.pr_number || await getNextPrNumber(pg, apiData);
      const nowIso = new Date().toISOString();

      const newPr = {
        id: prId,
        pr_number: prNumber,
        plant_id: plantId,
        warehouse_id: warehouseId,
        department_id: departmentId,
        requested_by: requestedBy,
        required_date: requiredDate,
        priority,
        status,
        justification,
        created_at: nowIso,
        updated_at: nowIso
      };

      const savedItems = items.map((it, idx) => ({
        id: it.id || `PRI-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        pr_id: prId,
        item_id: it.item_id,
        item_code: it.item_code || '',
        item_name: it.item_name || '',
        quantity: Number(it.quantity || 1),
        uom: it.uom || 'NOS',
        estimated_rate: Number(it.estimated_rate || 0),
        suggested_supplier_id: it.suggested_supplier_id || null,
        status: 'OPEN'
      }));

      if (pg && pg.isAvailable()) {
        const client = await pg.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(`
            INSERT INTO purchase_requisitions (
              id, pr_number, plant_id, warehouse_id, department_id,
              requested_by, required_date, priority, status, justification, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
          `, [prId, prNumber, plantId, warehouseId, departmentId, requestedBy, requiredDate, priority, status, justification]);

          for (const it of savedItems) {
            await client.query(`
              INSERT INTO purchase_requisition_items (
                id, pr_id, item_id, item_code, item_name, quantity, uom, estimated_rate, suggested_supplier_id, status
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'OPEN')
            `, [it.id, it.pr_id, it.item_id, it.item_code, it.item_name, it.quantity, it.uom, it.estimated_rate, it.suggested_supplier_id]);
          }
          await client.query('COMMIT');
        } catch (dbErr) {
          await client.query('ROLLBACK');
          return sendJson(res, 500, { error: 'Failed to create Purchase Request: ' + dbErr.message });
        } finally {
          client.release();
        }
      }

      apiData.purchase_requisitions.unshift(newPr);
      apiData.purchase_requisition_items.push(...savedItems);

      return sendJson(res, 201, { ...newPr, items: savedItems });
    });
  }

  // PUT /api/purchase-requisitions/:id (Update DRAFT / PENDING_APPROVAL / REJECTED PR)
  if (req.method === 'PUT' && pathname.startsWith('/api/purchase-requisitions/')) {
    const prId = decodeURIComponent(pathname.replace('/api/purchase-requisitions/', '').trim());
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

      let existingPr = null;
      if (pg && pg.isAvailable()) {
        try {
          const r = await pg.query('SELECT * FROM purchase_requisitions WHERE id = $1 OR pr_number = $1', [prId]);
          existingPr = r.rows[0];
        } catch (_) {}
      }
      if (!existingPr) {
        existingPr = (apiData.purchase_requisitions || []).find(p => p.id === prId || p.pr_number === prId);
      }
      if (!existingPr) {
        return sendJson(res, 404, { error: 'Purchase Request not found.' });
      }
      if (!['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(existingPr.status)) {
        return sendJson(res, 400, { error: `Cannot edit PR in status ${existingPr.status}.` });
      }

      const plantId = (body.plant_id || existingPr.plant_id || 'PLANT-01').trim();
      const warehouseId = (body.warehouse_id !== undefined ? body.warehouse_id : existingPr.warehouse_id) || '';
      const requestedBy = (body.requested_by || existingPr.requested_by || 'Staff').trim();
      const requiredDate = body.required_date || existingPr.required_date;
      const priority = (body.priority || existingPr.priority || 'MEDIUM').toUpperCase();
      const status = (body.status === 'DRAFT') ? 'DRAFT' : 'PENDING_APPROVAL';
      const justification = (body.justification !== undefined ? body.justification : existingPr.justification) || '';
      const items = Array.isArray(body.items) ? body.items : [];

      if (items.length === 0) {
        return sendJson(res, 400, { error: 'At least one item is required in a Purchase Request.' });
      }

      const savedItems = items.map((it, idx) => ({
        id: it.id || `PRI-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        pr_id: existingPr.id,
        item_id: it.item_id,
        item_code: it.item_code || '',
        item_name: it.item_name || '',
        quantity: Number(it.quantity || 1),
        uom: it.uom || 'NOS',
        estimated_rate: Number(it.estimated_rate || 0),
        suggested_supplier_id: it.suggested_supplier_id || null,
        status: 'OPEN'
      }));

      if (pg && pg.isAvailable()) {
        const client = await pg.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(`
            UPDATE purchase_requisitions
            SET plant_id = $1, warehouse_id = $2, requested_by = $3, required_date = $4,
                priority = $5, status = $6, justification = $7, rejection_reason = NULL, updated_at = NOW()
            WHERE id = $8
          `, [plantId, warehouseId, requestedBy, requiredDate, priority, status, justification, existingPr.id]);

          await client.query('DELETE FROM purchase_requisition_items WHERE pr_id = $1', [existingPr.id]);
          for (const it of savedItems) {
            await client.query(`
              INSERT INTO purchase_requisition_items (
                id, pr_id, item_id, item_code, item_name, quantity, uom, estimated_rate, suggested_supplier_id, status
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'OPEN')
            `, [it.id, it.pr_id, it.item_id, it.item_code, it.item_name, it.quantity, it.uom, it.estimated_rate, it.suggested_supplier_id]);
          }
          await client.query('COMMIT');
        } catch (dbErr) {
          await client.query('ROLLBACK');
          return sendJson(res, 500, { error: 'Failed to update Purchase Request: ' + dbErr.message });
        } finally {
          client.release();
        }
      }

      const memPr = apiData.purchase_requisitions.find(p => p.id === existingPr.id);
      if (memPr) {
        Object.assign(memPr, {
          plant_id: plantId,
          warehouse_id: warehouseId,
          requested_by: requestedBy,
          required_date: requiredDate,
          priority,
          status,
          justification,
          rejection_reason: null,
          updated_at: new Date().toISOString()
        });
      }
      apiData.purchase_requisition_items = (apiData.purchase_requisition_items || []).filter(it => it.pr_id !== existingPr.id);
      apiData.purchase_requisition_items.push(...savedItems);

      return sendJson(res, 200, { ...existingPr, plant_id: plantId, warehouse_id: warehouseId, requested_by: requestedBy, required_date: requiredDate, priority, status, justification, items: savedItems });
    });
  }

  // POST /api/purchase-requisitions/:id/approve
  if (req.method === 'POST' && pathname.endsWith('/approve')) {
    const prId = pathname.replace('/api/purchase-requisitions/', '').replace('/approve', '');
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON' });
      const approvedBy = (body && body.approved_by) || 'Manager';
      const nowIso = new Date().toISOString();

      if (pg && pg.isAvailable()) {
        try {
          await pg.query(`
            UPDATE purchase_requisitions
            SET status = 'APPROVED', approved_by = $1, approved_at = NOW(), updated_at = NOW()
            WHERE id = $2 OR pr_number = $2
          `, [approvedBy, prId]);
        } catch (dbErr) {
          return sendJson(res, 500, { error: dbErr.message });
        }
      }
      const pr = apiData.purchase_requisitions.find(p => p.id === prId || p.pr_number === prId);
      if (pr) {
        pr.status = 'APPROVED';
        pr.approved_by = approvedBy;
        pr.approved_at = nowIso;
      }
      return sendJson(res, 200, { success: true, id: prId, status: 'APPROVED', approved_by: approvedBy });
    });
  }

  // POST /api/purchase-requisitions/:id/reject
  if (req.method === 'POST' && pathname.endsWith('/reject')) {
    const prId = pathname.replace('/api/purchase-requisitions/', '').replace('/reject', '');
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON' });
      const reason = (body && body.reason) || 'Rejected';

      if (pg && pg.isAvailable()) {
        try {
          await pg.query(`
            UPDATE purchase_requisitions
            SET status = 'REJECTED', rejection_reason = $1, updated_at = NOW()
            WHERE id = $2 OR pr_number = $2
          `, [reason, prId]);
        } catch (dbErr) {
          return sendJson(res, 500, { error: dbErr.message });
        }
      }
      const pr = apiData.purchase_requisitions.find(p => p.id === prId || p.pr_number === prId);
      if (pr) {
        pr.status = 'REJECTED';
        pr.rejection_reason = reason;
      }
      return sendJson(res, 200, { success: true, id: prId, status: 'REJECTED' });
    });
  }

  // POST /api/purchase-requisitions/:id/mark-po-created
  if (req.method === 'POST' && pathname.endsWith('/mark-po-created')) {
    const prId = pathname.replace('/api/purchase-requisitions/', '').replace('/mark-po-created', '');
    if (pg && pg.isAvailable()) {
      try {
        await pg.query(`
          UPDATE purchase_requisitions
          SET status = 'PO_CREATED', updated_at = NOW()
          WHERE id = $1 OR pr_number = $1
        `, [prId]);
      } catch (_) {}
    }
    const pr = apiData.purchase_requisitions.find(p => p.id === prId || p.pr_number === prId);
    if (pr) pr.status = 'PO_CREATED';
    return sendJson(res, 200, { success: true, id: prId, status: 'PO_CREATED' });
  }

  // POST /api/purchase-requisitions/:id/reopen-approved (Revert PR to APPROVED when linked PO is soft-deleted before GRN)
  if (req.method === 'POST' && pathname.endsWith('/reopen-approved')) {
    const prId = pathname.replace('/api/purchase-requisitions/', '').replace('/reopen-approved', '');
    if (pg && pg.isAvailable()) {
      try {
        await pg.query(`
          UPDATE purchase_requisitions
          SET status = 'APPROVED', updated_at = NOW()
          WHERE (id = $1 OR pr_number = $1) AND status = 'PO_CREATED'
        `, [prId]);
      } catch (_) {}
    }
    const pr = apiData.purchase_requisitions.find(p => p.id === prId || p.pr_number === prId);
    if (pr && pr.status === 'PO_CREATED') pr.status = 'APPROVED';
    return sendJson(res, 200, { success: true, id: prId, status: 'APPROVED' });
  }

  // DELETE /api/purchase-requisitions/:id (Soft Delete -> status = 'CANCELLED', blocked if PO_CREATED)
  if (req.method === 'DELETE' && pathname.startsWith('/api/purchase-requisitions/')) {
    const prId = decodeURIComponent(pathname.replace('/api/purchase-requisitions/', '').trim());
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });

      let existingPr = null;
      if (pg && pg.isAvailable()) {
        try {
          const r = await pg.query('SELECT * FROM purchase_requisitions WHERE id = $1 OR pr_number = $1', [prId]);
          existingPr = r.rows[0];
        } catch (_) {}
      }
      if (!existingPr) {
        existingPr = (apiData.purchase_requisitions || []).find(p => p.id === prId || p.pr_number === prId);
      }
      if (!existingPr) {
        return sendJson(res, 404, { error: 'Purchase Request not found.' });
      }
      if (existingPr.status === 'PO_CREATED') {
        return sendJson(res, 400, { error: 'Cannot delete Purchase Request: Purchase Order has already been created.' });
      }
      if (existingPr.status === 'CANCELLED') {
        return sendJson(res, 400, { error: 'Purchase Request is already cancelled/deleted.' });
      }

      const deletedBy = (body && body.deleted_by) || 'Authorized User';
      const nowIso = new Date().toISOString();

      if (pg && pg.isAvailable()) {
        try {
          await pg.query(`
            UPDATE purchase_requisitions
            SET status = 'CANCELLED', deleted_by = $1, deleted_at = NOW(), updated_at = NOW()
            WHERE id = $2
          `, [deletedBy, existingPr.id]);
        } catch (dbErr) {
          return sendJson(res, 500, { error: 'Failed to delete Purchase Request: ' + dbErr.message });
        }
      }

      const memPr = apiData.purchase_requisitions.find(p => p.id === existingPr.id);
      if (memPr) {
        memPr.status = 'CANCELLED';
        memPr.deleted_by = deletedBy;
        memPr.deleted_at = nowIso;
        memPr.updated_at = nowIso;
      }

      return sendJson(res, 200, {
        success: true,
        id: existingPr.id,
        pr_number: existingPr.pr_number,
        status: 'CANCELLED',
        deleted_by: deletedBy
      });
    });
  }

  return false;
}

module.exports = {
  ensurePrTables,
  handleRequest
};
