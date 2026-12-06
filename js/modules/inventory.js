/* ==========================================================================
   ENTERPRISE ISCM - STAGE 7: CENTRAL INVENTORY CONTROL & STOCK LEDGER
   Multi-Facility Stock on Hand, Batch/Serial Tracking & FIFO/Avg Valuation
   ========================================================================== */

window.InventoryModule = {
  search: '',
  whFilter: 'ALL',
  statusFilter: 'ALL',
  viewMode: 'ITEM', // 'ITEM' (default) or 'BATCH'

  render(container) {
    if (container) this.container = container;
    const target = this.container || document.getElementById('view-container') || document.getElementById('main-content');
    if (!target) return;

    // Auto-reconcile approved GRNs so newly approved GRN stock is immediately posted to ledger
    if (window.GoodsReceiptModule && typeof window.GoodsReceiptModule.reconcileAllApprovedGRNs === 'function') {
      try {
        window.GoodsReceiptModule.reconcileAllApprovedGRNs();
      } catch (err) {
        console.warn('[InventoryModule] Error reconciling GRN stock:', err);
      }
    }

    // Auto-deduplicate inventory balances and normalize store references
    if (window.DB && typeof window.DB.deduplicateInventoryBalances === 'function') {
      try {
        window.DB.deduplicateInventoryBalances();
      } catch (err) {
        console.warn('[InventoryModule] Error deduplicating inventory balances:', err);
      }
    }

    const plantId = window.State.currentPlantId;
    const items = window.DB.getAll('items') || [];
    const warehouses = (window.DB.getAll('warehouses') || []).filter(w => {
      if (w.status === 'Inactive') return false;
      if (w.plant_id && !window.DB.isPlantActive(w.plant_id)) return false;
      if (plantId && plantId !== 'ALL' && w.plant_id && w.plant_id !== plantId) return false;
      return true;
    });
    const validWhIds = new Set(warehouses.map(w => w.id));

    const balances = (window.DB.getAll('inventoryBalances') || []).filter(b => {
      if (b.plant_id && !window.DB.isPlantActive(b.plant_id)) return false;
      if (plantId && plantId !== 'ALL') {
        const bWh = b.warehouse_id || b.store_id;
        if (b.plant_id) {
          if (b.plant_id !== plantId) return false;
        } else if (bWh && !validWhIds.has(bWh) && !warehouses.some(w => w.code === bWh)) {
          return false;
        }
      }
      return true;
    });

    let totalVal = 0;
    let totalOnHand = 0;
    let totalAvail = 0;
    let totalTransit = 0;

    const getBatchNo = (b) => (window.DB && typeof window.DB.getBalanceBatchNumber === 'function')
      ? window.DB.getBalanceBatchNumber(b)
      : (String(b.batch_number || b.batch_no || '').trim() || 'LOT-GEN');
    const getTransit = (b) => (window.DB && typeof window.DB.getBalanceTransitQty === 'function')
      ? window.DB.getBalanceTransitQty(b)
      : Number(b.in_transit ?? b.quantity_in_transit ?? b.transit_qty ?? b.reserved ?? 0);

    balances.forEach(b => {
      totalVal += (b.on_hand || 0) * (b.valuation_rate || 0);
      totalOnHand += (b.on_hand || 0);
      totalAvail += (b.available || 0);
      totalTransit += getTransit(b);
    });

    const searchLower = (this.search || '').toLowerCase().trim();
    const filteredBalances = balances.filter(b => {
      if (this.whFilter !== 'ALL' && b.warehouse_id !== this.whFilter && b.store_id !== this.whFilter) return false;
      if (this.statusFilter !== 'ALL') {
        if (this.statusFilter === 'IN_TRANSIT' || this.statusFilter === 'RESERVED') {
          if (getTransit(b) <= 0 && b.stock_status !== 'IN_TRANSIT') return false;
        } else if ((b.stock_status || 'AVAILABLE') !== this.statusFilter) {
          return false;
        }
      }
      if (searchLower) {
        const item = window.DB.getById('items', b.item_id) || items.find(i => i.code === (b.item_code || b.item_id));
        const wh = window.DB.getById('warehouses', b.warehouse_id || b.store_id);
        const mappedBin = (typeof window.DB.resolveItemMappedBin === 'function')
          ? window.DB.resolveItemMappedBin(item || b.item_id || b.item_code, b.bin_id || b.bin_code)
          : { bin_code: (b.bin_id ? (window.DB.getById('bins', b.bin_id)?.code || b.bin_id) : '') };
        const corpus = `${item?.code || b.item_code || b.item_id || ''} ${item?.name || b.item_name || ''} ${getBatchNo(b)} ${b.serial_number || b.serial_no || ''} ${wh?.name || ''} ${wh?.code || ''} ${mappedBin.bin_code || ''}`.toLowerCase();
        if (!corpus.includes(searchLower)) return false;
      }
      return true;
    }).sort((a, b) => {
      const codeA = String(a.item_code || a.item_id || '').localeCompare(String(b.item_code || b.item_id || ''));
      if (codeA !== 0) return codeA;
      const whA = String(a.warehouse_id || a.store_id || '').localeCompare(String(b.warehouse_id || b.store_id || ''));
      if (whA !== 0) return whA;
      return getBatchNo(a).localeCompare(getBatchNo(b));
    });

    let displayRows = filteredBalances;
    if (this.viewMode !== 'BATCH') {
      const itemGroups = new Map();
      filteredBalances.forEach(b => {
        const item = window.DB.getById('items', b.item_id) || items.find(i => i.code === (b.item_code || b.item_id));
        const itemKey = String(item?.id || b.item_id || b.item_code || 'UNKNOWN');
        const wh = window.DB.getById('warehouses', b.warehouse_id || b.store_id);
        const whLabel = wh ? `${wh.name || wh.code}${wh.code ? ` (${wh.code})` : ''}` : (b.warehouse_id || b.store_id || 'Store');
        const batchNo = getBatchNo(b);
        const transitQty = getTransit(b);
        const onHand = Number(b.on_hand || 0);
        const avail = Number(b.available || 0);
        const valRate = Number(b.valuation_rate || 0);
        const lineVal = onHand * valRate;
        const st = b.stock_status || 'AVAILABLE';

        if (!itemGroups.has(itemKey)) {
          itemGroups.set(itemKey, {
            _isItemAgg: true,
            item_id: item?.id || b.item_id,
            item_code: item ? item.code : (b.item_code || b.item_id),
            item_name: item ? item.name : (b.item_name || 'Material Item'),
            base_uom: item?.base_uom || b.uom || '',
            warehouses: new Set([whLabel]),
            batches: new Set([batchNo]),
            rates: new Set([valRate]),
            statuses: new Set([st]),
            on_hand: 0,
            transit: 0,
            available: 0,
            total_value: 0,
            batch_count: 0
          });
        }
        const grp = itemGroups.get(itemKey);
        grp.warehouses.add(whLabel);
        grp.batches.add(batchNo);
        grp.rates.add(valRate);
        grp.statuses.add(st);
        grp.on_hand += onHand;
        grp.transit += transitQty;
        grp.available += avail;
        grp.total_value += lineVal;
        grp.batch_count += 1;
      });
      displayRows = Array.from(itemGroups.values()).map(g => ({
        ...g,
        valuation_rate: g.on_hand > 0 ? (g.total_value / g.on_hand) : (Array.from(g.rates)[0] || 0),
        stock_status: g.statuses.size === 1 ? Array.from(g.statuses)[0] : 'MIXED'
      }));
    }

    const paged = (typeof window !== 'undefined' && window.PaginationHelper)
      ? window.PaginationHelper.paginate(displayRows, 'inventory')
      : { items: displayRows, totalRecords: displayRows.length, totalPages: 1, currentPage: 1, pageSize: 10 };

    target.innerHTML = `
      ${window.renderInventoryLogisticsTabs ? window.renderInventoryLogisticsTabs('#/inventory') : ''}
      <div class="content-card" style="margin-top: 0; border-top: none; border-top-left-radius: 0; border-top-right-radius: 0;">
        <!-- Master Header: Title, Controls, Search & Filter -->
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 16px; border-bottom: 1px solid var(--border-subtle); margin: 0;">
          <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
            <div style="font-size: 15px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
              <span>Stock Balance</span>
            </div>
            <div style="display: inline-flex; background: var(--bg-subtle, rgba(0,0,0,0.06)); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm, 6px); padding: 2px; gap: 2px;">
              <button
                type="button"
                id="inv-view-item-btn"
                onclick="window.InventoryModule.setViewMode('ITEM')"
                style="padding: 4px 12px; font-size: 12px; font-weight: 700; border-radius: 4px; border: none; cursor: pointer; transition: all 0.15s ease; ${this.viewMode !== 'BATCH' ? 'background: var(--primary-500, #4f46e5); color: #ffffff; box-shadow: 0 1px 2px rgba(0,0,0,0.12);' : 'background: transparent; color: var(--text-secondary);'}"
              >📦 Item</button>
              <button
                type="button"
                id="inv-view-batch-btn"
                onclick="window.InventoryModule.setViewMode('BATCH')"
                style="padding: 4px 12px; font-size: 12px; font-weight: 700; border-radius: 4px; border: none; cursor: pointer; transition: all 0.15s ease; ${this.viewMode === 'BATCH' ? 'background: var(--primary-500, #4f46e5); color: #ffffff; box-shadow: 0 1px 2px rgba(0,0,0,0.12);' : 'background: transparent; color: var(--text-secondary);'}"
              >🏷️ Batch</button>
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <select id="inv-wh-filter" class="form-control form-control-sm" style="width: auto; min-width: 140px;" onchange="window.InventoryModule.onWhFilterChange(this.value)">
              <option value="ALL" ${this.whFilter === 'ALL' ? 'selected' : ''}>All Warehouses</option>
              ${warehouses.map(w => `<option value="${w.id}" ${this.whFilter === w.id ? 'selected' : ''}>${w.name}</option>`).join('')}
            </select>

            <select id="inv-status-filter" class="form-control form-control-sm" style="width: auto; min-width: 140px;" onchange="window.InventoryModule.onStatusFilterChange(this.value)">
              <option value="ALL" ${this.statusFilter === 'ALL' ? 'selected' : ''}>All Stock Statuses</option>
              <option value="AVAILABLE" ${this.statusFilter === 'AVAILABLE' ? 'selected' : ''}>Available</option>
              <option value="QUARANTINE" ${this.statusFilter === 'QUARANTINE' ? 'selected' : ''}>Quarantine / Hold</option>
              <option value="IN_TRANSIT" ${(this.statusFilter === 'IN_TRANSIT' || this.statusFilter === 'RESERVED') ? 'selected' : ''}>In Transit</option>
            </select>

            <!-- Search Input -->
            <div style="position: relative; min-width: 180px; max-width: 240px;">
              <span style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); font-size: 12px; color: var(--text-muted); pointer-events: none;">🔍</span>
              <input 
                type="text" 
                id="inv-search" 
                class="form-control form-control-sm" 
                style="padding-left: 32px !important; padding-right: 28px !important;" 
                placeholder="Search SKU, name, batch, bin..." 
                value="${this.search || ''}" 
                oninput="window.InventoryModule.onSearchInput(this.value)" 
                onkeydown="if(event.key==='Enter') window.InventoryModule.filterTable()"
              />
              ${this.search ? `
                <button type="button" onclick="window.InventoryModule.onSearchInput(''); window.InventoryModule.filterTable();" style="position: absolute; right: 8px; top: 50%; transform: translateY(-50%); background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 12px;" title="Clear search">✕</button>
              ` : ''}
            </div>

            ${(this.search || this.whFilter !== 'ALL' || this.statusFilter !== 'ALL') ? `
              <button type="button" class="btn btn-ghost btn-sm" onclick="window.InventoryModule.resetFilters()" title="Reset Filters" style="color: var(--text-muted); font-size: 11.5px; height: 28px;">
                ✕ Reset
              </button>
            ` : ''}

            <button type="button" class="btn btn-secondary btn-sm" onclick="if(window.OrgLocationModule) window.OrgLocationModule.showScannerModal('ITEM')" style="display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;" title="Scan Item Barcode / Bin QR or Lookup Without Scanning">
              <span>📷 Scan / Lookup</span>
            </button>
            <button class="btn btn-primary btn-sm" onclick="location.hash='#/transfers'" style="display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
              <span>+ Stock Transfer</span>
            </button>
          </div>
        </div>

        <div class="table-responsive">
          <table class="data-table" id="inv-table">
            <thead>
              <tr>
                <th>Item Code</th>
                <th>Item Name</th>
                <th>Warehouse & Bin</th>
                <th>Batch / Lot #</th>
                <th>Serial #</th>
                <th class="text-right">On-Hand</th>
                <th class="text-right">Transit</th>
                <th class="text-right">Available</th>
                <th class="text-right">Unit Valuation</th>
                <th class="text-right">Total Value</th>
                <th>Condition</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${paged.items.length === 0 ? `
                <tr><td colspan="12" style="text-align:center; padding:30px; color:var(--text-muted);">No stock recorded matching criteria.</td></tr>
              ` : paged.items.map(b => {
                if (b._isItemAgg) {
                  const whList = Array.from(b.warehouses);
                  const whDisplay = whList.length === 1 ? whList[0] : `${whList.length} Warehouses`;
                  const batchCount = b.batch_count;
                  const batchDisplay = batchCount === 1 ? Array.from(b.batches)[0] : `${batchCount} Batches`;
                  const safeCode = String(b.item_code || '').replace(/'/g, "\\'");

                  return `
                    <tr data-status="${b.stock_status}">
                      <td class="cell-strong" style="white-space: nowrap;">
                        <span class="cell-mono font-bold" style="color: var(--primary-300);">${b.item_code}</span>
                      </td>
                      <td style="font-weight: 600; color: var(--text-primary); min-width: 180px;">
                        ${b.item_name}
                      </td>
                      <td>
                        <b>${whDisplay}</b>
                        ${whList.length > 1 ? `<br><span style="font-size:10.5px; color:var(--text-muted);">${whList.join(', ')}</span>` : ''}
                      </td>
                      <td>
                        <button type="button" class="badge badge-subtle" style="cursor:pointer; border: 1px solid var(--border-subtle); font-weight:700; font-size:11px; padding: 3px 8px;" onclick="window.InventoryModule.drillDownBatch('${safeCode}')" title="Click to view batch-wise stock for this item">
                          ${batchDisplay}
                        </button>
                      </td>
                      <td class="cell-mono" style="color:var(--text-muted);">—</td>
                      <td class="cell-num" style="font-weight:800; color:var(--text-primary);">${Math.round(b.on_hand || 0)} ${b.base_uom}</td>
                      <td class="cell-num" style="font-weight:${b.transit > 0 ? '700' : '400'}; color:${b.transit > 0 ? 'var(--color-warning)' : 'var(--text-muted)'};">${Math.round(b.transit || 0)}</td>
                      <td class="cell-num" style="font-weight:800; color:var(--color-success);">${Math.round(b.available || 0)}</td>
                      <td class="cell-num">₹${Math.round(b.valuation_rate || 0).toLocaleString('en-IN')}${b.rates.size > 1 ? ' <span style="font-size:9.5px; color:var(--text-muted);">(Avg)</span>' : ''}</td>
                      <td class="cell-num" style="font-weight:700; color:var(--primary-200);">₹${Math.round(b.total_value || 0).toLocaleString('en-IN')}</td>
                      <td>
                        <span class="status-pill ${
                          b.stock_status === 'AVAILABLE' ? 'status-approved' :
                          b.stock_status === 'QUARANTINE' ? 'status-quarantine' : 'status-pending'
                        }">
                          ${b.stock_status}
                        </span>
                      </td>
                      <td>
                        <div style="display:flex; gap:6px;">
                          <button type="button" class="btn btn-secondary btn-sm" onclick="window.InventoryModule.drillDownBatch('${safeCode}')" title="View Batch-wise Breakdown">
                            🏷️ Batches
                          </button>
                        </div>
                      </td>
                    </tr>
                  `;
                }

                const item = window.DB.getById('items', b.item_id) || (window.DB.getAll('items') || []).find(i => i.code === (b.item_code || b.item_id));
                const wh = window.DB.getById('warehouses', b.warehouse_id || b.store_id);
                const mappedBin = (typeof window.DB.resolveItemMappedBin === 'function')
                  ? window.DB.resolveItemMappedBin(item || b.item_id || b.item_code, b.bin_id || b.bin_code)
                  : { bin_code: (b.bin_id ? (window.DB.getById('bins', b.bin_id)?.code || b.bin_id) : '') };
                const batchNo = getBatchNo(b);
                const transitQty = getTransit(b);
                const lineVal = (b.on_hand || 0) * (b.valuation_rate || 0);

                return `
                  <tr data-wh="${b.warehouse_id || b.store_id || ''}" data-status="${b.stock_status || 'AVAILABLE'}">
                    <td class="cell-strong" style="white-space: nowrap;">
                      <span class="cell-mono font-bold" style="color: var(--primary-300);">${item ? item.code : (b.item_code || b.item_id)}</span>
                    </td>
                    <td style="font-weight: 600; color: var(--text-primary); min-width: 180px;">
                      ${item ? item.name : (b.item_name || 'Material Item')}
                    </td>
                    <td>
                      <b>${wh ? (wh.name || wh.code) : (b.warehouse_id || b.store_id || 'Store')}</b>${wh?.code ? ` <span style="font-size:10.5px; color:var(--text-muted); font-weight:normal;">(${wh.code})</span>` : ''}<br>
                      <span class="cell-mono" style="color:var(--primary-300); font-size:11px;">${mappedBin.bin_code || 'Unassigned'}</span>
                    </td>
                    <td class="cell-mono" style="font-weight:700;">
                      <div>${batchNo}</div>
                      ${(b.expiry_date || b.exp_date) ? `<div style="font-size:10px; color:${new Date(b.expiry_date || b.exp_date) < new Date() ? '#ef4444' : '#f59e0b'}; font-weight:600;">Exp: ${b.expiry_date || b.exp_date}</div>` : ''}
                    </td>
                    <td class="cell-mono" style="color:var(--text-muted);">${b.serial_number || b.serial_no || 'N/A'}</td>
                    <td class="cell-num" style="font-weight:800; color:var(--text-primary);">${Math.round(b.on_hand || 0)} ${item?.base_uom || b.uom || ''}</td>
                    <td class="cell-num" style="font-weight:${transitQty > 0 ? '700' : '400'}; color:${transitQty > 0 ? 'var(--color-warning)' : 'var(--text-muted)'};">${Math.round(transitQty)}</td>
                    <td class="cell-num" style="font-weight:800; color:var(--color-success);">${Math.round(b.available || 0)}</td>
                    <td class="cell-num">₹${Number(b.valuation_rate || 0).toLocaleString('en-IN')}</td>
                    <td class="cell-num" style="font-weight:700; color:var(--primary-200);">₹${Math.round(lineVal).toLocaleString('en-IN')}</td>
                    <td>
                      <span class="status-pill ${
                        b.stock_status === 'AVAILABLE' ? 'status-approved' :
                        b.stock_status === 'QUARANTINE' ? 'status-quarantine' : 'status-pending'
                      }">
                        ${b.stock_status || 'AVAILABLE'}
                      </span>
                    </td>
                    <td>
                      <div style="display:flex; gap:6px;">
                        <button class="btn btn-secondary btn-sm" onclick="window.InventoryModule.printLabel('${b.id}')" title="Print Barcode Tag">
                          🏷️
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        ${(typeof window !== 'undefined' && window.PaginationHelper) ? window.PaginationHelper.render({
          key: 'inventory',
          pagination: paged,
          onPageChange: 'window.InventoryModule.setPage',
          onPageSizeChange: 'window.InventoryModule.setPageSize'
        }) : ''}
      </div>
    `;
  },

  setViewMode(mode) {
    this.viewMode = mode === 'BATCH' ? 'BATCH' : 'ITEM';
    if (window.PaginationHelper) window.PaginationHelper.reset('inventory');
    this.render();
  },

  drillDownBatch(itemCode) {
    this.search = itemCode || '';
    this.viewMode = 'BATCH';
    if (window.PaginationHelper) window.PaginationHelper.reset('inventory');
    this.render();
  },

  onSearchInput(val) {
    this.search = val;
  },

  onWhFilterChange(val) {
    this.whFilter = val;
    if (window.PaginationHelper) window.PaginationHelper.reset('inventory');
    this.render();
  },

  onStatusFilterChange(val) {
    this.statusFilter = val;
    if (window.PaginationHelper) window.PaginationHelper.reset('inventory');
    this.render();
  },

  setPage(page) {
    if (window.PaginationHelper) window.PaginationHelper.setPage('inventory', page);
    this.render();
  },

  setPageSize(size) {
    if (window.PaginationHelper) window.PaginationHelper.setPageSize('inventory', size);
    this.render();
  },

  filterTable() {
    this.search = document.getElementById('inv-search')?.value || '';
    this.whFilter = document.getElementById('inv-wh-filter')?.value || 'ALL';
    this.statusFilter = document.getElementById('inv-status-filter')?.value || 'ALL';
    if (window.PaginationHelper) window.PaginationHelper.reset('inventory');
    this.render();
  },

  resetFilters() {
    this.search = '';
    this.whFilter = 'ALL';
    this.statusFilter = 'ALL';
    if (window.PaginationHelper) window.PaginationHelper.reset('inventory');
    this.render();
  },

  printLabel(balanceId) {
    const balance = window.DB.getById('inventoryBalances', balanceId);
    if (!balance) return;
    const item = window.DB.getById('items', balance.item_id) || (window.DB.getAll('items') || []).find(i => i.code === (balance.item_code || balance.item_id));
    const wh = window.DB.getById('warehouses', balance.warehouse_id || balance.store_id);
    const mappedBin = (typeof window.DB.resolveItemMappedBin === 'function')
      ? window.DB.resolveItemMappedBin(item || balance.item_id || balance.item_code, balance.bin_id || balance.bin_code)
      : { bin_code: (balance.bin_id ? (window.DB.getById('bins', balance.bin_id)?.code || balance.bin_id) : '') };
    const storeLabel = wh ? (wh.name || wh.code) : (balance.plant_id || 'STORE');

    window.State.showModal({
      title: `🏷️ Industrial Barcode & Pallet Identification Label`,
      maxWidth: '500px',
      contentHtml: `
        <div style="display:flex; flex-direction:column; align-items:center;">
          <div class="barcode-preview-box" id="print-label-target" style="width:100%; max-width:380px;">
            <div style="display:flex; justify-content:space-between; width:100%; border-bottom:2px solid #000; padding-bottom:6px;">
              <span style="font-weight:900; font-size:14px; color:#4f46e5;">StockIQ</span>
              <span style="font-weight:700; font-size:12px;">${storeLabel}</span>
            </div>
            
            <div style="text-align:center; margin:8px 0;">
              <div style="font-size:16px; font-weight:900;">${item?.code || balance.item_code || balance.item_id}</div>
              <div style="font-size:11px; font-weight:600;">${item?.name || balance.item_name || 'Material Item'}</div>
            </div>

            <div class="barcode-lines"></div>
            <div style="font-size:12px; font-weight:700; letter-spacing:2px;">*${(window.DB && typeof window.DB.getBalanceBatchNumber === 'function') ? window.DB.getBalanceBatchNumber(balance) : (balance.batch_number || balance.batch_no || 'LOT-GEN')}*</div>

            <div style="display:grid; grid-template-columns:1fr 1fr; width:100%; font-size:11px; border-top:1px solid #000; margin-top:8px; padding-top:6px;">
              <div><b>BIN:</b> ${mappedBin.bin_code || 'Unassigned'}</div>
              <div><b>QTY:</b> ${Math.round(balance.on_hand || 0)} ${item?.base_uom || balance.uom || 'NOS'}</div>
              <div><b>MFG:</b> ${window.formatDate ? window.formatDate(balance.mfg_date || '2026-08') : (balance.mfg_date || 'N/A')}</div>
              <div><b>EXP:</b> ${balance.expiry_date ? (window.formatDate ? window.formatDate(balance.expiry_date) : balance.expiry_date) : 'N/A'}</div>
            </div>
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-secondary" onclick="window.print()">Print Thermal Label</button>
        <button class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
      `
    });
  }
};
