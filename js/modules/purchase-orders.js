/* ==========================================================================
   ENTERPRISE ISCM - STAGE 3: PURCHASE ORDERS (PO)
   Vendor Selection, Tax Calculations, Formal PO Approval & Inward Linking
   ========================================================================== */

window.PurchaseOrdersModule = {
  search: '',
  statusFilter: 'ALL',
  fromDate: undefined,
  toDate: undefined,
  pendingPrForConversion: null,
  editingPoId: null,
  poMode: 'WITHOUT_PR', // 'WITH_PR' | 'WITHOUT_PR'
  selectedPrId: '',
  approvedPrs: [],
  poItemsDraft: [],

  getTodayDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  getRecordDate(item) {
    if (!item) return '';
    const raw = item.order_date || item.date || item.created_at || item.createdAt;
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
    if (window.PaginationHelper) window.PaginationHelper.reset('purchase-orders');
    this.render();
  },

  setToDate(val) {
    this.toDate = val || '';
    if (window.PaginationHelper) window.PaginationHelper.reset('purchase-orders');
    this.render();
  },

  render(container) {
    if (container) this.container = container;
    const target = this.container || document.getElementById('view-container') || document.getElementById('main-content');
    if (!target) return;

    const plantId = window.State.currentPlantId;
    const allPos = window.DB.getAll('purchaseOrders').filter(p => {
      if (!window.DB.isPlantActive(p.plant_id)) return false;
      return plantId === 'ALL' || p.plant_id === plantId;
    });

    if (this.fromDate === undefined) {
      this.fromDate = this.getTodayDate();
    }
    if (this.toDate === undefined) {
      this.toDate = this.getTodayDate();
    }
    const fromDate = this.fromDate === 'ALL' ? '' : (this.fromDate || '');
    const toDate = this.toDate === 'ALL' ? '' : (this.toDate || '');

    const searchLower = (this.search || '').toLowerCase().trim();
    const filtered = allPos.filter(po => {
      if (this.statusFilter !== 'ALL' && po.status !== this.statusFilter) return false;

      const recDate = this.getRecordDate(po);
      if (fromDate && (!recDate || recDate < fromDate)) return false;
      if (toDate && (!recDate || recDate > toDate)) return false;

      if (searchLower) {
        const supplier = window.DB.getById('suppliers', po.supplier_id);
        const corpus = `${po.po_number || ''} ${supplier?.name || ''} ${supplier?.city || ''} ${po.incoterms || ''}`.toLowerCase();
        if (!corpus.includes(searchLower)) return false;
      }
      return true;
    });

    const paged = (typeof window !== 'undefined' && window.PaginationHelper)
      ? window.PaginationHelper.paginate(filtered, 'purchase-orders')
      : { items: filtered, totalRecords: filtered.length, totalPages: 1, currentPage: 1, pageSize: 10 };

    target.innerHTML = `
      <div class="content-card" style="margin-top: 0; border-top: none; border-top-left-radius: 0; border-top-right-radius: 0;">
        <!-- Master Header: Title, Controls, Search & Filter -->
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 16px; border-bottom: 1px solid var(--border-subtle); margin: 0;">
          <div>
            <div style="font-size: 15px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
              <span>Purchase Orders (PO) Register</span>
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <!-- Date Range Filter (From Date & To Date) -->
            <div style="display: flex; align-items: center; gap: 6px;">
              <div style="display: flex; align-items: center; gap: 4px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 2px 6px;">
                <span style="font-size: 11px; color: var(--text-muted); font-weight: 500;">From:</span>
                <input 
                  type="date" 
                  id="po-from-date" 
                  class="form-control form-control-sm" 
                  style="width: 125px; height: 28px; font-size: 11.5px; padding: 2px 4px; border: none; background: transparent; color: var(--text-primary);" 
                  value="${fromDate}" 
                  title="From Date (Default: Today)" 
                  onchange="window.PurchaseOrdersModule.setFromDate(this.value)"
                />
              </div>
              <div style="display: flex; align-items: center; gap: 4px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 2px 6px;">
                <span style="font-size: 11px; color: var(--text-muted); font-weight: 500;">To:</span>
                <input 
                  type="date" 
                  id="po-to-date" 
                  class="form-control form-control-sm" 
                  style="width: 125px; height: 28px; font-size: 11.5px; padding: 2px 4px; border: none; background: transparent; color: var(--text-primary);" 
                  value="${toDate}" 
                  title="To Date (Default: Today)" 
                  onchange="window.PurchaseOrdersModule.setToDate(this.value)"
                />
              </div>
            </div>

            <select id="po-status-filter" class="form-control form-control-sm" style="width: auto; min-width: 140px;" onchange="window.PurchaseOrdersModule.onStatusFilterChange(this.value)">
              <option value="ALL" ${this.statusFilter === 'ALL' ? 'selected' : ''}>All Status</option>
              <option value="APPROVED" ${this.statusFilter === 'APPROVED' ? 'selected' : ''}>Approved / Open</option>
              <option value="PARTIALLY_RECEIVED" ${this.statusFilter === 'PARTIALLY_RECEIVED' ? 'selected' : ''}>Partially Received</option>
              <option value="FULLY_RECEIVED" ${this.statusFilter === 'FULLY_RECEIVED' ? 'selected' : ''}>Fully Received</option>
              <option value="PENDING_APPROVAL" ${this.statusFilter === 'PENDING_APPROVAL' ? 'selected' : ''}>Pending Approval</option>
              <option value="DRAFT" ${this.statusFilter === 'DRAFT' ? 'selected' : ''}>Draft</option>
              <option value="CANCELLED" ${this.statusFilter === 'CANCELLED' ? 'selected' : ''}>Cancelled (Deleted)</option>
            </select>

            <!-- Search Input -->
            <div style="position: relative; min-width: 180px; max-width: 230px;">
              <span style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); font-size: 12px; color: var(--text-muted); pointer-events: none;">🔍</span>
              <input 
                type="text" 
                id="po-search" 
                class="form-control form-control-sm" 
                style="padding-left: 32px !important; padding-right: 28px !important;" 
                placeholder="Search PO #, supplier..." 
                value="${this.search || ''}" 
                oninput="window.PurchaseOrdersModule.onSearchInput(this.value)" 
                onkeydown="if(event.key==='Enter') window.PurchaseOrdersModule.filterTable()"
              />
              ${this.search ? `
                <button type="button" onclick="window.PurchaseOrdersModule.onSearchInput(''); window.PurchaseOrdersModule.filterTable();" style="position: absolute; right: 8px; top: 50%; transform: translateY(-50%); background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 12px;" title="Clear search">✕</button>
              ` : ''}
            </div>

            <button class="btn btn-primary btn-sm" onclick="window.PurchaseOrdersModule.showCreateModal()" style="display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
              <span>+ New Purchase Order</span>
            </button>
          </div>
        </div>

        <div class="table-responsive">
          <table class="data-table" id="po-table">
            <thead>
              <tr>
                <th>PO Number</th>
                <th>Supplier / Vendor</th>
                <th>Order Date</th>
                <th>Expected Delivery</th>
                <th>Incoterms</th>
                <th class="text-right">Total Amount (₹)</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${paged.items.length === 0 ? `
                <tr><td colspan="8" style="text-align:center; padding:35px; color:var(--text-muted);">
                  <div style="font-size: 26px; margin-bottom: 6px;">📅</div>
                  <div style="font-size: 13.5px; font-weight: 600; color: var(--text-primary); margin-bottom: 4px;">
                    No Purchase Orders found ${(fromDate || toDate) ? `for ${fromDate === toDate ? `today (${fromDate})` : `date range ${fromDate} to ${toDate}`}` : 'matching current criteria'}.
                  </div>
                  <div style="font-size: 12px; color: var(--text-muted);">
                    ${allPos.length > 0 ? `There are ${allPos.length} PO records on other dates. Adjust From/To date filter to view them.` : 'You can create a new PO using the "+ New Purchase Order" button.'}
                  </div>
                </td></tr>
              ` : paged.items.map(po => {
                const supplier = window.DB.getById('suppliers', po.supplier_id);
                return `
                  <tr data-status="${po.status}">
                    <td class="cell-mono cell-strong">
                      <a href="javascript:void(0)" onclick="window.PurchaseOrdersModule.viewPO('${po.id}')" style="color:var(--primary-300); text-decoration:none;">
                        ${po.po_number}
                      </a>
                    </td>
                    <td class="cell-strong">
                      ${supplier ? supplier.name : 'Vendor'}<br>
                      <span style="font-size:11px; color:var(--text-muted);">${supplier ? `⭐ ${supplier.rating} | ${supplier.city}` : ''}</span>
                    </td>
                    <td>${window.formatDate(po.order_date)}</td>
                    <td>${window.formatDate(po.expected_delivery)}</td>
                    <td><span class="status-pill status-draft">${po.incoterms || 'FOR'}</span></td>
                    <td class="cell-num" style="font-size:14px; font-weight:800; color:var(--text-primary);">
                      ₹${Number(po.total_amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </td>
                    <td>
                      <span class="status-pill ${
                        po.status === 'FULLY_RECEIVED' ? 'status-approved' :
                        po.status === 'PARTIALLY_RECEIVED' ? 'status-in-transit' :
                        po.status === 'APPROVED' ? 'status-completed' :
                        po.status === 'PENDING_APPROVAL' ? 'status-pending' :
                        po.status === 'CANCELLED' ? 'badge-danger' : 'status-draft'
                      }">
                        ${po.status}
                      </span>
                    </td>
                    <td>
                      <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                        <button class="btn btn-secondary btn-sm" onclick="window.PurchaseOrdersModule.viewPO('${po.id}')">
                          View
                        </button>
                        ${['DRAFT', 'PENDING_APPROVAL'].includes(po.status) ? `
                          <button class="btn btn-outline btn-sm" onclick="window.PurchaseOrdersModule.editPO('${po.id}')">
                            Edit
                          </button>
                        ` : ''}
                        <button class="btn btn-secondary btn-sm" onclick="window.PurchaseOrdersModule.printPO('${po.id}')" title="Print Purchase Order">
                          🖨️ Print
                        </button>
                        ${po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED' ? `
                          <button class="btn btn-primary btn-sm" onclick="window.GoodsReceiptModule.createGRNFromPO('${po.id}')">
                            Inward (GRN) →
                          </button>
                        ` : ''}
                        ${po.status === 'PENDING_APPROVAL' ? `
                          <button class="btn btn-success btn-sm" onclick="window.PurchaseOrdersModule.approvePO('${po.id}')">
                            Approve
                          </button>
                        ` : ''}
                        ${(this.canDeletePO() && ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(po.status) && !this.hasLinkedGRN(po)) ? `
                          <button class="btn btn-danger btn-sm" onclick="window.PurchaseOrdersModule.deletePO('${po.id}')" title="Soft Delete PO">
                            🗑️ Delete
                          </button>
                        ` : ''}
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        ${(typeof window !== 'undefined' && window.PaginationHelper) ? window.PaginationHelper.render({
          key: 'purchase-orders',
          pagination: paged,
          onPageChange: 'window.PurchaseOrdersModule.setPage',
          onPageSizeChange: 'window.PurchaseOrdersModule.setPageSize'
        }) : ''}
      </div>
    `;

    if (this.pendingPrForConversion) {
      const prToOpen = this.pendingPrForConversion;
      this.pendingPrForConversion = null;
      setTimeout(() => this.showCreateModal(prToOpen), 60);
    }
  },

  onSearchInput(val) {
    this.search = val;
  },

  onStatusFilterChange(val) {
    this.statusFilter = val;
    if (window.PaginationHelper) window.PaginationHelper.reset('purchase-orders');
    this.render();
  },

  setPage(page) {
    if (window.PaginationHelper) window.PaginationHelper.setPage('purchase-orders', page);
    this.render();
  },

  setPageSize(size) {
    if (window.PaginationHelper) window.PaginationHelper.setPageSize('purchase-orders', size);
    this.render();
  },

  filterTable() {
    this.search = document.getElementById('po-search')?.value || '';
    this.statusFilter = document.getElementById('po-status-filter')?.value || 'ALL';
    if (window.PaginationHelper) window.PaginationHelper.reset('purchase-orders');
    this.render();
  },

  viewPO(poId) {
    const po = window.DB.getById('purchaseOrders', poId);
    if (!po) return;

    const supplier = window.DB.getById('suppliers', po.supplier_id);
    const plant = window.DB.getById('plants', po.plant_id);
    const facId = po.plant_id || 'PLANT-01';

    // Check Document Print Configuration Master if configured for facility
    if (window.DocPrintConfigModule && typeof window.DocPrintConfigModule.generatePrintHtml === 'function') {
      const configuredHtml = window.DocPrintConfigModule.generatePrintHtml('PO', facId, po);
      if (configuredHtml) {
        window.State.showModal({
          title: `Purchase Order: ${po.po_number}`,
          maxWidth: '100%',
          isFullScreen: true,
          contentHtml: `
            <div id="printable-po-view">
              ${configuredHtml}
            </div>
          `,
          footerHtml: `
            <button class="btn btn-secondary" onclick="window.PurchaseOrdersModule.printPO('${po.id}')">Print / Export PDF</button>
            <button class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
            ${po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED' ? `
              <button class="btn btn-primary" onclick="window.State.closeModal(); window.GoodsReceiptModule.createGRNFromPO('${po.id}')">
                Create Goods Receipt Note (GRN) →
              </button>
            ` : ''}
          `
        });
        return;
      }
    }

    window.State.showModal({
      title: `Purchase Order: ${po.po_number}`,
      maxWidth: '100%',
      isFullScreen: true,
      contentHtml: `
        <div id="printable-po-view" style="display:flex; flex-direction:column; gap:20px;">
          <!-- Enterprise Header -->
          <div style="display:flex; justify-content:space-between; align-items:flex-start; border-bottom:1px solid var(--border-medium); padding-bottom:16px;">
            <div>
              <h2 style="color:var(--text-primary); font-size:20px; font-weight:800;">Apex Industrial & Automotive Dynamics Ltd.</h2>
              <div style="font-size:12px; color:var(--text-muted);">
                Plant: ${plant?.name || 'Pune Unit'}<br>
                GSTIN: 27AABCA1234F1Z5 | CIN: L29100MH2012PLC889012
              </div>
            </div>
            <div style="text-align:right;">
              <div class="cell-mono" style="font-size:18px; font-weight:800; color:var(--primary-400);">${po.po_number}</div>
              <div style="font-size:12px; color:var(--text-secondary);">Date: ${window.formatDate(po.order_date)}</div>
              <span class="status-pill status-approved" style="margin-top:6px;">${po.status}</span>
            </div>
          </div>

          <!-- Parties Grid -->
          <div style="display:grid; grid-template-columns: 1fr 1fr; gap:20px; background:var(--bg-surface); padding:16px; border-radius:var(--radius-md);">
            <div>
              <span style="font-size:11px; text-transform:uppercase; color:var(--text-muted); font-weight:700;">Vendor / Supplier:</span>
              <div style="font-size:14px; font-weight:700; color:var(--text-primary); margin:4px 0;">${supplier?.name}</div>
              <div style="font-size:12px; color:var(--text-secondary);">
                Contact: ${supplier?.contact || 'Sales Team'}<br>
                Email: ${supplier?.email} | Phone: ${supplier?.phone}<br>
                City: ${supplier?.city}
              </div>
            </div>
            <div>
              <span style="font-size:11px; text-transform:uppercase; color:var(--text-muted); font-weight:700;">Delivery & Commercial Terms:</span>
              <div style="font-size:12px; color:var(--text-secondary); margin-top:4px;">
                <b>Expected Delivery:</b> ${po.expected_delivery}<br>
                <b>Payment Terms:</b> ${po.payment_terms || 'Net 30 Days'}<br>
                <b>Incoterms:</b> ${po.incoterms || 'FOR Destination'}<br>
                <b>Approved By:</b> ${po.approved_by || 'Sunil Deshmukh (VP Operations)'}
              </div>
            </div>
          </div>

          <!-- Items Table -->
          <div>
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Item Code</th>
                  <th>Description</th>
                  <th class="text-center">Batch / Lot #</th>
                  <th class="text-right">Ordered Qty</th>
                  <th class="text-right">Received</th>
                  <th class="text-right">Unit Rate</th>
                  <th class="text-right">GST %</th>
                  <th class="text-right">Total Amount</th>
                </tr>
              </thead>
              <tbody>
                ${(po.items || []).map((item, idx) => {
                  const itemObj = window.DB.getById('items', item.item_id);
                  return `
                    <tr>
                      <td>${idx + 1}</td>
                      <td class="cell-mono">${itemObj?.code || item.item_id}</td>
                      <td class="cell-strong">${itemObj?.name || 'Material Item'}</td>
                      <td class="cell-mono font-bold" style="text-align: center; color: var(--accent-300); font-size: 11.5px;">${item.batch_number || item.batch_no || (item.received_qty > 0 ? 'See GRN' : 'Pending Inward')}</td>
                      <td class="cell-num">${item.ordered_qty} ${item.uom}</td>
                      <td class="cell-num" style="color:var(--color-success);">${item.received_qty || 0}</td>
                      <td class="cell-num">₹${Number(item.unit_price).toLocaleString('en-IN')}</td>
                      <td class="cell-num">${item.tax_pct !== undefined ? item.tax_pct : 0}%</td>
                      <td class="cell-num">₹${Number(item.total).toLocaleString('en-IN')}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
              <tfoot>
                <tr>
                  <td colspan="8" style="text-align:right; font-weight:700; color:var(--text-muted);">Subtotal:</td>
                  <td class="cell-num">₹${Number(po.subtotal || po.total_amount).toLocaleString('en-IN')}</td>
                </tr>
                <tr>
                  <td colspan="8" style="text-align:right; font-weight:700; color:var(--text-muted);">Taxes (GST ${po.tax_pct !== undefined ? po.tax_pct : ((window.DB && typeof window.DB.getDefaultTax === 'function') ? window.DB.getDefaultTax().rate : 0)}%):</td>
                  <td class="cell-num">₹${Number(po.tax_amount || po.total_amount * 0.153).toLocaleString('en-IN')}</td>
                </tr>
                <tr style="border-top:2px solid var(--border-medium); font-size:15px;">
                  <td colspan="8" style="text-align:right; font-weight:800; color:var(--text-primary);">Grand Total:</td>
                  <td class="cell-num" style="font-weight:800; color:var(--primary-300);">₹${Number(po.total_amount).toLocaleString('en-IN')}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-secondary" onclick="window.PurchaseOrdersModule.printPO('${po.id}')">Print / Export PDF</button>
        <button class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
        ${po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED' ? `
          <button class="btn btn-primary" onclick="window.State.closeModal(); window.GoodsReceiptModule.createGRNFromPO('${po.id}')">
            Create Goods Receipt Note (GRN) →
          </button>
        ` : ''}
      `
    });
  },

  printPO(poId) {
    const po = window.DB.getById('purchaseOrders', poId);
    if (!po) return;
    const facId = po.plant_id || 'PLANT-01';
    if (window.DocPrintConfigModule && typeof window.DocPrintConfigModule.printConfiguredDocument === 'function') {
      const printed = window.DocPrintConfigModule.printConfiguredDocument('PO', facId, po);
      if (printed) return;
    }
    window.print();
  },

  hasLinkedGRN(po) {
    if (!po) return false;
    const items = Array.isArray(po.items) ? po.items : [];
    if (items.some(it => Number(it.received_qty || 0) > 0)) return true;
    const grns = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('goodsReceipts') || []) : [];
    return grns.some(g => g && g.status !== 'CANCELLED' && (
      (g.po_id && g.po_id === po.id) ||
      (g.po_number && po.po_number && g.po_number === po.po_number)
    ));
  },

  canDeletePO() {
    if (window.State && typeof window.State.hasPermission === 'function') {
      return window.State.hasPermission('ORDERS', 'DELETE') || window.State.hasPermission('PO_VIEW', 'DELETE');
    }
    return true;
  },

  approvePO(poId) {
    const po = window.DB.getById('purchaseOrders', poId);
    if (!po) return;
    if (po.status !== 'PENDING_APPROVAL') {
      window.State.showToast(`PO ${po.po_number} is already ${po.status}.`, 'warning');
      return;
    }
    const approver = (window.State && window.State.currentUser)
      ? `${window.State.currentUser.name || window.State.currentUser.username} (${window.State.currentUser.role || 'Manager'})`
      : 'Manager';
    window.DB.update('purchaseOrders', po.id, {
      status: 'APPROVED',
      approved_by: approver,
      approved_at: new Date().toISOString()
    });
    window.DB.logAudit('APPROVE_PO', 'PROCUREMENT', po.po_number, `Approved PO ${po.po_number} by ${approver}.`);
    window.State.showToast(`Purchase Order ${po.po_number} approved! Ready for GRN inwarding.`, 'success');
    this.render();
  },

  editPO(poId) {
    const po = window.DB.getById('purchaseOrders', poId);
    if (!po) return;
    if (!['DRAFT', 'PENDING_APPROVAL'].includes(po.status)) {
      window.State.showToast(`Cannot edit PO ${po.po_number} after approval (${po.status}).`, 'warning');
      return;
    }
    this.showCreateModal(null, po);
  },

  async deletePO(poId) {
    if (!this.canDeletePO()) {
      window.State.showToast('Access Denied: Your role does not have permission to delete Purchase Orders.', 'danger');
      return;
    }
    const po = window.DB.getById('purchaseOrders', poId);
    if (!po) return;
    if (this.hasLinkedGRN(po) || ['PARTIALLY_RECEIVED', 'FULLY_RECEIVED'].includes(po.status)) {
      window.State.showToast(`Cannot delete PO ${po.po_number}: GRN has already been received against it.`, 'warning');
      return;
    }
    if (!confirm(`Are you sure you want to delete Purchase Order ${po.po_number}? It will be marked as Cancelled in the audit trail.`)) {
      return;
    }

    const deletedBy = (window.State && window.State.currentUser && (window.State.currentUser.name || window.State.currentUser.username)) || 'Authorized User';
    window.DB.update('purchaseOrders', po.id, {
      status: 'CANCELLED',
      deleted_by: deletedBy,
      deleted_at: new Date().toISOString()
    });

    if (po.pr_id || po.pr_number) {
      try {
        await fetch(`/api/purchase-requisitions/${encodeURIComponent(po.pr_id || po.pr_number)}/reopen-approved`, { method: 'POST' });
      } catch (_) {}
    }

    window.DB.logAudit('DELETE_PO', 'PROCUREMENT', po.po_number, `Soft-deleted PO ${po.po_number} (marked CANCELLED) by ${deletedBy}.`);
    window.State.showToast(`Purchase Order ${po.po_number} deleted (marked Cancelled).`, 'info');
    this.render();
  },

  getItemGstRate(itemObj) {
    const defaultTax = (window.DB && typeof window.DB.getDefaultTax === 'function')
      ? (window.DB.getDefaultTax() || { rate: 18 })
      : { rate: 18 };
    if (itemObj && itemObj.gst_rate_pct !== undefined && itemObj.gst_rate_pct !== null) {
      return Number(itemObj.gst_rate_pct);
    }
    return Number(defaultTax.rate) || 18;
  },

  getItemStock(itemId, storeId) {
    const bals = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('inventoryBalances') || []) : [];
    return bals
      .filter(b => b.item_id === itemId && (!storeId || b.warehouse_id === storeId))
      .reduce((s, b) => s + Number(b.available !== undefined ? b.available : (b.quantity_on_hand || 0)), 0);
  },

  async fetchApprovedPRs() {
    try {
      const res = await fetch('/api/purchase-requisitions?status=APPROVED');
      if (res.ok) {
        const data = await res.json();
        this.approvedPrs = Array.isArray(data) ? data : [];
        return this.approvedPrs;
      }
    } catch (_) {}
    return this.approvedPrs || [];
  },

  async showCreateModal(preloadedPr = null, editingPo = null) {
    const suppliers = window.DB.getAll('suppliers') || [];
    const activePlants = window.DB.getActivePlants();
    const defaultPlantId = (editingPo && editingPo.plant_id)
      || (preloadedPr && preloadedPr.plant_id)
      || ((window.State.currentPlantId !== 'ALL' && window.DB.isPlantActive(window.State.currentPlantId))
        ? window.State.currentPlantId
        : (activePlants[0]?.id || 'PLANT-01'));

    await this.fetchApprovedPRs();
    if (preloadedPr && !this.approvedPrs.some(p => p.id === preloadedPr.id)) {
      this.approvedPrs.unshift(preloadedPr);
    }

    this.editingPoId = editingPo ? editingPo.id : null;
    this.poMode = editingPo ? (editingPo.po_type || (editingPo.pr_id ? 'WITH_PR' : 'WITHOUT_PR')) : (preloadedPr ? 'WITH_PR' : 'WITHOUT_PR');
    this.selectedPrId = editingPo ? (editingPo.pr_id || '') : (preloadedPr ? preloadedPr.id : '');

    const rawItems = window.DB.getItemsForFacility(defaultPlantId).filter(i => i.item_type !== 'FINISHED_GOODS');
    const seenItemKeys = new Set();
    const items = rawItems.filter(i => {
      const k = String(i.code || i.id || '').trim().toLowerCase();
      if (!k || seenItemKeys.has(k)) return false;
      seenItemKeys.add(k);
      return true;
    });

    const plantStores = (window.DB.getWarehousesByPlant ? window.DB.getWarehousesByPlant(defaultPlantId) : (window.DB.getAll('warehouses') || []))
      .filter(w => w.is_active !== false && w.status !== 'Inactive');
    const defaultStore = (editingPo && editingPo.warehouse_id && plantStores.find(w => w.id === editingPo.warehouse_id))
      || (preloadedPr && preloadedPr.warehouse_id && plantStores.find(w => w.id === preloadedPr.warehouse_id))
      || plantStores.find(w => w.warehouse_type === 'MAIN_STORE' || w.store_type === 'Main Store')
      || plantStores[0]
      || null;
    const defaultStoreId = defaultStore ? defaultStore.id : '';

    const txRule = (window.DB && typeof window.DB.getStoreTransactionRule === 'function')
      ? window.DB.getStoreTransactionRule(defaultStoreId, 'PURCHASE_ORDERS')
      : { min_qty: 1, max_qty: 999, allow_decimal: false, decimal_places: 2, step: '1' };

    this.poItemsDraft = [];
    if (editingPo && Array.isArray(editingPo.items) && editingPo.items.length > 0) {
      this.poItemsDraft = editingPo.items.map((it, idx) => {
        const itemObj = window.DB.getById('items', it.item_id);
        const qty = Number(it.ordered_qty || it.qty || 1);
        const rate = Number(it.unit_price || 0);
        const disc = Number(it.discount_amount || 0);
        const gst = Number(it.tax_pct !== undefined ? it.tax_pct : this.getItemGstRate(itemObj));
        const row = {
          id: Date.now() + idx,
          item_id: it.item_id,
          category: itemObj ? (itemObj.item_category || itemObj.category || '—') : '—',
          uom: it.uom || (itemObj ? itemObj.base_uom : 'NOS'),
          qty,
          unit_price: rate,
          gross_amount: 0,
          discount_amount: disc,
          gst_pct: gst,
          taxable_amount: 0,
          tax_amount: 0,
          net_amount: 0
        };
        this.recalcRow(row);
        return row;
      });
    } else if (preloadedPr && Array.isArray(preloadedPr.items) && preloadedPr.items.length > 0) {
      this.loadItemsFromPR(preloadedPr);
    } else if (items[0]) {
      const price = Number(items[0].purchase_price || items[0].standard_cost || items[0].last_purchase_price || 100);
      const gst = this.getItemGstRate(items[0]);
      const qty = Math.max(txRule.min_qty || 1, 1);
      const gross = Number((qty * price).toFixed(2));
      const taxAmt = Number((gross * gst / 100).toFixed(2));
      this.poItemsDraft.push({
        id: Date.now(),
        item_id: items[0].id,
        category: items[0].item_category || items[0].category || '—',
        uom: items[0].base_uom || 'NOS',
        qty,
        unit_price: price,
        gross_amount: gross,
        discount_amount: 0,
        gst_pct: gst,
        taxable_amount: gross,
        tax_amount: taxAmt,
        net_amount: Number((gross + taxAmt).toFixed(2))
      });
    }

    const defaultDelivDate = (editingPo && editingPo.expected_delivery)
      ? String(editingPo.expected_delivery).split('T')[0]
      : ((preloadedPr && preloadedPr.required_date)
        ? String(preloadedPr.required_date).split('T')[0]
        : new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]);

    const suggestedSupId = (editingPo && editingPo.supplier_id)
      || (preloadedPr && Array.isArray(preloadedPr.items) && preloadedPr.items.find(x => x.suggested_supplier_id)?.suggested_supplier_id)
      || (suppliers[0]?.id || '');

    window.State.showModal({
      title: editingPo ? `✏️ Edit Purchase Order — ${editingPo.po_number}` : '➕ Purchase Order Creation',
      maxWidth: '100%',
      isFullScreen: true,
      contentHtml: `
        <form id="create-po-form" style="display:flex; flex-direction:column; flex:1; min-height:100%; gap:10px;" onsubmit="event.preventDefault(); window.PurchaseOrdersModule.submitDirectPO('PENDING_APPROVAL');">

          <!-- Header Card Matching GRN 2-Row Layout -->
          <div style="display:grid; grid-template-columns:repeat(5, 1fr); gap:8px 12px; background:var(--bg-surface-elevated, rgba(255,255,255,0.03)); border:1px solid var(--border-color); border-radius:8px; padding:10px 14px;">

            <!-- Row 1 -->
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">PR (Purchase Request) <span class="required" style="color:var(--color-danger);">*</span></label>
              <select id="po-mode-select" class="form-control" style="height:30px; font-size:11.5px; font-weight:600;" onchange="window.PurchaseOrdersModule.switchPoMode(this.value)">
                <option value="WITHOUT_PR" ${this.poMode === 'WITHOUT_PR' ? 'selected' : ''}>Without PR (Direct PO)</option>
                <option value="WITH_PR" ${this.poMode === 'WITH_PR' ? 'selected' : ''}>With PR</option>
              </select>
            </div>

            <div class="form-group" id="po-pr-select-wrap" style="margin-bottom:0; display:${this.poMode === 'WITH_PR' ? 'block' : 'none'};">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">Select Approved PR # <span class="required" style="color:var(--color-danger);">*</span></label>
              <select id="po-pr-select" class="form-control" style="height:30px; font-size:11.5px;" onchange="window.PurchaseOrdersModule.onSelectPR(this.value)">
                <option value="">-- Select Approved PR --</option>
                ${(this.approvedPrs || []).map(pr => `<option value="${pr.id}" ${pr.id === this.selectedPrId ? 'selected' : ''}>${pr.pr_number} (${(pr.items || []).length} items)</option>`).join('')}
              </select>
            </div>

            <div class="form-group" id="po-supplier-wrap" style="margin-bottom:0; grid-column:${this.poMode === 'WITH_PR' ? 'span 2' : 'span 2'};">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">Supplier / Vendor <span class="required" style="color:var(--color-danger);">*</span></label>
              <select id="new-po-supplier" class="form-control" style="height:30px; font-size:11.5px;" required>
                ${suppliers.map(s => `<option value="${s.id}" ${s.id === suggestedSupId ? 'selected' : ''}>${s.name} (⭐ ${s.rating || '4.5'})</option>`).join('')}
              </select>
            </div>

            <div class="form-group" style="margin-bottom:0; grid-column:${this.poMode === 'WITH_PR' ? 'span 1' : 'span 2'};">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">Purchase Purpose</label>
              <select id="new-po-purpose" class="form-control" style="height:30px; font-size:11.5px;">
                <option value="REGULAR_REPLENISHMENT">Regular Stock Replenishment</option>
                <option value="URGENT_WORKSHOP">Urgent Workshop Requirement</option>
                <option value="SPECIAL_CUSTOMER_ORDER">Special Customer Order</option>
                <option value="WORKSHOP_CONSUMABLES">Workshop Consumables</option>
                <option value="OTHER">Other</option>
              </select>
            </div>

            <!-- Row 2 -->
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">Facility <span class="required" style="color:var(--color-danger);">*</span></label>
              <select id="new-po-plant" class="form-control" style="height:30px; font-size:11.5px;" onchange="window.PurchaseOrdersModule.onPlantChange(this.value)" required>
                ${activePlants.map(p => `<option value="${p.id}" ${p.id === defaultPlantId ? 'selected' : ''}>${p.name}</option>`).join('')}
              </select>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">Target Store / Warehouse <span class="required" style="color:var(--color-danger);">*</span></label>
              <select id="new-po-store" class="form-control" style="height:30px; font-size:11.5px;" onchange="window.PurchaseOrdersModule.onStoreChange(this.value)" required>
                ${plantStores.map(s => `<option value="${s.id}" ${s.id === defaultStoreId ? 'selected' : ''}>${s.name} (${s.code || s.id})</option>`).join('')}
              </select>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">Expected Delivery Date <span class="required" style="color:var(--color-danger);">*</span></label>
              <input type="date" id="new-po-delivery-date" class="form-control" value="${defaultDelivDate}" style="height:30px; font-size:11.5px;" required />
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">Incoterms &amp; Payment Terms</label>
              <div style="display:flex; gap:4px;">
                <select id="new-po-incoterms" class="form-control" style="height:30px; font-size:11px; flex:1;">
                  <option value="FOR Destination">FOR Dest.</option>
                  <option value="EXW Facility">EXW</option>
                  <option value="FOB">FOB</option>
                  <option value="CIF">CIF</option>
                </select>
                <select id="new-po-terms" class="form-control" style="height:30px; font-size:11px; flex:1;">
                  <option value="Net 30 Days">Net 30 Days</option>
                  <option value="Net 45 Days">Net 45 Days</option>
                  <option value="Net 60 Days">Net 60 Days</option>
                  <option value="Advance against PI">Advance PI</option>
                </select>
              </div>
            </div>

            <div class="form-group" style="margin-bottom:0; position:relative;">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">Search &amp; Add Item</label>
              <input type="text" id="po-item-search-input" class="form-control" placeholder="-- Select Item --" autocomplete="off" style="height:30px; font-size:11.5px;" oninput="window.PurchaseOrdersModule.onItemSearchInput(this.value)" onfocus="window.PurchaseOrdersModule.onItemSearchInput(this.value)" />
              <div id="po-item-search-results" style="display:none; position:absolute; top:calc(100% + 2px); right:0; min-width:360px; max-width:90vw; max-height:260px; overflow-y:auto; background:var(--bg-surface, #1e293b); border:1px solid var(--border-color); border-radius:6px; box-shadow:0 10px 25px rgba(0,0,0,0.3); z-index:1060;"></div>
            </div>
          </div>

          <div id="po-qty-rule-hint" style="font-size:11px; color:var(--text-muted); display:flex; justify-content:space-between; align-items:center;">
            <span>Store PO Limit: Min ${txRule.min_qty} &bull; Max ${txRule.max_qty} &bull; ${txRule.allow_decimal ? `Up to ${txRule.decimal_places} decimal(s)` : 'Whole numbers only'}</span>
            <span style="color:var(--text-secondary);">Batch / Lot #, Expiry &amp; Target Bin are captured at GRN inwarding.</span>
          </div>

          <!-- 13-Column GRN-Style Line-Item Table -->
          <div style="border:1px solid var(--border-color); border-radius:8px; background:var(--bg-surface, rgba(255,255,255,0.02)); overflow:hidden; flex:1; display:flex; flex-direction:column; min-height:220px;">
            <div class="table-responsive" style="flex:1; overflow-y:auto;">
              <table class="data-table" id="po-items-table">
                <thead>
                  <tr>
                    <th style="width:45px;">Sr. No.</th>
                    <th style="min-width:190px;">Item (Code &amp; Name) <span class="required" style="color:var(--color-danger, #ef4444);">*</span></th>
                    <th>Category</th>
                    <th style="width:60px;">UOM</th>
                    <th style="width:85px;">Order Qty <span class="required" style="color:var(--color-danger, #ef4444);">*</span></th>
                    <th style="width:95px;">Unit Rate (₹)</th>
                    <th style="width:95px;" class="text-right">Gross Amount (₹)</th>
                    <th style="width:90px;">Discount Amount (₹)</th>
                    <th style="width:80px;" class="text-center">GST %</th>
                    <th style="width:95px;" class="text-right">Taxable Amount (₹)</th>
                    <th style="width:95px;" class="text-right">Tax Amount (₹)</th>
                    <th style="width:95px;" class="text-right">Net Amount (₹)</th>
                    <th style="width:35px; text-align:center;"></th>
                  </tr>
                </thead>
                <tbody id="po-items-tbody">
                  ${this.renderPoTableRows()}
                </tbody>
                <tfoot>
                  <tr style="background:var(--bg-surface-elevated, rgba(255,255,255,0.03)); font-weight:700;">
                    <td colspan="4" style="text-align:right; color:var(--text-muted);">Totals:</td>
                    <td id="po-total-qty" class="cell-num" style="text-align:right;">0</td>
                    <td></td>
                    <td id="po-total-gross" class="text-right cell-num">₹0.00</td>
                    <td id="po-total-discount" class="text-right cell-num">₹0.00</td>
                    <td></td>
                    <td id="po-total-taxable" class="text-right cell-num">₹0.00</td>
                    <td id="po-total-tax" class="text-right cell-num">₹0.00</td>
                    <td id="po-total-net" class="text-right cell-num" style="color:var(--primary-300);">₹0.00</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <!-- Footer Remarks + Save Draft / Submit for Approval -->
          <div style="margin-top:auto; border-top:1px solid var(--border-color); padding-top:10px; display:flex; justify-content:space-between; align-items:flex-end; gap:16px; flex-wrap:wrap;">
            <div style="flex:1; min-width:240px;">
              <label class="form-label" style="font-size:10px; font-weight:600; margin-bottom:2px;">Remarks / Notes</label>
              <input type="text" id="new-po-remarks" class="form-control" placeholder="e.g. Urgent two-wheeler service spare parts order" value="${editingPo ? (editingPo.remarks || '').replace(/"/g, '&quot;') : (preloadedPr ? `Created from ${preloadedPr.pr_number}` : '')}" style="height:30px; font-size:11.5px;" />
            </div>
            <div style="display:flex; gap:8px; flex-shrink:0;">
              <button type="button" class="btn btn-outline" onclick="window.State.closeModal()">Cancel</button>
              <button type="button" class="btn btn-secondary" onclick="window.PurchaseOrdersModule.submitDirectPO('DRAFT')">Save as Draft</button>
              <button type="submit" class="btn btn-primary" style="font-weight:700;">Submit for Approval</button>
            </div>
          </div>
        </form>
      `
    });
    this.updatePoTotalsDisplay();
  },

  loadItemsFromPR(pr) {
    if (!pr || !Array.isArray(pr.items)) return;
    this.poItemsDraft = pr.items.map((it, idx) => {
      const itemObj = window.DB.getById('items', it.item_id) || (window.DB.getAll('items') || []).find(i => i.code === it.item_code);
      const qty = Number(it.quantity || 1);
      const rate = Number(it.estimated_rate || itemObj?.purchase_price || itemObj?.standard_cost || 100);
      const gst = this.getItemGstRate(itemObj);
      const gross = Number((qty * rate).toFixed(2));
      const taxAmt = Number((gross * gst / 100).toFixed(2));
      return {
        id: Date.now() + idx,
        item_id: itemObj ? itemObj.id : it.item_id,
        category: itemObj ? (itemObj.item_category || itemObj.category || '—') : '—',
        uom: it.uom || (itemObj ? itemObj.base_uom : 'NOS'),
        qty,
        unit_price: rate,
        gross_amount: gross,
        discount_amount: 0,
        gst_pct: gst,
        taxable_amount: gross,
        tax_amount: taxAmt,
        net_amount: Number((gross + taxAmt).toFixed(2))
      };
    });
  },

  switchPoMode(mode) {
    this.poMode = mode;
    const prWrap = document.getElementById('po-pr-select-wrap');
    if (prWrap) prWrap.style.display = mode === 'WITH_PR' ? 'block' : 'none';
    if (mode === 'WITHOUT_PR') {
      this.selectedPrId = '';
    }
  },

  onSelectPR(prId) {
    this.selectedPrId = prId || '';
    const pr = (this.approvedPrs || []).find(p => p.id === prId);
    if (!pr) return;

    const plantEl = document.getElementById('new-po-plant');
    if (plantEl && pr.plant_id) {
      plantEl.value = pr.plant_id;
      this.onPlantChange(pr.plant_id, false);
    }
    const storeEl = document.getElementById('new-po-store');
    if (storeEl && pr.warehouse_id) {
      storeEl.value = pr.warehouse_id;
    }
    const delivEl = document.getElementById('new-po-delivery-date');
    if (delivEl && pr.required_date) {
      delivEl.value = String(pr.required_date).split('T')[0];
    }
    const remEl = document.getElementById('new-po-remarks');
    if (remEl) {
      remEl.value = `Created from ${pr.pr_number}${pr.justification ? ' — ' + pr.justification : ''}`;
    }
    this.loadItemsFromPR(pr);
    this.refreshPoTable();
  },

  onItemSearchInput(val) {
    const box = document.getElementById('po-item-search-results');
    if (!box) return;
    const plantId = document.getElementById('new-po-plant')?.value || 'PLANT-01';
    const storeId = document.getElementById('new-po-store')?.value || '';
    const items = window.DB.getItemsForFacility(plantId).filter(i => i.item_type !== 'FINISHED_GOODS');
    const q = (val || '').trim().toLowerCase();
    const matched = items.filter(i => !q || (i.code || '').toLowerCase().includes(q) || (i.name || '').toLowerCase().includes(q)).slice(0, 25);

    box.style.display = 'block';
    box.innerHTML = matched.length === 0
      ? '<div style="padding:10px; font-size:12px; color:var(--text-muted);">No matching items</div>'
      : matched.map(it => {
          const stk = this.getItemStock(it.id, storeId);
          return `
            <div style="padding:8px 10px; cursor:pointer; border-bottom:1px solid var(--border-subtle); font-size:12px; display:flex; justify-content:space-between;" onclick="window.PurchaseOrdersModule.addItemFromSearch('${it.id}')">
              <div><strong class="cell-mono">${it.code}</strong> - ${it.name}</div>
              <span class="cell-mono" style="color:var(--text-muted);">Stk: ${stk}</span>
            </div>
          `;
        }).join('');
  },

  addItemFromSearch(itemId) {
    const box = document.getElementById('po-item-search-results');
    if (box) box.style.display = 'none';
    const inp = document.getElementById('po-item-search-input');
    if (inp) inp.value = '';

    const item = window.DB.getById('items', itemId);
    if (!item) return;
    const existing = this.poItemsDraft.find(r => r.item_id === item.id);
    if (existing) {
      existing.qty = Number(existing.qty || 0) + 1;
      this.recalcRow(existing);
    } else {
      const price = Number(item.purchase_price || item.standard_cost || item.last_purchase_price || 100);
      const gst = this.getItemGstRate(item);
      const row = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        item_id: item.id,
        category: item.item_category || item.category || '—',
        uom: item.base_uom || 'NOS',
        qty: 1,
        unit_price: price,
        gross_amount: price,
        discount_amount: 0,
        gst_pct: gst,
        taxable_amount: price,
        tax_amount: Number((price * gst / 100).toFixed(2)),
        net_amount: Number((price + (price * gst / 100)).toFixed(2))
      };
      this.poItemsDraft.push(row);
    }
    this.refreshPoTable();
  },

  recalcRow(row) {
    row.gross_amount = Number((Number(row.qty || 0) * Number(row.unit_price || 0)).toFixed(2));
    row.discount_amount = Math.min(row.gross_amount, Math.max(0, Number(row.discount_amount || 0)));
    row.taxable_amount = Number(Math.max(0, row.gross_amount - row.discount_amount).toFixed(2));
    row.tax_amount = Number((row.taxable_amount * (Number(row.gst_pct || 0) / 100)).toFixed(2));
    row.net_amount = Number((row.taxable_amount + row.tax_amount).toFixed(2));
  },

  updatePoRowField(rowId, field, val) {
    const row = this.poItemsDraft.find(r => r.id === rowId);
    if (!row) return;
    if (field === 'item_id') {
      const item = window.DB.getById('items', val);
      if (item) {
        row.item_id = item.id;
        row.category = item.item_category || item.category || '—';
        row.uom = item.base_uom || 'NOS';
        row.unit_price = Number(item.purchase_price || item.standard_cost || 100);
        row.gst_pct = this.getItemGstRate(item);
        this.recalcRow(row);
      }
      this.refreshPoTable();
      return;
    }
    row[field] = Math.max(0, Number(val) || 0);
    this.recalcRow(row);

    const gEl = document.getElementById(`po-gross-${rowId}`);
    const tEl = document.getElementById(`po-taxable-${rowId}`);
    const txEl = document.getElementById(`po-tax-${rowId}`);
    const nEl = document.getElementById(`po-net-${rowId}`);
    if (gEl) gEl.innerText = `₹${row.gross_amount.toFixed(2)}`;
    if (tEl) tEl.innerText = `₹${row.taxable_amount.toFixed(2)}`;
    if (txEl) txEl.innerText = `₹${row.tax_amount.toFixed(2)}`;
    if (nEl) nEl.innerText = `₹${row.net_amount.toFixed(2)}`;
    this.updatePoTotalsDisplay();
  },

  removePoRow(rowId) {
    this.poItemsDraft = this.poItemsDraft.filter(r => r.id !== rowId);
    this.refreshPoTable();
  },

  refreshPoTable() {
    const tbody = document.getElementById('po-items-tbody');
    if (tbody) tbody.innerHTML = this.renderPoTableRows();
    this.updatePoTotalsDisplay();
  },

  renderPoTableRows() {
    const plantId = document.getElementById('new-po-plant')?.value || (window.State.currentPlantId !== 'ALL' ? window.State.currentPlantId : 'PLANT-01');
    const items = window.DB.getItemsForFacility(plantId).filter(i => i.item_type !== 'FINISHED_GOODS');

    if (!this.poItemsDraft || this.poItemsDraft.length === 0) {
      return `<tr><td colspan="13" style="text-align:center; padding:18px; color:var(--text-muted);">Use "Search &amp; Add Item" above or select an Approved PR to add items.</td></tr>`;
    }

    return this.poItemsDraft.map((row, idx) => `
      <tr class="po-line-row" data-row-id="${row.id}">
        <td class="cell-mono">${idx + 1}</td>
        <td>
          <select class="form-control form-control-sm po-item-select" onchange="window.PurchaseOrdersModule.updatePoRowField(${row.id}, 'item_id', this.value)">
            ${items.map(i => `<option value="${i.id}" ${i.id === row.item_id ? 'selected' : ''}>${i.code} - ${i.name}</option>`).join('')}
          </select>
        </td>
        <td style="font-size:11.5px; color:var(--text-secondary);">${row.category || '—'}</td>
        <td style="font-size:11.5px;">${row.uom || 'NOS'}</td>
        <td><input type="number" class="form-control form-control-sm po-qty-input cell-mono" min="1" step="any" value="${row.qty}" oninput="window.PurchaseOrdersModule.updatePoRowField(${row.id}, 'qty', this.value)" required /></td>
        <td><input type="number" class="form-control form-control-sm po-rate-input cell-mono" min="0" step="0.01" value="${row.unit_price}" oninput="window.PurchaseOrdersModule.updatePoRowField(${row.id}, 'unit_price', this.value)" required /></td>
        <td id="po-gross-${row.id}" class="text-right cell-mono">₹${Number(row.gross_amount || 0).toFixed(2)}</td>
        <td><input type="number" class="form-control form-control-sm cell-mono" min="0" step="0.01" value="${row.discount_amount || 0}" oninput="window.PurchaseOrdersModule.updatePoRowField(${row.id}, 'discount_amount', this.value)" /></td>
        <td>
          <select class="form-control form-control-sm" onchange="window.PurchaseOrdersModule.updatePoRowField(${row.id}, 'gst_pct', this.value)">
            ${[0, 5, 12, 18, 28].map(r => `<option value="${r}" ${Number(row.gst_pct) === r ? 'selected' : ''}>${r}%</option>`).join('')}
          </select>
        </td>
        <td id="po-taxable-${row.id}" class="text-right cell-mono">₹${Number(row.taxable_amount || 0).toFixed(2)}</td>
        <td id="po-tax-${row.id}" class="text-right cell-mono">₹${Number(row.tax_amount || 0).toFixed(2)}</td>
        <td id="po-net-${row.id}" class="text-right cell-mono" style="font-weight:700;">₹${Number(row.net_amount || 0).toFixed(2)}</td>
        <td class="text-center"><button type="button" class="btn btn-danger btn-sm" style="padding:2px 7px;" onclick="window.PurchaseOrdersModule.removePoRow(${row.id})">✕</button></td>
      </tr>
    `).join('');
  },

  updatePoTotalsDisplay() {
    let tQty = 0, tGross = 0, tDisc = 0, tTaxable = 0, tTax = 0, tNet = 0;
    this.poItemsDraft.forEach(r => {
      tQty += Number(r.qty || 0);
      tGross += Number(r.gross_amount || 0);
      tDisc += Number(r.discount_amount || 0);
      tTaxable += Number(r.taxable_amount || 0);
      tTax += Number(r.tax_amount || 0);
      tNet += Number(r.net_amount || 0);
    });
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
    set('po-total-qty', tQty);
    set('po-total-gross', `₹${tGross.toFixed(2)}`);
    set('po-total-discount', `₹${tDisc.toFixed(2)}`);
    set('po-total-taxable', `₹${tTaxable.toFixed(2)}`);
    set('po-total-tax', `₹${tTax.toFixed(2)}`);
    set('po-total-net', `₹${tNet.toFixed(2)}`);
  },

  onPlantChange(plantId, refreshTable = true) {
    const storeSel = document.getElementById('new-po-store');
    if (storeSel) {
      const plantStores = (window.DB.getWarehousesByPlant ? window.DB.getWarehousesByPlant(plantId) : (window.DB.getAll('warehouses') || []))
        .filter(w => w.is_active !== false && w.status !== 'Inactive');
      const defStore = plantStores.find(w => w.warehouse_type === 'MAIN_STORE' || w.store_type === 'Main Store') || plantStores[0] || null;
      storeSel.innerHTML = plantStores.map(s => `<option value="${s.id}" ${defStore && s.id === defStore.id ? 'selected' : ''}>${s.name} (${s.code || s.id})</option>`).join('');
      this.onStoreChange(storeSel.value);
    }
    if (refreshTable) this.refreshPoTable();
  },

  onStoreChange(storeId) {
    const txRule = (window.DB && typeof window.DB.getStoreTransactionRule === 'function')
      ? window.DB.getStoreTransactionRule(storeId, 'PURCHASE_ORDERS')
      : { min_qty: 1, max_qty: 999, allow_decimal: false, decimal_places: 2, step: '1' };
    document.querySelectorAll('.po-qty-input').forEach(inp => {
      inp.min = txRule.min_qty;
      inp.max = txRule.max_qty;
      inp.step = txRule.step;
    });
    const hint = document.getElementById('po-qty-rule-hint');
    if (hint) {
      hint.innerHTML = `<span>Store PO Limit: Min ${txRule.min_qty} &bull; Max ${txRule.max_qty} &bull; ${txRule.allow_decimal ? `Up to ${txRule.decimal_places} decimal(s)` : 'Whole numbers only'}</span><span style="color:var(--text-secondary);">Batch / Lot #, Expiry &amp; Target Bin are captured at GRN inwarding.</span>`;
    }
  },

  async submitDirectPO(submitStatus = 'PENDING_APPROVAL') {
    const plantId = document.getElementById('new-po-plant')?.value || (window.DB.isPlantActive(window.State.currentPlantId) ? window.State.currentPlantId : window.DB.getActivePlants()[0]?.id);
    const storeId = document.getElementById('new-po-store')?.value || '';
    const supplierId = document.getElementById('new-po-supplier')?.value;
    const deliveryDate = document.getElementById('new-po-delivery-date')?.value;
    const incoterms = document.getElementById('new-po-incoterms')?.value || 'FOR Destination';
    const terms = document.getElementById('new-po-terms')?.value || 'Net 30 Days';
    const purpose = document.getElementById('new-po-purpose')?.value || 'REGULAR_REPLENISHMENT';
    const remarks = (document.getElementById('new-po-remarks')?.value || '').trim();

    if (this.poMode === 'WITH_PR' && !this.selectedPrId) {
      window.State.showToast('Please select an Approved Purchase Request (PR #).', 'warning');
      return;
    }
    if (!this.poItemsDraft || this.poItemsDraft.length === 0) {
      window.State.showToast('Please add at least one item to the Purchase Order.', 'warning');
      return;
    }

    for (const row of this.poItemsDraft) {
      const itemObj = window.DB.getById('items', row.item_id);
      if (storeId && window.DB && typeof window.DB.validateStoreTransactionQty === 'function') {
        const qCheck = window.DB.validateStoreTransactionQty(storeId, 'PURCHASE_ORDERS', String(row.qty), {
          label: `Order Quantity (${itemObj ? itemObj.code : 'Line Item'})`,
          uom: row.uom || 'NOS'
        });
        if (!qCheck.valid) {
          window.State.showToast(qCheck.error, 'error');
          return;
        }
      }
    }

    let grossTotal = 0, discountTotal = 0, taxableTotal = 0, totalTax = 0, grandTotal = 0;
    const poItems = this.poItemsDraft.map(row => {
      this.recalcRow(row);
      grossTotal += row.gross_amount;
      discountTotal += row.discount_amount;
      taxableTotal += row.taxable_amount;
      totalTax += row.tax_amount;
      grandTotal += row.net_amount;
      return {
        item_id: row.item_id,
        ordered_qty: Number(row.qty),
        received_qty: 0,
        uom: row.uom || 'NOS',
        unit_price: Number(row.unit_price),
        gross_amount: row.gross_amount,
        discount_amount: row.discount_amount,
        taxable_amount: row.taxable_amount,
        tax_pct: Number(row.gst_pct),
        tax_amount: row.tax_amount,
        total: row.net_amount
      };
    });

    const existingPo = this.editingPoId ? window.DB.getById('purchaseOrders', this.editingPoId) : null;
    const poNumber = existingPo ? existingPo.po_number : `PO-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`;
    const selectedPr = (this.approvedPrs || []).find(p => p.id === this.selectedPrId);
    const avgTaxPct = taxableTotal > 0 ? Math.round((totalTax / taxableTotal) * 100) : 18;
    const finalStatus = submitStatus === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL';

    const poPayload = {
      po_number: poNumber,
      po_type: this.poMode,
      pr_id: selectedPr ? selectedPr.id : (existingPo ? existingPo.pr_id : null),
      pr_number: selectedPr ? selectedPr.pr_number : (existingPo ? (existingPo.pr_number || '') : ''),
      purpose,
      remarks,
      supplier_id: supplierId,
      plant_id: plantId,
      warehouse_id: storeId || '',
      order_date: existingPo ? existingPo.order_date : new Date().toISOString().split('T')[0],
      expected_delivery: deliveryDate,
      payment_terms: terms,
      incoterms,
      gross_amount: Number(grossTotal.toFixed(2)),
      discount_total: Number(discountTotal.toFixed(2)),
      subtotal: Number(taxableTotal.toFixed(2)),
      tax_amount: Number(totalTax.toFixed(2)),
      tax_pct: avgTaxPct,
      total_amount: Number(grandTotal.toFixed(2)),
      status: finalStatus,
      items: poItems
    };

    if (existingPo) {
      window.DB.update('purchaseOrders', existingPo.id, poPayload);
      this.editingPoId = null;
      window.DB.logAudit('UPDATE_PO', 'PROCUREMENT', poNumber, `Updated PO ${poNumber} (${finalStatus}).`);
    } else {
      window.DB.insert('purchaseOrders', poPayload);
      window.DB.logAudit('CREATE_PO', 'PROCUREMENT', poNumber, `Created PO ${poNumber} (${finalStatus}) for vendor ${supplierId}.`);
    }

    if (selectedPr && finalStatus !== 'DRAFT') {
      try {
        await fetch(`/api/purchase-requisitions/${encodeURIComponent(selectedPr.id)}/mark-po-created`, { method: 'POST' });
      } catch (_) {}
    }

    window.State.closeModal();
    window.State.showToast(`Purchase Order ${poNumber} ${finalStatus === 'DRAFT' ? 'saved as Draft' : 'submitted for approval'}!`, 'success');
    window.PurchaseOrdersModule.render(document.getElementById('view-container'));
  }
};
