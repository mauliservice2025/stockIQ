/* ==========================================================================
   ENTERPRISE ISCM - STAGE 2: PURCHASE REQUESTS (PR)
   Standalone PR Creation, Approval, Rejection & Direct Redirect to PO
   ========================================================================== */

window.PurchaseRequestsModule = {
  prs: [],
  statusFilter: 'ALL',
  priorityFilter: 'ALL',
  searchTerm: '',
  draftItems: [],
  itemSearchTerm: '',
  editingPrId: null,

  async fetchPRs() {
    try {
      const res = await fetch('/api/purchase-requisitions');
      if (res.ok) {
        const data = await res.json();
        this.prs = Array.isArray(data) ? data : [];
        return this.prs;
      }
    } catch (err) {
      console.warn('[PurchaseRequestsModule] Fetch error:', err.message);
    }
    return this.prs;
  },

  async render(container) {
    if (!container) container = document.getElementById('view-container');
    if (!container) return;

    container.innerHTML = `<div style="padding:36px; text-align:center; color:var(--text-muted);">Loading Purchase Requests...</div>`;
    await this.fetchPRs();
    this.renderUI(container);
  },

  renderUI(container) {
    if (!container) container = document.getElementById('view-container');
    if (!container) return;

    const allPRs = this.prs || [];
    const plants = (window.DB && window.DB.getAll) ? (window.DB.getAll('plants') || []) : [];
    const stores = (window.DB && window.DB.getAll) ? (window.DB.getAll('warehouses') || []) : [];

    const filtered = allPRs.filter(pr => {
      if (this.statusFilter !== 'ALL' && pr.status !== this.statusFilter) return false;
      if (this.priorityFilter !== 'ALL' && pr.priority !== this.priorityFilter) return false;
      if (this.searchTerm) {
        const q = this.searchTerm.toLowerCase();
        const hit = (pr.pr_number || '').toLowerCase().includes(q)
          || (pr.requested_by || '').toLowerCase().includes(q)
          || (pr.justification || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const totalCount = allPRs.length;
    const pendingCount = allPRs.filter(p => p.status === 'PENDING_APPROVAL').length;
    const approvedCount = allPRs.filter(p => p.status === 'APPROVED').length;
    const convertedCount = allPRs.filter(p => p.status === 'PO_CREATED').length;

    const statusBadge = (st) => {
      const map = {
        DRAFT: 'status-draft',
        PENDING_APPROVAL: 'status-pending',
        APPROVED: 'status-completed',
        PO_CREATED: 'status-approved',
        REJECTED: 'badge-danger',
        CANCELLED: 'badge-danger'
      };
      return `<span class="status-badge ${map[st] || 'status-draft'}">${(st || 'DRAFT').replace(/_/g, ' ')}</span>`;
    };

    const priorityBadge = (pri) => {
      const colors = { CRITICAL: '#ef4444', HIGH: '#f59e0b', MEDIUM: '#3b82f6', LOW: '#64748b' };
      const c = colors[pri] || '#64748b';
      return `<span style="font-size:11px; font-weight:700; color:${c}; border:1px solid ${c}55; background:${c}15; padding:2px 7px; border-radius:999px;">${pri || 'MEDIUM'}</span>`;
    };

    container.innerHTML = `
      <div class="kpi-grid" style="margin-bottom:14px;">
        <div class="kpi-card">
          <div class="kpi-label">Total Purchase Requests</div>
          <div class="kpi-value">${totalCount}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Pending Approval</div>
          <div class="kpi-value" style="color:#f59e0b;">${pendingCount}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Approved (Ready for PO)</div>
          <div class="kpi-value" style="color:#10b981;">${approvedCount}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Converted to PO</div>
          <div class="kpi-value" style="color:var(--primary-300);">${convertedCount}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <div>
            <div class="card-title">Purchase Requests (PR)</div>
            <div class="card-subtitle">Raise material requisitions, approve, and convert directly to Purchase Orders</div>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <input type="text" class="form-control form-control-sm" style="width:210px;" placeholder="Search PR #, requester..." value="${this.searchTerm}" oninput="window.PurchaseRequestsModule.onSearch(this.value)" />
            <select class="form-control form-control-sm" style="width:auto;" onchange="window.PurchaseRequestsModule.onStatusFilter(this.value)">
              <option value="ALL" ${this.statusFilter === 'ALL' ? 'selected' : ''}>All Status</option>
              <option value="DRAFT" ${this.statusFilter === 'DRAFT' ? 'selected' : ''}>Draft</option>
              <option value="PENDING_APPROVAL" ${this.statusFilter === 'PENDING_APPROVAL' ? 'selected' : ''}>Pending Approval</option>
              <option value="APPROVED" ${this.statusFilter === 'APPROVED' ? 'selected' : ''}>Approved</option>
              <option value="PO_CREATED" ${this.statusFilter === 'PO_CREATED' ? 'selected' : ''}>PO Created</option>
              <option value="REJECTED" ${this.statusFilter === 'REJECTED' ? 'selected' : ''}>Rejected</option>
              <option value="CANCELLED" ${this.statusFilter === 'CANCELLED' ? 'selected' : ''}>Cancelled (Deleted)</option>
            </select>
            <select class="form-control form-control-sm" style="width:auto;" onchange="window.PurchaseRequestsModule.onPriorityFilter(this.value)">
              <option value="ALL" ${this.priorityFilter === 'ALL' ? 'selected' : ''}>All Priority</option>
              <option value="CRITICAL" ${this.priorityFilter === 'CRITICAL' ? 'selected' : ''}>Critical</option>
              <option value="HIGH" ${this.priorityFilter === 'HIGH' ? 'selected' : ''}>High</option>
              <option value="MEDIUM" ${this.priorityFilter === 'MEDIUM' ? 'selected' : ''}>Medium</option>
              <option value="LOW" ${this.priorityFilter === 'LOW' ? 'selected' : ''}>Low</option>
            </select>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.PurchaseRequestsModule.showCreateModal()">+ Create Purchase Request</button>
          </div>
        </div>

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>PR #</th>
                <th>Facility &amp; Store</th>
                <th>Requested By</th>
                <th>Required Date</th>
                <th class="text-center">Priority</th>
                <th class="text-center">Items</th>
                <th class="text-right">Est. Value (₹)</th>
                <th class="text-center">Status</th>
                <th class="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `
                <tr>
                  <td colspan="9" style="text-align:center; padding:32px; color:var(--text-muted);">
                    No Purchase Requests found. Click <strong>+ Create Purchase Request</strong> to raise one.
                  </td>
                </tr>
              ` : filtered.map(pr => {
                const plant = plants.find(p => p.id === pr.plant_id);
                const store = stores.find(w => w.id === pr.warehouse_id);
                const items = Array.isArray(pr.items) ? pr.items : [];
                const estTotal = items.reduce((s, it) => s + (Number(it.quantity || 0) * Number(it.estimated_rate || 0)), 0);
                return `
                  <tr>
                    <td class="cell-mono cell-strong" style="color:var(--primary-300);">${pr.pr_number}</td>
                    <td>
                      <div style="font-weight:600; font-size:12.5px;">${plant ? plant.name : (pr.plant_id || '—')}</div>
                      <div style="font-size:11px; color:var(--text-muted);">${store ? store.name : (pr.warehouse_id || 'Main Store')}</div>
                    </td>
                    <td>${pr.requested_by || '—'}</td>
                    <td class="cell-mono">${window.formatDate ? window.formatDate(pr.required_date) : (pr.required_date || '').slice(0, 10)}</td>
                    <td class="text-center">${priorityBadge(pr.priority)}</td>
                    <td class="text-center cell-mono">${items.length}</td>
                    <td class="text-right cell-mono">₹${estTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                    <td class="text-center">${statusBadge(pr.status)}</td>
                    <td class="text-right" style="white-space:nowrap;">
                      <button type="button" class="btn btn-secondary btn-sm" onclick="window.PurchaseRequestsModule.viewPR('${pr.id}')">View</button>
                      ${['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(pr.status) ? `
                        <button type="button" class="btn btn-outline btn-sm" onclick="window.PurchaseRequestsModule.editPR('${pr.id}')">Edit</button>
                      ` : ''}
                      <button type="button" class="btn btn-secondary btn-sm" onclick="window.PurchaseRequestsModule.printPR('${pr.id}')" title="Print Purchase Request">🖨️ Print</button>
                      ${pr.status === 'PENDING_APPROVAL' ? `
                        <button type="button" class="btn btn-success btn-sm" onclick="window.PurchaseRequestsModule.approvePR('${pr.id}')">Approve</button>
                        <button type="button" class="btn btn-danger btn-sm" onclick="window.PurchaseRequestsModule.rejectPR('${pr.id}')">Reject</button>
                      ` : ''}
                      ${pr.status === 'APPROVED' ? `
                        <button type="button" class="btn btn-primary btn-sm" onclick="window.PurchaseRequestsModule.redirectToPO('${pr.id}')">Create PO &rarr;</button>
                      ` : ''}
                      ${(this.canDeletePR() && pr.status !== 'PO_CREATED' && pr.status !== 'CANCELLED') ? `
                        <button type="button" class="btn btn-danger btn-sm" onclick="window.PurchaseRequestsModule.deletePR('${pr.id}')" title="Soft Delete PR">🗑️ Delete</button>
                      ` : ''}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    // Sync Procurement tab badge count for PR
    const prTabBtn = document.querySelector('a[href="#/purchase-requests"] .badge, button[data-hash="#/purchase-requests"] .badge');
    if (prTabBtn) prTabBtn.innerText = String(totalCount);
  },

  getAllActiveItems() {
    const raw = (window.DB && window.DB.getAll) ? (window.DB.getAll('items') || []) : [];
    const seen = new Set();
    return raw.filter(i => {
      if (!i) return false;
      const st = String(i.status || '').toLowerCase();
      if (st && st !== 'active') return false;
      const key = String(i.code || i.id || '').trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => String(a.code || a.name || '').localeCompare(String(b.code || b.name || '')));
  },

  canDeletePR() {
    if (window.State && typeof window.State.hasPermission === 'function') {
      return window.State.hasPermission('ORDERS', 'DELETE') || window.State.hasPermission('PURCHASE_REQUISITION', 'DELETE');
    }
    return true;
  },

  async deletePR(prId) {
    if (!this.canDeletePR()) {
      if (window.State && window.State.showToast) window.State.showToast('Access Denied: Your role does not have permission to delete Purchase Requests.', 'danger');
      return;
    }
    const pr = (this.prs || []).find(p => p.id === prId);
    if (!pr) return;
    if (pr.status === 'PO_CREATED') {
      if (window.State && window.State.showToast) window.State.showToast('Cannot delete PR: Purchase Order has already been created.', 'warning');
      return;
    }
    if (!confirm(`Are you sure you want to delete Purchase Request ${pr.pr_number}? It will be marked as Cancelled in the audit trail.`)) {
      return;
    }
    const deletedBy = (window.State && window.State.currentUser && (window.State.currentUser.name || window.State.currentUser.username)) || 'Authorized User';
    try {
      const res = await fetch(`/api/purchase-requisitions/${encodeURIComponent(prId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deleted_by: deletedBy })
      });
      const data = await res.json();
      if (!res.ok) {
        if (window.State && window.State.showToast) window.State.showToast(data.error || 'Failed to delete PR', 'danger');
        return;
      }
      if (window.DB && typeof window.DB.logAudit === 'function') {
        window.DB.logAudit('DELETE_PR', 'PROCUREMENT', pr.pr_number, `Soft-deleted PR ${pr.pr_number} (marked CANCELLED) by ${deletedBy}.`);
      }
      if (window.State && window.State.showToast) window.State.showToast(`Purchase Request ${pr.pr_number} deleted (marked Cancelled).`, 'info');
      await this.render();
    } catch (err) {
      if (window.State && window.State.showToast) window.State.showToast('Error deleting PR: ' + err.message, 'danger');
    }
  },

  editPR(prId) {
    const pr = (this.prs || []).find(p => p.id === prId);
    if (!pr) return;
    if (!['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(pr.status)) {
      if (window.State && window.State.showToast) {
        window.State.showToast(`Cannot edit PR in ${pr.status} status.`, 'warning');
      }
      return;
    }
    this.showCreateModal(pr);
  },

  onSearch(val) { this.searchTerm = val || ''; this.renderUI(); },
  onStatusFilter(val) { this.statusFilter = val || 'ALL'; this.renderUI(); },
  onPriorityFilter(val) { this.priorityFilter = val || 'ALL'; this.renderUI(); },

  getItemStock(itemId, storeId) {
    const bals = (window.DB && window.DB.getAll) ? (window.DB.getAll('inventoryBalances') || []) : [];
    return bals
      .filter(b => b.item_id === itemId && (!storeId || b.warehouse_id === storeId))
      .reduce((s, b) => s + Number(b.available !== undefined ? b.available : (b.quantity_on_hand || 0)), 0);
  },

  showCreateModal(editingPr = null) {
    const activePlants = (window.DB && window.DB.getActivePlants) ? window.DB.getActivePlants() : (window.DB.getAll('plants') || []);
    const defaultPlantId = (editingPr && editingPr.plant_id)
      || ((window.State && window.State.currentPlantId && window.State.currentPlantId !== 'ALL')
        ? window.State.currentPlantId
        : (activePlants[0]?.id || 'PLANT-01'));
    const stores = (window.DB && window.DB.getWarehousesByPlant)
      ? window.DB.getWarehousesByPlant(defaultPlantId).filter(w => w.is_active !== false)
      : (window.DB.getAll('warehouses') || []);
    const defaultStoreId = (editingPr && editingPr.warehouse_id) || stores[0]?.id || '';
    const userName = (editingPr && editingPr.requested_by) || (window.State && window.State.currentUser && (window.State.currentUser.name || window.State.currentUser.username)) || 'Service Manager';
    const reqDate = (editingPr && editingPr.required_date)
      ? String(editingPr.required_date).split('T')[0]
      : new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

    this.editingPrId = editingPr ? editingPr.id : null;
    this.draftItems = [];
    this.itemSearchTerm = '';

    const items = this.getAllActiveItems();
    if (editingPr && Array.isArray(editingPr.items) && editingPr.items.length > 0) {
      this.draftItems = editingPr.items.map((it, idx) => {
        const master = items.find(m => m.id === it.item_id || m.code === it.item_code);
        return {
          rowId: Date.now() + idx,
          item_id: master ? master.id : it.item_id,
          item_code: it.item_code || (master ? master.code : ''),
          item_name: it.item_name || (master ? master.name : ''),
          uom: it.uom || (master ? master.base_uom : 'NOS'),
          quantity: Number(it.quantity || 1),
          estimated_rate: Number(it.estimated_rate || (master ? (master.purchase_price || master.standard_cost) : 0) || 0),
          suggested_supplier_id: it.suggested_supplier_id || ''
        };
      });
    } else if (items[0]) {
      this.draftItems.push({
        rowId: Date.now(),
        item_id: items[0].id,
        item_code: items[0].code,
        item_name: items[0].name,
        uom: items[0].base_uom || 'NOS',
        quantity: 10,
        estimated_rate: Number(items[0].purchase_price || items[0].standard_cost || 100),
        suggested_supplier_id: ''
      });
    }

    window.State.showModal({
      title: editingPr ? `✏️ Edit Purchase Request — ${editingPr.pr_number}` : '📝 Create Purchase Request (PR)',
      maxWidth: '100%',
      isFullScreen: true,
      contentHtml: `
        <form id="create-pr-form" style="display:flex; flex-direction:column; flex:1; min-height:100%;" onsubmit="event.preventDefault(); window.PurchaseRequestsModule.submitPR('PENDING_APPROVAL');">
          <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:8px 12px; background:var(--bg-surface-elevated, rgba(255,255,255,0.03)); border:1px solid var(--border-color); border-radius:8px; padding:12px; margin-bottom:12px;">
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10.5px; font-weight:600;">Facility <span class="required" style="color:var(--color-danger, #ef4444);">*</span></label>
              <select id="pr-plant" class="form-control form-control-sm" onchange="window.PurchaseRequestsModule.onCreateFacilityChange(this.value)" required>
                ${activePlants.map(p => `<option value="${p.id}" ${p.id === defaultPlantId ? 'selected' : ''}>${p.name}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10.5px; font-weight:600;">Target Store <span class="required" style="color:var(--color-danger, #ef4444);">*</span></label>
              <select id="pr-store" class="form-control form-control-sm" onchange="window.PurchaseRequestsModule.refreshDraftRows()" required>
                ${stores.map(w => `<option value="${w.id}" ${w.id === defaultStoreId ? 'selected' : ''}>${w.name}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10.5px; font-weight:600;">Requested By <span class="required" style="color:var(--color-danger, #ef4444);">*</span></label>
              <input type="text" id="pr-requested-by" class="form-control form-control-sm" value="${userName}" required />
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10.5px; font-weight:600;">Required By Date <span class="required" style="color:var(--color-danger, #ef4444);">*</span></label>
              <input type="date" id="pr-required-date" class="form-control form-control-sm" value="${reqDate}" required />
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10.5px; font-weight:600;">Priority</label>
              <select id="pr-priority" class="form-control form-control-sm">
                <option value="MEDIUM" ${(!editingPr || editingPr.priority === 'MEDIUM') ? 'selected' : ''}>Medium</option>
                <option value="HIGH" ${(editingPr && editingPr.priority === 'HIGH') ? 'selected' : ''}>High</option>
                <option value="CRITICAL" ${(editingPr && editingPr.priority === 'CRITICAL') ? 'selected' : ''}>Critical / Urgent</option>
                <option value="LOW" ${(editingPr && editingPr.priority === 'LOW') ? 'selected' : ''}>Low</option>
              </select>
            </div>
            <div class="form-group" style="margin-bottom:0; grid-column:span 2;">
              <label class="form-label" style="font-size:10.5px; font-weight:600;">Justification / Purpose</label>
              <input type="text" id="pr-justification" class="form-control form-control-sm" value="${editingPr ? (editingPr.justification || '').replace(/"/g, '&quot;') : ''}" placeholder="e.g. Monthly fast-moving spare parts replenishment" />
            </div>
            <div class="form-group" style="margin-bottom:0; position:relative;">
              <label class="form-label" style="font-size:10.5px; font-weight:600;">Search &amp; Add Item</label>
              <input type="text" id="pr-item-search" class="form-control form-control-sm" placeholder="Type code or name..." autocomplete="off" oninput="window.PurchaseRequestsModule.onItemSearch(this.value)" onfocus="window.PurchaseRequestsModule.onItemSearch(this.value)" />
              <div id="pr-item-search-results" style="display:none; position:absolute; top:calc(100% + 2px); right:0; width:360px; max-width:90vw; max-height:240px; overflow-y:auto; background:var(--bg-surface, #1e293b); border:1px solid var(--border-color); border-radius:6px; box-shadow:0 10px 25px rgba(0,0,0,0.3); z-index:1060;"></div>
            </div>
          </div>

          <div class="table-responsive" style="border:1px solid var(--border-color); border-radius:8px; flex:1; min-height:220px; overflow-y:auto; margin-bottom:12px;">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:45px;">Sr.</th>
                  <th style="min-width:200px;">Item (Code &amp; Name) <span class="required" style="color:var(--color-danger, #ef4444);">*</span></th>
                  <th class="text-center">Current Stock</th>
                  <th style="width:65px;">UOM</th>
                  <th style="width:100px;">Req. Qty <span class="required" style="color:var(--color-danger, #ef4444);">*</span></th>
                  <th style="width:110px;">Est. Rate (₹)</th>
                  <th class="text-right" style="width:120px;">Est. Amount (₹)</th>
                  <th style="min-width:160px;">Suggested Vendor</th>
                  <th style="width:40px;"></th>
                </tr>
              </thead>
              <tbody id="pr-draft-tbody">
                ${this.buildDraftRowsHtml()}
              </tbody>
              <tfoot>
                <tr style="font-weight:700; background:var(--bg-surface-elevated, rgba(255,255,255,0.03));">
                  <td colspan="4" style="text-align:right; color:var(--text-muted);">Totals:</td>
                  <td id="pr-total-qty" class="cell-num">0</td>
                  <td></td>
                  <td id="pr-total-amt" class="text-right cell-num" style="color:var(--primary-300);">₹0.00</td>
                  <td colspan="2"></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div style="margin-top:auto; border-top:1px solid var(--border-color); padding-top:10px; display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-outline" onclick="window.State.closeModal()">Cancel</button>
            <button type="button" class="btn btn-secondary" onclick="window.PurchaseRequestsModule.submitPR('DRAFT')">Save as Draft</button>
            <button type="submit" class="btn btn-primary" style="font-weight:700;">Submit PR for Approval</button>
          </div>
        </form>
      `
    });
    this.updateDraftTotals();
  },

  onCreateFacilityChange(plantId) {
    const stores = (window.DB && window.DB.getWarehousesByPlant)
      ? window.DB.getWarehousesByPlant(plantId).filter(w => w.is_active !== false)
      : (window.DB.getAll('warehouses') || []);
    const storeEl = document.getElementById('pr-store');
    if (storeEl) {
      storeEl.innerHTML = stores.map(w => `<option value="${w.id}">${w.name}</option>`).join('');
    }
    this.refreshDraftRows();
  },

  onItemSearch(val) {
    const box = document.getElementById('pr-item-search-results');
    if (!box) return;
    const storeId = document.getElementById('pr-store')?.value || '';
    const items = this.getAllActiveItems();
    const q = (val || '').trim().toLowerCase();
    const matched = items.filter(i => !q || (i.code || '').toLowerCase().includes(q) || (i.name || '').toLowerCase().includes(q));

    box.style.display = 'block';
    box.innerHTML = matched.length === 0
      ? '<div style="padding:10px; font-size:12px; color:var(--text-muted);">No matching items</div>'
      : `
        <div style="padding:5px 10px; font-size:10.5px; color:var(--text-muted); border-bottom:1px solid var(--border-subtle); position:sticky; top:0; background:var(--bg-surface, #1e293b);">
          Showing ${matched.length} active item(s) — scroll or type code/name to filter
        </div>
        ${matched.map(it => {
          const stk = this.getItemStock(it.id, storeId);
          return `
            <div style="padding:8px 10px; cursor:pointer; border-bottom:1px solid var(--border-subtle); font-size:12px; display:flex; justify-content:space-between; gap:8px;" onclick="window.PurchaseRequestsModule.addItemRow('${it.id}')">
              <div><strong class="cell-mono">${it.code}</strong> - ${it.name}</div>
              <span class="cell-mono" style="color:var(--text-muted); white-space:nowrap;">Stk: ${stk}</span>
            </div>
          `;
        }).join('')}
      `;
  },

  addItemRow(itemId) {
    const box = document.getElementById('pr-item-search-results');
    if (box) box.style.display = 'none';
    const inp = document.getElementById('pr-item-search');
    if (inp) inp.value = '';

    const item = window.DB.getById('items', itemId);
    if (!item) return;

    const existing = this.draftItems.find(d => d.item_id === item.id);
    if (existing) {
      existing.quantity += 1;
    } else {
      this.draftItems.push({
        rowId: Date.now() + Math.floor(Math.random() * 1000),
        item_id: item.id,
        item_code: item.code,
        item_name: item.name,
        uom: item.base_uom || 'NOS',
        quantity: 1,
        estimated_rate: Number(item.purchase_price || item.standard_cost || 100),
        suggested_supplier_id: ''
      });
    }
    this.refreshDraftRows();
  },

  removeDraftRow(rowId) {
    this.draftItems = this.draftItems.filter(d => d.rowId !== rowId);
    this.refreshDraftRows();
  },

  updateDraftField(rowId, field, val) {
    const row = this.draftItems.find(d => d.rowId === rowId);
    if (!row) return;
    if (field === 'item_id') {
      const item = window.DB.getById('items', val);
      if (item) {
        row.item_id = item.id;
        row.item_code = item.code;
        row.item_name = item.name;
        row.uom = item.base_uom || 'NOS';
        row.estimated_rate = Number(item.purchase_price || item.standard_cost || 100);
      }
      this.refreshDraftRows();
      return;
    }
    row[field] = (field === 'quantity' || field === 'estimated_rate') ? Math.max(0, Number(val) || 0) : val;
    const amtEl = document.getElementById(`pr-row-amt-${rowId}`);
    if (amtEl) amtEl.innerText = `₹${(row.quantity * row.estimated_rate).toFixed(2)}`;
    this.updateDraftTotals();
  },

  refreshDraftRows() {
    const tbody = document.getElementById('pr-draft-tbody');
    if (tbody) tbody.innerHTML = this.buildDraftRowsHtml();
    this.updateDraftTotals();
  },

  buildDraftRowsHtml() {
    const storeId = document.getElementById('pr-store')?.value || '';
    const items = this.getAllActiveItems();
    const suppliers = (window.DB && window.DB.getAll) ? (window.DB.getAll('suppliers') || []) : [];

    if (this.draftItems.length === 0) {
      return `<tr><td colspan="9" style="text-align:center; padding:18px; color:var(--text-muted);">Use "Search &amp; Add Item" above to add items.</td></tr>`;
    }

    return this.draftItems.map((row, idx) => {
      const stk = this.getItemStock(row.item_id, storeId);
      const amt = Number(row.quantity || 0) * Number(row.estimated_rate || 0);
      return `
        <tr>
          <td class="cell-mono">${idx + 1}</td>
          <td>
            <select class="form-control form-control-sm" onchange="window.PurchaseRequestsModule.updateDraftField(${row.rowId}, 'item_id', this.value)">
              ${items.map(it => `<option value="${it.id}" ${it.id === row.item_id ? 'selected' : ''}>${it.code} - ${it.name}</option>`).join('')}
            </select>
          </td>
          <td class="text-center cell-mono">${stk}</td>
          <td>${row.uom}</td>
          <td><input type="number" class="form-control form-control-sm cell-mono" min="1" step="1" value="${row.quantity}" oninput="window.PurchaseRequestsModule.updateDraftField(${row.rowId}, 'quantity', this.value)" /></td>
          <td><input type="number" class="form-control form-control-sm cell-mono" min="0" step="0.01" value="${row.estimated_rate}" oninput="window.PurchaseRequestsModule.updateDraftField(${row.rowId}, 'estimated_rate', this.value)" /></td>
          <td id="pr-row-amt-${row.rowId}" class="text-right cell-mono">₹${amt.toFixed(2)}</td>
          <td>
            <select class="form-control form-control-sm" onchange="window.PurchaseRequestsModule.updateDraftField(${row.rowId}, 'suggested_supplier_id', this.value)">
              <option value="">-- Any Vendor --</option>
              ${suppliers.map(s => `<option value="${s.id}" ${s.id === row.suggested_supplier_id ? 'selected' : ''}>${s.name}</option>`).join('')}
            </select>
          </td>
          <td class="text-center"><button type="button" class="btn btn-danger btn-sm" onclick="window.PurchaseRequestsModule.removeDraftRow(${row.rowId})">✕</button></td>
        </tr>
      `;
    }).join('');
  },

  updateDraftTotals() {
    const qty = this.draftItems.reduce((s, r) => s + Number(r.quantity || 0), 0);
    const amt = this.draftItems.reduce((s, r) => s + (Number(r.quantity || 0) * Number(r.estimated_rate || 0)), 0);
    const qEl = document.getElementById('pr-total-qty');
    const aEl = document.getElementById('pr-total-amt');
    if (qEl) qEl.innerText = qty;
    if (aEl) aEl.innerText = `₹${amt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
  },

  async submitPR(status) {
    if (this.draftItems.length === 0) {
      if (window.State && window.State.showToast) window.State.showToast('Please add at least one item.', 'warning');
      return;
    }
    const payload = {
      plant_id: document.getElementById('pr-plant')?.value || 'PLANT-01',
      warehouse_id: document.getElementById('pr-store')?.value || '',
      requested_by: document.getElementById('pr-requested-by')?.value || 'Staff',
      required_date: document.getElementById('pr-required-date')?.value,
      priority: document.getElementById('pr-priority')?.value || 'MEDIUM',
      justification: document.getElementById('pr-justification')?.value || '',
      status: status || 'PENDING_APPROVAL',
      items: this.draftItems
    };

    try {
      const isEdit = Boolean(this.editingPrId);
      const url = isEdit
        ? `/api/purchase-requisitions/${encodeURIComponent(this.editingPrId)}`
        : '/api/purchase-requisitions';
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        if (window.State && window.State.showToast) window.State.showToast(data.error || 'Failed to save PR', 'danger');
        return;
      }
      this.editingPrId = null;
      window.State.closeModal();
      if (window.State && window.State.showToast) {
        window.State.showToast(`Purchase Request ${data.pr_number} ${status === 'DRAFT' ? 'saved as draft' : 'submitted for approval'}.`, 'success');
      }
      await this.render();
    } catch (err) {
      if (window.State && window.State.showToast) window.State.showToast('Error: ' + err.message, 'danger');
    }
  },

  async approvePR(prId) {
    const approver = (window.State && window.State.currentUser && (window.State.currentUser.name || window.State.currentUser.username)) || 'Manager';
    const res = await fetch(`/api/purchase-requisitions/${encodeURIComponent(prId)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved_by: approver })
    });
    if (res.ok) {
      if (window.State && window.State.showToast) window.State.showToast('Purchase Request approved. Ready to convert to PO.', 'success');
      await this.render();
    }
  },

  async rejectPR(prId) {
    const res = await fetch(`/api/purchase-requisitions/${encodeURIComponent(prId)}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Rejected by reviewer' })
    });
    if (res.ok) {
      if (window.State && window.State.showToast) window.State.showToast('Purchase Request rejected.', 'info');
      await this.render();
    }
  },

  viewPR(prId) {
    const pr = (this.prs || []).find(p => p.id === prId);
    if (!pr) return;
    const items = Array.isArray(pr.items) ? pr.items : [];
    const total = items.reduce((s, it) => s + (Number(it.quantity || 0) * Number(it.estimated_rate || 0)), 0);

    window.State.showModal({
      title: `Purchase Request — ${pr.pr_number}`,
      maxWidth: '100%',
      isFullScreen: true,
      contentHtml: `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; padding:10px 12px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid var(--border-subtle); font-size:12.5px; margin-bottom:12px;">
          <div><span style="color:var(--text-muted);">Requested By:</span> <strong>${pr.requested_by}</strong></div>
          <div><span style="color:var(--text-muted);">Required Date:</span> <strong class="cell-mono">${(pr.required_date || '').slice(0, 10)}</strong></div>
          <div><span style="color:var(--text-muted);">Priority:</span> <strong>${pr.priority}</strong></div>
          <div><span style="color:var(--text-muted);">Status:</span> <strong>${pr.status}</strong></div>
          <div style="grid-column:1 / -1;"><span style="color:var(--text-muted);">Justification:</span> ${pr.justification || '—'}</div>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr><th>#</th><th>Item</th><th>UOM</th><th class="text-right">Qty</th><th class="text-right">Est. Rate</th><th class="text-right">Est. Total</th></tr>
            </thead>
            <tbody>
              ${items.map((it, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td><strong class="cell-mono">${it.item_code}</strong> - ${it.item_name}</td>
                  <td>${it.uom}</td>
                  <td class="text-right cell-mono">${it.quantity}</td>
                  <td class="text-right cell-mono">₹${Number(it.estimated_rate || 0).toFixed(2)}</td>
                  <td class="text-right cell-mono">₹${(Number(it.quantity || 0) * Number(it.estimated_rate || 0)).toFixed(2)}</td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr style="font-weight:700;"><td colspan="5" class="text-right">Estimated Total:</td><td class="text-right cell-mono">₹${total.toFixed(2)}</td></tr>
            </tfoot>
          </table>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
          <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
          <button type="button" class="btn btn-secondary" onclick="window.State.closeModal(); window.PurchaseRequestsModule.printPR('${pr.id}')">🖨️ Print</button>
          ${['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(pr.status) ? `<button type="button" class="btn btn-outline" onclick="window.State.closeModal(); window.PurchaseRequestsModule.editPR('${pr.id}')">✏️ Edit</button>` : ''}
          ${(this.canDeletePR() && pr.status !== 'PO_CREATED' && pr.status !== 'CANCELLED') ? `<button type="button" class="btn btn-danger" onclick="window.State.closeModal(); window.PurchaseRequestsModule.deletePR('${pr.id}')">🗑️ Delete</button>` : ''}
          ${pr.status === 'APPROVED' ? `<button type="button" class="btn btn-primary" onclick="window.State.closeModal(); window.PurchaseRequestsModule.redirectToPO('${pr.id}')">Create PO &rarr;</button>` : ''}
        </div>
      `
    });
  },

  printPR(prId) {
    const pr = (this.prs || []).find(p => p.id === prId);
    if (!pr) return;

    const facId = pr.plant_id || 'PLANT-01';
    if (window.DocPrintConfigModule && typeof window.DocPrintConfigModule.printConfiguredDocument === 'function') {
      const printed = window.DocPrintConfigModule.printConfiguredDocument('PR', facId, pr);
      if (printed) return;
    }

    const plants = (window.DB && window.DB.getAll) ? (window.DB.getAll('plants') || []) : [];
    const stores = (window.DB && window.DB.getAll) ? (window.DB.getAll('warehouses') || []) : [];
    const plant = plants.find(p => p.id === pr.plant_id);
    const store = stores.find(w => w.id === pr.warehouse_id);
    const items = Array.isArray(pr.items) ? pr.items : [];
    const totalQty = items.reduce((s, it) => s + Number(it.quantity || 0), 0);
    const totalAmt = items.reduce((s, it) => s + (Number(it.quantity || 0) * Number(it.estimated_rate || 0)), 0);

    window.State.showModal({
      title: `Print Purchase Request — ${pr.pr_number}`,
      maxWidth: '100%',
      isFullScreen: true,
      contentHtml: `
        <div id="printable-pr-doc" style="padding:18px; border:1px solid var(--border-color); border-radius:8px; background:var(--bg-surface, #fff); color:var(--text-primary);">
          <div style="display:flex; justify-content:space-between; border-bottom:2px solid var(--border-color); padding-bottom:10px; margin-bottom:12px;">
            <div>
              <div style="font-size:18px; font-weight:800;">PURCHASE REQUEST (PR)</div>
              <div class="cell-mono" style="font-size:13px; color:var(--primary-300); font-weight:700;">${pr.pr_number}</div>
            </div>
            <div style="text-align:right; font-size:12px;">
              <div><strong>Facility:</strong> ${plant ? plant.name : (pr.plant_id || '—')}</div>
              <div><strong>Store:</strong> ${store ? store.name : (pr.warehouse_id || 'Main Store')}</div>
              <div><strong>Status:</strong> ${(pr.status || '').replace(/_/g, ' ')}</div>
            </div>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:12.5px; margin-bottom:14px;">
            <div><strong>Requested By:</strong> ${pr.requested_by || '—'}</div>
            <div><strong>Required By Date:</strong> ${(pr.required_date || '').slice(0, 10)}</div>
            <div><strong>Priority:</strong> ${pr.priority || 'MEDIUM'}</div>
            <div><strong>Approved By:</strong> ${pr.approved_by || 'Pending'}</div>
            <div style="grid-column:1 / -1;"><strong>Justification / Purpose:</strong> ${pr.justification || '—'}</div>
          </div>

          <table class="data-table" style="width:100%; margin-bottom:16px;">
            <thead>
              <tr>
                <th>Sr.</th>
                <th>Item Code &amp; Name</th>
                <th>UOM</th>
                <th class="text-right">Requested Qty</th>
                <th class="text-right">Est. Rate (₹)</th>
                <th class="text-right">Est. Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${items.map((it, idx) => `
                <tr>
                  <td>${idx + 1}</td>
                  <td><strong class="cell-mono">${it.item_code}</strong> - ${it.item_name}</td>
                  <td>${it.uom || 'NOS'}</td>
                  <td class="text-right cell-mono">${it.quantity}</td>
                  <td class="text-right cell-mono">₹${Number(it.estimated_rate || 0).toFixed(2)}</td>
                  <td class="text-right cell-mono">₹${(Number(it.quantity || 0) * Number(it.estimated_rate || 0)).toFixed(2)}</td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr style="font-weight:700;">
                <td colspan="3" class="text-right">Totals:</td>
                <td class="text-right cell-mono">${totalQty}</td>
                <td></td>
                <td class="text-right cell-mono">₹${totalAmt.toFixed(2)}</td>
              </tr>
            </tfoot>
          </table>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:24px; margin-top:28px; padding-top:14px; border-top:1px dashed var(--border-color); font-size:12px;">
            <div>
              <div style="margin-bottom:26px;"><strong>Prepared / Requested By:</strong></div>
              <div style="border-top:1px solid var(--border-color); padding-top:4px;">${pr.requested_by || 'Staff'}</div>
            </div>
            <div>
              <div style="margin-bottom:26px;"><strong>Approved By:</strong></div>
              <div style="border-top:1px solid var(--border-color); padding-top:4px;">${pr.approved_by || 'Authorized Signatory'}</div>
            </div>
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
          <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
          <button type="button" class="btn btn-primary" onclick="window.print()">🖨️ Print A4</button>
        </div>
      `
    });
  },

  redirectToPO(prId) {
    const pr = (this.prs || []).find(p => p.id === prId);
    if (!pr) return;
    if (window.PurchaseOrdersModule) {
      window.PurchaseOrdersModule.pendingPrForConversion = pr;
    }
    window.location.hash = '#/orders';
  }
};
