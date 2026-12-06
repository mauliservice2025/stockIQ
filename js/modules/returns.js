/* ==========================================================================
   ENTERPRISE ISCM - RETURN TO VENDOR (RTV) & PURCHASE RETURNS CONTROLLER
   BRD v1.0 Production Implementation:
   - Full 15-step Return to Vendor Lifecycle
   - Stock reduction ONLY at physical dispatch
   - Return Hold reservation upon approval
   - Multi-item RTVs against GRN, Warranty Claim, Stock Adjustment, or No-Reference
   - Partial & Multiple Dispatches with Delivery Challans (DC/RTV/...)
   - Goods-in-Transit / Return Clearing Accounting
   - Vendor RMA, Proof of Delivery (POD) & Acknowledgment
   - Purchase Executive Inspection (Accepted vs Rejected vs Transit Loss)
   - Settlement via Credit Note, Replacement GRN, Refund, or Payable Offset
   - Controlled Force-Close / Loss Write-Off
   - Immutable Audit Trail & Print Layouts
   ========================================================================== */

window.ReturnsModule = {
  // State
  activeTab: 'REGISTER', // 'REGISTER' | 'IN_TRANSIT' | 'SETTLEMENTS'
  searchQuery: '',
  statusFilter: 'ALL',
  typeFilter: 'ALL',
  supplierFilter: 'ALL',
  fromDate: undefined,
  toDate: undefined,
  currentRtv: null,
  activeDetailTab: 'ITEMS', // 'ITEMS' | 'DISPATCHES' | 'INSPECTION' | 'SETTLEMENTS' | 'AUDIT'

  getTodayDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  getRecordDate(r) {
    if (!r) return '';
    const raw = r.rtv_date || r.return_date || r.created_at || r.createdAt || r.date;
    if (!raw) return '';
    if (typeof raw !== 'string') {
      try {
        const d = new Date(raw);
        if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
      } catch (e) {}
      return '';
    }
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
    const dmyMatch = trimmed.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
    if (dmyMatch) {
      return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
    }
    try {
      const d = new Date(trimmed);
      if (!isNaN(d.getTime())) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      }
    } catch (e) {}
    return '';
  },

  setFromDate(val) {
    this.fromDate = val || '';
    this.render();
  },

  setToDate(val) {
    this.toDate = val || '';
    this.render();
  },

  // Initialize and load
  async init() {
    await this.fetchRtvs();
  },

  async fetchRtvs() {
    try {
      const res = await fetch('/api/rtv');
      if (res.ok) {
        this.rtvList = await res.json();
      } else {
        this.rtvList = [];
      }
    } catch (e) {
      console.warn('[RTV Fetch Error, fallback to local]', e);
      this.rtvList = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('rtv_headers') || []) : [];
    }
  },

  async render(container) {
    if (container) this.container = container;
    const target = this.container || document.getElementById('view-container') || document.getElementById('main-content');
    if (!target) return;

    const pageTopBar = (typeof document !== 'undefined') ? (document.getElementById('page-top-bar') || document.querySelector('.page-top-bar')) : null;
    if (pageTopBar) {
      pageTopBar.style.setProperty('display', 'none', 'important');
      pageTopBar.classList.add('hidden');
    }

    await this.fetchRtvs();
    const list = this.rtvList || [];

    if (this.fromDate === undefined) {
      this.fromDate = this.getTodayDate();
    }
    if (this.toDate === undefined) {
      this.toDate = this.getTodayDate();
    }
    const fromDate = this.fromDate === 'ALL' ? '' : (this.fromDate || '');
    const toDate = this.toDate === 'ALL' ? '' : (this.toDate || '');

    // Filter calculations
    const search = (this.searchQuery || '').trim().toLowerCase();
    const filtered = list.filter(r => {
      if (this.statusFilter !== 'ALL' && r.status !== this.statusFilter) return false;
      if (this.typeFilter !== 'ALL' && r.reference_type !== this.typeFilter) return false;
      if (this.supplierFilter !== 'ALL' && r.supplier_id !== this.supplierFilter) return false;

      const recDate = this.getRecordDate(r);
      if (fromDate && (!recDate || recDate < fromDate)) return false;
      if (toDate && (!recDate || recDate > toDate)) return false;

      if (search) {
        const hMatch = (r.rtv_number || '').toLowerCase().includes(search) ||
                       (r.supplier_name || '').toLowerCase().includes(search) ||
                       (r.grn_number || '').toLowerCase().includes(search) ||
                       (r.vendor_rma_number || '').toLowerCase().includes(search);
        const iMatch = (r.items || []).some(i => (i.item_code || '').toLowerCase().includes(search) ||
                                                 (i.item_name || '').toLowerCase().includes(search));
        if (!hMatch && !iMatch) return false;
      }
      return true;
    });

    // Distinct suppliers for filter dropdown
    const suppliers = [];
    const seenSup = new Set();
    list.forEach(r => {
      if (r.supplier_id && !seenSup.has(r.supplier_id)) {
        seenSup.add(r.supplier_id);
        suppliers.push({ id: r.supplier_id, name: r.supplier_name });
      }
    });

    // Render HTML
    target.innerHTML = `
      <div class="content-card" style="margin-top: 0; border-top: none; border-top-left-radius: 0; border-top-right-radius: 0;">
        <!-- Master Header: Title, Controls, Search & Filter -->
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 16px; border-bottom: 1px solid var(--border-subtle); margin: 0;">
          <div>
            <div style="font-size: 15px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
              <span>Return to Vendor (RTV)</span>
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <!-- Date Range Filter (From Date & To Date) -->
            <div style="display: flex; align-items: center; gap: 6px;">
              <div style="display: flex; align-items: center; gap: 4px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 2px 6px;">
                <span style="font-size: 11px; color: var(--text-muted); font-weight: 500;">From:</span>
                <input 
                  type="date" 
                  id="rtv-from-date" 
                  class="form-control form-control-sm" 
                  style="width: 125px; height: 28px; font-size: 11.5px; padding: 2px 4px; border: none; background: transparent; color: var(--text-primary);" 
                  value="${fromDate}" 
                  title="From Date (Default: Today)" 
                  onchange="window.ReturnsModule.setFromDate(this.value)"
                />
              </div>
              <div style="display: flex; align-items: center; gap: 4px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 2px 6px;">
                <span style="font-size: 11px; color: var(--text-muted); font-weight: 500;">To:</span>
                <input 
                  type="date" 
                  id="rtv-to-date" 
                  class="form-control form-control-sm" 
                  style="width: 125px; height: 28px; font-size: 11.5px; padding: 2px 4px; border: none; background: transparent; color: var(--text-primary);" 
                  value="${toDate}" 
                  title="To Date (Default: Today)" 
                  onchange="window.ReturnsModule.setToDate(this.value)"
                />
              </div>
            </div>

            <select class="form-control form-control-sm" style="width: auto; min-width: 120px;" onchange="window.ReturnsModule.onStatusFilterChange(this.value)">
              <option value="ALL" ${this.statusFilter === 'ALL' ? 'selected' : ''}>All Statuses</option>
              <option value="DRAFT" ${this.statusFilter === 'DRAFT' ? 'selected' : ''}>Draft</option>
              <option value="PENDING_APPROVAL" ${this.statusFilter === 'PENDING_APPROVAL' ? 'selected' : ''}>Pending Approval</option>
              <option value="APPROVED" ${this.statusFilter === 'APPROVED' ? 'selected' : ''}>Approved (On Hold)</option>
              <option value="PARTIALLY_DISPATCHED" ${this.statusFilter === 'PARTIALLY_DISPATCHED' ? 'selected' : ''}>Partially Dispatched</option>
              <option value="DISPATCHED" ${this.statusFilter === 'DISPATCHED' ? 'selected' : ''}>Dispatched (In-Transit)</option>
              <option value="DELIVERED_TO_VENDOR" ${this.statusFilter === 'DELIVERED_TO_VENDOR' ? 'selected' : ''}>Delivered to Vendor</option>
              <option value="ACCEPTED_BY_VENDOR" ${this.statusFilter === 'ACCEPTED_BY_VENDOR' ? 'selected' : ''}>Accepted by Vendor</option>
              <option value="PARTIALLY_SETTLED" ${this.statusFilter === 'PARTIALLY_SETTLED' ? 'selected' : ''}>Partially Settled</option>
              <option value="COMPLETED" ${this.statusFilter === 'COMPLETED' ? 'selected' : ''}>Completed</option>
              <option value="REJECTED" ${this.statusFilter === 'REJECTED' ? 'selected' : ''}>Rejected</option>
              <option value="FORCE_CLOSED" ${this.statusFilter === 'FORCE_CLOSED' ? 'selected' : ''}>Force Closed (Loss)</option>
            </select>

            <select class="form-control form-control-sm" style="width: auto; min-width: 120px;" onchange="window.ReturnsModule.onTypeFilterChange(this.value)">
              <option value="ALL" ${this.typeFilter === 'ALL' ? 'selected' : ''}>All Types</option>
              <option value="GRN" ${this.typeFilter === 'GRN' ? 'selected' : ''}>Against GRN</option>
              <option value="WARRANTY_CLAIM" ${this.typeFilter === 'WARRANTY_CLAIM' ? 'selected' : ''}>Warranty Claim</option>
              <option value="STOCK_ADJUSTMENT" ${this.typeFilter === 'STOCK_ADJUSTMENT' ? 'selected' : ''}>From Adjustment</option>
              <option value="NO_REFERENCE" ${this.typeFilter === 'NO_REFERENCE' ? 'selected' : ''}>No Reference</option>
            </select>

            ${suppliers.length > 0 ? `
              <select class="form-control form-control-sm" style="width: auto; min-width: 130px;" onchange="window.ReturnsModule.onSupplierFilterChange(this.value)">
                <option value="ALL">All Suppliers</option>
                ${suppliers.map(s => `<option value="${s.id}" ${this.supplierFilter === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
              </select>
            ` : ''}

            <!-- Search Input -->
            <div style="position: relative; min-width: 180px; max-width: 230px;">
              <span style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); font-size: 12px; color: var(--text-muted); pointer-events: none;">🔍</span>
              <input 
                type="text" 
                class="form-control form-control-sm" 
                style="padding-left: 32px !important; padding-right: 28px !important;" 
                placeholder="Search RTV #, supplier, SKU..." 
                value="${this.searchQuery || ''}" 
                oninput="window.ReturnsModule.onSearchChange(this.value)" 
              />
              ${this.searchQuery ? `
                <button type="button" onclick="window.ReturnsModule.onSearchChange('');" style="position: absolute; right: 8px; top: 50%; transform: translateY(-50%); background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 12px;" title="Clear search">✕</button>
              ` : ''}
            </div>

            <button class="btn btn-secondary btn-sm" onclick="window.ReturnsModule.showVendorCreditNotesModal()" title="View Vendor Credit Notes & Utilisation" style="display: inline-flex; align-items: center; gap: 4px;">
              <span>💳 Vendor Credit Notes</span>
            </button>
            <button class="btn btn-secondary btn-sm" onclick="window.ReturnsModule.render()" title="Refresh records" style="display: inline-flex; align-items: center; gap: 4px;">
              <span>🔄 Refresh</span>
            </button>
            <button class="btn btn-secondary btn-sm" onclick="window.ReturnsModule.exportCsv()" title="Export CSV" style="display: inline-flex; align-items: center; gap: 4px;">
              <span>📊 Export CSV</span>
            </button>
            <button class="btn btn-primary btn-sm" onclick="window.ReturnsModule.showCreateModal()" style="display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
              <span>+ New Return to Vendor (RTV)</span>
            </button>
          </div>
        </div>

        <!-- Register Table -->
        <div class="table-responsive" style="border: 1px solid var(--border-color); border-radius: 8px; overflow: hidden;">
          <table class="data-table" style="width: 100%; border-collapse: collapse;">
            <thead>
              <tr style="background: var(--surface-secondary, #f8fafc); border-bottom: 1px solid var(--border-color);">
                <th style="padding: 12px 14px; text-align: left; font-size: 12px; font-weight: 600;">RTV Voucher #</th>
                <th style="padding: 12px 14px; text-align: left; font-size: 12px; font-weight: 600;">Date</th>
                <th style="padding: 12px 14px; text-align: left; font-size: 12px; font-weight: 600;">Supplier / Vendor</th>
                <th style="padding: 12px 14px; text-align: left; font-size: 12px; font-weight: 600;">Reference & Reason</th>
                <th style="padding: 12px 14px; text-align: left; font-size: 12px; font-weight: 600;">Material Items</th>
                <th style="padding: 12px 14px; text-align: right; font-size: 12px; font-weight: 600;">Valuation (₹)</th>
                <th style="padding: 12px 14px; text-align: center; font-size: 12px; font-weight: 600;">In-Transit Clearing</th>
                <th style="padding: 12px 14px; text-align: center; font-size: 12px; font-weight: 600;">Status</th>
                <th style="padding: 12px 14px; text-align: center; font-size: 12px; font-weight: 600; width: 140px;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `
                <tr>
                  <td colspan="9" style="text-align: center; padding: 40px 20px; color: var(--text-muted);">
                    <div style="font-size: 28px; margin-bottom: 8px;">📅</div>
                    <div style="font-weight: 600; font-size: 14px; color: var(--text-primary); margin-bottom: 4px;">
                      No Return to Vendor (RTV) records found ${(fromDate || toDate) ? `for ${fromDate === toDate ? `today (${fromDate})` : `date range ${fromDate} to ${toDate}`}` : 'matching current criteria'}.
                    </div>
                    <div style="font-size: 12px; color: var(--text-muted);">
                      ${list.length > 0 ? `There are ${list.length} RTV records on other dates. Adjust From/To date filter to view them.` : 'Click "+ New Return to Vendor (RTV)" above to initiate a supplier return request.'}
                    </div>
                  </td>
                </tr>
              ` : filtered.map(r => {
                const itemsCount = (r.items || []).length;
                const firstItem = (r.items || [])[0];
                const itemSummary = firstItem 
                  ? `${firstItem.item_code} (${Number(firstItem.return_qty)} ${firstItem.uom})${itemsCount > 1 ? ` +${itemsCount - 1} more` : ''}`
                  : `${Number(r.total_return_qty || 0)} Units`;

                const clearingBal = Number(r.clearing_account_balance || 0);

                return `
                  <tr style="border-bottom: 1px solid var(--border-color); font-size: 13px;">
                    <td style="padding: 12px 14px;">
                      <a href="javascript:void(0)" onclick="window.ReturnsModule.showDetailsModal('${r.id}')" style="font-weight: 700; color: var(--primary-color); text-decoration: none;" class="cell-mono">
                        ${r.rtv_number}
                      </a>
                      ${r.vendor_rma_number ? `<br><span style="font-size: 11px; color: var(--text-muted);">RMA: ${r.vendor_rma_number}</span>` : ''}
                    </td>
                    <td style="padding: 12px 14px; white-space: nowrap; color: var(--text-secondary);">
                      ${r.rtv_date ? new Date(r.rtv_date).toLocaleDateString('en-GB') : '-'}
                    </td>
                    <td style="padding: 12px 14px;">
                      <div style="font-weight: 600; color: var(--text-primary);">${r.supplier_name || 'Direct / Local Spot'}</div>
                      <div style="font-size: 11px; color: var(--text-muted);">${r.supplier_id || ''}</div>
                    </td>
                    <td style="padding: 12px 14px;">
                      <span class="badge" style="background: #f1f5f9; color: #475569; font-size: 11px; padding: 2px 6px; border-radius: 4px;">${(r.reference_type || 'GRN').replace(/_/g, ' ')}</span>
                      <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">${r.grn_number || r.job_card_no || r.warranty_claim_no || r.adjustment_voucher_no || 'Direct'}</div>
                      <div style="font-size: 11px; color: var(--text-muted);">${(r.reason_category || '').replace(/_/g, ' ')}</div>
                    </td>
                    <td style="padding: 12px 14px;">
                      <div style="font-weight: 500;">${itemSummary}</div>
                      <div style="font-size: 11px; color: var(--text-secondary);">Total Units: ${Number(r.total_return_qty || 0)}</div>
                    </td>
                    <td style="padding: 12px 14px; text-align: right; font-weight: 700;">
                      ₹${Number(r.grand_total_value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td style="padding: 12px 14px; text-align: center;">
                      ${clearingBal > 0 ? `
                        <span style="color: var(--color-warning, #d97706); font-weight: 700;">₹${clearingBal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                        <div style="font-size: 10px; color: var(--text-muted);">Awaiting Credit</div>
                      ` : `
                        <span style="color: var(--color-success, #16a34a); font-size: 11px;">✓ Settled / Cleared</span>
                      `}
                    </td>
                    <td style="padding: 12px 14px; text-align: center;">
                      ${this.renderStatusPill(r.status)}
                    </td>
                    <td style="padding: 12px 14px; text-align: center; white-space: nowrap;">
                      <div style="display: flex; gap: 6px; justify-content: center;">
                        <button class="btn btn-secondary btn-xs" onclick="window.ReturnsModule.showDetailsModal('${r.id}')" title="View Full Inspection & Audit Trail">
                          👁️ View
                        </button>
                        <button class="btn btn-secondary btn-xs" onclick="window.ReturnsModule.printRtvVoucher('${r.id}')" title="Print RTV Voucher">
                          🖨️ Print
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderStatusPill(status) {
    const s = String(status || '').toUpperCase();
    let bg = '#f1f5f9';
    let color = '#475569';
    let label = s.replace(/_/g, ' ');

    if (s === 'DRAFT') {
      bg = '#f1f5f9'; color = '#64748b'; label = 'Draft';
    } else if (s === 'PENDING_APPROVAL') {
      bg = '#eff6ff'; color = '#2563eb'; label = 'Pending Approval';
    } else if (s === 'APPROVED') {
      bg = '#ecfdf5'; color = '#059669'; label = 'Approved (On Hold)';
    } else if (s === 'PARTIALLY_DISPATCHED') {
      bg = '#fffbeb'; color = '#d97706'; label = 'Partially Dispatched';
    } else if (s === 'DISPATCHED') {
      bg = '#fef3c7'; color = '#b45309'; label = 'Dispatched (In-Transit)';
    } else if (s === 'DELIVERED_TO_VENDOR') {
      bg = '#f0fdf4'; color = '#15803d'; label = 'Delivered to Vendor';
    } else if (s === 'ACCEPTED_BY_VENDOR') {
      bg = '#e0f2fe'; color = '#0369a1'; label = 'Accepted by Vendor';
    } else if (s === 'PARTIALLY_SETTLED') {
      bg = '#fdf4ff'; color = '#9333ea'; label = 'Partially Settled';
    } else if (s === 'COMPLETED') {
      bg = '#dcfce7'; color = '#166534'; label = 'Completed';
    } else if (s === 'REJECTED') {
      bg = '#fef2f2'; color = '#dc2626'; label = 'Rejected';
    } else if (s === 'FORCE_CLOSED') {
      bg = '#fee2e2'; color = '#991b1b'; label = 'Force Closed (Loss)';
    }

    return `<span style="background: ${bg}; color: ${color}; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 9999px; display: inline-block;">${label}</span>`;
  },

  onSearchChange(val) {
    this.searchQuery = val;
    this.render();
  },

  onStatusFilterChange(val) {
    this.statusFilter = val;
    this.render();
  },

  onTypeFilterChange(val) {
    this.typeFilter = val;
    this.render();
  },

  onSupplierFilterChange(val) {
    this.supplierFilter = val;
    this.render();
  },

  // =========================================================================
  // 1. CREATE RTV MODAL (Full Screen, Supplier Master Integration & Multi-Item)
  // =========================================================================
  async showCreateModal() {
    // 1. Fetch eligible GRNs (from PostgreSQL API + Local DB)
    let eligibleGrns = [];
    try {
      const res = await fetch('/api/rtv/eligible-grns');
      if (res.ok) eligibleGrns = await res.json();
    } catch (_) {}

    // Merge with window.DB goods receipts (for local / offline records)
    const localGrns = (window.DB && typeof window.DB.getAll === 'function')
      ? (window.DB.getAll('goodsReceipts') || [])
      : [];

    localGrns.forEach(g => {
      const already = eligibleGrns.some(eg => String(eg.grn_id) === String(g.id) || eg.grn_number === g.grn_number);
      if (!already && (g.status === 'APPROVED' || g.status === 'COMPLETED' || g.status === 'PENDING_APPROVAL')) {
        const items = g.items || [];
        items.forEach(it => {
          eligibleGrns.push({
            grn_id: g.id || g.grn_number,
            grn_number: g.grn_number,
            received_date: g.received_date || g.grn_date || g.created_at || new Date().toISOString(),
            supplier_id: g.supplier_id || (g.supplier && g.supplier.id) || '',
            supplier_name: g.supplier_name || (g.supplier && g.supplier.name) || '',
            warehouse_id: g.warehouse_id || '',
            warehouse_name: g.warehouse_name || '',
            invoice_no: g.invoice_no || g.invoice_number || '',
            challan_no: g.challan_no || '',
            grn_item_id: it.id || ('GI-' + (it.item_id || 'item')),
            item_id: it.item_id || it.id,
            item_code: it.item_code || it.code,
            item_name: it.item_name || it.name,
            uom: it.uom || it.base_uom || 'NOS',
            batch_number: it.batch_number || it.batch_no || 'LOT-GEN',
            purchased_qty: Number(it.accepted_qty ?? it.received_qty ?? it.quantity ?? 1),
            unit_cost: Number(it.unit_cost ?? it.unit_rate ?? it.price ?? 0),
            tax_rate: Number(it.tax_rate ?? it.gst_rate ?? 18),
            previously_returned_qty: 0,
            available_return_qty: Number(it.accepted_qty ?? it.received_qty ?? it.quantity ?? 1)
          });
        });
      }
    });

    this.modalEligibleGrns = eligibleGrns;
    this.modalItems = [];

    // 2. Fetch all suppliers from Supplier Master (REST API + Local DB)
    let suppliersMaster = [];
    try {
      const supRes = await fetch('/api/suppliers');
      if (supRes.ok) suppliersMaster = await supRes.json();
    } catch (_) {}

    const localSuppliers = (window.DB && typeof window.DB.getAll === 'function')
      ? (window.DB.getAll('suppliers') || [])
      : [];

    const supplierMap = new Map();
    [...suppliersMaster, ...localSuppliers].forEach(s => {
      if (s && (s.id || s.code)) {
        const key = String(s.id || s.code);
        if (!supplierMap.has(key)) {
          supplierMap.set(key, {
            id: s.id || s.code,
            code: s.code || s.id,
            name: s.name || s.company_name || s.id,
            status: s.status || (s.is_active !== false ? 'Active' : 'Inactive')
          });
        }
      }
    });

    // Also include any suppliers linked to eligible GRNs
    eligibleGrns.forEach(g => {
      if (g.supplier_id && !supplierMap.has(String(g.supplier_id))) {
        supplierMap.set(String(g.supplier_id), {
          id: g.supplier_id,
          code: g.supplier_code || g.supplier_id,
          name: g.supplier_name || g.supplier_id,
          status: 'Active'
        });
      }
    });

    const suppliers = Array.from(supplierMap.values())
      .filter(s => s.status !== 'Inactive')
      .sort((a, b) => a.name.localeCompare(b.name));

    // Get all items from Item Master for multi-item selection
    const rawItems = (window.DB && typeof window.DB.getAll === 'function')
      ? (window.DB.getAll('items') || [])
      : [];
    const seenItemKeys = new Set();
    const allItems = rawItems.filter(i => {
      const k = String(i.code || i.id || '').trim().toLowerCase();
      if (!k || seenItemKeys.has(k)) return false;
      seenItemKeys.add(k);
      return true;
    });

    this.modalAllItems = allItems;

    window.State.showModal({
      title: '↩️ Initiate Return to Vendor (RTV) Voucher',
      maxWidth: '98vw',
      isFullScreen: true,
      contentHtml: `
        <div style="padding: 4px 0; display: flex; flex-direction: column; min-height: 100%;">
          <form id="create-rtv-form" onsubmit="window.ReturnsModule.handleSaveRtv(event)" style="display: flex; flex-direction: column; gap: 14px; flex: 1;">
            <!-- Top Particulars Row 1: Return Type, Supplier / Vendor, Select GRN, Invoice Number -->
            <div style="background: rgba(99, 102, 241, 0.04); border: 1px solid rgba(99, 102, 241, 0.2); border-radius: var(--radius-md, 8px); padding: 14px 16px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px;">
              <div>
                <label style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 5px; display: block;">Return Type <span style="color:var(--color-danger, #ef4444);">*</span></label>
                <select id="rtv-ref-type" class="form-control" style="width: 100%; height: 34px; font-size: 12.5px;" onchange="window.ReturnsModule.onRefTypeChange(this.value)">
                  <option value="GRN" selected>Against Approved GRN / Invoice</option>
                  <option value="WARRANTY_CLAIM">Warranty Claim (Garage / Job Card)</option>
                  <option value="STOCK_ADJUSTMENT">From Stock Adjustment (Damaged/Defective)</option>
                  <option value="NO_REFERENCE">Without Purchase Reference (Special Authorisation)</option>
                </select>
              </div>

              <div>
                <label style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 5px; display: block;">Supplier / Vendor <span style="color:var(--color-danger, #ef4444);">*</span></label>
                <select id="rtv-supplier" class="form-control" style="width: 100%; height: 34px; font-size: 12.5px;" onchange="window.ReturnsModule.onSupplierSelect(this.value)" required>
                  <option value="">-- Select Supplier / Vendor --</option>
                  ${suppliers.map(s => `<option value="${s.id}">${(s.code && s.code !== s.name) ? `${s.code} - ` : ''}${s.name}</option>`).join('')}
                </select>
              </div>

              <div id="grn-selector-wrap">
                <label style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 5px; display: block;">Select GRN <span style="color:var(--color-danger, #ef4444);">*</span></label>
                <select id="rtv-grn" class="form-control" style="width: 100%; height: 34px; font-size: 12.5px;" onchange="window.ReturnsModule.onGrnSelect(this.value)">
                  <option value="">-- Select GRN --</option>
                </select>
              </div>

              <div id="invoice-no-wrap">
                <label style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 5px; display: block;">Invoice Number</label>
                <input type="text" id="rtv-invoice-no" class="form-control cell-mono" placeholder="e.g. INV-2026-4412 (Optional)" style="height: 34px; font-size: 12.5px;" />
              </div>
            </div>

            <!-- Extra references for Warranty Claims -->
            <div id="warranty-fields-wrap" style="display: none; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-subtle); border-radius: var(--radius-md, 8px); padding: 12px 16px;">
              <div style="font-size: 12px; font-weight: 700; color: var(--primary-300); margin-bottom: 8px;">🏍️ Two-Wheeler Workshop Warranty Claim Particulars</div>
              <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px;">
                <div>
                  <label style="font-size: 11px; font-weight: 600; color: var(--text-muted);">Job Card #</label>
                  <input type="text" id="rtv-jobcard" class="form-control" placeholder="e.g. JC-2026-081" style="height: 32px; font-size: 12px;" />
                </div>
                <div>
                  <label style="font-size: 11px; font-weight: 600; color: var(--text-muted);">Vehicle Registration #</label>
                  <input type="text" id="rtv-vehicle" class="form-control" placeholder="e.g. MH 12 AB 1234" style="height: 32px; font-size: 12px;" />
                </div>
                <div>
                  <label style="font-size: 11px; font-weight: 600; color: var(--text-muted);">Customer Name</label>
                  <input type="text" id="rtv-customer" class="form-control" placeholder="e.g. Ramesh Kadam" style="height: 32px; font-size: 12px;" />
                </div>
                <div>
                  <label style="font-size: 11px; font-weight: 600; color: var(--text-muted);">Manufacturer Claim #</label>
                  <input type="text" id="rtv-claim-no" class="form-control" placeholder="e.g. CLM-BAJ-0092" style="height: 32px; font-size: 12px;" />
                </div>
              </div>
            </div>

            <!-- Top Particulars Row 2: Vendor RMA & Expected Settlement Basis -->
            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px;">
              <div>
                <label style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 5px; display: block;">Vendor RMA / Return Authorisation #</label>
                <input type="text" id="rtv-rma" class="form-control cell-mono" placeholder="e.g. RMA-2026-9810 (if provided)" style="height: 34px; font-size: 12.5px;" />
              </div>

              <div>
                <label style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 5px; display: block;">Expected Settlement Basis</label>
                <select id="rtv-settlement-basis" class="form-control" style="width: 100%; height: 34px; font-size: 12.5px;">
                  <option value="CREDIT_NOTE" selected>Credit Note (Invoice Deduction / Balance)</option>
                  <option value="REPLACEMENT">Replacement Part (Free of Cost GRN)</option>
                  <option value="REFUND">Bank Refund (Direct Payment Back)</option>
                  <option value="OFFSET_PAYABLE">Offset Against Future Vendor Bills</option>
                </select>
              </div>
            </div>

            <!-- Material Items Section (Multi-Item Provision) -->
            <div style="background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: var(--radius-md, 8px); padding: 14px; flex: 1; display: flex; flex-direction: column;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 10px; flex-wrap: wrap;">
                <div style="font-size: 13px; font-weight: 700; color: var(--primary-300); display: flex; align-items: center; gap: 8px; text-transform: uppercase;">
                  <span>📦 Material Return Items</span>
                  <span id="rtv-items-badge" style="background: rgba(99, 102, 241, 0.15); color: var(--primary-300); font-size: 11px; padding: 2px 8px; border-radius: 12px; font-weight: 700;">0 SKUs</span>
                </div>
                <div id="rtv-items-action-bar" style="display: flex; align-items: center; gap: 8px;">
                  <select id="rtv-quick-add-item-select" class="form-control" onchange="window.ReturnsModule.quickAddModalItem(this.value); this.value='';" style="max-width: 320px; height: 32px; font-size: 12px;">
                    <option value="">-- Quick Search & Add Item --</option>
                    ${allItems.map(i => `<option value="${i.id}">${i.code} - ${i.name} (${i.base_uom || 'NOS'})`).join('')}
                  </select>
                  <button type="button" class="btn btn-primary btn-sm" onclick="window.ReturnsModule.addBlankItemRow()" style="font-weight: 700; height: 32px; font-size: 12px; display: inline-flex; align-items: center; gap: 4px; background: var(--primary-500);">
                    <span>+ Add Item Row</span>
                  </button>
                </div>
              </div>

              <!-- Items Table -->
              <div class="table-responsive" style="flex: 1; max-height: calc(100vh - 430px); min-height: 220px; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm, 6px);">
                <table class="data-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
                  <thead style="position: sticky; top: 0; z-index: 2; background: var(--bg-surface-elevated, #1f2937); box-shadow: 0 1px 0 var(--border-subtle);">
                    <tr>
                      <th style="padding: 8px 10px; width: 35px; text-align: center;">#</th>
                      <th style="padding: 8px 10px; min-width: 250px;">Material Item (Code & Description) <span style="color:var(--color-danger, #ef4444);">*</span></th>
                      <th style="padding: 8px 10px; width: 125px;">Stock Bucket</th>
                      <th style="padding: 8px 10px; width: 110px;">Batch / Lot #</th>
                      <th style="padding: 8px 10px; text-align: right; width: 85px;" id="rtv-th-avail-qty">GRN Qty</th>
                      <th style="padding: 8px 10px; text-align: right; width: 95px;">Return Qty <span style="color:var(--color-danger, #ef4444);">*</span></th>
                      <th style="padding: 8px 10px; text-align: right; width: 95px;">Unit Cost (₹)</th>
                      <th style="padding: 8px 10px; text-align: right; width: 75px;">GST %</th>
                      <th style="padding: 8px 10px; text-align: right; width: 110px;">Total (₹)</th>
                      <th style="padding: 8px 6px; text-align: center; width: 45px;">Act</th>
                    </tr>
                  </thead>
                  <tbody id="rtv-items-tbody">
                    <!-- Rendered dynamically -->
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Bottom Panel: Select Reason, Remark & Summary/Grand Total -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; background: rgba(99, 102, 241, 0.04); border: 1px solid rgba(99, 102, 241, 0.2); border-radius: var(--radius-md, 8px); padding: 12px 16px;">
              <div style="width: 290px; min-width: 250px;">
                <label style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 5px; display: block;">Select Reason <span style="color:var(--color-danger, #ef4444);">*</span></label>
                <select id="rtv-reason-cat" class="form-control" style="width: 100%; height: 36px; font-size: 12.5px;" required>
                  <option value="QUALITY_DEFECT">Quality Defect (Part Defective / Noisy)</option>
                  <option value="TRANSIT_DAMAGE">Transit / Handling Damage</option>
                  <option value="EXCESS_PHYSICAL_RECEIPT">Excess Physical Receipt from Supplier</option>
                  <option value="WRONG_ITEM_SUPPLIED">Wrong Item / Fitment Incompatible</option>
                  <option value="NEAR_EXPIRY">Near Expiry / Expired Fluid / Oil</option>
                  <option value="WARRANTY_MANUFACTURER_CLAIM">Warranty Claim (Failed in Service)</option>
                  <option value="CUSTOMER_CANCELLED_ORDER">Customer Cancelled Special Order Part</option>
                </select>
              </div>

              <div style="flex: 1; min-width: 260px;">
                <label style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 5px; display: block;">Remark</label>
                <textarea id="rtv-remarks" class="form-control" style="width: 100%; height: 36px; font-size: 12px; resize: none;" placeholder="Root cause details / audit remarks for vendor return..."></textarea>
              </div>

              <div style="text-align: right; min-width: 220px; display: flex; flex-direction: column; justify-content: center; padding-left: 10px;">
                <div style="font-size: 12px; color: var(--text-secondary);">Total Line Items: <b id="rtv-summary-items" style="color: var(--text-primary);">0 SKUs</b></div>
                <div style="font-size: 12px; color: var(--text-secondary);">Total Return Units: <b id="rtv-summary-qty" style="color: var(--text-primary);">0 Units</b></div>
                <div style="font-size: 16px; font-weight: 800; color: var(--primary-300); margin-top: 4px;">Grand Total: ₹<span id="rtv-summary-val">0.00</span></div>
              </div>
            </div>

            <!-- Footer Actions -->
            <div style="display: flex; justify-content: flex-end; gap: 10px; padding-top: 4px;">
              <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()" style="height: 36px; padding: 0 18px;">Cancel</button>
              <button type="submit" class="btn btn-secondary" onclick="window.ReturnsModule.submitAsDraft = true;" style="height: 36px; padding: 0 18px;">Save as Draft</button>
              <button type="submit" class="btn btn-primary" onclick="window.ReturnsModule.submitAsDraft = false;" style="height: 36px; padding: 0 20px; font-weight: 700; background: var(--primary-500);">Submit for Approval →</button>
            </div>
          </form>
        </div>
      `
    });

    // Populate initial state
    setTimeout(() => {
      if (suppliers.length > 0) {
        const supEl = document.getElementById('rtv-supplier');
        if (supEl) {
          supEl.value = suppliers[0].id;
          this.onSupplierSelect(suppliers[0].id);
        }
      }
      this.renderModalItemsTable();
    }, 40);
  },

  onRefTypeChange(val) {
    const grnWrap = document.getElementById('grn-selector-wrap');
    const invWrap = document.getElementById('invoice-no-wrap');
    const warrantyWrap = document.getElementById('warranty-fields-wrap');

    if (val === 'GRN') {
      if (grnWrap) grnWrap.style.display = 'block';
      if (invWrap) invWrap.style.display = 'block';
      if (warrantyWrap) warrantyWrap.style.display = 'none';
      const supEl = document.getElementById('rtv-supplier');
      this.onSupplierSelect(supEl?.value || '');
    } else if (val === 'WARRANTY_CLAIM') {
      if (grnWrap) grnWrap.style.display = 'none';
      if (invWrap) invWrap.style.display = 'block';
      if (warrantyWrap) warrantyWrap.style.display = 'block';
      this.populateWarrantyPresets();
    } else {
      if (grnWrap) grnWrap.style.display = 'none';
      if (invWrap) invWrap.style.display = 'block';
      if (warrantyWrap) warrantyWrap.style.display = 'none';
      if (this.modalItems.length === 0) {
        this.addBlankItemRow();
      }
    }
  },

  onSupplierSelect(supplierId) {
    const grnSelect = document.getElementById('rtv-grn');
    if (!grnSelect) return;

    const supSelect = document.getElementById('rtv-supplier');
    const selectedText = supSelect?.options[supSelect.selectedIndex]?.text?.toLowerCase() || '';
    const selectedVal = (supplierId || '').toString().trim().toLowerCase();

    // Filter GRNs strictly for the selected supplier
    const matchingGrns = (this.modalEligibleGrns || []).filter(g => {
      if (!selectedVal) return false;
      const gSupId = (g.supplier_id || '').toString().trim().toLowerCase();
      const gSupName = (g.supplier_name || '').toString().trim().toLowerCase();
      const gSupCode = (g.supplier_code || '').toString().trim().toLowerCase();

      // Direct ID or code match
      if (gSupId && (gSupId === selectedVal || selectedVal === gSupId)) return true;
      if (gSupCode && (gSupCode === selectedVal || selectedVal === gSupCode)) return true;

      // Name matches dropdown text
      if (gSupName && selectedText.includes(gSupName)) return true;
      if (gSupName && (gSupName === selectedVal || selectedVal.includes(gSupName))) return true;

      return false;
    });

    const seenGrn = new Map();
    matchingGrns.forEach(g => {
      if (!seenGrn.has(g.grn_id)) {
        seenGrn.set(g.grn_id, g);
      }
    });

    if (seenGrn.size === 0) {
      grnSelect.innerHTML = '<option value="">-- No Approved GRNs for this Supplier --</option>';
      const invEl = document.getElementById('rtv-invoice-no');
      if (invEl) invEl.value = '';
      this.modalItems = [];
      this.renderModalItemsTable();
      return;
    }

    grnSelect.innerHTML = `<option value="">-- Select GRN (${seenGrn.size} Available) --</option>` +
      Array.from(seenGrn.values()).map(g => {
        const dateStr = g.received_date ? new Date(g.received_date).toLocaleDateString('en-GB') : '';
        const invStr = g.invoice_no ? ` | Inv: ${g.invoice_no}` : (g.challan_no ? ` | DC: ${g.challan_no}` : '');
        return `<option value="${g.grn_id}">${g.grn_number} (${dateStr})${invStr} - ${g.warehouse_name || 'Main Warehouse'}</option>`;
      }).join('');

    if (seenGrn.size === 1) {
      grnSelect.selectedIndex = 1;
      this.onGrnSelect(grnSelect.value);
    } else {
      // Clear until a GRN is chosen
      const invEl = document.getElementById('rtv-invoice-no');
      if (invEl) invEl.value = '';
      this.modalItems = [];
      this.renderModalItemsTable();
    }
  },

  onGrnSelect(grnId) {
    const invEl = document.getElementById('rtv-invoice-no');
    if (!grnId) {
      if (invEl) invEl.value = '';
      this.modalItems = [];
      this.renderModalItemsTable();
      return;
    }

    const lines = (this.modalEligibleGrns || []).filter(g => g.grn_id === grnId);
    if (lines.length === 0) return;

    // Auto-fill Invoice Number if available from GRN
    if (invEl) {
      invEl.value = lines[0].invoice_no || lines[0].challan_no || '';
    }

    // Automatically select the supplier of this GRN if not already selected
    if (lines[0].supplier_id) {
      const supEl = document.getElementById('rtv-supplier');
      if (supEl && supEl.value !== lines[0].supplier_id) {
        supEl.value = lines[0].supplier_id;
      }
    }

    this.modalItems = lines.map(l => ({
      item_id: l.item_id,
      item_code: l.item_code,
      item_name: l.item_name,
      uom: l.uom || 'NOS',
      batch_number: l.batch_number || 'LOT-GEN',
      stock_bucket: 'DEFECTIVE',
      original_purchased_qty: Number(l.purchased_qty || 0),
      previously_returned_qty: Number(l.previously_returned_qty || 0),
      available_return_qty: Number(l.available_return_qty || 0),
      return_qty: Number(l.available_return_qty || 1),
      unit_cost_rate: Number(l.unit_cost || 0),
      gst_rate: Number(l.tax_rate !== undefined ? l.tax_rate : 18.0)
    }));

    this.renderModalItemsTable();
  },

  populateWarrantyPresets() {
    const items = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('items') || []) : [];
    const item = items[0] || { id: 'ITEM-2W-001', code: 'ITEM-2W-001', name: 'Front Brake Pad Set (Disc)', cost_price: 100 };

    this.modalItems = [{
      item_id: item.id,
      item_code: item.code || item.id,
      item_name: item.name,
      uom: item.base_uom || 'NOS',
      batch_number: 'LOT-WAR-2601',
      stock_bucket: 'DEFECTIVE',
      original_purchased_qty: 1,
      previously_returned_qty: 0,
      available_return_qty: 1,
      return_qty: 1,
      unit_cost_rate: Number(item.cost_price || item.standard_cost || 100.0),
      gst_rate: 18.0
    }];
    this.renderModalItemsTable();
  },

  quickAddModalItem(itemId) {
    if (!itemId) return;
    const emptyRowIdx = this.modalItems.findIndex(it => !it.item_id);
    if (emptyRowIdx !== -1) {
      this.onModalRowItemChange(emptyRowIdx, itemId);
    } else {
      this.addBlankItemRow(itemId);
    }
  },

  addBlankItemRow(preselectedItemId = null) {
    const items = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('items') || []) : [];
    const chosenItem = preselectedItemId ? items.find(i => i.id === preselectedItemId || i.code === preselectedItemId) : null;

    if (chosenItem) {
      const balances = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('inventoryBalances') || []) : [];
      const matchBal = balances.find(b => b.item_id === chosenItem.id || b.item_code === chosenItem.code);
      const onHand = matchBal ? Number(matchBal.on_hand ?? matchBal.on_hand_qty ?? matchBal.quantity ?? 10) : 10;

      this.modalItems.push({
        item_id: chosenItem.id,
        item_code: chosenItem.code || chosenItem.id,
        item_name: chosenItem.name,
        uom: chosenItem.base_uom || 'NOS',
        batch_number: matchBal?.batch_number || 'LOT-GEN',
        stock_bucket: 'DEFECTIVE',
        original_purchased_qty: onHand,
        previously_returned_qty: 0,
        available_return_qty: onHand,
        return_qty: 1,
        unit_cost_rate: Number(chosenItem.cost_price || chosenItem.standard_cost || 100),
        gst_rate: Number(chosenItem.tax_rate !== undefined ? chosenItem.tax_rate : 18.0)
      });
    } else {
      this.modalItems.push({
        item_id: '',
        item_code: '',
        item_name: '',
        uom: 'NOS',
        batch_number: 'LOT-GEN',
        stock_bucket: 'DEFECTIVE',
        original_purchased_qty: 0,
        previously_returned_qty: 0,
        available_return_qty: 0,
        return_qty: 1,
        unit_cost_rate: 0,
        gst_rate: 18.0
      });
    }
    this.renderModalItemsTable();
  },

  onModalRowItemChange(idx, itemId) {
    if (!this.modalItems[idx]) return;
    const items = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('items') || []) : [];
    const chosen = items.find(i => i.id === itemId || i.code === itemId);

    if (!chosen) {
      this.modalItems[idx].item_id = '';
      this.modalItems[idx].item_code = '';
      this.modalItems[idx].item_name = '';
      this.modalItems[idx].unit_cost_rate = 0;
      this.modalItems[idx].available_return_qty = 0;
      this.renderModalItemsTable();
      return;
    }

    const balances = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('inventoryBalances') || []) : [];
    const matchBal = balances.find(b => b.item_id === chosen.id || b.item_code === chosen.code);
    const onHand = matchBal ? Number(matchBal.on_hand ?? matchBal.on_hand_qty ?? matchBal.quantity ?? 10) : 10;

    this.modalItems[idx].item_id = chosen.id;
    this.modalItems[idx].item_code = chosen.code || chosen.id;
    this.modalItems[idx].item_name = chosen.name;
    this.modalItems[idx].uom = chosen.base_uom || 'NOS';
    this.modalItems[idx].batch_number = matchBal?.batch_number || 'LOT-GEN';
    this.modalItems[idx].available_return_qty = onHand;
    this.modalItems[idx].unit_cost_rate = Number(chosen.cost_price || chosen.standard_cost || 100);
    this.modalItems[idx].gst_rate = Number(chosen.tax_rate !== undefined ? chosen.tax_rate : 18.0);
    this.modalItems[idx].return_qty = 1;

    this.renderModalItemsTable();
  },

  removeModalItemRow(idx) {
    this.modalItems.splice(idx, 1);
    this.renderModalItemsTable();
  },

  renderModalItemsTable() {
    const tbody = document.getElementById('rtv-items-tbody');
    const badge = document.getElementById('rtv-items-badge');
    if (!tbody) return;

    if (badge) {
      badge.textContent = `${this.modalItems.length} SKU${this.modalItems.length === 1 ? '' : 's'}`;
    }

    const refType = document.getElementById('rtv-ref-type')?.value || 'GRN';
    const isAgainstGrn = (refType === 'GRN');

    const thAvail = document.getElementById('rtv-th-avail-qty');
    if (thAvail) {
      thAvail.textContent = isAgainstGrn ? 'GRN Qty' : 'Avail Qty';
    }

    this.updateModalActionBar(isAgainstGrn);

    const allItems = this.modalAllItems || (window.DB && typeof window.DB.getAll === 'function' ? (window.DB.getAll('items') || []) : []);

    if (!this.modalItems || this.modalItems.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="10" style="text-align: center; padding: 35px 20px; color: var(--text-muted);">
            <div style="font-size: 24px; margin-bottom: 6px;">📦</div>
            <div style="font-weight: 600; color: var(--text-secondary); font-size: 13px;">No Return Line Items Added Yet</div>
            <div style="font-size: 11.5px; margin-top: 4px;">${isAgainstGrn ? 'Please select a GRN Reference above to auto-fetch items.' : 'Use <b>Quick Search & Add Item</b> or <b>+ Add Item Row</b> above.'}</div>
          </td>
        </tr>
      `;
      this.updateModalSummary();
      return;
    }

    tbody.innerHTML = this.modalItems.map((it, idx) => {
      const taxable = Number(it.return_qty || 0) * Number(it.unit_cost_rate || 0);
      const tax = (taxable * Number(it.gst_rate !== undefined ? it.gst_rate : 18)) / 100;
      const total = taxable + tax;

      return `
        <tr style="border-bottom: 1px solid var(--border-subtle); ${isAgainstGrn ? 'background: rgba(255,255,255,0.01);' : ''}">
          <td style="padding: 6px 10px; text-align: center; color: var(--text-muted); font-size: 11px;">
            ${idx + 1}
          </td>
          <td style="padding: 6px 10px;">
            ${isAgainstGrn ? `
              <select 
                class="form-control" 
                style="font-size: 12px; height: 30px; width: 100%; min-width: 240px; background: rgba(0,0,0,0.04); cursor: not-allowed; color: var(--text-primary); font-weight: 500;" 
                disabled
                title="Locked to GRN item"
              >
                <option selected>${it.item_code || it.item_id} - ${it.item_name || ''} (${it.uom || 'NOS'})</option>
              </select>
              ${it.item_name ? `<div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 280px;">${it.item_name}</div>` : ''}
            ` : `
              <select 
                class="form-control" 
                style="font-size: 12px; height: 30px; width: 100%; min-width: 240px;" 
                onchange="window.ReturnsModule.onModalRowItemChange(${idx}, this.value)"
              >
                <option value="" ${!it.item_id ? 'selected' : ''}>-- Select Item SKU --</option>
                ${allItems.map(i => `<option value="${i.id}" ${(i.id === it.item_id || i.code === it.item_code) ? 'selected' : ''}>${i.code} - ${i.name} (${i.base_uom || 'NOS'})</option>`).join('')}
                ${(it.item_id && !allItems.some(i => i.id === it.item_id || i.code === it.item_code)) ? `<option value="${it.item_id}" selected>${it.item_code || it.item_id} - ${it.item_name || ''} (${it.uom || 'NOS'})</option>` : ''}
              </select>
              ${it.item_name ? `<div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 280px;">${it.item_name}</div>` : ''}
            `}
          </td>
          <td style="padding: 6px 10px;">
            <select class="form-control" style="font-size: 11.5px; height: 30px; padding: 2px 6px;" onchange="window.ReturnsModule.modalItems[${idx}].stock_bucket = this.value;">
              <option value="DEFECTIVE" ${it.stock_bucket === 'DEFECTIVE' ? 'selected' : ''}>Defective</option>
              <option value="DAMAGED" ${it.stock_bucket === 'DAMAGED' ? 'selected' : ''}>Damaged</option>
              <option value="AWAITING_RETURN" ${it.stock_bucket === 'AWAITING_RETURN' ? 'selected' : ''}>Awaiting Return</option>
              <option value="SALEABLE" ${it.stock_bucket === 'SALEABLE' ? 'selected' : ''}>Saleable</option>
            </select>
          </td>
          <td style="padding: 6px 10px;">
            <input 
              type="text" 
              class="form-control cell-mono" 
              style="font-size: 11.5px; height: 30px; ${isAgainstGrn ? 'background: rgba(0,0,0,0.04); cursor: not-allowed;' : ''}" 
              value="${it.batch_number || ''}" 
              ${isAgainstGrn ? 'readonly title="Locked to GRN batch"' : `oninput="window.ReturnsModule.modalItems[${idx}].batch_number = this.value;" placeholder="Batch #"`} 
            />
          </td>
          <td style="padding: 6px 10px; text-align: right; font-weight: 700; color: var(--text-secondary); font-size: 12px;">
            ${it.available_return_qty || 0} <span style="font-size: 10px; font-weight: normal;">${it.uom || ''}</span>
          </td>
          <td style="padding: 6px 10px; text-align: right;">
            ${(() => {
              const grnSelVal = document.getElementById('rtv-grn')?.value || '';
              const grnObj = grnSelVal && Array.isArray(this.cachedGrns) ? this.cachedGrns.find(g => String(g.id) === String(grnSelVal)) : null;
              const storeId = (grnObj && grnObj.warehouse_id) || it.warehouse_id || '';
              const rtvRule = (storeId && window.DB && typeof window.DB.getStoreTransactionRule === 'function')
                ? window.DB.getStoreTransactionRule(storeId, 'STOCK_RETURN')
                : { min_qty: 1, max_qty: 999, step: '1' };
              return `<input 
                type="number" 
                id="rtv-qty-input-${idx}"
                class="form-control cell-strong no-spinners" 
                style="font-size: 12.5px; height: 30px; width: 85px; text-align: right; font-weight: 700; -moz-appearance: textfield !important; appearance: textfield !important; ${isAgainstGrn ? 'border: 1.5px solid var(--primary-500, #6366f1);' : ''}" 
                value="${it.return_qty !== undefined ? it.return_qty : rtvRule.min_qty}" 
                min="${rtvRule.min_qty}" 
                max="${it.available_return_qty ? Math.min(Number(it.available_return_qty), Math.min(999999, rtvRule.max_qty)) : Math.min(999999, rtvRule.max_qty)}"
                step="${rtvRule.step}"
                onkeydown="window.handleTransactionQtyKeydown(event, { allow_decimal: ${Boolean(rtvRule.allow_decimal)}, max_qty: ${rtvRule.max_qty} })"
                oninput="window.ReturnsModule.onItemQtyChange(${idx}, this.value)"
                onchange="window.ReturnsModule.onItemQtyChange(${idx}, this.value)"
                onblur="if (!this.value || Number(this.value) <= 0) { this.value = ${rtvRule.min_qty}; window.ReturnsModule.onItemQtyChange(${idx}, ${rtvRule.min_qty}); }"
              />`;
            })()}
          </td>
          <td style="padding: 6px 10px; text-align: right;">
            <input 
              type="number" 
              class="form-control" 
              style="font-size: 11.5px; height: 30px; width: 85px; text-align: right; ${isAgainstGrn ? 'background: rgba(0,0,0,0.04); cursor: not-allowed;' : ''}" 
              value="${Number(it.unit_cost_rate || 0).toFixed(2)}" 
              ${isAgainstGrn ? 'readonly title="Locked to GRN unit cost"' : `step="0.01" oninput="window.ReturnsModule.onItemCostChange(${idx}, this.value)"`}
            />
          </td>
          <td style="padding: 6px 10px; text-align: right;">
            <input 
              type="number" 
              class="form-control" 
              style="font-size: 11.5px; height: 30px; width: 65px; text-align: right; ${isAgainstGrn ? 'background: rgba(0,0,0,0.04); cursor: not-allowed;' : ''}" 
              value="${it.gst_rate !== undefined ? it.gst_rate : 18}" 
              ${isAgainstGrn ? 'readonly title="Locked to GRN GST %"' : `step="1" oninput="window.ReturnsModule.onItemGstChange(${idx}, this.value)"`}
            />
          </td>
          <td style="padding: 6px 10px; text-align: right; font-weight: 700; font-size: 12px;" id="rtv-row-total-${idx}">
            ₹${total.toFixed(2)}
          </td>
          <td style="padding: 6px; text-align: center;">
            <button type="button" class="btn btn-ghost btn-sm" style="color: var(--color-danger, #ef4444); padding: 2px 6px; font-size: 13px;" onclick="window.ReturnsModule.removeModalItemRow(${idx})" title="Cancel / Remove Line Item from Return">✕</button>
          </td>
        </tr>
      `;
    }).join('');

    this.updateModalSummary();
  },

  updateModalActionBar(isAgainstGrn) {
    const bar = document.getElementById('rtv-items-action-bar');
    if (!bar) return;

    if (!isAgainstGrn) {
      const allItems = this.modalAllItems || (window.DB && typeof window.DB.getAll === 'function' ? (window.DB.getAll('items') || []) : []);
      bar.innerHTML = `
        <select id="rtv-quick-add-item-select" class="form-control" onchange="window.ReturnsModule.quickAddModalItem(this.value); this.value='';" style="max-width: 320px; height: 32px; font-size: 12px;">
          <option value="">-- Quick Search & Add Item --</option>
          ${allItems.map(i => `<option value="${i.id}">${i.code} - ${i.name} (${i.base_uom || 'NOS'})`).join('')}
        </select>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.ReturnsModule.addBlankItemRow()" style="font-weight: 700; height: 32px; font-size: 12px; display: inline-flex; align-items: center; gap: 4px; background: var(--primary-500);">
          <span>+ Add Item Row</span>
        </button>
      `;
      return;
    }

    const grnId = document.getElementById('rtv-grn')?.value;
    if (!grnId) {
      bar.innerHTML = `<span style="font-size: 11.5px; color: var(--text-muted); font-style: italic;">Select a GRN Reference above to auto-fetch items</span>`;
      return;
    }

    const grnLines = (this.modalEligibleGrns || []).filter(g => g.grn_id === grnId);
    const unadded = grnLines.filter(gl => {
      return !this.modalItems.some(mi => mi.item_id === gl.item_id && mi.batch_number === (gl.batch_number || 'LOT-GEN'));
    });

    if (unadded.length > 0) {
      bar.innerHTML = `
        <select class="form-control" onchange="window.ReturnsModule.reAddGrnItem(this.value); this.value='';" style="max-width: 320px; height: 32px; font-size: 12px; border-color: var(--primary-400);">
          <option value="">+ Re-Add GRN Item (${unadded.length} unselected)</option>
          ${unadded.map(u => `<option value="${u.grn_item_id || u.item_id}">${u.item_code} - ${u.item_name} (Avail: ${u.available_return_qty} ${u.uom || ''})</option>`).join('')}
        </select>
        <span style="font-size: 11px; color: var(--text-muted); margin-left: 6px;">Use ✕ to delete unreturned items</span>
      `;
    } else {
      bar.innerHTML = `
        <span style="font-size: 11.5px; color: var(--primary-300); font-weight: 600; display: inline-flex; align-items: center; gap: 5px;">
          <span>✓ All ${grnLines.length} item${grnLines.length > 1 ? 's' : ''} auto-fetched from GRN</span>
          <span style="font-size: 11px; color: var(--text-muted); font-weight: normal; margin-left: 4px;">(Use ✕ to remove unreturned items)</span>
        </span>
      `;
    }
  },

  reAddGrnItem(grnItemId) {
    const grnId = document.getElementById('rtv-grn')?.value;
    if (!grnId) return;

    const grnLines = (this.modalEligibleGrns || []).filter(g => g.grn_id === grnId);
    const line = grnLines.find(gl => (gl.grn_item_id || gl.item_id) === grnItemId);
    if (!line) return;

    this.modalItems.push({
      item_id: line.item_id,
      item_code: line.item_code,
      item_name: line.item_name,
      uom: line.uom || 'NOS',
      batch_number: line.batch_number || 'LOT-GEN',
      stock_bucket: 'DEFECTIVE',
      original_purchased_qty: Number(line.purchased_qty || 0),
      previously_returned_qty: Number(line.previously_returned_qty || 0),
      available_return_qty: Number(line.available_return_qty || 0),
      return_qty: Number(line.available_return_qty || 1),
      unit_cost_rate: Number(line.unit_cost || 0),
      gst_rate: Number(line.tax_rate !== undefined ? line.tax_rate : 18.0)
    });

    this.renderModalItemsTable();
  },

  onItemQtyChange(idx, val) {
    const item = this.modalItems[idx];
    if (!item) return;

    if (val === '' || val === null || val === undefined) {
      item.return_qty = 0;
      this.updateRowCalculation(idx);
      this.updateModalSummary();
      return;
    }

    const refType = document.getElementById('rtv-ref-type')?.value || 'GRN';
    const isAgainstGrn = (refType === 'GRN');
    const availMax = Number(item.available_return_qty || 0);

    let s = String(val ?? '').replace(/[-+eE]/g, '');
    const storeId = document.getElementById('rtv-store')?.value;
    const rtvRule = (storeId && window.DB && typeof window.DB.getStoreTransactionRule === 'function')
      ? window.DB.getStoreTransactionRule(storeId, 'STOCK_RETURN')
      : { allow_decimal: false, decimal_places: 0 };
    if (!rtvRule.allow_decimal) {
      s = s.replace(/\..*$/, '');
      if (s.length > 6) s = s.slice(0, 6);
    } else {
      const p = s.split('.');
      if (p[0].length > 6) p[0] = p[0].slice(0, 6);
      if (p.length > 1) s = p[0] + '.' + p.slice(1).join('').slice(0, rtvRule.decimal_places || 2);
      else s = p[0];
    }
    if (Number(s) > 999999) s = '999999';
    val = s;
    const inputElClean = document.getElementById(`rtv-qty-input-${idx}`);
    if (inputElClean && inputElClean.value !== s) inputElClean.value = s;

    let num = Number(val);
    if (isNaN(num) || num < 0) num = 0;

    if (isAgainstGrn && availMax > 0 && num > availMax) {
      num = availMax;
      const inputEl = document.getElementById(`rtv-qty-input-${idx}`);
      if (inputEl) inputEl.value = num;

      const warningMsg = `Return quantity cannot exceed available GRN quantity (${availMax} ${item.uom || 'units'}).`;
      if (typeof window.showToast === 'function') {
        window.showToast(warningMsg, 'warning');
      } else if (typeof window.showNotification === 'function') {
        window.showNotification(warningMsg, 'warning');
      } else if (window.State && typeof window.State.showToast === 'function') {
        window.State.showToast(warningMsg, 'warning');
      } else {
        alert(warningMsg);
      }
    }

    item.return_qty = num;
    this.updateRowCalculation(idx);
    this.updateModalSummary();
  },

  onItemCostChange(idx, val) {
    if (this.modalItems[idx]) {
      this.modalItems[idx].unit_cost_rate = Math.max(0, Number(val) || 0);
      this.updateRowCalculation(idx);
      this.updateModalSummary();
    }
  },

  onItemGstChange(idx, val) {
    if (this.modalItems[idx]) {
      this.modalItems[idx].gst_rate = Math.max(0, Number(val) || 0);
      this.updateRowCalculation(idx);
      this.updateModalSummary();
    }
  },

  updateRowCalculation(idx) {
    const it = this.modalItems[idx];
    if (!it) return;
    const taxable = Number(it.return_qty || 0) * Number(it.unit_cost_rate || 0);
    const tax = (taxable * Number(it.gst_rate !== undefined ? it.gst_rate : 18)) / 100;
    const total = taxable + tax;
    const totalEl = document.getElementById(`rtv-row-total-${idx}`);
    if (totalEl) totalEl.innerText = `₹${total.toFixed(2)}`;
  },

  updateModalSummary() {
    let count = 0;
    let units = 0;
    let totalVal = 0;

    (this.modalItems || []).forEach(it => {
      count++;
      const qty = Number(it.return_qty || 0);
      units += qty;
      const taxable = qty * Number(it.unit_cost_rate || 0);
      const tax = (taxable * Number(it.gst_rate !== undefined ? it.gst_rate : 18)) / 100;
      totalVal += (taxable + tax);
    });

    const itemsEl = document.getElementById('rtv-summary-items');
    const qtyEl = document.getElementById('rtv-summary-qty');
    const valEl = document.getElementById('rtv-summary-val');

    if (itemsEl) itemsEl.textContent = `${count} SKUs`;
    if (qtyEl) qtyEl.textContent = `${units} Units`;
    if (valEl) valEl.textContent = totalVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  async handleSaveRtv(e) {
    e.preventDefault();

    if (!this.modalItems || this.modalItems.length === 0) {
      alert('Please add at least one material item to return.');
      return;
    }

    const refType = document.getElementById('rtv-ref-type')?.value || 'GRN';
    const selectedGrnId = document.getElementById('rtv-grn')?.value || '';
    const selectedGrnObj = selectedGrnId && Array.isArray(this.cachedGrns) ? this.cachedGrns.find(g => String(g.id) === String(selectedGrnId)) : null;
    const effPlantId = window.State?.currentPlantId !== 'ALL' ? window.State?.currentPlantId : 'PLANT-01';
    const plantStores = (window.DB && typeof window.DB.getWarehousesByPlant === 'function') ? (window.DB.getWarehousesByPlant(effPlantId) || []) : [];
    const effStoreId = (selectedGrnObj && selectedGrnObj.warehouse_id) || (plantStores[0] && plantStores[0].id) || '';

    for (let i = 0; i < this.modalItems.length; i++) {
      const it = this.modalItems[i];
      const inputEl = document.getElementById(`rtv-qty-input-${i}`);
      const rawReturnVal = (inputEl && inputEl.value !== undefined) ? inputEl.value : it.return_qty;
      const returnQty = Number(rawReturnVal || 0);
      const availQty = Number(it.available_return_qty || 0);

      if (returnQty <= 0) {
        alert(`Please enter a valid return quantity (minimum 1) for item: ${it.item_code || it.item_name || (i + 1)}.`);
        return;
      }

      if (effStoreId && window.DB && typeof window.DB.validateStoreTransactionQty === 'function') {
        const qCheck = window.DB.validateStoreTransactionQty(effStoreId, 'STOCK_RETURN', rawReturnVal, {
          label: `Return Quantity (${it.item_code || it.item_name || (i + 1)})`,
          uom: it.uom || 'NOS'
        });
        if (!qCheck.valid) {
          if (window.State && typeof window.State.showToast === 'function') {
            window.State.showToast(qCheck.error, 'error');
          } else {
            alert(qCheck.error);
          }
          if (inputEl) inputEl.focus();
          return;
        }
      }

      if (refType === 'GRN' && availQty > 0 && returnQty > availQty) {
        alert(`Return quantity for ${it.item_code || it.item_name} (${returnQty}) cannot exceed available GRN quantity (${availQty} ${it.uom || ''}).`);
        return;
      }
    }
    const supplierId = document.getElementById('rtv-supplier')?.value;
    const supSelect = document.getElementById('rtv-supplier');
    const supplierName = supSelect ? supSelect.options[supSelect.selectedIndex]?.text : 'Direct Supplier';

    if (!supplierId) {
      alert('Please select a supplier / vendor.');
      return;
    }

    const grnId = document.getElementById('rtv-grn')?.value || null;
    const grnSelect = document.getElementById('rtv-grn');
    const grnNumber = (grnSelect && grnSelect.selectedIndex > 0) ? grnSelect.options[grnSelect.selectedIndex]?.text.split(' ')[0] : null;
    const invoiceNo = document.getElementById('rtv-invoice-no')?.value?.trim() || null;

    const rma = document.getElementById('rtv-rma')?.value || null;
    const reasonCat = document.getElementById('rtv-reason-cat')?.value || 'QUALITY_DEFECT';
    const settlementBasis = document.getElementById('rtv-settlement-basis')?.value || 'CREDIT_NOTE';
    const remarks = document.getElementById('rtv-remarks')?.value || '';

    const jobCard = document.getElementById('rtv-jobcard')?.value || null;
    const vehicle = document.getElementById('rtv-vehicle')?.value || null;
    const customer = document.getElementById('rtv-customer')?.value || null;
    const claimNo = document.getElementById('rtv-claim-no')?.value || null;

    const currentUser = (window.State && window.State.currentUser) ? window.State.currentUser.name : 'Storekeeper';
    const currentRole = (window.State && window.State.currentUser) ? window.State.currentUser.role : 'STORE_EXECUTIVE';

    const payload = {
      plant_id: window.State?.currentPlantId !== 'ALL' ? window.State?.currentPlantId : 'PLANT-01',
      supplier_id: supplierId,
      supplier_name: supplierName,
      reference_type: refType,
      grn_id: grnId,
      grn_number: grnNumber,
      invoice_no: invoiceNo,
      job_card_no: jobCard,
      vehicle_no: vehicle,
      customer_name: customer,
      warranty_claim_no: claimNo,
      vendor_rma_number: rma,
      expected_settlement_basis: settlementBasis,
      reason_category: reasonCat,
      remarks: remarks,
      items: this.modalItems,
      created_by: currentUser,
      created_by_role: currentRole,
      submit_now: !this.submitAsDraft
    };

    try {
      const res = await fetch('/api/rtv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Failed to save RTV voucher.');
        return;
      }

      window.State.closeModal();
      window.State.showToast(data.message || `RTV ${data.rtv_number} recorded successfully!`);
      await this.render();
    } catch (err) {
      alert('Error creating RTV: ' + err.message);
    }
  },

  // =========================================================================
  // 2. VIEW DETAILS & AUDIT INSPECTOR (5 Tabs)
  // =========================================================================
  async showDetailsModal(id) {
    let rtv = null;
    try {
      const res = await fetch(`/api/rtv/${id}`);
      if (res.ok) rtv = await res.json();
    } catch (_) {}

    if (!rtv) {
      alert('Could not load RTV details.');
      return;
    }

    this.currentRtv = rtv;
    this.activeDetailTab = 'ITEMS';
    this.renderDetailModalContent();
  },

  renderDetailModalContent() {
    const r = this.currentRtv;
    if (!r) return;

    const currentUser = (window.State && window.State.currentUser) ? window.State.currentUser.name : 'User';
    const isCreator = (r.created_by || '').trim().toLowerCase() === currentUser.trim().toLowerCase();

    window.State.showModal({
      title: `↩️ RTV Inspection: ${r.rtv_number} (${this.renderStatusPill(r.status)})`,
      maxWidth: '960px',
      contentHtml: `
        <div style="padding: 10px 0;">
          <!-- Header KPI Strip -->
          <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; background: var(--surface-secondary, #f8fafc); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px; margin-bottom: 16px;">
            <div>
              <div style="font-size: 11px; color: var(--text-secondary);">Supplier</div>
              <div style="font-weight: 700; color: var(--text-primary);">${r.supplier_name}</div>
              <div style="font-size: 11px; color: var(--text-muted);">${r.vendor_rma_number ? `RMA: ${r.vendor_rma_number}` : 'No RMA'}</div>
            </div>
            <div>
              <div style="font-size: 11px; color: var(--text-secondary);">Reference & Invoice</div>
              <div style="font-weight: 600;">${(r.reference_type || 'GRN').replace(/_/g, ' ')}</div>
              <div style="font-size: 11px; color: var(--text-muted);">${r.grn_number || r.job_card_no || 'Direct'}${r.invoice_no ? ` | Inv: ${r.invoice_no}` : ''}</div>
            </div>
            <div>
              <div style="font-size: 11px; color: var(--text-secondary);">Total Valuation</div>
              <div style="font-weight: 800; font-size: 15px; color: var(--primary-color);">₹${Number(r.grand_total_value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
              <div style="font-size: 11px; color: var(--text-muted);">${Number(r.total_return_qty || 0)} Units</div>
            </div>
            <div>
              <div style="font-size: 11px; color: var(--text-secondary);">In-Transit Clearing Balance</div>
              <div style="font-weight: 800; font-size: 15px; color: var(--color-warning, #d97706);">₹${Number(r.clearing_account_balance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
              <div style="font-size: 11px; color: var(--text-muted);">Settled: ₹${Number(r.settled_value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
            </div>
          </div>

          <!-- Tab Bar -->
          <div style="display: flex; gap: 8px; border-bottom: 2px solid var(--border-color); margin-bottom: 16px;">
            <button type="button" class="btn btn-secondary btn-sm" style="${this.activeDetailTab === 'ITEMS' ? 'font-weight:700; border-bottom: 2px solid var(--primary-color);' : ''}" onclick="window.ReturnsModule.activeDetailTab='ITEMS'; window.ReturnsModule.renderDetailModalContent();">
              📦 Material Items (${(r.items || []).length})
            </button>
            <button type="button" class="btn btn-secondary btn-sm" style="${this.activeDetailTab === 'DISPATCHES' ? 'font-weight:700; border-bottom: 2px solid var(--primary-color);' : ''}" onclick="window.ReturnsModule.activeDetailTab='DISPATCHES'; window.ReturnsModule.renderDetailModalContent();">
              🚚 Dispatches & Challans (${(r.dispatches || []).length})
            </button>
            <button type="button" class="btn btn-secondary btn-sm" style="${this.activeDetailTab === 'INSPECTION' ? 'font-weight:700; border-bottom: 2px solid var(--primary-color);' : ''}" onclick="window.ReturnsModule.activeDetailTab='INSPECTION'; window.ReturnsModule.renderDetailModalContent();">
              🔬 Vendor Inspection & Rejections
            </button>
            <button type="button" class="btn btn-secondary btn-sm" style="${this.activeDetailTab === 'SETTLEMENTS' ? 'font-weight:700; border-bottom: 2px solid var(--primary-color);' : ''}" onclick="window.ReturnsModule.activeDetailTab='SETTLEMENTS'; window.ReturnsModule.renderDetailModalContent();">
              💳 Credit Notes & Settlements (${(r.settlements || []).length})
            </button>
            <button type="button" class="btn btn-secondary btn-sm" style="${this.activeDetailTab === 'AUDIT' ? 'font-weight:700; border-bottom: 2px solid var(--primary-color);' : ''}" onclick="window.ReturnsModule.activeDetailTab='AUDIT'; window.ReturnsModule.renderDetailModalContent();">
              🛡️ Audit Trail (${(r.auditTrail || []).length})
            </button>
          </div>

          <!-- Tab Contents -->
          <div style="min-height: 220px; max-height: 360px; overflow-y: auto; margin-bottom: 16px;">
            ${this.renderActiveDetailTabBody(r)}
          </div>

          <!-- Bottom Action Buttons Strip based on Status -->
          <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-color); padding-top: 14px;">
            <div style="display: flex; gap: 8px;">
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.ReturnsModule.printRtvVoucher('${r.id}')">🖨️ Print RTV Voucher</button>
              ${(r.dispatches && r.dispatches.length > 0) ? `
                <button type="button" class="btn btn-secondary btn-sm" onclick="window.ReturnsModule.printDeliveryChallan('${r.dispatches[0].id}')">📄 Print Delivery Challan</button>
              ` : ''}
            </div>

            <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end;">
              ${['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(r.status) ? `
                <button type="button" class="btn btn-secondary btn-sm" style="color:#ef4444;" onclick="window.ReturnsModule.cancelRtv('${r.id}')">✕ Cancel RTV</button>
              ` : ''}

              ${r.status === 'DRAFT' ? `
                <button type="button" class="btn btn-primary btn-sm" onclick="window.ReturnsModule.submitRtv('${r.id}')">🚀 Submit for Approval</button>
              ` : ''}

              ${r.status === 'PENDING_APPROVAL' ? `
                <button type="button" class="btn btn-secondary btn-sm" style="color:red;" onclick="window.ReturnsModule.showRejectModal('${r.id}')">✕ Reject RTV</button>
                <button type="button" class="btn btn-primary btn-sm" style="background:#16a34a; border-color:#16a34a;" onclick="window.ReturnsModule.approveRtv('${r.id}')">✓ Approve RTV (Reserve Hold)</button>
              ` : ''}

              ${(r.status === 'APPROVED' || r.status === 'PARTIALLY_DISPATCHED') ? `
                <button type="button" class="btn btn-secondary btn-sm" onclick="window.ReturnsModule.showRmaModal('${r.id}')">📋 ${r.vendor_rma_number ? `Update RMA (${r.vendor_rma_number})` : 'Record Vendor RMA'}</button>
                <button type="button" class="btn btn-primary btn-sm" onclick="window.ReturnsModule.showDispatchModal('${r.id}')">🚚 Create Physical Dispatch & Challan</button>
              ` : ''}

              ${r.status === 'DISPATCHED' ? `
                <button type="button" class="btn btn-primary btn-sm" onclick="window.ReturnsModule.showAcknowledgeModal('${r.id}')">📥 Record Vendor POD / Acknowledgment</button>
              ` : ''}

              ${(r.status === 'DELIVERED_TO_VENDOR' || r.status === 'ACCEPTED_BY_VENDOR' || r.status === 'PARTIALLY_SETTLED') ? `
                <button type="button" class="btn btn-secondary btn-sm" onclick="window.ReturnsModule.showInspectModal('${r.id}')">🔬 Record Vendor Inspection</button>
                ${(Number(r.total_rejected_qty || 0) > 0 && (r.items || []).some(it => Number(it.rejected_qty || 0) > 0 && it.rejected_goods_status !== 'RECEIVED_BACK')) ? `
                  <button type="button" class="btn btn-secondary btn-sm" style="color:#f59e0b;" onclick="window.ReturnsModule.showReturnReceiptModal('${r.id}')">📦 Receive Rejected Goods Back</button>
                ` : ''}
                <button type="button" class="btn btn-primary btn-sm" onclick="window.ReturnsModule.showSettleModal('${r.id}')">💳 Record Credit Note / Settlement</button>
              ` : ''}

              ${(Number(r.clearing_account_balance || 0) > 0.01 && (r.status === 'DELIVERED_TO_VENDOR' || r.status === 'ACCEPTED_BY_VENDOR' || r.status === 'PARTIALLY_SETTLED')) ? `
                <button type="button" class="btn btn-secondary btn-sm" style="color:red;" onclick="window.ReturnsModule.showForceCloseModal('${r.id}')" title="Write off unrecovered disputed balance">
                  ⚠️ Force-Close / Loss Write-Off
                </button>
              ` : ''}
            </div>
          </div>
        </div>
      `
    });
  },

  renderActiveDetailTabBody(r) {
    // 1. ITEMS TAB
    if (this.activeDetailTab === 'ITEMS') {
      const items = r.items || [];
      return `
        <table class="data-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
          <thead>
            <tr style="background: var(--surface-secondary, #f8fafc); border-bottom: 1px solid var(--border-color);">
              <th style="padding: 8px 10px; text-align: left;">Item Code & Description</th>
              <th style="padding: 8px 10px; text-align: left;">Batch / Lot #</th>
              <th style="padding: 8px 10px; text-align: left;">Bucket</th>
              <th style="padding: 8px 10px; text-align: right;">Return Qty</th>
              <th style="padding: 8px 10px; text-align: right;">Dispatched Qty</th>
              <th style="padding: 8px 10px; text-align: right;">Accepted Qty</th>
              <th style="padding: 8px 10px; text-align: right;">Unit Cost</th>
              <th style="padding: 8px 10px; text-align: right;">Taxable (₹)</th>
              <th style="padding: 8px 10px; text-align: right;">Total (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(it => `
              <tr style="border-bottom: 1px solid var(--border-color);">
                <td style="padding: 8px 10px;">
                  <b>${it.item_code}</b><br>
                  <span style="font-size: 11px; color: var(--text-secondary);">${it.item_name}</span>
                </td>
                <td style="padding: 8px 10px;" class="cell-mono">${it.batch_number || '-'}</td>
                <td style="padding: 8px 10px;">
                  <span style="font-size: 10px; padding: 2px 6px; border-radius: 4px; background: #f1f5f9; font-weight: 600;">${it.stock_bucket || 'SALEABLE'}</span>
                </td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700;">${it.return_qty} ${it.uom}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--color-warning, #d97706); font-weight: 600;">${it.dispatched_qty || 0}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--color-success, #16a34a); font-weight: 600;">${it.accepted_qty || 0}</td>
                <td style="padding: 8px 10px; text-align: right;">₹${Number(it.unit_cost_rate || 0).toFixed(2)}</td>
                <td style="padding: 8px 10px; text-align: right;">₹${Number(it.taxable_amount || 0).toFixed(2)}</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700;">₹${Number(it.total_amount || 0).toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }

    // 2. DISPATCHES TAB
    if (this.activeDetailTab === 'DISPATCHES') {
      const dispatches = r.dispatches || [];
      if (dispatches.length === 0) {
        return `<div style="text-align: center; padding: 30px; color: var(--text-muted);">No physical dispatches recorded yet. Stock has not been deducted.</div>`;
      }
      return `
        <table class="data-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
          <thead>
            <tr style="background: var(--surface-secondary, #f8fafc); border-bottom: 1px solid var(--border-color);">
              <th style="padding: 8px 10px; text-align: left;">Challan #</th>
              <th style="padding: 8px 10px; text-align: left;">Date</th>
              <th style="padding: 8px 10px; text-align: left;">Transporter & Vehicle</th>
              <th style="padding: 8px 10px; text-align: right;">Dispatched Qty</th>
              <th style="padding: 8px 10px; text-align: right;">Consignment Value</th>
              <th style="padding: 8px 10px; text-align: left;">e-Way Bill #</th>
              <th style="padding: 8px 10px; text-align: center;">Vendor POD / Ack</th>
              <th style="padding: 8px 10px; text-align: center;">Action</th>
            </tr>
          </thead>
          <tbody>
            ${dispatches.map(d => `
              <tr style="border-bottom: 1px solid var(--border-color);">
                <td style="padding: 8px 10px; font-weight: 700;" class="cell-mono">${d.challan_number}</td>
                <td style="padding: 8px 10px;">${d.dispatch_date ? new Date(d.dispatch_date).toLocaleDateString('en-GB') : '-'}</td>
                <td style="padding: 8px 10px;">
                  <b>${d.transporter_name}</b><br>
                  <span style="font-size: 11px; color: var(--text-secondary);">${d.vehicle_no} (Driver: ${d.driver_name || '-'})</span>
                </td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700;">${d.dispatched_qty} Units</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700; color: var(--primary-color);">₹${Number(d.dispatched_value).toFixed(2)}</td>
                <td style="padding: 8px 10px;" class="cell-mono">${d.eway_bill_no || 'N/A'}</td>
                <td style="padding: 8px 10px; text-align: center;">
                  ${d.acknowledgement_ref ? `
                    <span style="color: var(--color-success, #16a34a); font-weight: 600;">✓ ${d.acknowledgement_ref}</span>
                  ` : `
                    <span style="color: var(--color-warning, #d97706); font-size: 11px;">In-Transit</span>
                  `}
                </td>
                <td style="padding: 8px 10px; text-align: center;">
                  <button type="button" class="btn btn-secondary btn-xs" onclick="window.ReturnsModule.printDeliveryChallan('${d.id}')">🖨️ Challan</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }

    // 3. INSPECTION TAB
    if (this.activeDetailTab === 'INSPECTION') {
      const items = r.items || [];
      return `
        <div style="background: #f8fafc; border: 1px solid var(--border-color); border-radius: 6px; padding: 10px; margin-bottom: 12px; font-size: 12px;">
          <b>Vendor Inspection Status:</b> ${r.acceptance_status || 'PENDING_INSPECTION'} | 
          <b>Total Accepted:</b> <span style="color: green; font-weight: 700;">${r.total_accepted_qty || 0} Units</span> | 
          <b>Total Rejected:</b> <span style="color: red; font-weight: 700;">${r.total_rejected_qty || 0} Units</span>
        </div>
        <table class="data-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
          <thead>
            <tr style="background: var(--surface-secondary, #f8fafc); border-bottom: 1px solid var(--border-color);">
              <th style="padding: 8px 10px; text-align: left;">Item Code</th>
              <th style="padding: 8px 10px; text-align: right;">Dispatched</th>
              <th style="padding: 8px 10px; text-align: right;">Accepted by Vendor</th>
              <th style="padding: 8px 10px; text-align: right;">Rejected by Vendor</th>
              <th style="padding: 8px 10px; text-align: left;">Rejected Goods Status</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(it => `
              <tr style="border-bottom: 1px solid var(--border-color);">
                <td style="padding: 8px 10px;"><b>${it.item_code}</b></td>
                <td style="padding: 8px 10px; text-align: right;">${it.dispatched_qty || 0}</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700; color: green;">${it.accepted_qty || 0}</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700; color: red;">${it.rejected_qty || 0}</td>
                <td style="padding: 8px 10px;">
                  <span style="font-size: 11px; padding: 2px 6px; border-radius: 4px; background: #f1f5f9;">
                    ${(it.rejected_goods_status || 'NONE').replace(/_/g, ' ')}
                  </span>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }

    // 4. SETTLEMENTS TAB
    if (this.activeDetailTab === 'SETTLEMENTS') {
      const settlements = r.settlements || [];
      if (settlements.length === 0) {
        return `<div style="text-align: center; padding: 30px; color: var(--text-muted);">No credit notes or settlements recorded yet. Return-in-Transit balance: ₹${Number(r.clearing_account_balance || 0).toFixed(2)}.</div>`;
      }
      return `
        <table class="data-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
          <thead>
            <tr style="background: var(--surface-secondary, #f8fafc); border-bottom: 1px solid var(--border-color);">
              <th style="padding: 8px 10px; text-align: left;">Settlement Type</th>
              <th style="padding: 8px 10px; text-align: left;">Document / Ref #</th>
              <th style="padding: 8px 10px; text-align: left;">Date</th>
              <th style="padding: 8px 10px; text-align: right;">Settled Amount</th>
              <th style="padding: 8px 10px; text-align: right;">Variance / Restocking Fee</th>
              <th style="padding: 8px 10px; text-align: left;">Recorded By</th>
            </tr>
          </thead>
          <tbody>
            ${settlements.map(s => `
              <tr style="border-bottom: 1px solid var(--border-color);">
                <td style="padding: 8px 10px; font-weight: 600;">${(s.settlement_type || '').replace(/_/g, ' ')}</td>
                <td style="padding: 8px 10px;" class="cell-mono">${s.settlement_doc_no}</td>
                <td style="padding: 8px 10px;">${s.settlement_date ? new Date(s.settlement_date).toLocaleDateString('en-GB') : '-'}</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700; color: var(--color-success, #16a34a);">₹${Number(s.settled_amount).toFixed(2)}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-secondary);">₹${Number(s.variance_amount || 0).toFixed(2)} ${s.variance_reason ? `(${s.variance_reason})` : ''}</td>
                <td style="padding: 8px 10px;">${s.recorded_by || 'Accounts'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }

    // 5. AUDIT TAB
    if (this.activeDetailTab === 'AUDIT') {
      const audits = r.auditTrail || [];
      if (audits.length === 0) {
        return `<div style="text-align: center; padding: 30px; color: var(--text-muted);">No audit events logged.</div>`;
      }
      return `
        <div style="font-size: 12px;">
          ${audits.map(a => `
            <div style="border-left: 2px solid var(--primary-color); padding-left: 12px; margin-bottom: 12px; padding-bottom: 6px;">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <b>${a.action}</b>
                <span style="font-size: 11px; color: var(--text-muted);">${new Date(a.created_at).toLocaleString('en-GB')}</span>
              </div>
              <div style="color: var(--text-primary); margin-top: 2px;">${a.remarks}</div>
              <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">Actor: ${a.actor_name} (${a.actor_role})</div>
            </div>
          `).join('')}
        </div>
      `;
    }
  },

  // =========================================================================
  // 3. WORKFLOW ACTIONS: SUBMIT, APPROVE, REJECT
  // =========================================================================
  async submitRtv(id) {
    if (!confirm('Submit this Return to Vendor request for management approval?')) return;
    try {
      const res = await fetch(`/api/rtv/${id}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_name: window.State?.currentUser?.name || 'Storekeeper',
          role: window.State?.currentUser?.role || 'STORE_EXECUTIVE'
        })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Submission failed.');
        return;
      }
      window.State.showToast(data.message);
      await this.showDetailsModal(id);
      await this.render();
    } catch (e) {
      alert('Error: ' + e.message);
    }
  },

  async approveRtv(id) {
    const activeUid = (window.State && window.State.currentUserId) || 'USR-001';
    if (window.DB && typeof window.DB.checkHrTransactionGovernance === 'function') {
      const gov = window.DB.checkHrTransactionGovernance(activeUid, 'RTV Approval');
      if (gov && !gov.allowed) {
        if (window.State && window.State.showToast) window.State.showToast(`Blocked by HR Governance (GAR-03): ${gov.reason}`, 'error');
        return;
      } else if (gov && gov.flagged && window.State && window.State.showToast) {
        window.State.showToast(`HR Control Alert (GAR-03): RTV approval flagged (${gov.reason}).`, 'warning');
      }
    }
    const approverName = window.State?.currentUser?.name || 'Inventory Manager';
    const approverRole = window.State?.currentUser?.role || 'INVENTORY_MANAGER';

    if (!confirm(`Approve this RTV voucher as ${approverName}? Items will be locked on Return Hold.`)) return;

    try {
      const res = await fetch(`/api/rtv/${id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approver_name: approverName, approver_role: approverRole })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Approval failed.');
        return;
      }
      window.State.showToast(data.message);
      await this.showDetailsModal(id);
      await this.render();
    } catch (e) {
      alert('Error: ' + e.message);
    }
  },

  showRejectModal(id) {
    const reason = prompt('Please enter mandatory rejection reason:');
    if (!reason || reason.trim().length === 0) return;

    fetch(`/api/rtv/${id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rejection_reason: reason,
        user_name: window.State?.currentUser?.name || 'Manager',
        role: window.State?.currentUser?.role || 'INVENTORY_MANAGER'
      })
    }).then(r => r.json()).then(data => {
      window.State.showToast(data.message || 'RTV rejected.');
      this.showDetailsModal(id);
      this.render();
    }).catch(e => alert(e.message));
  },

  // =========================================================================
  // 3A. VENDOR RMA, CANCEL BEFORE DISPATCH, RETURN RECEIPT & CREDIT NOTES
  // =========================================================================
  showRmaModal(id) {
    const r = this.currentRtv;
    if (!r) return;
    window.State.showModal({
      title: `📋 Record Vendor RMA: ${r.rtv_number}`,
      maxWidth: '580px',
      contentHtml: `
        <form onsubmit="window.ReturnsModule.handlePostRma(event, '${id}')">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px;">
            <div>
              <label style="font-size: 12px; font-weight: 600; display: block; margin-bottom: 4px;">Vendor RMA / Auth No <span style="color:red;">*</span></label>
              <input type="text" id="rma-number" class="form-control cell-mono" value="${r.vendor_rma_number || ''}" placeholder="e.g. RMA-2026-4491" required />
            </div>
            <div>
              <label style="font-size: 12px; font-weight: 600; display: block; margin-bottom: 4px;">Agreed Settlement Basis</label>
              <select id="rma-settlement" class="form-control">
                <option value="CREDIT_NOTE" ${(r.rma_agreed_settlement || r.expected_settlement_basis) === 'CREDIT_NOTE' ? 'selected' : ''}>Credit Note</option>
                <option value="REPLACEMENT" ${(r.rma_agreed_settlement || r.expected_settlement_basis) === 'REPLACEMENT' ? 'selected' : ''}>Replacement</option>
                <option value="REFUND" ${(r.rma_agreed_settlement || r.expected_settlement_basis) === 'REFUND' ? 'selected' : ''}>Bank Refund</option>
              </select>
            </div>
            <div>
              <label style="font-size: 12px; font-weight: 600; display: block; margin-bottom: 4px;">Restocking Fee (%)</label>
              <input type="number" id="rma-fee-pct" class="form-control" value="${r.rma_restocking_fee_pct || 0}" step="0.5" min="0" max="100" />
            </div>
            <div>
              <label style="font-size: 12px; font-weight: 600; display: block; margin-bottom: 4px;">Freight Paid By</label>
              <select id="rma-freight" class="form-control">
                <option value="VENDOR" ${r.rma_freight_payer === 'VENDOR' ? 'selected' : ''}>Vendor</option>
                <option value="BUYER" ${r.rma_freight_payer === 'BUYER' ? 'selected' : ''}>Workshop / Buyer</option>
                <option value="SHARED" ${r.rma_freight_payer === 'SHARED' ? 'selected' : ''}>Shared (50/50)</option>
              </select>
            </div>
          </div>
          <div style="margin-bottom: 14px;">
            <label style="font-size: 12px; font-weight: 600; display: block; margin-bottom: 4px;">Vendor Correspondence / Pickup Notes</label>
            <input type="text" id="rma-notes" class="form-control" value="${r.rma_notes || ''}" placeholder="Email / WhatsApp confirmation ref & pickup schedule" />
          </div>
          <div style="display: flex; justify-content: flex-end; gap: 8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Vendor RMA</button>
          </div>
        </form>
      `
    });
  },

  async handlePostRma(e, id) {
    e.preventDefault();
    try {
      const res = await fetch(`/api/rtv/${id}/rma`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor_rma_number: document.getElementById('rma-number')?.value.trim(),
          rma_agreed_settlement: document.getElementById('rma-settlement')?.value,
          rma_restocking_fee_pct: Number(document.getElementById('rma-fee-pct')?.value || 0),
          rma_freight_payer: document.getElementById('rma-freight')?.value,
          rma_notes: document.getElementById('rma-notes')?.value.trim(),
          recorded_by: window.State?.currentUser?.name || 'Purchase Executive'
        })
      });
      const data = await res.json();
      if (!res.ok) return alert(data.error || 'Failed to record RMA.');
      window.State.closeModal();
      window.State.showToast(data.message, 'success');
      await this.showDetailsModal(id);
      await this.render();
    } catch (err) {
      alert(err.message);
    }
  },

  async cancelRtv(id) {
    const reason = prompt('Enter mandatory cancellation reason (Return Hold will be released back to stock):');
    if (!reason || !reason.trim()) return;
    try {
      const res = await fetch(`/api/rtv/${id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cancelled_reason: reason.trim(),
          cancelled_by: window.State?.currentUser?.name || 'User'
        })
      });
      const data = await res.json();
      if (!res.ok) return alert(data.error || 'Failed to cancel RTV.');
      window.State.closeModal();
      window.State.showToast(data.message, 'info');
      await this.render();
    } catch (err) {
      alert(err.message);
    }
  },

  async showReturnReceiptModal(id) {
    const r = this.currentRtv;
    if (!r) return;
    if (!confirm(`Confirm Return Receipt for vendor-rejected goods on ${r.rtv_number}?\n\nRejected stock will be received back into the DEFECTIVE bucket at original cost and clearing balance will be reduced.`)) return;
    try {
      const res = await fetch(`/api/rtv/${id}/return-receipt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_bucket: 'DEFECTIVE',
          received_by: window.State?.currentUser?.name || 'Store Executive'
        })
      });
      const data = await res.json();
      if (!res.ok) return alert(data.error || 'Return receipt failed.');
      window.State.showToast(data.message, 'success');
      await this.showDetailsModal(id);
      await this.render();
    } catch (err) {
      alert(err.message);
    }
  },

  async showVendorCreditNotesModal() {
    let list = [];
    try {
      const res = await fetch('/api/rtv/credit-notes');
      if (res.ok) list = await res.json();
    } catch (e) {}

    window.State.showModal({
      title: '💳 Vendor Credit Note Register & Utilisation Ledger',
      maxWidth: '940px',
      contentHtml: `
        <div style="display: flex; flex-direction: column; gap: 12px;">
          <div style="font-size: 12px; color: var(--text-muted); display: flex; justify-content: space-between; align-items: center;">
            <span>Tracks open, partially utilised, and fully applied vendor credit notes (Oldest-First, with 30-day ageing alerts).</span>
            <span class="badge badge-info">${list.length} Credit Notes</span>
          </div>
          <div style="max-height: 400px; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: 6px;">
            <table class="data-table" style="width: 100%; font-size: 11.5px;">
              <thead>
                <tr>
                  <th>Internal VCN / Vendor CN #</th>
                  <th>Supplier &amp; RTV</th>
                  <th class="text-right">Total Credit</th>
                  <th class="text-right">Utilised</th>
                  <th class="text-right">Open Balance</th>
                  <th>Status / Ageing</th>
                  <th class="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${list.length === 0 ? `
                  <tr><td colspan="7" style="text-align:center; padding: 30px; color: var(--text-muted);">No vendor credit notes recorded yet. Record a Credit Note settlement on a dispatched RTV to populate this register.</td></tr>
                ` : list.map(cn => `
                  <tr>
                    <td>
                      <strong class="cell-mono">${cn.vendor_cn_number}</strong><br>
                      <span style="font-size: 10px; color: var(--text-muted);">${cn.internal_cn_number} &bull; ${cn.cn_date ? String(cn.cn_date).slice(0, 10) : ''}</span>
                    </td>
                    <td>
                      <b>${cn.supplier_name || cn.supplier_id}</b><br>
                      <span style="font-size: 10px; color: var(--text-muted);">RTV: ${cn.rtv_number || '-'}</span>
                    </td>
                    <td class="text-right cell-mono">₹${Number(cn.total_credit_amount || 0).toFixed(2)}${Number(cn.restocking_fee || 0) > 0 ? `<br><span style="font-size:9.5px; color:#f59e0b;">Fee: ₹${Number(cn.restocking_fee).toFixed(2)}</span>` : ''}</td>
                    <td class="text-right cell-mono">₹${Number(cn.utilized_amount || 0).toFixed(2)}</td>
                    <td class="text-right cell-mono font-bold" style="color: ${cn.balance_amount > 0 ? '#10b981' : 'var(--text-muted)'};">₹${Number(cn.balance_amount || 0).toFixed(2)}</td>
                    <td>
                      <span class="badge ${cn.status === 'OPEN' ? 'badge-success' : (cn.status === 'PARTIALLY_USED' ? 'badge-warning' : 'badge-secondary')}" style="font-size: 9.5px;">${cn.status}</span>
                      ${cn.is_ageing_alert ? `<div style="font-size:9.5px; color:#ef4444; font-weight:700;">⚠️ ${cn.age_days}d unused</div>` : ''}
                    </td>
                    <td class="text-right">
                      ${cn.balance_amount > 0.01 ? `
                        <button type="button" class="btn btn-primary btn-xs" onclick="window.ReturnsModule.applyCreditNotePrompt('${cn.id}', '${cn.vendor_cn_number}', ${cn.balance_amount})">Apply to Invoice</button>
                      ` : '<span style="font-size:10.5px; color:var(--text-muted);">Settled</span>'}
                      ${(cn.utilizations || []).filter(u => !u.is_reversed).map(u => `
                        <div style="margin-top:4px; font-size:10px; color:var(--text-muted);">
                          ${u.vendor_invoice_no}: ₹${Number(u.applied_amount).toFixed(2)}
                          <a href="javascript:void(0)" style="color:#ef4444; margin-left:4px;" onclick="window.ReturnsModule.reverseCreditUtilization('${u.id}')">[Reverse]</a>
                        </div>
                      `).join('')}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>`
    });
  },

  async applyCreditNotePrompt(cnId, cnNo, maxAvail) {
    const invNo = prompt(`Apply Credit Note ${cnNo} (Available: ₹${Number(maxAvail).toFixed(2)})\n\nEnter Vendor Invoice Number:`);
    if (!invNo || !invNo.trim()) return;
    const amtStr = prompt(`Enter amount to apply to ${invNo.trim()} (Max ₹${Number(maxAvail).toFixed(2)}):`, String(maxAvail));
    const amt = Number(amtStr);
    if (!amt || amt <= 0) return;
    try {
      const res = await fetch(`/api/rtv/credit-notes/${cnId}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor_invoice_no: invNo.trim(),
          applied_amount: amt,
          applied_by: window.State?.currentUser?.name || 'Accounts Executive'
        })
      });
      const data = await res.json();
      if (!res.ok) return alert(data.error || 'Failed to apply credit.');
      window.State.showToast(data.message, 'success');
      await this.showVendorCreditNotesModal();
    } catch (err) {
      alert(err.message);
    }
  },

  async reverseCreditUtilization(utilId) {
    const reason = prompt('Enter reason for reversing this credit application:');
    if (!reason || !reason.trim()) return;
    try {
      const res = await fetch(`/api/rtv/credit-notes/utilizations/${utilId}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reversal_reason: reason.trim(),
          reversed_by: window.State?.currentUser?.name || 'Accounts Executive'
        })
      });
      const data = await res.json();
      if (!res.ok) return alert(data.error || 'Failed to reverse.');
      window.State.showToast(data.message, 'info');
      await this.showVendorCreditNotesModal();
    } catch (err) {
      alert(err.message);
    }
  },

  // =========================================================================
  // 4. PHYSICAL DISPATCH & DELIVERY CHALLAN MODAL
  // =========================================================================
  showDispatchModal(id) {
    const r = this.currentRtv;
    if (!r) return;

    const remainingItems = (r.items || []).map(i => {
      const rem = Number(i.return_qty) - Number(i.dispatched_qty || 0);
      return { ...i, remaining_qty: Math.max(0, rem) };
    }).filter(i => i.remaining_qty > 0);

    if (remainingItems.length === 0) {
      alert('All approved quantities for this RTV have already been dispatched.');
      return;
    }

    window.State.showModal({
      title: `🚚 Physical Dispatch & Delivery Challan: ${r.rtv_number}`,
      maxWidth: '720px',
      contentHtml: `
        <form id="dispatch-form" onsubmit="window.ReturnsModule.handlePostDispatch(event, '${id}')">
          <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px; padding: 10px 14px; margin-bottom: 14px; font-size: 12px;">
            <b>Stock & Financial Impact Notice:</b> Posting dispatch reduces physical stock from warehouse and debits <b>Purchase Return Clearing / Return-in-Transit</b> ledger.
          </div>

          <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 14px;">
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">Transporter Name <span style="color:red;">*</span></label>
              <input type="text" id="disp-transporter" class="form-control" value="VRL Logistics Ltd." style="height: 36px;" required />
            </div>
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">Vehicle Number <span style="color:red;">*</span></label>
              <input type="text" id="disp-vehicle" class="form-control" value="MH 12 QX 4521" style="height: 36px;" required />
            </div>
          </div>

          <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 14px;">
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">LR / Bilty / Tracking #</label>
              <input type="text" id="disp-lr" class="form-control" value="LR-2026-8819" style="height: 36px;" />
            </div>
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">Driver Name & Contact</label>
              <input type="text" id="disp-driver" class="form-control" value="Suresh Patil (+91 98220 12345)" style="height: 36px;" />
            </div>
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">e-Way Bill Number</label>
              <input type="text" id="disp-eway" class="form-control" placeholder="Required if > ₹50,000" style="height: 36px;" />
            </div>
          </div>

          <div style="font-size: 13px; font-weight: 700; margin-bottom: 8px;">Quantities to Dispatch in this Shipment:</div>
          <table class="data-table" style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px;">
            <thead>
              <tr style="background: var(--surface-secondary, #f8fafc); border-bottom: 1px solid var(--border-color);">
                <th style="padding: 6px 10px; text-align: left;">Item Code</th>
                <th style="padding: 6px 10px; text-align: left;">Batch #</th>
                <th style="padding: 6px 10px; text-align: right;">Remaining Approved</th>
                <th style="padding: 6px 10px; text-align: right; width: 120px;">Dispatch Qty *</th>
              </tr>
            </thead>
            <tbody>
              ${remainingItems.map((it, idx) => `
                <tr style="border-bottom: 1px solid var(--border-color);">
                  <td style="padding: 6px 10px;"><b>${it.item_code}</b></td>
                  <td style="padding: 6px 10px;" class="cell-mono">${it.batch_number || '-'}</td>
                  <td style="padding: 6px 10px; text-align: right; font-weight: 600;">${it.remaining_qty} ${it.uom}</td>
                  <td style="padding: 6px 10px; text-align: right;">
                    <input 
                      type="number" 
                      id="disp-qty-${it.item_id}" 
                      class="form-control" 
                      style="width: 90px; text-align: right; height: 30px; font-weight: 700;" 
                      value="${it.remaining_qty}" 
                      min="1" 
                      max="${it.remaining_qty}" 
                      required 
                    />
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Confirm Physical Dispatch & Print Challan →</button>
          </div>
        </form>
      `
    });
  },

  async handlePostDispatch(e, id) {
    e.preventDefault();
    const r = this.currentRtv;
    if (!r) return;

    const transporter = document.getElementById('disp-transporter')?.value;
    const vehicle = document.getElementById('disp-vehicle')?.value;
    const lr = document.getElementById('disp-lr')?.value;
    const driver = document.getElementById('disp-driver')?.value;
    const eway = document.getElementById('disp-eway')?.value;

    const dispatchItems = (r.items || []).map(it => {
      const inputEl = document.getElementById(`disp-qty-${it.item_id}`);
      return {
        item_id: it.item_id,
        dispatch_qty: inputEl ? Number(inputEl.value) : 0
      };
    }).filter(d => d.dispatch_qty > 0);

    try {
      const res = await fetch(`/api/rtv/${id}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transporter_name: transporter,
          vehicle_no: vehicle,
          lr_tracking_no: lr,
          driver_name: driver,
          eway_bill_no: eway,
          dispatch_items: dispatchItems,
          dispatched_by: window.State?.currentUser?.name || 'Dispatch Officer'
        })
      });

      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Dispatch failed.');
        return;
      }

      window.State.closeModal();
      window.State.showToast(data.message);
      await this.showDetailsModal(id);
      await this.render();

      // Trigger Delivery Challan Print
      if (data.challan_number) {
        setTimeout(() => this.printDeliveryChallanByNumber(data.challan_number, r), 300);
      }
    } catch (err) {
      alert('Error: ' + err.message);
    }
  },

  // =========================================================================
  // 5. VENDOR ACKNOWLEDGMENT & INSPECTION MODALS
  // =========================================================================
  showAcknowledgeModal(id) {
    const pod = prompt('Enter Vendor Delivery Receipt / Proof of Delivery (POD) reference #:');
    if (!pod || pod.trim().length === 0) return;

    fetch(`/api/rtv/${id}/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        acknowledgement_ref: pod,
        acknowledged_by: window.State?.currentUser?.name || 'Logistics'
      })
    }).then(r => r.json()).then(data => {
      window.State.showToast(data.message || 'Vendor acknowledgement recorded.');
      this.showDetailsModal(id);
      this.render();
    }).catch(e => alert(e.message));
  },

  showInspectModal(id) {
    const r = this.currentRtv;
    if (!r) return;

    window.State.showModal({
      title: `🔬 Record Vendor Inspection & Accepted Quantities`,
      maxWidth: '720px',
      contentHtml: `
        <form id="inspect-form" onsubmit="window.ReturnsModule.handlePostInspect(event, '${id}')">
          <div style="background: #f8fafc; border: 1px solid var(--border-color); border-radius: 6px; padding: 10px 14px; margin-bottom: 14px; font-size: 12px;">
            <b>Segregation of Duties Notice:</b> Vendor inspection must be confirmed by <b>Purchase Executive</b>. Accepted quantities will become eligible for Credit Note or Replacement.
          </div>

          <table class="data-table" style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px;">
            <thead>
              <tr style="background: var(--surface-secondary, #f8fafc); border-bottom: 1px solid var(--border-color);">
                <th style="padding: 6px 10px; text-align: left;">Item Code</th>
                <th style="padding: 6px 10px; text-align: right;">Dispatched Qty</th>
                <th style="padding: 6px 10px; text-align: right; width: 110px;">Accepted Qty *</th>
                <th style="padding: 6px 10px; text-align: right; width: 110px;">Rejected Qty</th>
                <th style="padding: 6px 10px; text-align: left; width: 140px;">Rejected Disposition</th>
              </tr>
            </thead>
            <tbody>
              ${(r.items || []).map((it, idx) => `
                <tr style="border-bottom: 1px solid var(--border-color);">
                  <td style="padding: 6px 10px;"><b>${it.item_code}</b></td>
                  <td style="padding: 6px 10px; text-align: right; font-weight: 600;">${it.dispatched_qty || it.return_qty}</td>
                  <td style="padding: 6px 10px; text-align: right;">
                    <input 
                      type="number" 
                      id="insp-acc-${it.id}" 
                      class="form-control" 
                      style="width: 80px; text-align: right; height: 30px; font-weight: 700; color: green;" 
                      value="${it.dispatched_qty || it.return_qty}" 
                      min="0" 
                      max="${it.dispatched_qty || it.return_qty}" 
                      oninput="document.getElementById('insp-rej-${it.id}').value = Math.max(0, ${it.dispatched_qty || it.return_qty} - Number(this.value));"
                      required 
                    />
                  </td>
                  <td style="padding: 6px 10px; text-align: right;">
                    <input 
                      type="number" 
                      id="insp-rej-${it.id}" 
                      class="form-control" 
                      style="width: 80px; text-align: right; height: 30px; font-weight: 700; color: red;" 
                      value="0" 
                      min="0" 
                      max="${it.dispatched_qty || it.return_qty}" 
                      required 
                    />
                  </td>
                  <td style="padding: 6px 10px;">
                    <select id="insp-disp-${it.id}" class="form-control" style="font-size: 11px; height: 30px;">
                      <option value="NONE">None (All Accepted)</option>
                      <option value="HELD_BY_VENDOR">Held by Vendor</option>
                      <option value="RETURNING">Returning to Store</option>
                      <option value="DISPOSED_BY_VENDOR">Disposed by Vendor</option>
                      <option value="DISPUTED">In Dispute</option>
                    </select>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Confirm Inspection Outcome →</button>
          </div>
        </form>
      `
    });
  },

  async handlePostInspect(e, id) {
    e.preventDefault();
    const r = this.currentRtv;
    if (!r) return;

    const inspectionLines = (r.items || []).map(it => {
      const accEl = document.getElementById(`insp-acc-${it.id}`);
      const rejEl = document.getElementById(`insp-rej-${it.id}`);
      const dispEl = document.getElementById(`insp-disp-${it.id}`);

      return {
        item_id: it.id,
        accepted_qty: accEl ? Number(accEl.value) : 0,
        rejected_qty: rejEl ? Number(rejEl.value) : 0,
        rejected_goods_status: dispEl ? dispEl.value : 'NONE'
      };
    });

    try {
      const res = await fetch(`/api/rtv/${id}/inspect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inspection_lines: inspectionLines,
          inspector_name: window.State?.currentUser?.name || 'Purchase Executive',
          inspector_role: 'PURCHASE_EXECUTIVE',
          dispatched_by: (r.dispatches && r.dispatches[0]) ? r.dispatches[0].dispatched_by : null
        })
      });

      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Inspection recording failed.');
        return;
      }

      window.State.closeModal();
      window.State.showToast(data.message);
      await this.showDetailsModal(id);
      await this.render();
    } catch (err) {
      alert('Error: ' + err.message);
    }
  },

  // =========================================================================
  // 6. SETTLEMENT RECORDING & FORCE-CLOSE
  // =========================================================================
  showSettleModal(id) {
    const r = this.currentRtv;
    if (!r) return;

    const remainingBal = Number(r.clearing_account_balance || r.grand_total_value || 0);

    window.State.showModal({
      title: `💳 Record Vendor Settlement: ${r.rtv_number}`,
      maxWidth: '680px',
      contentHtml: `
        <form id="settle-form" onsubmit="window.ReturnsModule.handlePostSettle(event, '${id}')">
          <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; padding: 10px 14px; margin-bottom: 14px; font-size: 12px;">
            <b>Return-in-Transit Balance Remaining:</b> ₹${remainingBal.toFixed(2)}. Recording settlement reduces this balance and clears vendor receivable.
          </div>

          <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 14px;">
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">Settlement Basis <span style="color:red;">*</span></label>
              <select id="settle-type" class="form-control" style="height: 36px;" required>
                <option value="CREDIT_NOTE" selected>Vendor Credit Note (Tax Invoice Deduction)</option>
                <option value="REPLACEMENT_GRN">Replacement GRN (FOC Restock at Original Cost)</option>
                <option value="BANK_REFUND">Bank Refund (Direct NEFT/RTGS Transfer)</option>
                <option value="OFFSET_PAYABLE">Offset Against Open Vendor Invoices</option>
              </select>
            </div>
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">Document / Reference # <span style="color:red;">*</span></label>
              <input type="text" id="settle-doc-no" class="form-control" placeholder="e.g. CN-VEND-2026-901" style="height: 36px;" required />
            </div>
          </div>

          <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 14px;">
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">Settlement Date <span style="color:red;">*</span></label>
              <input type="date" id="settle-date" class="form-control" value="${new Date().toISOString().split('T')[0]}" style="height: 36px;" required />
            </div>
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">Settled Amount (₹) <span style="color:red;">*</span></label>
              <input type="number" id="settle-amount" class="form-control" value="${remainingBal.toFixed(2)}" step="0.01" style="height: 36px; font-weight: 700; color: green;" required />
            </div>
            <div>
              <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">Restocking / Variance Fee (₹)</label>
              <input type="number" id="settle-variance" class="form-control" value="0.00" step="0.01" style="height: 36px;" />
            </div>
          </div>

          <div style="margin-bottom: 16px;">
            <label style="font-size: 12px; font-weight: 600; margin-bottom: 4px; display: block;">Settlement Notes / Bank Reference</label>
            <input type="text" id="settle-notes" class="form-control" placeholder="e.g. Adjusted against Invoice INV-4512 or UTR # 428172917" style="height: 36px;" />
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Settlement & Reconcile Clearing →</button>
          </div>
        </form>
      `
    });
  },

  async handlePostSettle(e, id) {
    e.preventDefault();
    const type = document.getElementById('settle-type')?.value;
    const docNo = document.getElementById('settle-doc-no')?.value;
    const date = document.getElementById('settle-date')?.value;
    const amount = Number(document.getElementById('settle-amount')?.value || 0);
    const variance = Number(document.getElementById('settle-variance')?.value || 0);
    const notes = document.getElementById('settle-notes')?.value;

    try {
      const res = await fetch(`/api/rtv/${id}/settle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settlement_type: type,
          settlement_doc_no: docNo,
          settlement_date: date,
          settled_amount: amount,
          variance_amount: variance,
          variance_reason: variance > 0 ? 'Restocking fee / Freight deduction' : null,
          notes: notes,
          recorded_by: window.State?.currentUser?.name || 'Accounts Officer'
        })
      });

      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Settlement failed.');
        return;
      }

      window.State.closeModal();
      window.State.showToast(data.message);
      await this.showDetailsModal(id);
      await this.render();
    } catch (err) {
      alert('Error: ' + err.message);
    }
  },

  showForceCloseModal(id) {
    const r = this.currentRtv;
    if (!r) return;

    const unrecovered = Number(r.clearing_account_balance || 0);
    const reason = prompt(`Authorize Force-Close / Stock Loss Write-Off for unrecovered balance ₹${unrecovered.toFixed(2)}?\nPlease enter mandatory justification:`);
    if (!reason || reason.trim().length < 10) {
      alert('A detailed explanation (minimum 10 characters) is required to authorize write-off.');
      return;
    }

    fetch(`/api/rtv/${id}/force-close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        force_close_reason: reason,
        closed_by: window.State?.currentUser?.name || 'General Manager'
      })
    }).then(r => r.json()).then(data => {
      window.State.showToast(data.message || 'RTV force-closed.');
      this.showDetailsModal(id);
      this.render();
    }).catch(e => alert(e.message));
  },

  // =========================================================================
  // 7. PRINT LAYOUTS: DELIVERY CHALLAN & RTV DEBIT VOUCHER
  // =========================================================================
  async printDeliveryChallan(dispatchId) {
    const r = this.currentRtv;
    if (!r) return;
    const d = (r.dispatches || []).find(disp => disp.id === dispatchId) || r.dispatches[0];
    if (!d) return;

    let isDuplicate = Number(d.print_count || 0) >= 1;
    try {
      const res = await fetch(`/api/rtv/dispatches/${d.id}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printed_by: window.State?.currentUser?.name || 'User' })
      });
      if (res.ok) {
        const pData = await res.json();
        isDuplicate = !!pData.is_duplicate;
        d.print_count = pData.print_count;
      }
    } catch (e) {}

    this.printDeliveryChallanByNumber(d.challan_number, r, d, isDuplicate);
  },

  printDeliveryChallanByNumber(challanNo, r, dispatchObj = null, isDuplicate = false) {
    const d = dispatchObj || (r.dispatches || []).find(x => x.challan_number === challanNo) || {};
    const items = r.items || [];

    const printWin = window.open('', '_blank');
    if (!printWin) {
      alert('Please allow popups to view printable delivery challan.');
      return;
    }

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Delivery Challan - ${challanNo}${isDuplicate ? ' (DUPLICATE)' : ''}</title>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 20px; color: #1e293b; position: relative; }
          .dup-watermark { position: fixed; top: 42%; left: 50%; transform: translate(-50%, -50%) rotate(-30deg); font-size: 92px; font-weight: 900; color: rgba(239, 68, 68, 0.14); pointer-events: none; z-index: 0; letter-spacing: 8px; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; position: relative; z-index: 1; }
          .title { font-size: 20px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; }
          .subtitle { font-size: 13px; color: #64748b; }
          .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; font-size: 12px; }
          .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; }
          .box-title { font-weight: 700; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px; }
          th, td { border: 1px solid #cbd5e1; padding: 8px 10px; }
          th { background: #f8fafc; font-weight: 700; }
          .text-right { text-align: right; }
          .sign-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 40px; text-align: center; font-size: 12px; }
          .sign-line { border-top: 1px solid #0f172a; margin-top: 40px; padding-top: 4px; font-weight: 600; }
          @media print { body { margin: 0; } }
        </style>
      </head>
      <body>
        ${isDuplicate ? '<div class="dup-watermark">DUPLICATE</div>' : ''}
        <div class="header">
          <div class="title">MAULI TWO-WHEELER AUTOMOBILES & WORKSHOP</div>
          <div class="subtitle">Authorized Multi-Brand 2-Wheeler Service, Spares & Warranty Center</div>
          <div style="font-size: 11px; margin-top: 2px;">Shop #4-5, Pune-Nashik Highway, Chakan, Pune - 410501 | GSTIN: 27AABCM1234F1Z8</div>
          <div style="margin-top: 8px; font-size: 16px; font-weight: 800; text-decoration: underline;">RETURN TO VENDOR (RTV) DELIVERY CHALLAN</div>
        </div>

        <div class="grid">
          <div class="box">
            <div class="box-title">CHALLAN & RTV DETAILS</div>
            <div><b>Challan Number:</b> ${challanNo}</div>
            <div><b>Challan Date:</b> ${new Date().toLocaleDateString('en-GB')}</div>
            <div><b>RTV Request #:</b> ${r.rtv_number}</div>
            <div><b>Vendor RMA #:</b> ${r.vendor_rma_number || 'N/A'}</div>
            <div><b>Original Ref:</b> ${r.grn_number || r.job_card_no || 'Direct'}</div>
          </div>

          <div class="box">
            <div class="box-title">CONSIGNEE / VENDOR DETAILS</div>
            <div><b>Supplier Name:</b> ${r.supplier_name}</div>
            <div><b>Supplier Code:</b> ${r.supplier_id}</div>
            <div><b>Transporter:</b> ${d.transporter_name || 'VRL Logistics Ltd.'}</div>
            <div><b>Vehicle Number:</b> ${d.vehicle_no || '-'}</div>
            <div><b>e-Way Bill #:</b> ${d.eway_bill_no || 'N/A'}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Material SKU & Description</th>
              <th>Batch / Lot #</th>
              <th class="text-right">Quantity</th>
              <th>UOM</th>
              <th class="text-right">Unit Rate (₹)</th>
              <th class="text-right">Taxable (₹)</th>
              <th class="text-right">GST %</th>
              <th class="text-right">Total (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${items.map((it, idx) => `
              <tr>
                <td style="text-align: center;">${idx + 1}</td>
                <td><b>${it.item_code}</b> - ${it.item_name}</td>
                <td>${it.batch_number || '-'}</td>
                <td class="text-right"><b>${it.dispatched_qty || it.return_qty}</b></td>
                <td>${it.uom}</td>
                <td class="text-right">${Number(it.unit_cost_rate).toFixed(2)}</td>
                <td class="text-right">${Number(it.taxable_amount).toFixed(2)}</td>
                <td class="text-right">${it.gst_rate}%</td>
                <td class="text-right"><b>${Number(it.total_amount).toFixed(2)}</b></td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr>
              <th colspan="3" class="text-right">TOTAL:</th>
              <th class="text-right">${d.dispatched_qty || r.total_return_qty} Units</th>
              <th colspan="4" class="text-right">CONSIGNMENT VALUE:</th>
              <th class="text-right">₹${Number(d.dispatched_value || r.grand_total_value).toFixed(2)}</th>
            </tr>
          </tfoot>
        </table>

        <div style="font-size: 11px; color: #475569; border: 1px dashed #cbd5e1; padding: 8px 12px; margin-bottom: 20px;">
          <b>Statutory Declaration:</b> Goods mentioned above are being returned to supplier against purchase return / warranty replacement / defect under Rule 55 of CGST Rules 2017 (Not a Sale). Delivery Challan issued for transportation purpose only.
        </div>

        <div class="sign-grid">
          <div>
            <div class="sign-line">Prepared By (Storekeeper)</div>
          </div>
          <div>
            <div class="sign-line">Verified & Dispatched By</div>
          </div>
          <div>
            <div class="sign-line">Receiver / Transporter Sign</div>
          </div>
        </div>
      </body>
      </html>
    `;

    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => printWin.print(), 250);
  },

  printRtvVoucher(id) {
    const r = (this.rtvList || []).find(x => x.id === id) || this.currentRtv;
    if (!r) return;

    const printWin = window.open('', '_blank');
    if (!printWin) {
      alert('Please allow popups to view printable RTV voucher.');
      return;
    }

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>RTV Voucher - ${r.rtv_number}</title>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 20px; color: #1e293b; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
          .title { font-size: 20px; font-weight: 800; text-transform: uppercase; }
          .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; margin-bottom: 14px; font-size: 12px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px; }
          th, td { border: 1px solid #cbd5e1; padding: 8px 10px; }
          th { background: #f8fafc; font-weight: 700; }
          .text-right { text-align: right; }
          .sign-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 40px; text-align: center; font-size: 12px; }
          .sign-line { border-top: 1px solid #0f172a; margin-top: 40px; padding-top: 4px; font-weight: 600; }
        </style>
      </head>
      <body>
        ${isDuplicate ? '<div class="dup-watermark">DUPLICATE</div>' : ''}
        <div class="header">
          <div class="title">RETURN TO VENDOR (RTV) AUDITED VOUCHER</div>
          <div style="font-size: 13px; color: #64748b; margin-top: 2px;">Mauli Two-Wheeler Workshop & Automobile Spare Parts</div>
          <div style="margin-top: 6px; font-size: 14px; font-weight: 700;">VOUCHER #: ${r.rtv_number} (${r.status})</div>
        </div>

        <div class="box">
          <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px;">
            <div><b>Supplier:</b> ${r.supplier_name}</div>
            <div><b>RTV Date:</b> ${new Date(r.rtv_date).toLocaleDateString('en-GB')}</div>
            <div><b>Reference:</b> ${r.grn_number || r.job_card_no || 'Direct'}${r.invoice_no ? ` (Inv: ${r.invoice_no})` : ''}</div>
            <div><b>Vendor RMA #:</b> ${r.vendor_rma_number || 'None'}</div>
            <div><b>Settlement Basis:</b> ${(r.expected_settlement_basis || '').replace(/_/g, ' ')}</div>
            <div><b>Reason:</b> ${(r.reason_category || '').replace(/_/g, ' ')}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Material SKU</th>
              <th>Batch #</th>
              <th class="text-right">Qty</th>
              <th class="text-right">Unit Cost (₹)</th>
              <th class="text-right">Taxable (₹)</th>
              <th class="text-right">GST</th>
              <th class="text-right">Total (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${(r.items || []).map((it, idx) => `
              <tr>
                <td style="text-align: center;">${idx + 1}</td>
                <td><b>${it.item_code}</b> - ${it.item_name}</td>
                <td>${it.batch_number || '-'}</td>
                <td class="text-right"><b>${it.return_qty} ${it.uom}</b></td>
                <td class="text-right">${Number(it.unit_cost_rate).toFixed(2)}</td>
                <td class="text-right">${Number(it.taxable_amount).toFixed(2)}</td>
                <td class="text-right">${it.gst_rate}%</td>
                <td class="text-right"><b>${Number(it.total_amount).toFixed(2)}</b></td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr>
              <th colspan="3" class="text-right">GRAND TOTAL VALUATION:</th>
              <th class="text-right">${r.total_return_qty} Units</th>
              <th colspan="3" class="text-right">TOTAL:</th>
              <th class="text-right">₹${Number(r.grand_total_value).toFixed(2)}</th>
            </tr>
          </tfoot>
        </table>

        <div class="box">
          <b>Audit Remarks / Root Cause:</b><br>
          <div style="margin-top: 4px; color: #475569;">${r.remarks || 'No remarks recorded.'}</div>
        </div>

        <div class="sign-grid">
          <div><div class="sign-line">Created By: ${r.created_by || 'Storekeeper'}</div></div>
          <div><div class="sign-line">Approved By: ${r.approved_by || 'Pending'}</div></div>
          <div><div class="sign-line">Accounts / Financial Settlement</div></div>
        </div>
      </body>
      </html>
    `;

    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => printWin.print(), 250);
  },

  exportCsv() {
    const list = this.rtvList || [];
    if (list.length === 0) {
      alert('No RTV records to export.');
      return;
    }

    const headers = ['RTV Number', 'Date', 'Supplier', 'Reference Type', 'Ref Number', 'Invoice Number', 'RMA Number', 'Total Qty', 'Grand Total Value', 'In-Transit Balance', 'Status'];
    const rows = list.map(r => [
      `"${r.rtv_number}"`,
      `"${r.rtv_date}"`,
      `"${r.supplier_name}"`,
      `"${r.reference_type}"`,
      `"${r.grn_number || r.job_card_no || ''}"`,
      `"${r.invoice_no || ''}"`,
      `"${r.vendor_rma_number || ''}"`,
      r.total_return_qty || 0,
      r.grand_total_value || 0,
      r.clearing_account_balance || 0,
      `"${r.status}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `RTV_Register_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
};
