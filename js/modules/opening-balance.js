/* ==========================================================================
   ENTERPRISE ISCM - OPENING BALANCE MANAGEMENT MODULE
   Conforming to Business Requirements Document (BRD Version 1.0)
   Multi-Company | Multi-Facility | Multi-Store | Multi-Year Migration
   ========================================================================== */

window.OpeningBalanceModule = {
  selectedCompany: 'COMP-01',
  selectedPlant: 'ALL',
  selectedStore: 'ALL',
  selectedYear: '2026-2027',
  searchQuery: '',
  statusFilter: 'ALL',
  fromDate: undefined,
  toDate: undefined,

  qtyValidationConfig: {
    required: true,
    minQty: 1,
    maxQty: 999,
    decimalPlaces: 0,
    allowZero: false,
    allowNegative: false,
    trimWhitespace: true
  },

  esc(val) {
    return String(val === undefined || val === null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  getQtyValidationConfig(override = null, storeId = null) {
    const ov = (override && typeof override === 'object') ? override : {};
    const domStoreEl = (typeof document !== 'undefined') ? document.getElementById('batch-store') : null;
    const effStoreId = storeId || ov.store_id || ov.warehouseId || (domStoreEl && domStoreEl.value) || (this.selectedStore && this.selectedStore !== 'ALL' ? this.selectedStore : '');
    let storeOverrides = {};
    if (effStoreId && window.DB && typeof window.DB.getStoreTransactionRule === 'function') {
      const rule = window.DB.getStoreTransactionRule(effStoreId, 'OPENING_BALANCE');
      storeOverrides = {
        minQty: rule.min_qty,
        maxQty: rule.max_qty,
        decimalPlaces: rule.allow_decimal ? rule.decimal_places : 0,
        allowDecimal: rule.allow_decimal,
        storeName: rule.store_name
      };
    }
    return { ...this.qtyValidationConfig, ...storeOverrides, ...ov };
  },

  getItemConfiguredUom(itemObj) {
    if (!itemObj) return 'NOS';
    return String(itemObj.stock_uom || itemObj.base_uom || itemObj.uom || 'NOS').trim().toUpperCase() || 'NOS';
  },

  isItemBatchManaged(itemObj) {
    if (!itemObj) return false;
    return Boolean(
      itemObj.is_batch_controlled ||
      itemObj.batch_managed ||
      itemObj.is_batch_managed ||
      itemObj.batch_tracked
    );
  },

  /**
   * Validate an Opening Balance Qty input string/number against field & business rules.
   */
  validateOpeningQty(rawVal, itemObj = null, configOverride = null) {
    const cfg = this.getQtyValidationConfig(configOverride);
    const rawStr = (rawVal === undefined || rawVal === null) ? '' : String(rawVal);
    const trimmed = cfg.trimWhitespace ? rawStr.trim() : rawStr;

    if (!trimmed) {
      return { valid: false, value: null, trimmed: '', error: 'Please enter Opening Balance Quantity.' };
    }

    // Reject negative quantities explicitly before general character checks
    if (trimmed.includes('-') || /^-\s*(\d+(\.\d*)?|\.\d+)$/.test(trimmed) || trimmed === '-') {
      return { valid: false, value: null, trimmed, error: 'Quantity cannot be negative (-9).' };
    }

    // Disallow letters, spaces inside numbers, scientific notation (e/E), +, commas, or special characters
    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(trimmed)) {
      return { valid: false, value: null, trimmed, error: 'Please enter a valid numeric quantity.' };
    }

    // System should not allow more than 6 digits (999999)
    const intPartDigits = (trimmed.split('.')[0] || '').replace(/^0+/, '') || '0';
    if (intPartDigits.length > 6 || Number(trimmed) > 999999) {
      return { valid: false, value: null, trimmed, error: 'Quantity cannot exceed 6 digits (maximum 999,999).' };
    }

    // Decimal precision check: system should not allow decimal point if decimal check box is disabled
    if (trimmed.includes('.')) {
      if (!cfg.allowDecimal || Number(cfg.decimalPlaces || 0) === 0) {
        return { valid: false, value: null, trimmed, error: 'Decimal point is not allowed (whole numbers only).' };
      }
      const frac = trimmed.split('.')[1] || '';
      if (frac.length > Number(cfg.decimalPlaces)) {
        return { valid: false, value: null, trimmed, error: `Maximum ${cfg.decimalPlaces} decimal places are allowed.` };
      }
    }

    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      return { valid: false, value: null, trimmed, error: 'Please enter a valid numeric quantity.' };
    }
    if (num < 0) {
      return { valid: false, value: null, trimmed, error: 'Quantity cannot be negative (-9).' };
    }
    if (num === 0 && !cfg.allowZero) {
      return { valid: false, value: 0, trimmed, error: `Quantity must be at least ${cfg.minQty} (zero is not allowed).` };
    }
    if (num < Number(cfg.minQty)) {
      return { valid: false, value: num, trimmed, error: `Quantity must be at least ${cfg.minQty}.` };
    }
    if (num > Number(cfg.maxQty)) {
      return { valid: false, value: num, trimmed, error: `Quantity cannot exceed ${cfg.maxQty}.` };
    }

    const dp = Number(cfg.decimalPlaces || 0);
    const normalized = dp === 0 ? Math.trunc(num) : Number(num.toFixed(dp));
    return { valid: true, value: normalized, trimmed: String(normalized), error: '', uom: this.getItemConfiguredUom(itemObj) };
  },

  /**
   * Validate all Opening Balance rows against Qty, UOM, Batch-Managed, Location, and Duplicate (Item+Warehouse+Batch) rules.
   */
  validateOpeningBatchRows(rows, options = {}) {
    const { plantId = '', warehouseId = '', editId = null, strictItemMaster = false } = options;
    const allItems = (window.DB && window.DB.getAll('items')) || [];
    const allStores = (window.DB && window.DB.getAll('warehouses')) || [];
    const allBatches = (window.DB && window.DB.getAll('openingInventoryBatches')) || [];
    const errors = [];
    const rowErrors = rows.map(() => ({ qty: '', batch: '', bin: '', item: '', general: [] }));

    // Validate Warehouse/Location level header when supplied
    const headerStoreObj = warehouseId ? allStores.find(s => s.id === warehouseId) : null;
    if (warehouseId && allStores.length > 0 && !headerStoreObj) {
      errors.push(`Selected Warehouse / Store "${warehouseId}" does not exist in Store Master.`);
    }

    // Track duplicates within batch (Item + Warehouse + Batch combination)
    const seenKeys = new Map();

    rows.forEach((r, idx) => {
      const rowNum = idx + 1;
      let itemCode = String(r.item_code || '').trim();
      let itemName = String(r.item_name || '').trim();

      // If user typed item name manually but left code empty, auto-generate code from name
      if (!itemCode && itemName) {
        itemCode = itemName.toUpperCase().replace(/[^A-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 30);
        r.item_code = itemCode;
      }
      if (!itemName && itemCode) {
        itemName = itemCode;
        r.item_name = itemName;
      }

      if (!itemCode && !itemName) {
        const msg = `Row ${rowNum}: Item Code or Item Name is required.`;
        rowErrors[idx].item = msg;
        rowErrors[idx].general.push(msg);
        errors.push(msg);
        return;
      }

      const matchedItem = allItems.find(it =>
        String(it.item_code || it.code || it.id || '').trim().toUpperCase() === itemCode.toUpperCase()
      );
      if (strictItemMaster && !matchedItem) {
        const msg = `Row ${rowNum} (${itemCode}): Item code not found in Item Master.`;
        rowErrors[idx].item = msg;
        rowErrors[idx].general.push(msg);
        errors.push(msg);
      } else if (matchedItem && (matchedItem.stockable_yn === 'N' || String(matchedItem.item_type || '').toLowerCase() === 'labour')) {
        const msg = `Row ${rowNum} (${itemCode}): Non-stockable / Labour item cannot have Opening Balance stock.`;
        rowErrors[idx].item = msg;
        rowErrors[idx].general.push(msg);
        errors.push(msg);
      }

      // Configured UOM enforcement (for master items only; manual items accept their selected UOM)
      const masterUom = matchedItem ? this.getItemConfiguredUom(matchedItem) : String(r.uom || 'NOS').trim().toUpperCase();
      const rowUomRaw = r.uom ? String(r.uom).trim().toUpperCase() : '';
      if (matchedItem && rowUomRaw && rowUomRaw !== masterUom) {
        const msg = `Row ${rowNum} (${itemCode}): Invalid UOM "${rowUomRaw}". Qty must match item's configured UOM (${masterUom}).`;
        rowErrors[idx].item = msg;
        rowErrors[idx].general.push(msg);
        errors.push(msg);
      }

      // Opening Qty validation (against row/batch Store Master OPENING_BALANCE rule)
      const effQtyStoreId = String(r.store_id || warehouseId || '').trim();
      const qtyInput = (r.opening_qty_raw !== undefined) ? r.opening_qty_raw : r.opening_qty;
      const qRes = this.validateOpeningQty(qtyInput, matchedItem, effQtyStoreId ? { store_id: effQtyStoreId } : null);
      if (!qRes.valid) {
        rowErrors[idx].qty = qRes.error;
        rowErrors[idx].general.push(qRes.error);
        errors.push(`Row ${rowNum} (${itemCode}): ${qRes.error}`);
      }

      // Facility-wise Batch & Expiry mandatory checks
      const effPlantId = String(r.plant_id || plantId || (window.State && window.State.currentPlantId) || '').trim();
      const facFlags = (matchedItem && window.DB && typeof window.DB.getItemFacilityFlags === 'function')
        ? window.DB.getItemFacilityFlags(matchedItem, effPlantId)
        : { batch_mandatory: false, expiry_mandatory: false };

      const cleanBatch = String(r.batch_no || '').trim();
      const isBatchReq = facFlags.batch_mandatory || this.isItemBatchManaged(matchedItem);
      if (isBatchReq && (!cleanBatch || cleanBatch.toUpperCase() === 'NA' || cleanBatch.toUpperCase() === 'NONE' || cleanBatch.toUpperCase() === 'DEFAULT')) {
        const msg = `Batch / Lot No is mandatory for ${itemCode} in this facility.`;
        rowErrors[idx].batch = msg;
        rowErrors[idx].general.push(msg);
        errors.push(`Row ${rowNum} (${itemCode}): ${msg}`);
      }

      const cleanExpiry = String(r.expiry_date || r.exp_date || '').trim();
      const isExpReq = facFlags.expiry_mandatory;
      if (isExpReq && !cleanExpiry) {
        const msg = `Expiry Date is mandatory for ${itemCode} in this facility.`;
        rowErrors[idx].general.push(msg);
        errors.push(`Row ${rowNum} (${itemCode}): ${msg}`);
      }

      // Warehouse / Location allocation check
      const effWhId = String(r.store_id || warehouseId || '').trim();
      const storeObj = allStores.find(s => s.id === effWhId || String(s.code || '').toUpperCase() === effWhId.toUpperCase());
      const storeLabel = storeObj ? (storeObj.name || storeObj.id) : (effWhId || 'Unspecified Store');
      if (!effWhId || (allStores.length > 0 && !storeObj)) {
        const msg = `Valid Warehouse / Store allocation is required for ${itemCode}.`;
        rowErrors[idx].bin = msg;
        rowErrors[idx].general.push(msg);
        errors.push(`Row ${rowNum} (${itemCode}): ${msg}`);
      } else {
        const storeBins = (window.DB && typeof window.DB.getBinMasterOptions === 'function')
          ? (window.DB.getBinMasterOptions(effWhId) || []).filter(o => o.matchesStore)
          : [];
        const effBin = String(r.bin_id || r.bin_code || '').trim();
        if (storeBins.length > 0 && !effBin) {
          const msg = `Warehouse / Bin Location must be allocated for ${itemCode} in ${storeLabel}.`;
          rowErrors[idx].bin = msg;
          rowErrors[idx].general.push(msg);
          errors.push(`Row ${rowNum} (${itemCode}): ${msg}`);
        }
      }

      // Duplicate Item + Warehouse + Batch combination check (intra-batch)
      const normItem = itemCode.toUpperCase();
      const normWh = effWhId.toUpperCase();
      const normBatch = cleanBatch ? cleanBatch.toUpperCase() : '__NO_BATCH__';
      const comboKey = `${normItem}__${normWh}__${normBatch}`;
      const batchLabel = cleanBatch || 'No Batch';

      if (seenKeys.has(comboKey)) {
        const msg = `Duplicate Opening Balance entry for Item ${itemCode}, Warehouse ${storeLabel}, and Batch "${batchLabel}".`;
        rowErrors[idx].general.push(msg);
        errors.push(`Row ${rowNum}: ${msg}`);
      } else {
        seenKeys.set(comboKey, rowNum);
      }

      // Cross-batch duplicate check against existing Opening Balance batches
      const dupBatchRec = allBatches.find(b => {
        if (editId && b.id === editId) return false;
        const bStatus = String(b.status || '').toUpperCase();
        if (bStatus === 'CANCELLED' || bStatus === 'DELETED') return false;
        return (b.items || []).some(eb => {
          const eItem = String(eb.item_code || '').trim().toUpperCase();
          const eWh = String(eb.store_id || b.warehouse_id || '').trim().toUpperCase();
          const eBatch = String(eb.batch_no || '').trim().toUpperCase() || '__NO_BATCH__';
          return eItem === normItem && eWh === normWh && eBatch === normBatch;
        });
      });
      if (dupBatchRec) {
        const msg = `Duplicate Opening Balance prevented: ${itemCode} + ${storeLabel} + Batch "${batchLabel}" already exists in ${dupBatchRec.batch_no} (${dupBatchRec.status}).`;
        rowErrors[idx].general.push(msg);
        errors.push(`Row ${rowNum}: ${msg}`);
      }
    });

    return {
      valid: errors.length === 0,
      errors,
      rowErrors,
      firstError: errors[0] || ''
    };
  },

  updateStoreOptionsInModal(plantId) {
    const storeSel = document.getElementById('batch-store');
    if (!storeSel) return;
    const allStores = (window.DB && window.DB.getAll('warehouses')) || [];
    const matching = plantId ? allStores.filter(s => s.plant_id === plantId || (Array.isArray(s.facility_ids) && s.facility_ids.includes(plantId))) : allStores;
    const list = matching.length > 0 ? matching : allStores;
    const prevVal = storeSel.value;
    storeSel.innerHTML = list.map(s => `<option value="${this.esc(s.id)}">${this.esc(s.name)}</option>`).join('');
    if (list.some(s => s.id === prevVal)) storeSel.value = prevVal;
    else if (list[0]) storeSel.value = list[0].id;
    this.refreshBatchRowsBinOptions();
  },

  getTodayDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  getRecordDate(b) {
    if (!b) return '';
    const raw = b.opening_date || b.created_at || b.createdAt || b.date;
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
    if (window.PaginationHelper) window.PaginationHelper.reset('opening-balance');
    this.render();
  },

  setToDate(val) {
    this.toDate = val || '';
    if (window.PaginationHelper) window.PaginationHelper.reset('opening-balance');
    this.render();
  },

  clearDateFilter() {
    this.fromDate = '';
    this.toDate = '';
    if (window.PaginationHelper) window.PaginationHelper.reset('opening-balance');
    this.render();
  },

  /* -------------------------------------------------------------------------
     INITIALIZATION & SEEDING
     ------------------------------------------------------------------------- */
  initDefaults() {
    if (!window.DB || typeof window.DB.getAll !== 'function') return;

    // Purge removed domains from memory and storage (Policy & Configuration removed per user request)
    if (window.DB.data) {
      delete window.DB.data.openingCustomerBalances;
      delete window.DB.data.openingSupplierBalances;
      delete window.DB.data.openingLedgerBalances;
      delete window.DB.data.openingBalanceConfig;
      if (typeof window.DB.saveData === 'function') {
        window.DB.saveData();
      }
    }

    // 1. Inventory Batches (skip sample seeding after clean-slate reset)
    const isCleanSlate = typeof localStorage !== 'undefined' && localStorage.getItem('STOCKIQ_CLEAN_SLATE_20261129_V4') === 'done';
    if (!isCleanSlate && (!window.DB.getAll('openingInventoryBatches') || window.DB.getAll('openingInventoryBatches').length === 0)) {
      const defaultBatches = [
        {
          id: 'OB-INV-001',
          batch_no: 'OB/INV/2026/0001',
          company_id: 'COMP-01',
          company_name: 'Mauli Service Center Pvt. Ltd.',
          plant_id: 'PLANT-01',
          plant_name: 'Mauli Service Center 1 – Ravet',
          warehouse_id: 'WH-PUN-MAIN',
          store_name: 'Ravet Main Store',
          financial_year: '2026-2027',
          opening_date: '2026-04-01',
          ref_no: 'LEGACY-SAP-MIG-01',
          source_system: 'Excel / Legacy ERP',
          status: 'POSTED',
          remarks: 'Baseline opening stock migrated at system cutover',
          created_by: 'Pravin Patil',
          created_at: '2026-04-01T09:00:00.000Z',
          posted_at: '2026-04-01T11:30:00.000Z',
          posted_by: 'Pravin Patil',
          items: [
            {
              item_code: '2W-ENG-OIL-10W30',
              item_name: 'Engine Oil 10W-30 (Synthetic)',
              category: 'LUBRICANTS',
              uom: 'LTR',
              store_id: 'WH-PUN-MAIN',
              bin_id: 'BIN-PUN-L01',
              batch_no: 'LOT-2026-001',
              serial_no: '',
              mfg_date: '2026-01-15',
              expiry_date: '2029-01-15',
              opening_qty: 120,
              unit_cost: 280,
              gross_value: 33600,
              net_value: 33600
            },
            {
              item_code: '2W-BRK-PAD-01',
              item_name: 'Front Disc Brake Pad Set',
              category: 'BRAKES',
              uom: 'SET',
              store_id: 'WH-PUN-MAIN',
              bin_id: 'BIN-PUN-A01',
              batch_no: 'LOT-2026-002',
              serial_no: '',
              mfg_date: '2026-02-10',
              expiry_date: '2031-02-10',
              opening_qty: 45,
              unit_cost: 150,
              gross_value: 6750,
              net_value: 6750
            },
            {
              item_code: '2W-SPR-ENGINE-GASKET-KIT-006',
              item_name: 'Engine Overhaul Gasket Kit',
              category: 'ENGINE_PARTS',
              uom: 'KIT',
              store_id: 'WH-PUN-MAIN',
              bin_id: 'BIN-PUN-A02',
              batch_no: 'LOT-2026-003',
              serial_no: '',
              mfg_date: '2026-01-20',
              expiry_date: '2030-01-20',
              opening_qty: 25,
              unit_cost: 450,
              gross_value: 11250,
              net_value: 11250
            },
            {
              item_code: '2W-SPK-PLUG-NGK',
              item_name: 'NGK Spark Plug Copper Core',
              category: 'ELECTRICALS',
              uom: 'NOS',
              store_id: 'WH-PUN-MAIN',
              bin_id: 'BIN-PUN-E01',
              batch_no: 'LOT-2026-004',
              serial_no: '',
              mfg_date: '2026-03-01',
              expiry_date: '2031-03-01',
              opening_qty: 80,
              unit_cost: 95,
              gross_value: 7600,
              net_value: 7600
            }
          ]
        },
        {
          id: 'OB-INV-002',
          batch_no: 'OB/INV/2026/0002',
          company_id: 'COMP-01',
          company_name: 'Mauli Service Center Pvt. Ltd.',
          plant_id: 'PLANT-01',
          plant_name: 'Mauli Service Center 1 – Ravet',
          warehouse_id: 'WH-STR-WORKSHOP',
          store_name: 'Ravet Workshop Store',
          financial_year: '2026-2027',
          opening_date: '2026-04-02',
          ref_no: 'WORKSHOP-FLOOR-CUTOVER',
          source_system: 'Store Physical Count',
          status: 'APPROVED',
          remarks: 'Approved by Store Manager, pending final posting',
          created_by: 'Sanket Borole',
          created_at: '2026-04-02T10:15:00.000Z',
          approved_by: 'Pravin Patil',
          approved_at: '2026-04-02T14:00:00.000Z',
          items: [
            {
              item_code: '2W-CHN-LUBE-SPRAY',
              item_name: 'Drive Chain Lube Spray (500ml)',
              category: 'CONSUMABLES',
              uom: 'CAN',
              store_id: 'WH-STR-WORKSHOP',
              bin_id: 'BIN-WRK-B01',
              batch_no: 'LOT-2026-005',
              serial_no: '',
              mfg_date: '2026-02-01',
              expiry_date: '2028-02-01',
              opening_qty: 30,
              unit_cost: 165,
              gross_value: 4950,
              net_value: 4950
            },
            {
              item_code: '2W-COOL-FLUID-1L',
              item_name: 'Radiator Coolant Fluid 1L Premix',
              category: 'CONSUMABLES',
              uom: 'BTL',
              store_id: 'WH-STR-WORKSHOP',
              bin_id: 'BIN-WRK-C01',
              batch_no: 'LOT-2026-006',
              serial_no: '',
              mfg_date: '2026-01-10',
              expiry_date: '2028-01-10',
              opening_qty: 20,
              unit_cost: 130,
              gross_value: 2600,
              net_value: 2600
            }
          ]
        }
      ];
      defaultBatches.forEach(b => window.DB.insert('openingInventoryBatches', b));
    }
  },

  /* -------------------------------------------------------------------------
     RENDER MAIN VIEW
     ------------------------------------------------------------------------- */
  /* -------------------------------------------------------------------------
     HEADER ACTIONS & HIERARCHY FILTERS (BRD §5)
     ------------------------------------------------------------------------- */
  getFiltersHtml() {
    return `
      <div class="ob-header-filters" style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
        <div style="display: flex; flex-direction: column; gap: 2px;">
          <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px;">Company</span>
          <select id="ob-company-sel" class="form-control" style="font-size: 11.5px; height: 32px; padding: 2px 8px; width: auto; min-width: 170px;" onchange="window.OpeningBalanceModule.setCompany(this.value)">
            <option value="COMP-01" selected>Mauli Service Center Pvt. Ltd.</option>
          </select>
        </div>
        <div style="display: flex; flex-direction: column; gap: 2px;">
          <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px;">Facility / Branch</span>
          <select id="ob-plant-sel" class="form-control" style="font-size: 11.5px; height: 32px; padding: 2px 8px; width: auto; min-width: 170px;" onchange="window.OpeningBalanceModule.setPlant(this.value)">
            <option value="ALL">All Facilities</option>
            ${(window.DB.getAll('plants') || []).map(p => `<option value="${p.id}" ${this.selectedPlant === p.id ? 'selected' : ''}>${p.name || p.id}</option>`).join('')}
          </select>
        </div>
      </div>
    `;
  },

  /* -------------------------------------------------------------------------
     RENDER MAIN VIEW
     ------------------------------------------------------------------------- */
  render(container) {
    if (!container) container = document.getElementById('view-container');
    if (!container) return;

    this.initDefaults();

    // Hide breadcrumbs (clean header without redundant path tags)
    const breadcrumbsWrap = (typeof document !== 'undefined') ? document.querySelector('.breadcrumbs') : null;
    if (breadcrumbsWrap) {
      breadcrumbsWrap.innerHTML = '';
      breadcrumbsWrap.style.display = 'none';
    }

    // Check if page top bar actions container is available
    const pageActions = (typeof document !== 'undefined') ? document.getElementById('page-actions-container') : null;
    const pageTopBar = (typeof document !== 'undefined') ? document.getElementById('page-top-bar') : null;
    const isTopBarVisible = pageTopBar && pageTopBar.style && pageTopBar.style.display !== 'none';
    if (pageActions) {
      pageActions.innerHTML = this.getFiltersHtml();
      if (typeof window !== 'undefined' && window.PinnedSubmodulesModule && typeof window.PinnedSubmodulesModule.updateScreenHeaderPinButton === 'function') {
        window.PinnedSubmodulesModule.updateScreenHeaderPinButton();
      }
    }

    container.innerHTML = `
      <div class="content-card" style="margin-top: 0; border-top: none; border-top-left-radius: 0; border-top-right-radius: 0;">
        ${this.renderInventoryTab()}
      </div>
    `;
  },

  setCompany(comp) {
    this.selectedCompany = comp;
    this.render();
  },

  setPlant(plant) {
    this.selectedPlant = plant;
    this.render();
  },

  setYear(yr) {
    this.selectedYear = yr;
    this.render();
  },

  /* -------------------------------------------------------------------------
     TAB 2: INVENTORY OPENING BALANCE (BRD §9)
     ------------------------------------------------------------------------- */
  renderInventoryTab() {
    const allBatches = window.DB.getAll('openingInventoryBatches') || [];
    const stores = window.DB.getAll('warehouses') || [];

    if (this.fromDate === undefined) this.fromDate = this.getTodayDate();
    if (this.toDate === undefined) this.toDate = this.getTodayDate();
    const fromDate = this.fromDate;
    const toDate = this.toDate;

    const filtered = allBatches.filter(b => {
      if (this.selectedPlant !== 'ALL' && b.plant_id !== this.selectedPlant) return false;
      if (this.selectedStore !== 'ALL' && b.warehouse_id !== this.selectedStore) return false;
      if (this.statusFilter !== 'ALL' && b.status !== this.statusFilter) return false;

      // Date range filter: match if EITHER opening_date OR created_at falls in the date range
      if (fromDate || toDate) {
        const opDate = this.getRecordDate({ opening_date: b.opening_date });
        const crDate = this.getRecordDate({ created_at: b.created_at || b.createdAt || b.updated_at });

        const matchOp = opDate && (!fromDate || opDate >= fromDate) && (!toDate || opDate <= toDate);
        const matchCr = crDate && (!fromDate || crDate >= fromDate) && (!toDate || crDate <= toDate);

        if (!matchOp && !matchCr) return false;
      }

      if (this.searchQuery) {
        const q = this.searchQuery.toLowerCase();
        const matchBatch = (b.batch_no || '').toLowerCase().includes(q);
        const matchStore = (b.store_name || '').toLowerCase().includes(q);
        const matchRef = (b.ref_no || '').toLowerCase().includes(q);
        const matchItem = (b.items || []).some(it => (it.item_code || '').toLowerCase().includes(q) || (it.item_name || '').toLowerCase().includes(q));
        if (!matchBatch && !matchStore && !matchRef && !matchItem) return false;
      }
      return true;
    });

    const paged = (typeof window !== 'undefined' && window.PaginationHelper)
      ? window.PaginationHelper.paginate(filtered, 'opening-balance')
      : { items: filtered, totalRecords: filtered.length, totalPages: 1, currentPage: 1, pageSize: 10 };

    return `
      <!-- Master Header: Title, Controls, Search & Filter -->
      <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 14px; border-bottom: 1px solid var(--border-subtle); margin: 0;">
        <div style="flex-shrink: 0;">
          <div style="font-size: 15px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 8px; white-space: nowrap;">
            <span>Opening Balance</span>
          </div>
        </div>

        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; margin-left: auto;">
          <!-- Date Filter (From / To) -->
          <div style="display: flex; align-items: center; gap: 4px;">
            <div style="display: flex; align-items: center; gap: 3px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 1px 5px;">
              <span style="font-size: 11px; color: var(--text-muted); font-weight: 500;">From:</span>
              <input 
                type="date" 
                id="ob-from-date" 
                class="form-control form-control-sm" 
                style="width: 115px; height: 26px; font-size: 11px; padding: 1px 2px; border: none; background: transparent; color: var(--text-primary);" 
                value="${fromDate}" 
                title="From Date (Default: Today)" 
                onchange="window.OpeningBalanceModule.setFromDate(this.value)"
              />
            </div>
            <div style="display: flex; align-items: center; gap: 3px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 1px 5px;">
              <span style="font-size: 11px; color: var(--text-muted); font-weight: 500;">To:</span>
              <input 
                type="date" 
                id="ob-to-date" 
                class="form-control form-control-sm" 
                style="width: 115px; height: 26px; font-size: 11px; padding: 1px 2px; border: none; background: transparent; color: var(--text-primary);" 
                value="${toDate}" 
                title="To Date (Default: Today)" 
                onchange="window.OpeningBalanceModule.setToDate(this.value)"
              />
            </div>
          </div>

          <select class="form-control form-control-sm" style="width: auto; min-width: 110px; height: 28px; font-size: 11.5px; padding: 1px 6px;" onchange="window.OpeningBalanceModule.setPlant(this.value)">
            <option value="ALL">All Facilities</option>
            ${(window.DB.getAll('plants') || []).map(p => `<option value="${p.id}" ${this.selectedPlant === p.id ? 'selected' : ''}>${p.name || p.id}</option>`).join('')}
          </select>

          <select class="form-control form-control-sm" style="width: auto; min-width: 110px; height: 28px; font-size: 11.5px; padding: 1px 6px;" onchange="window.OpeningBalanceModule.setStoreFilter(this.value)">
            <option value="ALL">All Stores</option>
            ${stores.map(s => `<option value="${s.id}" ${this.selectedStore === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
          </select>

          <select class="form-control form-control-sm" style="width: auto; min-width: 105px; height: 28px; font-size: 11.5px; padding: 1px 6px;" onchange="window.OpeningBalanceModule.setStatusFilter(this.value)">
            <option value="ALL">All Statuses</option>
            <option value="DRAFT" ${this.statusFilter === 'DRAFT' ? 'selected' : ''}>Draft</option>
            <option value="SUBMITTED" ${this.statusFilter === 'SUBMITTED' ? 'selected' : ''}>Submitted</option>
            <option value="APPROVED" ${this.statusFilter === 'APPROVED' ? 'selected' : ''}>Approved</option>
            <option value="POSTED" ${this.statusFilter === 'POSTED' ? 'selected' : ''}>Posted</option>
          </select>

          <!-- Search Input -->
          <div style="position: relative; min-width: 150px; max-width: 200px;">
            <span style="position: absolute; left: 8px; top: 50%; transform: translateY(-50%); font-size: 11.5px; color: var(--text-muted); pointer-events: none;">🔍</span>
            <input 
              type="text" 
              class="form-control form-control-sm" 
              style="height: 28px; font-size: 11.5px; padding-left: 26px !important; padding-right: 22px !important;" 
              placeholder="Search batch, store, SKU..." 
              value="${this.searchQuery || ''}" 
              oninput="window.OpeningBalanceModule.setSearch(this.value)" 
            />
            ${this.searchQuery ? `
              <button type="button" onclick="window.OpeningBalanceModule.setSearch('');" style="position: absolute; right: 6px; top: 50%; transform: translateY(-50%); background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 11px;" title="Clear search">✕</button>
            ` : ''}
          </div>

          <button type="button" class="btn btn-secondary btn-sm" onclick="window.OpeningBalanceModule.showImportExcelModal()" style="height: 28px; padding: 0 8px; font-size: 11.5px; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
            <span>📥 Import Template</span>
          </button>
          <button type="button" class="btn btn-primary btn-sm" onclick="window.OpeningBalanceModule.showNewInventoryBatchModal()" style="height: 28px; padding: 0 10px; font-size: 11.5px; font-weight: 700; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
            <span>+ Record Opening Stock</span>
          </button>
        </div>
      </div>

      <!-- Inventory Batches Table -->
      <div class="table-responsive">
        <table class="data-table" style="width: 100%; font-size: 12px; margin: 0;">
              <thead>
                <tr>
                  <th>Batch Number</th>
                  <th>Store / Facility</th>
                  <th>Opening Date</th>
                  <th>Source & Reference</th>
                  <th class="text-center">Items</th>
                  <th class="text-right">Total Quantity</th>
                  <th class="text-right">Total Net Valuation</th>
                  <th>Status</th>
                  <th class="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${paged.items.length === 0 ? `
                  <tr>
                    <td colspan="9" style="text-align: center; padding: 40px 20px; color: var(--text-muted);">
                      <div style="font-size: 28px; margin-bottom: 8px;">📅</div>
                      <div style="font-size: 14px; font-weight: 600; color: var(--text-secondary);">
                        ${(fromDate === toDate && fromDate === this.getTodayDate())
                          ? `No Opening Balance batches found for today (${fromDate}).`
                          : `No Opening Balance batches found matching the selected date range and criteria.`}
                      </div>
                      ${allBatches.length > 0 ? `
                        <div style="font-size: 12px; margin-top: 8px; color: var(--text-muted); display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap;">
                          <span>There are ${allBatches.length} batch records on other dates.</span>
                          <button type="button" class="btn btn-secondary btn-xs" style="height: 26px; padding: 0 10px; font-size: 11.5px; font-weight: 600;" onclick="window.OpeningBalanceModule.clearDateFilter()">View All Batches (${allBatches.length})</button>
                        </div>
                      ` : ''}
                      <div style="margin-top: 12px;">
                        <button type="button" class="btn btn-primary btn-sm" onclick="window.OpeningBalanceModule.showNewInventoryBatchModal()">+ Record Opening Stock Batch</button>
                      </div>
                    </td>
                  </tr>
                ` : paged.items.map(b => {
                  const totalQty = (b.items || []).reduce((sum, it) => sum + Number(it.opening_qty || 0), 0);
                  const totalVal = (b.items || []).reduce((sum, it) => sum + Number(it.net_value || (it.opening_qty * it.unit_cost) || 0), 0);
                  return `
                    <tr>
                      <td>
                        <div class="cell-mono cell-strong" style="color: var(--primary-300); font-weight: 700;">${b.batch_no}</div>
                        <div style="font-size: 10.5px; color: var(--text-muted);">FY: ${b.financial_year || '2026-2027'}</div>
                      </td>
                      <td>
                        <div style="font-weight: 600; color: var(--text-primary);">${b.store_name}</div>
                        <div style="font-size: 11px; color: var(--text-muted);">${b.plant_name || (window.DB && window.DB.getById('plants', b.plant_id)?.name) || (b.plant_id === 'PLANT-02' ? 'Mauli Service Center - II' : 'Mauli Service Center - I')}</div>
                      </td>
                      <td>
                        <div style="font-weight: 600;">${window.formatDate(b.opening_date)}</div>
                        <div style="font-size: 10.5px; color: var(--text-muted);">${b.created_time || (b.created_at ? new Date(b.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '')}</div>
                      </td>
                      <td>
                        <div style="font-weight: 500;">${b.source_system || 'Manual Entry'}</div>
                        <div class="cell-mono" style="font-size: 10.5px; color: var(--text-muted);">${b.ref_no || '—'}</div>
                      </td>
                      <td class="text-center font-mono font-bold">${(b.items || []).length}</td>
                      <td class="text-right cell-mono font-bold">${totalQty.toLocaleString('en-IN')}</td>
                      <td class="text-right cell-mono font-bold" style="color: var(--color-success); font-size: 13px;">₹${totalVal.toLocaleString('en-IN')}</td>
                      <td>${this.getStatusBadge(b.status)}</td>
                      <td class="text-right" style="white-space: nowrap;">
                        <div style="display: inline-flex; align-items: center; gap: 4px; justify-content: flex-end;">
                          <button type="button" class="btn btn-icon btn-sm" onclick="window.OpeningBalanceModule.viewInventoryBatch('${b.id}')" title="View Batch Details">
                            ${window.AppIcons ? window.AppIcons.svgView : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>'}
                          </button>
                          <button type="button" class="btn btn-icon btn-sm" onclick="window.OpeningBalanceModule.showNewInventoryBatchModal('${b.id}')" title="${b.status === 'POSTED' ? 'Posted batch locked' : 'Edit Opening Stock Batch'}" style="color: var(--primary-300, #38bdf8);" ${b.status === 'POSTED' ? 'disabled style="opacity: 0.4; cursor: not-allowed;"' : ''}>
                            ${window.AppIcons ? window.AppIcons.svgEdit : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>'}
                          </button>
                          <button type="button" class="btn btn-icon btn-sm" onclick="window.OpeningBalanceModule.printInventoryBatch('${b.id}')" title="Print Opening Stock Voucher" style="color: #a855f7;">
                            ${window.AppIcons && window.AppIcons.svgPrint ? window.AppIcons.svgPrint : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>'}
                          </button>
                          <button type="button" class="btn btn-icon btn-sm" onclick="window.OpeningBalanceModule.deleteInventoryBatch('${b.id}')" title="${b.status === 'POSTED' ? 'Posted batch cannot be deleted' : 'Delete Opening Stock Batch'}" style="color: var(--color-danger, #ef4444); ${b.status === 'POSTED' ? 'opacity: 0.4; cursor: not-allowed;' : ''}" ${b.status === 'POSTED' ? 'disabled' : ''}>
                            ${window.AppIcons ? window.AppIcons.svgDelete : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>'}
                          </button>
                          ${b.status === 'DRAFT' ? `
                            <button type="button" class="btn btn-primary btn-xs" onclick="window.OpeningBalanceModule.submitInventoryBatch('${b.id}')" title="Submit for Approval" style="height: 26px; padding: 0 8px; font-weight: 600;">📤 Submit</button>
                          ` : ''}
                          ${b.status === 'SUBMITTED' ? `
                            <button type="button" class="btn btn-warning btn-xs" onclick="window.OpeningBalanceModule.approveInventoryBatch('${b.id}')" title="Approve Batch" style="height: 26px; padding: 0 8px; font-weight: 600;">✓ Approve</button>
                          ` : ''}
                          ${b.status === 'APPROVED' ? `
                            <button type="button" class="btn btn-success btn-xs" onclick="window.OpeningBalanceModule.postInventoryBatch('${b.id}')" title="Post to Live Stock Ledger" style="height: 26px; padding: 0 8px; font-weight: 600;">🚀 Post Stock</button>
                          ` : ''}
                          ${b.status === 'POSTED' ? `
                            <span class="badge badge-subtle" style="font-size: 10px; color: var(--color-success);" title="Posted to Live Stock Ledger">✓ Locked</span>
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
            key: 'opening-balance',
            pagination: paged,
            onPageChange: 'window.OpeningBalanceModule.setPage',
            onPageSizeChange: 'window.OpeningBalanceModule.setPageSize'
          }) : ''}
        </div>
    `;
  },





  /* -------------------------------------------------------------------------
     MODALS: INVENTORY OPENING BATCH (BRD §9)
     ------------------------------------------------------------------------- */
  showNewInventoryBatchModal(editBatchId = null) {
    const existing = editBatchId ? (window.DB.getAll('openingInventoryBatches') || []).find(b => b.id === editBatchId) : null;
    if (existing && existing.status === 'POSTED') {
      window.State.showToast(`Batch ${existing.batch_no} has already been posted to the Live Stock Ledger and cannot be edited directly.`, 'warning');
      return;
    }
    const allPlants = window.DB.getAll('plants') || [];
    const allStores = window.DB.getAll('warehouses') || [];
    const rawAllItems = window.DB.getAll('items') || [];
    const seenItemKeys = new Set();
    const allItems = rawAllItems.filter(it => {
      const key = String(it.item_code || it.code || it.id || '').trim().toLowerCase();
      if (!key || seenItemKeys.has(key)) return false;
      seenItemKeys.add(key);
      return true;
    }).sort((a, b) => {
      const ta = new Date(a.created_date || a.created_at || 0).getTime() || 0;
      const tb = new Date(b.created_date || b.created_at || 0).getTime() || 0;
      if (tb !== ta) return tb - ta;
      return 0;
    });

    const batchNo = existing ? existing.batch_no : `OB/INV/2026/${String((window.DB.getAll('openingInventoryBatches') || []).length + 1).padStart(4, '0')}`;
    const defaultPlantId = (existing && existing.plant_id) || ((allPlants[0] && allPlants[0].id) || 'PLANT-01');
    const matchingPlantStores = allStores.filter(s => s.plant_id === defaultPlantId);
    const modalStores = matchingPlantStores.length > 0 ? matchingPlantStores : allStores;
    const defaultStoreId = (existing && existing.warehouse_id) || ((modalStores[0] && modalStores[0].id) || 'WH-PUN-MAIN');

    const qCfg = this.getQtyValidationConfig(null, defaultStoreId);
    const defaultInitQty = (1 >= qCfg.minQty && 1 <= qCfg.maxQty) ? 1 : qCfg.minQty;
    const rawInitialItems = (existing && existing.items && existing.items.length > 0) ? existing.items : [
      { item_code: '', item_name: '', category: '', uom: 'NOS', store_id: defaultStoreId, bin_id: '', bin_code: '', batch_no: '', serial_no: '', mfg_date: '', expiry_date: '', opening_qty: defaultInitQty, opening_qty_raw: String(defaultInitQty), unit_cost: 0, gross_value: 0, net_value: 0 }
    ];

    window._obBatchItemRows = JSON.parse(JSON.stringify(rawInitialItems)).map(r => {
      const m = r.item_code ? allItems.find(it => (it.item_code || it.code || it.id) === r.item_code) : null;
      const qtyRaw = (r.opening_qty_raw !== undefined)
        ? String(r.opening_qty_raw)
        : (r.opening_qty !== undefined && r.opening_qty !== null ? String(r.opening_qty) : String(defaultInitQty));
      return {
        ...r,
        store_id: r.store_id || defaultStoreId,
        uom: m ? this.getItemConfiguredUom(m) : (r.uom || 'NOS'),
        opening_qty_raw: qtyRaw,
        _qtyError: '',
        _batchError: '',
        _binError: ''
      };
    });

    const contentHtml = `
      <form id="ob-batch-form" class="ob-compact-form" novalidate onsubmit="window.OpeningBalanceModule.saveInventoryBatch(event, '${editBatchId || ''}')" style="display: flex; flex-direction: column; gap: 10px; min-height: 100%; height: 100%; flex: 1;">
        <!-- Autocomplete datalists for Item Code & Item Name -->
        <datalist id="ob-item-codes-dl">
          ${allItems.map(it => {
            const c = it.item_code || it.code || it.id;
            const n = it.item_name || it.name || '';
            return `<option value="${this.esc(c)}">${this.esc(c)} — ${this.esc(n)}</option>`;
          }).join('')}
        </datalist>
        <datalist id="ob-item-names-dl">
          ${allItems.map(it => {
            const c = it.item_code || it.code || it.id;
            const n = it.item_name || it.name || '';
            return `<option value="${this.esc(n)}">${this.esc(n)} (${this.esc(c)})</option>`;
          }).join('')}
        </datalist>
        
        <!-- Header Grid: Compact 4-column layout (Date/Time captured automatically by system) -->
        <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; background: rgba(255, 255, 255, 0.02); padding: 10px 14px; border-radius: var(--radius-md); border: 1px solid var(--border-subtle);">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Opening Batch No</label>
            <input type="text" id="batch-no" class="form-control cell-mono cell-strong" value="${batchNo}" readonly style="background: rgba(255, 255, 255, 0.05); color: var(--primary-300); font-weight: 700; height: 32px; font-size: 13px;">
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Facility / Branch <span style="color: var(--color-danger);">*</span></label>
            <select id="batch-plant" class="form-control" required onchange="window.OpeningBalanceModule.updateStoreOptionsInModal(this.value)" style="height: 32px; font-size: 12px;">
              ${allPlants.map(p => `<option value="${p.id}" ${defaultPlantId === p.id ? 'selected' : ''}>${p.name || p.id}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Target Store <span style="color: var(--color-danger);">*</span></label>
            <select id="batch-store" class="form-control" required onchange="window.OpeningBalanceModule.refreshBatchRowsBinOptions()" style="height: 32px; font-size: 12px;">
              ${modalStores.map(s => `<option value="${s.id}" ${defaultStoreId === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Reference / Note</label>
            <input type="text" id="batch-ref" class="form-control" placeholder="e.g. Count Sheet #12" value="${existing ? (existing.ref_no || '') : ''}" style="height: 32px; font-size: 12px;">
          </div>
        </div>

        <!-- Qty & Business Validation Strip -->
        <div id="ob-qty-policy-strip" style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 12px; border-radius: 6px; background: rgba(56, 189, 248, 0.07); border: 1px solid rgba(56, 189, 248, 0.22); font-size: 11px; color: var(--text-secondary);">
          <span><strong>Qty Validation Policy${qCfg.storeName ? ` (${this.esc(qCfg.storeName)})` : ''}:</strong> Mandatory &bull; Min <strong>${qCfg.minQty}</strong> &bull; Max <strong>${qCfg.maxQty}</strong> &bull; Decimals: <strong>${qCfg.decimalPlaces}</strong> &bull; Zero/Negative/Special Chars Disallowed</span>
          <span><strong>Business Rules:</strong> Master SKU or Custom Manual Items &bull; Configured UOM &bull; Batch & Bin Allocation</span>
        </div>

        <!-- Inline Error Banner -->
        <div id="ob-batch-error-banner" style="display: none; padding: 8px 12px; border-radius: 6px; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.45); color: #fca5a5; font-size: 12px; font-weight: 600;"></div>

        <!-- Line Items Section (Expands vertically to fill full-screen viewport) -->
        <div style="flex: 1; display: flex; flex-direction: column; min-height: 0;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin: 4px 0 6px;">
            <div style="font-size: 12px; font-weight: 700; color: var(--primary-300); text-transform: uppercase; letter-spacing: 0.3px; display: flex; align-items: center; gap: 8px;">
              <span>📦 Spare Parts & Inventory Lines</span>
              <span id="ob-items-count-badge" style="background: rgba(99, 102, 241, 0.15); color: var(--primary-300); font-size: 11px; padding: 1px 8px; border-radius: 10px;">${window._obBatchItemRows.length} Line${window._obBatchItemRows.length === 1 ? '' : 's'}</span>
            </div>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.OpeningBalanceModule.addBatchItemRow()" style="height: 28px; padding: 0 12px; font-size: 11.5px; font-weight: 700; background: var(--primary-500); display: inline-flex; align-items: center; gap: 4px;">
              <span>+ Add Line Item</span>
            </button>
          </div>

          <div class="table-responsive ob-modal-table-wrap" style="flex: 1; max-height: calc(100vh - 310px); min-height: 280px; overflow-y: auto; overflow-x: auto; border: 1px solid var(--border-subtle); border-radius: 6px;">
            <table class="data-table" style="font-size: 11.5px; width: 100%; margin: 0;">
              <thead style="position: sticky; top: 0; background: var(--bg-surface-elevated, #f8fafc); color: var(--text-primary); z-index: 2;">
                <tr>
                  <th style="width: 28%; min-width: 230px;">Item Name <span style="color: var(--color-danger);">*</span></th>
                  <th style="width: 14%; min-width: 120px;">Bin Location</th>
                  <th style="width: 14%; min-width: 115px;">Batch / Lot No</th>
                  <th style="width: 12%; min-width: 115px;">Expiry Date</th>
                  <th class="text-right" style="width: 14%; min-width: 125px;">Opening Qty (UOM) <span style="color: var(--color-danger);">*</span></th>
                  <th class="text-right" style="width: 9%; min-width: 80px;">Unit Cost (₹)</th>
                  <th class="text-right" style="width: 9%; min-width: 90px;">Net Value (₹)</th>
                  <th class="text-center" style="width: 40px;">Act</th>
                </tr>
              </thead>
              <tbody id="ob-batch-items-tbody">
                ${this.renderBatchItemRowsHtml(allItems)}
              </tbody>
              <tfoot style="position: sticky; bottom: 0; background: var(--bg-surface-elevated, #f8fafc); color: var(--text-primary); font-weight: 700; z-index: 2; border-top: 1px solid var(--border-subtle);">
                <tr>
                  <td colspan="4" style="text-align: right; padding: 7px 10px; font-size: 11.5px;">Batch Totals:</td>
                  <td class="text-right cell-mono font-bold" id="batch-total-qty" style="padding: 7px 10px; font-size: 11.5px;">0</td>
                  <td></td>
                  <td class="text-right cell-mono font-bold" style="color: var(--color-success); padding: 7px 10px; font-size: 12px;" id="batch-total-val">₹0.00</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <!-- Footer Actions -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-subtle); padding-top: 8px; margin-top: auto;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.State.closeModal()" style="height: 32px; font-size: 12px; padding: 0 16px;">Cancel</button>
          <div style="display: flex; gap: 8px;">
            ${existing ? `
              <button type="button" class="btn btn-primary btn-sm" onclick="window.OpeningBalanceModule.saveInventoryBatch(event, '${editBatchId}', '${existing.status || 'SUBMITTED'}')" style="height: 32px; font-size: 12px; padding: 0 18px; font-weight: 700;">Update Batch</button>
            ` : `
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.OpeningBalanceModule.saveInventoryBatch(event, '', 'DRAFT')" style="height: 32px; font-size: 12px; padding: 0 16px;">Save as Draft</button>
              <button type="button" class="btn btn-primary btn-sm" onclick="window.OpeningBalanceModule.saveInventoryBatch(event, '', 'SUBMITTED')" style="height: 32px; font-size: 12px; padding: 0 18px; font-weight: 700; background: var(--primary-500);">Save Opening Balance</button>
            `}
          </div>
        </div>
      </form>
    `;

    window.State.showModal({
      title: editBatchId ? `Edit Opening Stock Batch: ${batchNo}` : `Record Inventory Opening Balance`,
      contentHtml,
      maxWidth: '98vw',
      isFullScreen: true
    });

    setTimeout(() => this.recalculateBatchTotals(), 50);
  },

  renderBatchItemRowsHtml(allItems = null) {
    if (!allItems) allItems = (window.DB && window.DB.getAll('items')) || [];
    const rows = window._obBatchItemRows || [];
    const storeEl = (typeof document !== 'undefined') ? document.getElementById('batch-store') : null;
    const currentStoreId = storeEl ? storeEl.value : ((rows[0] && rows[0].store_id) || null);
    const qCfg = this.getQtyValidationConfig(null, currentStoreId);

    return rows.map((r, idx) => {
      const matchedItem = r.item_code ? allItems.find(it => (it.item_code || it.code || it.id) === r.item_code) : null;
      const effectiveUom = matchedItem ? this.getItemConfiguredUom(matchedItem) : String(r.uom || 'NOS').toUpperCase();
      const isBatchReq = this.isItemBatchManaged(matchedItem);
      const itemMapped = matchedItem && window.DB && typeof window.DB.resolveItemMappedBin === 'function'
        ? window.DB.resolveItemMappedBin(matchedItem)
        : { bin_id: '', bin_code: '' };
      const selectedBin = r.bin_id || r.bin_code || itemMapped.bin_id || '';
      const selectedRec = selectedBin && window.DB && typeof window.DB.resolveBinRecord === 'function'
        ? window.DB.resolveBinRecord(selectedBin)
        : null;
      const selectedBinCode = window.DB && typeof window.DB.formatBinCode === 'function'
        ? window.DB.formatBinCode(selectedRec, selectedBin)
        : selectedBin;
      const binChangedVsMaster = Boolean(
        matchedItem &&
        selectedBin &&
        itemMapped.bin_code &&
        selectedBinCode &&
        selectedBinCode.toLowerCase() !== itemMapped.bin_code.toLowerCase()
      );
      const qtyRawStr = r.opening_qty_raw !== undefined
        ? String(r.opening_qty_raw)
        : (r.opening_qty !== undefined && r.opening_qty !== null ? String(r.opening_qty) : '1');
      const qtyErr = r._qtyError || '';
      const batchErr = r._batchError || '';
      const binErr = r._binError || '';
      const itemErr = r._itemError || '';

      return `
      <tr data-row-idx="${idx}" style="border-bottom: 1px solid var(--border-subtle);">
        <td style="padding: 6px 8px; vertical-align: top;">
          <div style="display: flex; flex-direction: column; gap: 4px;">
            <input type="hidden" id="ob-item-code-${idx}" value="${this.esc(r.item_code || '')}">
            <!-- Manual / Autocomplete Item Name Input -->
            <div style="display: flex; align-items: center; gap: 4px;">
              <input type="text"
                     id="ob-item-name-${idx}"
                     list="ob-item-names-dl"
                     autocomplete="off"
                     class="form-control"
                     style="font-size: 11px; height: 26px; padding: 2px 6px; flex: 1; ${itemErr ? 'border-color: var(--color-danger);' : ''}"
                     placeholder="Type or select Item Name..."
                     value="${this.esc(r.item_name || '')}"
                     oninput="window.OpeningBalanceModule.onBatchItemNameInput(${idx}, this.value)"
                     onchange="window.OpeningBalanceModule.onBatchItemNameChange(${idx}, this.value)">
            </div>
            <!-- Item Status / Hint Indicator -->
            <div id="ob-item-hint-${idx}" style="font-size: 9.5px; color: ${itemErr ? 'var(--color-danger)' : (matchedItem ? 'var(--color-success)' : 'var(--text-muted)')}; line-height: 1.1; margin-top: 1px;">
              ${itemErr
                ? this.esc(itemErr)
                : (matchedItem
                  ? `✓ Master Item: <strong>${this.esc(matchedItem.code || matchedItem.item_code)}</strong> &bull; UOM: <strong>${this.esc(effectiveUom)}</strong>`
                  : (r.item_code || r.item_name ? `✎ Custom / Manual Item &bull; UOM: <strong>${this.esc(effectiveUom)}</strong>` : 'Type SKU code or item name manually')
                )
              }
            </div>
          </div>
        </td>
        <td style="padding: 6px 8px; vertical-align: top;">
          <select class="form-control cell-mono" data-ob-bin-row="${idx}" style="font-size: 11px; height: 26px; padding: 2px 4px; ${binErr ? 'border-color: var(--color-danger);' : ''}" onchange="window.OpeningBalanceModule.onBatchBinChange(${idx}, this.value)">
            ${(window.DB && typeof window.DB.buildBinSelectOptionsHtml === 'function')
              ? window.DB.buildBinSelectOptionsHtml(selectedBin, currentStoreId, '-- Select Bin --')
              : `<option value="">-- Select Bin --</option>`
            }
          </select>
          <div style="font-size: 9px; margin-top: 2px; line-height: 1.2; ${binErr ? '' : 'white-space: nowrap; overflow: hidden; text-overflow: ellipsis;'} color: ${binErr ? 'var(--color-danger)' : (binChangedVsMaster ? '#f59e0b' : 'var(--text-muted)')}; font-weight: ${binErr ? '500' : '400'};">
            ${binErr
              ? this.esc(binErr)
              : (binChangedVsMaster
                ? `Master: ${this.esc(itemMapped.bin_code)} → Updates to ${this.esc(selectedBinCode)}`
                : (itemMapped.bin_code ? `Master Default: ${this.esc(itemMapped.bin_code)}` : (selectedBinCode ? `Selected: ${this.esc(selectedBinCode)}` : 'Bin from Bin Master')))
            }
          </div>
        </td>
        <td style="padding: 6px 8px; vertical-align: top;">
          <input type="text" id="ob-batch-input-${idx}" data-ob-batch-row="${idx}" class="form-control cell-mono" style="font-size: 11px; height: 26px; padding: 2px 6px; ${batchErr ? 'border-color: var(--color-danger); background: rgba(239,68,68,0.08);' : ''}" placeholder="${isBatchReq ? 'Required Batch No*' : 'LOT-2026-001'}" value="${this.esc(r.batch_no || '')}" oninput="window.OpeningBalanceModule.onBatchNoInput(${idx}, this.value)">
          <div id="ob-batch-hint-${idx}" style="font-size: 9px; margin-top: 2px; line-height: 1.2; color: ${batchErr ? 'var(--color-danger)' : (isBatchReq ? '#f59e0b' : 'var(--text-muted)')}; font-weight: ${(batchErr || isBatchReq) ? '500' : '400'};">
            ${batchErr ? this.esc(batchErr) : (isBatchReq ? 'Batch-managed (Required)' : 'Optional lot tracking')}
          </div>
        </td>
        <td style="padding: 6px 8px; vertical-align: top;">
          <input type="date" id="ob-expiry-input-${idx}" data-ob-expiry-row="${idx}" min="${new Date(Date.now() + 86400000).toISOString().split('T')[0]}" class="form-control cell-mono" style="font-size: 11px; height: 26px; padding: 2px 6px;" value="${this.esc(r.expiry_date || '')}" oninput="window.OpeningBalanceModule.onBatchExpiryChange(${idx}, this.value)" onchange="window.OpeningBalanceModule.onBatchExpiryChange(${idx}, this.value)">
          <div style="font-size: 9px; margin-top: 2px; line-height: 1.2; color: var(--text-muted);">Future date only</div>
        </td>
        <td style="padding: 6px 8px; vertical-align: top;">
          <div style="display: flex; align-items: center; gap: 4px;">
            <input type="text" inputmode="${qCfg.decimalPlaces > 0 ? 'decimal' : 'numeric'}" autocomplete="off" id="ob-qty-input-${idx}" data-ob-qty-row="${idx}" class="form-control cell-mono text-right" style="flex: 1; min-width: 0; font-size: 11px; height: 26px; padding: 2px 6px; ${qtyErr ? 'border-color: var(--color-danger); background: rgba(239,68,68,0.08);' : ''}" placeholder="${qCfg.minQty}-${qCfg.maxQty}" value="${this.esc(qtyRawStr)}" onkeydown="window.handleTransactionQtyKeydown(event, { allow_decimal: ${Boolean(qCfg.allowDecimal && qCfg.decimalPlaces > 0)}, max_qty: ${qCfg.maxQty} })" oninput="window.OpeningBalanceModule.updateBatchRowMath(${idx}, 'qty', this.value)" onblur="window.OpeningBalanceModule.normalizeQtyInput(${idx})">
            ${matchedItem ? `
              <span class="badge badge-subtle cell-mono" style="font-size: 9.5px; padding: 2px 5px; flex-shrink: 0;" title="Configured Master Item UOM">${this.esc(effectiveUom)}</span>
            ` : `
              <select class="form-control cell-mono" style="width: 58px; height: 26px; font-size: 10px; padding: 1px 3px; flex-shrink: 0;" title="Select UOM for Manual Item" onchange="window.OpeningBalanceModule.onBatchRowUomChange(${idx}, this.value)">
                ${['NOS', 'LTR', 'SET', 'KIT', 'KGS', 'MTR', 'PCS', 'BTL', 'CAN', 'BOX', 'DRUM', 'PAIR'].map(u => `
                  <option value="${u}" ${effectiveUom === u ? 'selected' : ''}>${u}</option>
                `).join('')}
              </select>
            `}
          </div>
          <div id="ob-qty-err-${idx}" style="font-size: 9px; margin-top: 2px; line-height: 1.2; text-align: right; color: ${qtyErr ? 'var(--color-danger)' : 'var(--text-muted)'}; font-weight: ${qtyErr ? '500' : '400'};">
            ${qtyErr ? this.esc(qtyErr) : `Range: ${qCfg.minQty}–${qCfg.maxQty} (${qCfg.decimalPlaces} dec)`}
          </div>
        </td>
        <td style="padding: 6px 8px; vertical-align: top;">
          <input type="number" id="ob-cost-input-${idx}" min="0" step="0.01" class="form-control cell-mono text-right" style="font-size: 11px; height: 26px; padding: 2px 6px;" value="${r.unit_cost || 0}" oninput="window.OpeningBalanceModule.updateBatchRowMath(${idx}, 'cost', this.value)">
        </td>
        <td class="text-right cell-mono font-bold" id="row-net-${idx}" style="color: var(--color-success); font-size: 11.5px; padding: 8px 6px 4px; vertical-align: top;">
          ₹${((r.opening_qty || 0) * (r.unit_cost || 0)).toFixed(2)}
        </td>
        <td class="text-center" style="padding: 6px 4px; vertical-align: top;">
          <button type="button" class="btn btn-ghost btn-xs" style="color: var(--color-danger); padding: 2px 5px; font-size: 12px;" onclick="window.OpeningBalanceModule.removeBatchItemRow(${idx})" title="Remove row">✕</button>
        </td>
      </tr>
      `;
    }).join('');
  },

  onBatchItemCodeInput(idx, val) {
    if (!window._obBatchItemRows || !window._obBatchItemRows[idx]) return;
    const row = window._obBatchItemRows[idx];
    const rawVal = String(val || '');
    row.item_code = rawVal;
    row._itemError = '';

    const codeInput = document.getElementById(`ob-item-code-${idx}`);
    if (codeInput && codeInput.value !== rawVal) {
      codeInput.value = rawVal;
    }

    const allItems = (window.DB && window.DB.getAll('items')) || [];
    let found = allItems.find(it =>
      String(it.item_code || it.code || it.id || '').trim().toUpperCase() === rawVal.trim().toUpperCase()
    );

    if (!found && rawVal.includes(' — ')) {
      const parts = rawVal.split(' — ');
      const codePart = parts[0].trim();
      found = allItems.find(it =>
        String(it.item_code || it.code || it.id || '').trim().toUpperCase() === codePart.toUpperCase()
      );
      if (found) {
        row.item_code = found.item_code || found.code;
        const codeInput = document.getElementById(`ob-item-code-${idx}`);
        if (codeInput) codeInput.value = row.item_code;
      }
    }

    if (found) {
      row.item_code = found.item_code || found.code;
      row.item_name = found.item_name || found.name;
      row.category = found.category || '';
      row.uom = this.getItemConfiguredUom(found);
      row.unit_cost = Number(found.standard_cost || found.cost_price || found.purchase_price || found.rate || row.unit_cost || 100);

      const mappedBin = (window.DB && typeof window.DB.resolveItemMappedBin === 'function')
        ? window.DB.resolveItemMappedBin(found)
        : { bin_id: found.bin_id || '', bin_code: found.bin_code || found.bin_id || '' };
      if (!row.bin_id && mappedBin.bin_id) {
        row.bin_id = mappedBin.bin_id;
        row.bin_code = mappedBin.bin_code;
        const binSelect = document.querySelector(`[data-ob-bin-row="${idx}"]`);
        if (binSelect) binSelect.value = mappedBin.bin_id;
      }

      const nameInput = document.getElementById(`ob-item-name-${idx}`);
      if (nameInput) nameInput.value = row.item_name;

      const costInput = document.getElementById(`ob-cost-input-${idx}`);
      if (costInput && (!costInput.value || Number(costInput.value) === 0)) {
        costInput.value = row.unit_cost;
      }
    }

    this.updateItemRowHint(idx, found);
    this.updateBatchRowMath(idx, 'cost', row.unit_cost);
  },

  onBatchItemCodeChange(idx, val) {
    this.onBatchItemCodeInput(idx, val);
  },

  onBatchItemNameInput(idx, val) {
    if (!window._obBatchItemRows || !window._obBatchItemRows[idx]) return;
    const row = window._obBatchItemRows[idx];
    const rawVal = String(val || '');
    row.item_name = rawVal;
    row._itemError = '';

    const nameInput = document.getElementById(`ob-item-name-${idx}`);
    if (nameInput && nameInput.value !== rawVal) {
      nameInput.value = rawVal;
    }

    const allItems = (window.DB && window.DB.getAll('items')) || [];
    let found = allItems.find(it =>
      String(it.item_name || it.name || '').trim().toUpperCase() === rawVal.trim().toUpperCase()
    );

    if (!found) {
      const parenMatch = rawVal.match(/^(.*?)\s*\((.*?)\)$/);
      if (parenMatch) {
        const candidateCode = parenMatch[2].trim();
        found = allItems.find(it =>
          String(it.item_code || it.code || it.id || '').trim().toUpperCase() === candidateCode.toUpperCase()
        );
      }
    }

    if (found) {
      row.item_code = found.item_code || found.code;
      row.item_name = found.item_name || found.name;
      row.category = found.category || '';
      row.uom = this.getItemConfiguredUom(found);
      row.unit_cost = Number(found.standard_cost || found.cost_price || found.purchase_price || found.rate || row.unit_cost || 100);

      const mappedBin = (window.DB && typeof window.DB.resolveItemMappedBin === 'function')
        ? window.DB.resolveItemMappedBin(found)
        : { bin_id: found.bin_id || '', bin_code: found.bin_code || found.bin_id || '' };
      if (!row.bin_id && mappedBin.bin_id) {
        row.bin_id = mappedBin.bin_id;
        row.bin_code = mappedBin.bin_code;
        const binSelect = document.querySelector(`[data-ob-bin-row="${idx}"]`);
        if (binSelect) binSelect.value = mappedBin.bin_id;
      }

      const codeInput = document.getElementById(`ob-item-code-${idx}`);
      if (codeInput) codeInput.value = row.item_code;

      const costInput = document.getElementById(`ob-cost-input-${idx}`);
      if (costInput && (!costInput.value || Number(costInput.value) === 0)) {
        costInput.value = row.unit_cost;
      }
    }

    this.updateItemRowHint(idx, found);
    this.updateBatchRowMath(idx, 'cost', row.unit_cost);
  },

  onBatchItemNameChange(idx, val) {
    this.onBatchItemNameInput(idx, val);
  },

  onBatchRowUomChange(idx, val) {
    if (!window._obBatchItemRows || !window._obBatchItemRows[idx]) return;
    window._obBatchItemRows[idx].uom = String(val || 'NOS').trim().toUpperCase();
    const uomSelect = document.querySelector(`[data-row-idx="${idx}"] select[title="Select UOM for Manual Item"]`);
    if (uomSelect && uomSelect.value !== window._obBatchItemRows[idx].uom) {
      uomSelect.value = window._obBatchItemRows[idx].uom;
    }
    this.updateItemRowHint(idx);
  },

  updateItemRowHint(idx, matchedItem = null) {
    const row = window._obBatchItemRows && window._obBatchItemRows[idx];
    if (!row) return;
    const hintEl = document.getElementById(`ob-item-hint-${idx}`);
    if (!hintEl) return;
    const allItems = (window.DB && window.DB.getAll('items')) || [];
    const item = matchedItem || (row.item_code ? allItems.find(it => (it.item_code || it.code || it.id) === row.item_code) : null);
    const effUom = item ? this.getItemConfiguredUom(item) : (row.uom || 'NOS');
    if (item) {
      hintEl.style.color = 'var(--color-success)';
      hintEl.innerHTML = `✓ Master SKU: <strong>${this.esc(item.code || item.item_code)}</strong> &bull; UOM: <strong>${this.esc(effUom)}</strong>`;
    } else if (row.item_code || row.item_name) {
      hintEl.style.color = 'var(--text-muted)';
      hintEl.innerHTML = `✎ Custom / Manual Item &bull; UOM: <strong>${this.esc(effUom)}</strong>`;
    } else {
      hintEl.style.color = 'var(--text-muted)';
      hintEl.innerHTML = 'Type SKU code or item name manually';
    }
  },

  onBatchNoInput(idx, val) {
    if (!window._obBatchItemRows || !window._obBatchItemRows[idx]) return;
    window._obBatchItemRows[idx].batch_no = val;
    window._obBatchItemRows[idx]._batchError = '';
    const el = document.getElementById(`ob-batch-input-${idx}`);
    if (el) {
      el.style.borderColor = '';
      el.style.background = '';
    }
    const hint = document.getElementById(`ob-batch-hint-${idx}`);
    if (hint) {
      const allItems = (window.DB && window.DB.getAll('items')) || [];
      const itemCode = window._obBatchItemRows[idx].item_code;
      const m = itemCode ? allItems.find(it => (it.item_code || it.code || it.id) === itemCode) : null;
      const req = this.isItemBatchManaged(m);
      hint.style.color = req ? '#f59e0b' : 'var(--text-muted)';
      hint.style.fontWeight = req ? '600' : '400';
      hint.textContent = req ? 'Batch-managed (Required)' : 'Optional lot tracking';
    }
  },

  onBatchBinChange(idx, binVal) {
    if (!window._obBatchItemRows || !window._obBatchItemRows[idx]) return;
    const binRec = window.DB && typeof window.DB.resolveBinRecord === 'function' ? window.DB.resolveBinRecord(binVal) : null;
    window._obBatchItemRows[idx].bin_id = binRec ? binRec.id : (binVal || '');
    window._obBatchItemRows[idx].bin_code = window.DB && typeof window.DB.formatBinCode === 'function'
      ? window.DB.formatBinCode(binRec, binVal)
      : (binVal || '');
    window._obBatchItemRows[idx]._binError = '';
    const tbody = document.getElementById('ob-batch-items-tbody');
    if (tbody) tbody.innerHTML = this.renderBatchItemRowsHtml();
    this.recalculateBatchTotals();
  },

  onBatchExpiryChange(idx, val) {
    if (!window._obBatchItemRows || !window._obBatchItemRows[idx]) return;
    const todayStr = new Date().toISOString().split('T')[0];
    if (val && val <= todayStr) {
      if (window.State && window.State.showToast) {
        window.State.showToast('Batch expiry date cannot be today or a past date. Please select a future date.', 'warning');
      }
      window._obBatchItemRows[idx].expiry_date = '';
      const inp = document.getElementById(`ob-expiry-input-${idx}`);
      if (inp) inp.value = '';
      return;
    }
    window._obBatchItemRows[idx].expiry_date = val || '';
  },

  refreshBatchRowsBinOptions() {
    const storeEl = (typeof document !== 'undefined') ? document.getElementById('batch-store') : null;
    const storeId = storeEl ? storeEl.value : '';
    const qCfg = this.getQtyValidationConfig(null, storeId);
    const policyStrip = (typeof document !== 'undefined') ? document.getElementById('ob-qty-policy-strip') : null;
    if (policyStrip) {
      const firstSpan = policyStrip.querySelector('span');
      if (firstSpan) {
        firstSpan.innerHTML = `<strong>Qty Validation Policy${qCfg.storeName ? ` (${this.esc(qCfg.storeName)})` : ''}:</strong> Mandatory &bull; Min <strong>${qCfg.minQty}</strong> &bull; Max <strong>${qCfg.maxQty}</strong> &bull; Decimals: <strong>${qCfg.decimalPlaces}</strong> &bull; Zero/Negative/Special Chars Disallowed`;
      }
    }
    const allItems = (window.DB && window.DB.getAll('items')) || [];
    if (storeId && Array.isArray(window._obBatchItemRows)) {
      window._obBatchItemRows.forEach(r => {
        r.store_id = storeId;
        r._binError = '';
        const matchedItem = r.item_code ? allItems.find(it => (it.item_code || it.code || it.id) === r.item_code) : null;
        const raw = r.opening_qty_raw !== undefined ? r.opening_qty_raw : r.opening_qty;
        const qCheck = this.validateOpeningQty(raw, matchedItem, { store_id: storeId });
        r._qtyError = qCheck.valid ? '' : qCheck.error;
        if (qCheck.valid) r.opening_qty = qCheck.value;
      });
    }
    const tbody = document.getElementById('ob-batch-items-tbody');
    if (tbody) tbody.innerHTML = this.renderBatchItemRowsHtml(allItems);
    this.recalculateBatchTotals();
  },

  addBatchItemRow() {
    if (!window._obBatchItemRows) window._obBatchItemRows = [];
    const storeEl = (typeof document !== 'undefined') ? document.getElementById('batch-store') : null;
    const storeId = (storeEl && storeEl.value) || 'WH-PUN-MAIN';
    const qCfg = this.getQtyValidationConfig(null, storeId);
    const initQty = (1 >= qCfg.minQty && 1 <= qCfg.maxQty) ? 1 : qCfg.minQty;
    window._obBatchItemRows.push({
      item_code: '',
      item_name: '',
      category: '',
      uom: 'NOS',
      store_id: storeId,
      bin_id: '',
      bin_code: '',
      batch_no: '',
      serial_no: '',
      mfg_date: '',
      expiry_date: '',
      opening_qty: initQty,
      opening_qty_raw: String(initQty),
      unit_cost: 0,
      gross_value: 0,
      net_value: 0,
      _qtyError: '',
      _batchError: '',
      _binError: '',
      _itemError: ''
    });
    const tbody = document.getElementById('ob-batch-items-tbody');
    if (tbody) tbody.innerHTML = this.renderBatchItemRowsHtml();
    const countBadge = document.getElementById('ob-items-count-badge');
    if (countBadge) countBadge.textContent = `${window._obBatchItemRows.length} Line${window._obBatchItemRows.length === 1 ? '' : 's'}`;
    this.recalculateBatchTotals();
  },

  removeBatchItemRow(idx) {
    if (!window._obBatchItemRows || window._obBatchItemRows.length <= 1) {
      window.State.showToast('Batch must contain at least one line item.', 'info');
      return;
    }
    window._obBatchItemRows.splice(idx, 1);
    const tbody = document.getElementById('ob-batch-items-tbody');
    if (tbody) tbody.innerHTML = this.renderBatchItemRowsHtml();
    const countBadge = document.getElementById('ob-items-count-badge');
    if (countBadge) countBadge.textContent = `${window._obBatchItemRows.length} Line${window._obBatchItemRows.length === 1 ? '' : 's'}`;
    this.recalculateBatchTotals();
  },

  onBatchItemSelect(idx, itemCode) {
    this.onBatchItemCodeInput(idx, itemCode);
  },

  normalizeQtyInput(idx) {
    if (!window._obBatchItemRows || !window._obBatchItemRows[idx]) return;
    const row = window._obBatchItemRows[idx];
    const currentRaw = row.opening_qty_raw !== undefined ? String(row.opening_qty_raw) : String(row.opening_qty ?? '');
    const trimmed = currentRaw.trim();
    const allItems = (window.DB && window.DB.getAll('items')) || [];
    const matchedItem = row.item_code ? allItems.find(it => (it.item_code || it.code || it.id) === row.item_code) : null;
    const qCheck = this.validateOpeningQty(trimmed, matchedItem);
    row.opening_qty_raw = qCheck.valid ? qCheck.trimmed : trimmed;
    row._qtyError = qCheck.valid ? '' : qCheck.error;
    row.opening_qty = qCheck.valid ? qCheck.value : 0;

    const inputEl = document.getElementById(`ob-qty-input-${idx}`);
    if (inputEl) {
      inputEl.value = row.opening_qty_raw;
      inputEl.style.borderColor = qCheck.valid ? '' : 'var(--color-danger)';
      inputEl.style.background = qCheck.valid ? '' : 'rgba(239,68,68,0.08)';
    }
    const errEl = document.getElementById(`ob-qty-err-${idx}`);
    if (errEl) {
      const qCfg = this.getQtyValidationConfig(null, row.store_id);
      errEl.style.color = qCheck.valid ? 'var(--text-muted)' : 'var(--color-danger)';
      errEl.style.fontWeight = qCheck.valid ? '400' : '600';
      errEl.textContent = qCheck.valid ? `Range: ${qCfg.minQty}–${qCfg.maxQty} (${qCfg.decimalPlaces} dec)` : qCheck.error;
    }
    const net = (row.opening_qty || 0) * (row.unit_cost || 0);
    row.gross_value = net;
    row.net_value = net;
    const cell = document.getElementById(`row-net-${idx}`);
    if (cell) cell.innerText = `₹${net.toFixed(2)}`;
    this.recalculateBatchTotals();
  },

  updateBatchRowMath(idx, field, val) {
    if (!window._obBatchItemRows[idx]) return;
    const row = window._obBatchItemRows[idx];
    if (field === 'qty') {
      const qCfg = this.getQtyValidationConfig(null, row.store_id);
      const allowDec = Boolean(qCfg.allowDecimal && qCfg.decimalPlaces > 0);
      let sVal = String(val ?? '').replace(/[-+eE]/g, '');
      if (!allowDec) {
        sVal = sVal.replace(/\..*$/, '');
        if (sVal.length > 6) sVal = sVal.slice(0, 6);
      } else {
        const p = sVal.split('.');
        if (p[0].length > 6) p[0] = p[0].slice(0, 6);
        if (p.length > 1) sVal = p[0] + '.' + p.slice(1).join('').slice(0, qCfg.decimalPlaces || 2);
        else sVal = p[0];
      }
      row.opening_qty_raw = sVal;
      const inputEl = document.getElementById(`ob-qty-input-${idx}`);
      if (inputEl && inputEl.value !== sVal) {
        inputEl.value = sVal;
      }

      const allItems = (window.DB && window.DB.getAll('items')) || [];
      const matchedItem = row.item_code ? allItems.find(it => (it.item_code || it.code || it.id) === row.item_code) : null;
      const qCheck = this.validateOpeningQty(row.opening_qty_raw, matchedItem);
      row._qtyError = qCheck.valid ? '' : qCheck.error;
      row.opening_qty = qCheck.valid ? qCheck.value : 0;

      if (inputEl) {
        inputEl.style.borderColor = qCheck.valid ? '' : 'var(--color-danger)';
        inputEl.style.background = qCheck.valid ? '' : 'rgba(239,68,68,0.08)';
      }
      const errEl = document.getElementById(`ob-qty-err-${idx}`);
      if (errEl) {
        const qCfg = this.getQtyValidationConfig(null, row.store_id);
        errEl.style.color = qCheck.valid ? 'var(--text-muted)' : 'var(--color-danger)';
        errEl.style.fontWeight = qCheck.valid ? '400' : '600';
        errEl.textContent = qCheck.valid ? `Range: ${qCfg.minQty}–${qCfg.maxQty} (${qCfg.decimalPlaces} dec)` : qCheck.error;
      }
      const bannerEl = document.getElementById('ob-batch-error-banner');
      if (bannerEl && qCheck.valid) bannerEl.style.display = 'none';
    }
    if (field === 'cost') row.unit_cost = Number(val || 0);

    const net = (row.opening_qty || 0) * (row.unit_cost || 0);
    row.gross_value = net;
    row.net_value = net;

    const cell = document.getElementById(`row-net-${idx}`);
    if (cell) cell.innerText = `₹${net.toFixed(2)}`;
    this.recalculateBatchTotals();
  },

  recalculateBatchTotals() {
    const rows = window._obBatchItemRows || [];
    const totalQty = rows.reduce((sum, r) => sum + Number(r.opening_qty || 0), 0);
    const totalVal = rows.reduce((sum, r) => sum + Number(r.net_value || (r.opening_qty * r.unit_cost) || 0), 0);

    const qtyEl = document.getElementById('batch-total-qty');
    const valEl = document.getElementById('batch-total-val');
    if (qtyEl) qtyEl.innerText = totalQty.toLocaleString('en-IN');
    if (valEl) valEl.innerText = `₹${totalVal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
  },

  saveInventoryBatch(e, editId = null, forcedStatus = null) {
    if (e && e.preventDefault) e.preventDefault();

    const plantId = document.getElementById('batch-plant') ? document.getElementById('batch-plant').value : 'PLANT-01';
    const storeId = document.getElementById('batch-store') ? document.getElementById('batch-store').value : 'WH-PUN-MAIN';
    const refVal = document.getElementById('batch-ref') ? document.getElementById('batch-ref').value.trim() : '';

    const allRows = window._obBatchItemRows || [];
    const rows = allRows.filter(r => String(r.item_code || '').trim() || String(r.item_name || '').trim());
    if (rows.length === 0) {
      window.State.showToast('Please enter at least one valid spare part item code or name.', 'warning');
      return;
    }

    const existing = editId ? (window.DB.getAll('openingInventoryBatches') || []).find(b => b.id === editId) : null;
    const allItems = (window.DB && window.DB.getAll('items')) || [];

    // Resolve codes, names, bins & trim fields cleanly before validation
    rows.forEach(r => {
      r.store_id = storeId;
      r.batch_no = String(r.batch_no || '').trim();
      r.item_code = String(r.item_code || '').trim();
      r.item_name = String(r.item_name || '').trim();

      if (!r.item_code && r.item_name) {
        r.item_code = r.item_name.toUpperCase().replace(/[^A-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 30);
      }
      if (!r.item_name && r.item_code) {
        r.item_name = r.item_code;
      }

      const matchedItem = allItems.find(it =>
        String(it.item_code || it.code || it.id || '').toUpperCase() === r.item_code.toUpperCase()
      );
      if (matchedItem) {
        r.uom = this.getItemConfiguredUom(matchedItem);
      } else if (!r.uom) {
        r.uom = 'NOS';
      }

      if (window.DB && typeof window.DB.resolveItemMappedBin === 'function') {
        const resolved = window.DB.resolveItemMappedBin(r.item_code, r.bin_id || r.bin_code);
        r.bin_id = resolved.bin_id || r.bin_id || '';
        r.bin_code = resolved.bin_code || r.bin_code || r.bin_id || '';
      }
      if (r.opening_qty_raw !== undefined) {
        r.opening_qty_raw = String(r.opening_qty_raw).trim();
      }
    });

    const todayStr = new Date().toISOString().split('T')[0];
    const pastExpiryRow = rows.find(r => r.expiry_date && String(r.expiry_date).trim() <= todayStr);
    if (pastExpiryRow) {
      const msg = `Invalid Expiry Date for "${pastExpiryRow.item_name || pastExpiryRow.item_code || 'Item'}": Batch expiry must be a future date (after ${todayStr}).`;
      const bannerEl = document.getElementById('ob-batch-error-banner');
      if (bannerEl) {
        bannerEl.style.display = 'block';
        bannerEl.textContent = msg;
      }
      if (window.State && window.State.showToast) window.State.showToast(msg, 'error');
      return;
    }

    const validation = this.validateOpeningBatchRows(rows, {
      plantId,
      warehouseId: storeId,
      editId: editId || null,
      strictItemMaster: false
    });

    if (!validation.valid) {
      rows.forEach((r, idx) => {
        const re = validation.rowErrors[idx] || {};
        r._qtyError = re.qty || '';
        r._batchError = re.batch || '';
        r._binError = re.bin || '';
      });
      const tbody = document.getElementById('ob-batch-items-tbody');
      if (tbody) tbody.innerHTML = this.renderBatchItemRowsHtml(allItems);
      const bannerEl = document.getElementById('ob-batch-error-banner');
      if (bannerEl) {
        bannerEl.style.display = 'block';
        bannerEl.textContent = validation.firstError;
      }
      window.State.showToast(validation.firstError, 'error');
      return;
    }

    const sanitizedRows = rows.map(r => {
      const qCheck = this.validateOpeningQty(r.opening_qty_raw !== undefined ? r.opening_qty_raw : r.opening_qty, null, { store_id: r.store_id || storeId });
      const cleanQty = qCheck.valid ? qCheck.value : Number(r.opening_qty);
      const unitCost = Number(r.unit_cost || 0);
      const cleanNet = cleanQty * unitCost;
      const copy = { ...r };
      delete copy.opening_qty_raw;
      delete copy._qtyError;
      delete copy._batchError;
      delete copy._binError;
      return {
        ...copy,
        opening_qty: cleanQty,
        unit_cost: unitCost,
        gross_value: cleanNet,
        net_value: cleanNet
      };
    });

    const plantObj = (window.DB.getAll('plants') || []).find(p => p.id === plantId);
    const storeObj = (window.DB.getAll('warehouses') || []).find(s => s.id === storeId);
    const status = forcedStatus || (existing ? existing.status : 'DRAFT');

    // Automatically capture default system date and time
    const now = new Date();
    const nowIso = now.toISOString();
    const currentDate = nowIso.split('T')[0];
    const currentTimeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });

    const batchData = {
      id: editId || `OB-INV-${Date.now()}`,
      batch_no: document.getElementById('batch-no') ? document.getElementById('batch-no').value : `OB/INV/2026/${Date.now()}`,
      company_id: 'COMP-01',
      company_name: 'Mauli Service Center Pvt. Ltd.',
      plant_id: plantId,
      plant_name: plantObj ? plantObj.name : plantId,
      warehouse_id: storeId,
      store_name: storeObj ? storeObj.name : storeId,
      financial_year: (existing && existing.financial_year) || this.selectedYear,
      opening_date: (existing && existing.opening_date) || currentDate,
      ref_no: refVal,
      source_system: (existing && existing.source_system) || 'Manual Entry',
      status: status,
      items: sanitizedRows,
      created_at: (existing && existing.created_at) || nowIso,
      created_time: (existing && existing.created_time) || currentTimeStr,
      created_datetime: (existing && existing.created_datetime) || nowIso,
      updated_at: nowIso
    };
    if (existing && existing.approved_by) {
      batchData.approved_by = existing.approved_by;
      batchData.approved_at = existing.approved_at;
    }

    if (editId) {
      window.DB.upsert('openingInventoryBatches', batchData);
      window.State.showToast(`Opening stock batch ${batchData.batch_no} updated (${status}).`, 'success');
    } else {
      batchData.created_at = nowIso;
      batchData.created_time = currentTimeStr;
      batchData.created_datetime = nowIso;
      batchData.opening_date = currentDate;
      batchData.created_by = (window.State && window.State.currentUser && window.State.currentUser.display_name) || 'Pravin Patil';
      window.DB.insert('openingInventoryBatches', batchData);
      window.State.showToast(`Opening stock batch ${batchData.batch_no} created successfully (${status})!`, 'success');
    }

    // Update Item Master mapped bin & maintain audit trail whenever Opening Balance sets/changes item bin
    if (window.DB && typeof window.DB.updateItemMappedBin === 'function') {
      rows.forEach(r => {
        if (r.bin_id) {
          window.DB.updateItemMappedBin(r.item_code, r.bin_id, {
            source: 'Opening Balance',
            ref_doc_no: batchData.batch_no,
            warehouse_id: storeId,
            user_name: batchData.created_by || undefined
          });
        }
      });
    }

    // Persist manual items into Item Master if not existing
    const existingMasterItems = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('items') || []) : [];
    rows.forEach(r => {
      const existsInItems = existingMasterItems.some(it =>
        String(it.code || it.item_code || it.id || '').trim().toUpperCase() === String(r.item_code).trim().toUpperCase()
      );
      if (!existsInItems && r.item_code && window.DB && typeof window.DB.insert === 'function') {
        const manualItemRec = {
          id: r.item_code,
          code: r.item_code,
          item_code: r.item_code,
          name: r.item_name || r.item_code,
          item_name: r.item_name || r.item_code,
          category: r.category || 'SPARES',
          base_uom: r.uom || 'NOS',
          stock_uom: r.uom || 'NOS',
          standard_cost: Number(r.unit_cost) || 100,
          cost_price: Number(r.unit_cost) || 100,
          purchase_price: Number(r.unit_cost) || 100,
          stockable_yn: 'Y',
          batch_managed_yn: r.batch_no ? 'Y' : 'N',
          created_at: nowIso
        };
        window.DB.insert('items', manualItemRec);
      }
    });

    // Ensure the date filter displays the newly created or updated batch
    const batchOpDate = this.getRecordDate({ opening_date: batchData.opening_date });
    if (batchOpDate) {
      if (this.fromDate && batchOpDate < this.fromDate) this.fromDate = batchOpDate;
      if (this.toDate && batchOpDate > this.toDate) this.toDate = batchOpDate;
    }
    if (window.PaginationHelper) window.PaginationHelper.reset('opening-balance');

    window.State.closeModal();
    this.render();
  },

  viewInventoryBatch(batchId) {
    const b = (window.DB.getAll('openingInventoryBatches') || []).find(x => x.id === batchId);
    if (!b) return;

    const totalQty = (b.items || []).reduce((sum, it) => sum + Number(it.opening_qty || 0), 0);
    const totalVal = (b.items || []).reduce((sum, it) => sum + Number(it.net_value || (it.opening_qty * it.unit_cost) || 0), 0);

    const contentHtml = `
      <div style="display: flex; flex-direction: column; gap: 14px;">
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; background: rgba(255, 255, 255, 0.02); padding: 12px; border-radius: var(--radius-md); border: 1px solid var(--border-subtle);">
          <div>
            <div style="font-size: 11px; color: var(--text-muted);">Batch Number</div>
            <div class="cell-mono" style="font-size: 14px; font-weight: 800; color: var(--primary-300);">${b.batch_no}</div>
          </div>
          <div>
            <div style="font-size: 11px; color: var(--text-muted);">Store & Branch</div>
            <div style="font-size: 13px; font-weight: 700;">${b.store_name}</div>
            <div style="font-size: 11px; color: var(--text-muted);">${b.plant_name}</div>
          </div>
          <div>
            <div style="font-size: 11px; color: var(--text-muted);">Opening Date & Time</div>
            <div style="font-size: 13px;">${window.formatDate(b.opening_date)}${b.created_time ? ` &bull; ${b.created_time}` : (b.created_at ? ` &bull; ${new Date(b.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : '')} &bull; ${b.financial_year || '2026-2027'}</div>
          </div>
          <div>
            <div style="font-size: 11px; color: var(--text-muted);">Status</div>
            <div>${this.getStatusBadge(b.status)}</div>
          </div>
        </div>

        <div class="table-responsive" style="max-height: 300px; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: 6px;">
          <table class="data-table" style="font-size: 12px; width: 100%; margin: 0;">
            <thead>
              <tr>
                <th>Item Code & Description</th>
                <th>Category</th>
                <th>Bin</th>
                <th>Batch / Serial</th>
                <th class="text-right">Opening Qty</th>
                <th class="text-right">Unit Cost</th>
                <th class="text-right">Net Value</th>
              </tr>
            </thead>
            <tbody>
              ${(b.items || []).map(it => `
                <tr>
                  <td>
                    <div class="cell-mono cell-strong" style="color: var(--primary-300);">${it.item_code}</div>
                    <div style="font-size: 11.5px;">${it.item_name}</div>
                  </td>
                  <td><span class="badge badge-subtle" style="font-size: 10px;">${it.category || 'GENERAL'}</span></td>
                  <td class="cell-mono">${(window.DB && typeof window.DB.resolveItemMappedBin === 'function' ? window.DB.resolveItemMappedBin(it.item_code, it.bin_id || it.bin_code).bin_code : (it.bin_code || it.bin_id)) || '—'}</td>
                  <td class="cell-mono">${it.batch_no || it.serial_no || '—'}</td>
                  <td class="text-right cell-mono font-bold">${it.opening_qty} ${it.uom || 'NOS'}</td>
                  <td class="text-right cell-mono">₹${Number(it.unit_cost || 0).toFixed(2)}</td>
                  <td class="text-right cell-mono font-bold" style="color: var(--color-success);">₹${Number(it.net_value || (it.opening_qty * it.unit_cost) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot style="background: rgba(0,0,0,0.25); font-weight: 700;">
              <tr>
                <td colspan="4" style="text-align: right;">Totals:</td>
                <td class="text-right cell-mono font-bold">${totalQty} Units</td>
                <td></td>
                <td class="text-right cell-mono font-bold" style="color: var(--color-success); font-size: 13px;">₹${totalVal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-subtle); padding-top: 10px;">
          <div style="display: flex; gap: 8px;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.State.closeModal()">Close</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.OpeningBalanceModule.printInventoryBatch('${b.id}')" title="Print Opening Stock Voucher">🖨️ Print Voucher</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="window.State.closeModal(); window.OpeningBalanceModule.showNewInventoryBatchModal('${b.id}')" style="color: var(--primary-300, #38bdf8);" ${b.status === 'POSTED' ? 'disabled' : ''}>✏️ Edit Batch</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="window.OpeningBalanceModule.deleteInventoryBatch('${b.id}')" style="color: var(--color-danger, #ef4444); ${b.status === 'POSTED' ? 'opacity: 0.4; cursor: not-allowed;' : ''}" ${b.status === 'POSTED' ? 'disabled' : ''}>🗑️ Delete Batch</button>
          </div>
          <div style="display: flex; gap: 8px;">
            ${b.status === 'DRAFT' ? `
              <button type="button" class="btn btn-primary btn-sm" onclick="window.State.closeModal(); window.OpeningBalanceModule.submitInventoryBatch('${b.id}')">📤 Submit for Approval</button>
            ` : ''}
            ${b.status === 'SUBMITTED' ? `
              <button type="button" class="btn btn-warning btn-sm" onclick="window.State.closeModal(); window.OpeningBalanceModule.approveInventoryBatch('${b.id}')">✓ Approve Batch</button>
            ` : ''}
            ${b.status === 'APPROVED' ? `
              <button type="button" class="btn btn-success btn-sm" onclick="window.State.closeModal(); window.OpeningBalanceModule.postInventoryBatch('${b.id}')">🚀 Post to Live Stock Ledger</button>
            ` : ''}
          </div>
        </div>
      </div>
    `;

    window.State.showModal({
      title: `Batch Details: ${b.batch_no}`,
      contentHtml,
      maxWidth: '850px'
    });
  },

  submitInventoryBatch(batchId) {
    const batches = window.DB.getAll('openingInventoryBatches') || [];
    const b = batches.find(x => x.id === batchId);
    if (!b) return;

    const check = this.validateOpeningBatchRows(b.items || [], {
      plantId: b.plant_id,
      warehouseId: b.warehouse_id,
      editId: b.id,
      strictItemMaster: false
    });
    if (!check.valid) {
      window.State.showToast(`Cannot submit ${b.batch_no}: ${check.firstError}`, 'error');
      return;
    }

    b.status = 'SUBMITTED';
    b.submitted_at = new Date().toISOString();
    b.submitted_by = (window.State && window.State.currentUser && window.State.currentUser.display_name) || 'Store User';
    window.DB.upsert('openingInventoryBatches', b);
    window.State.showToast(`Batch ${b.batch_no} submitted for approval.`, 'success');
    this.render();
  },

  approveInventoryBatch(batchId) {
    const batches = window.DB.getAll('openingInventoryBatches') || [];
    const b = batches.find(x => x.id === batchId);
    if (!b) return;

    const check = this.validateOpeningBatchRows(b.items || [], {
      plantId: b.plant_id,
      warehouseId: b.warehouse_id,
      editId: b.id,
      strictItemMaster: false
    });
    if (!check.valid) {
      window.State.showToast(`Cannot approve ${b.batch_no}: ${check.firstError}`, 'error');
      return;
    }

    b.status = 'APPROVED';
    b.approved_at = new Date().toISOString();
    b.approved_by = (window.State && window.State.currentUser && window.State.currentUser.display_name) || 'Pravin Patil';
    window.DB.upsert('openingInventoryBatches', b);
    window.State.showToast(`Batch ${b.batch_no} approved. Auto-posting stock...`, 'success');
    this.postInventoryBatch(batchId);
  },

  postInventoryBatch(batchId) {
    const batches = window.DB.getAll('openingInventoryBatches') || [];
    const b = batches.find(x => x.id === batchId);
    if (!b) return;

    if (b.status === 'POSTED') {
      window.State.showToast('This batch has already been posted.', 'info');
      return;
    }

    const check = this.validateOpeningBatchRows(b.items || [], {
      plantId: b.plant_id,
      warehouseId: b.warehouse_id,
      editId: b.id,
      strictItemMaster: false
    });
    if (!check.valid) {
      window.State.showToast(`Cannot post ${b.batch_no}: ${check.firstError}`, 'error');
      return;
    }

    // 1. Post stock quantities into live inventory balances table (BRD §9.4 Rule 11)
    const balances = window.DB.getAll('inventoryBalances') || [];
    let updatedBalances = 0;

    const allItems = window.DB.getAll('items') || [];

    (b.items || []).forEach(it => {
      const matchedItem = allItems.find(m => m.code === it.item_code || m.id === it.item_code);
      const matchedItemId = matchedItem ? matchedItem.id : null;
      const effectiveBin = (window.DB && typeof window.DB.resolveItemMappedBin === 'function')
        ? window.DB.resolveItemMappedBin(matchedItem || it.item_code, it.bin_id || it.bin_code)
        : { bin_id: it.bin_id || '', bin_code: it.bin_code || it.bin_id || '' };

      if (effectiveBin.bin_id && window.DB && typeof window.DB.updateItemMappedBin === 'function') {
        window.DB.updateItemMappedBin(matchedItem || it.item_code, effectiveBin.bin_id, {
          source: 'Opening Balance',
          ref_doc_no: b.batch_no,
          warehouse_id: b.warehouse_id,
          syncBalances: false
        });
      }

      // Ensure item is registered in items master table if not present
      let resolvedItemId = matchedItemId;
      if (!matchedItem && window.DB && typeof window.DB.insert === 'function') {
        const curItems = window.DB.getAll('items') || [];
        const existingByCode = curItems.find(x => String(x.code || x.item_code || x.id || '').toUpperCase() === String(it.item_code).toUpperCase());
        if (existingByCode) {
          resolvedItemId = existingByCode.id;
        } else {
          const obPlant = b.plant_id || 'PLANT-01';
          const inserted = window.DB.insert('items', {
            id: it.item_code,
            code: it.item_code,
            item_code: it.item_code,
            name: it.item_name || it.item_code,
            item_name: it.item_name || it.item_code,
            item_type: 'Spare Part',
            category: it.category || 'SPARES',
            base_uom: it.uom || 'NOS',
            stock_uom: it.uom || 'NOS',
            standard_cost: Number(it.unit_cost) || 100,
            cost_price: Number(it.unit_cost) || 100,
            purchase_price: Number(it.unit_cost) || 100,
            workshop_sale_price: Number(it.unit_cost) || 100,
            sale_price: Number(it.unit_cost) || 100,
            mrp: Number(it.unit_cost) || 100,
            facility_id: obPlant,
            facility_ids: [obPlant],
            status: 'Active',
            stockable_yn: 'Y',
            batch_managed_yn: it.batch_no ? 'Y' : 'N',
            created_date: new Date().toISOString(),
            created_at: new Date().toISOString()
          });
          resolvedItemId = (inserted && inserted.id) || it.item_code;
        }
      }

      // Find matching batchwise item record in inventoryBalances
      const targetBatch = String(it.batch_no || it.batch_number || 'LOT-2026-OB').trim();
      let existingBal = balances.find(bal => 
        (bal.item_code === it.item_code || bal.item_sku === it.item_code || (resolvedItemId && bal.item_id === resolvedItemId)) &&
        (b.warehouse_id ? (bal.warehouse_id === b.warehouse_id || bal.store_id === b.warehouse_id) : (bal.plant_id === b.plant_id)) &&
        String(bal.batch_number || bal.batch_no || 'LOT-GEN').trim().toLowerCase() === targetBatch.toLowerCase()
      );

      if (existingBal) {
        existingBal.plant_id = b.plant_id || existingBal.plant_id || 'PLANT-01';
        existingBal.warehouse_id = b.warehouse_id || existingBal.warehouse_id || 'WH-PUN-MAIN';
        existingBal.store_id = existingBal.warehouse_id;
        existingBal.item_id = resolvedItemId || existingBal.item_id || it.item_code;
        existingBal.on_hand = (Number(existingBal.on_hand) || 0) + Number(it.opening_qty);
        existingBal.available = (Number(existingBal.available) || 0) + Number(it.opening_qty);
        existingBal.batch_number = targetBatch;
        existingBal.batch_no = targetBatch;
        if (!existingBal.stock_status) existingBal.stock_status = 'AVAILABLE';
        if (effectiveBin.bin_id) {
          existingBal.bin_id = effectiveBin.bin_id;
          existingBal.bin_code = effectiveBin.bin_code || effectiveBin.bin_id;
        }
        if (it.unit_cost > 0) {
          existingBal.valuation_rate = Number(it.unit_cost);
        }
        if (it.expiry_date) {
          existingBal.expiry_date = it.expiry_date;
        }
        window.DB.upsert('inventoryBalances', existingBal);
        updatedBalances++;
      } else {
        const newBal = {
          id: `BAL-OB-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          item_id: resolvedItemId || it.item_code,
          item_code: it.item_code,
          item_sku: it.item_code,
          item_name: it.item_name || (matchedItem && matchedItem.name) || 'Material Item',
          uom: it.uom || (matchedItem && (matchedItem.base_uom || matchedItem.stock_uom)) || 'NOS',
          plant_id: b.plant_id || 'PLANT-01',
          warehouse_id: b.warehouse_id || 'WH-PUN-MAIN',
          store_id: b.warehouse_id || 'WH-PUN-MAIN',
          bin_id: effectiveBin.bin_id || null,
          bin_code: effectiveBin.bin_code || '',
          batch_number: targetBatch,
          batch_no: targetBatch,
          expiry_date: it.expiry_date || null,
          serial_number: it.serial_no || it.serial_number || null,
          serial_no: it.serial_no || '',
          on_hand: Number(it.opening_qty),
          reserved: 0,
          in_transit: 0,
          available: Number(it.opening_qty),
          valuation_rate: Number(it.unit_cost || 100),
          stock_status: 'AVAILABLE',
          status: 'AVAILABLE',
          condition: 'NEW',
          last_updated: new Date().toISOString()
        };
        window.DB.insert('inventoryBalances', newBal);
        updatedBalances++;
      }
    });

    // 2. Mark batch as POSTED
    b.status = 'POSTED';
    b.posted_at = new Date().toISOString();
    b.posted_by = (window.State && window.State.currentUser && window.State.currentUser.display_name) || (window.State && window.State.currentUser && window.State.currentUser.name) || 'Pravin Patil';
    window.DB.upsert('openingInventoryBatches', b);

    // 3. Log Audit Trail (BRD §9.4 Rule 12)
    if (window.DB.logAudit) {
      window.DB.logAudit('POST_OPENING_BALANCE', 'OPENING_BALANCE', b.id, `Posted opening balance batch ${b.batch_no} with ${b.items.length} items to ${b.store_name}.`);
    }

    window.State.showToast(`Batch ${b.batch_no} posted successfully! ${updatedBalances} inventory balances updated.`, 'success');
    this.render();
  },

  printInventoryBatch(batchId) {
    const batches = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('openingInventoryBatches') || []) : [];
    const b = batches.find(x => x.id === batchId || x.batch_no === batchId);
    if (!b) {
      if (window.State && window.State.showToast) window.State.showToast('Opening stock batch not found.', 'error');
      return;
    }

    const facId = b.plant_id || 'PLANT-01';

    let printHtml = '';
    if (window.DocPrintConfigModule && typeof window.DocPrintConfigModule.generatePrintHtml === 'function') {
      printHtml = window.DocPrintConfigModule.generatePrintHtml('OPENING_STOCK', facId, b);
    }

    if (!printHtml) {
      const totalQty = (b.items || []).reduce((sum, it) => sum + Number(it.opening_qty || 0), 0);
      const totalVal = (b.items || []).reduce((sum, it) => sum + Number(it.net_value || (it.opening_qty * it.unit_cost) || 0), 0);

      printHtml = `
      <div class="a4-container" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #111827; padding: 24px; max-width: 850px; margin: 0 auto; background: #fff;">
        <!-- Header -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111827; padding-bottom: 14px; margin-bottom: 16px;">
          <div>
            <h1 style="font-size: 20px; font-weight: 800; color: #111827; margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">MAULI SERVICE CENTER PVT. LTD.</h1>
            <div style="font-size: 12.5px; font-weight: 600; color: #374151; margin-top: 2px;">${b.plant_name || 'Mauli Service Center - I'} &bull; Authorized Two-Wheeler Workshop</div>
            <div style="font-size: 11px; color: #6b7280; margin-top: 1px;">Chintamani Chowk, Ravet, Pune, Maharashtra - 412101 &bull; Ph: +91 78880 10210</div>
          </div>
          <div style="text-align: right;">
            <div style="display: inline-block; border: 2px solid #111827; padding: 5px 12px; font-weight: 800; font-size: 13px; text-transform: uppercase; background: #f3f4f6;">
              OPENING STOCK VOUCHER
            </div>
            <div style="font-family: monospace; font-size: 12px; font-weight: 700; color: #1f2937; margin-top: 5px;">${b.batch_no}</div>
            <div style="font-size: 11px; color: #4b5563;">Opening Date: <strong>${window.formatDate(b.opening_date)}</strong></div>
            <div style="font-size: 11px; color: #4b5563;">Financial Year: <strong>${b.financial_year || '2026-2027'}</strong></div>
          </div>
        </div>

        <!-- Metadata Grid -->
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 12px;">
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; width: 22%; font-weight: 600;">Store / Warehouse:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; width: 28%; font-weight: 700;">${b.store_name || b.warehouse_id}</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; width: 22%; font-weight: 600;">Facility:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; width: 28%; font-weight: 700;">${b.plant_name || (window.DB && window.DB.getById('plants', b.plant_id)?.name) || (b.plant_id === 'PLANT-02' ? 'Mauli Service Center - II' : 'Mauli Service Center - I')}</td>
          </tr>
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; font-weight: 600;">Source / Reference:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db;">${b.ref_no || b.source_system || 'Physical Stock Audit Count'}</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; font-weight: 600;">Batch Status:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-weight: 700;">
              <span style="display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; ${b.status === 'POSTED' ? 'background: #dcfce7; color: #166534;' : b.status === 'APPROVED' ? 'background: #dbeafe; color: #1e40af;' : b.status === 'SUBMITTED' ? 'background: #fef3c7; color: #92400e;' : 'background: #f3f4f6; color: #374151;'}">${b.status}</span>
            </td>
          </tr>
        </table>

        <!-- Line Items Table -->
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 11.5px;">
          <thead>
            <tr style="background: #111827; color: #ffffff;">
              <th style="padding: 7px 6px; border: 1px solid #111827; text-align: center; width: 35px;">#</th>
              <th style="padding: 7px 8px; border: 1px solid #111827; text-align: left; width: 110px;">Item Code</th>
              <th style="padding: 7px 8px; border: 1px solid #111827; text-align: left;">Item Description</th>
              <th style="padding: 7px 8px; border: 1px solid #111827; text-align: left; width: 90px;">Category</th>
              <th style="padding: 7px 8px; border: 1px solid #111827; text-align: left; width: 85px;">Bin Location</th>
              <th style="padding: 7px 8px; border: 1px solid #111827; text-align: left; width: 85px;">Batch / Lot</th>
              <th style="padding: 7px 8px; border: 1px solid #111827; text-align: right; width: 75px;">Qty</th>
              <th style="padding: 7px 8px; border: 1px solid #111827; text-align: right; width: 80px;">Rate (₹)</th>
              <th style="padding: 7px 8px; border: 1px solid #111827; text-align: right; width: 95px;">Net Value (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${(b.items || []).map((it, idx) => {
              const qty = Number(it.opening_qty || 0);
              const rate = Number(it.unit_cost || 0);
              const val = Number(it.net_value || (qty * rate) || 0);
              return `
                <tr style="background: ${idx % 2 === 0 ? '#ffffff' : '#f9fafb'};">
                  <td style="padding: 6px 4px; border: 1px solid #d1d5db; text-align: center; font-weight: 600;">${idx + 1}</td>
                  <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-family: monospace; font-weight: 700; color: #1d4ed8;">${it.item_code}</td>
                  <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-weight: 500;">${it.item_name}</td>
                  <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-size: 10.5px;">${it.category || 'SPARE PARTS'}</td>
                  <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-family: monospace; font-size: 11px;">${(window.DB && typeof window.DB.resolveItemMappedBin === 'function' ? window.DB.resolveItemMappedBin(it.item_code, it.bin_id || it.bin_code).bin_code : (it.bin_code || it.bin_id)) || '—'}</td>
                  <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-family: monospace; font-size: 11px;">${it.batch_no || it.serial_no || '—'}</td>
                  <td style="padding: 6px 8px; border: 1px solid #d1d5db; text-align: right; font-weight: 700; font-family: monospace;">${qty} ${it.uom || 'NOS'}</td>
                  <td style="padding: 6px 8px; border: 1px solid #d1d5db; text-align: right; font-family: monospace;">₹${rate.toFixed(2)}</td>
                  <td style="padding: 6px 8px; border: 1px solid #d1d5db; text-align: right; font-weight: 700; font-family: monospace; color: #047857;">₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
          <tfoot>
            <tr style="background: #e5e7eb; font-weight: 800; border-top: 2px solid #111827;">
              <td colspan="6" style="padding: 8px 10px; border: 1px solid #d1d5db; text-align: right;">Total Opening Inventory:</td>
              <td style="padding: 8px; border: 1px solid #d1d5db; text-align: right; font-family: monospace;">${totalQty.toLocaleString('en-IN')} Units</td>
              <td style="padding: 8px; border: 1px solid #d1d5db;"></td>
              <td style="padding: 8px; border: 1px solid #d1d5db; text-align: right; font-family: monospace; color: #047857; font-size: 12.5px;">₹${totalVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            </tr>
          </tfoot>
        </table>

        <!-- Signatures & Authorization Box -->
        <div style="margin-top: 36px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; text-align: center; font-size: 11px; page-break-inside: avoid;">
          <div style="border-top: 1px dashed #4b5563; padding-top: 6px;">
            <div style="font-weight: 700; color: #111827;">Prepared By</div>
            <div style="color: #4b5563; margin-top: 2px;">${b.created_by || 'Store Executive'}</div>
            <div style="font-size: 10px; color: #9ca3af;">${b.created_at ? window.formatDate(b.created_at) : window.formatDate(b.opening_date)}</div>
          </div>
          <div style="border-top: 1px dashed #4b5563; padding-top: 6px;">
            <div style="font-weight: 700; color: #111827;">Verified / Store In-charge</div>
            <div style="color: #4b5563; margin-top: 2px;">Store Supervisor</div>
            <div style="font-size: 10px; color: #9ca3af;">Physical Count Verified</div>
          </div>
          <div style="border-top: 1px dashed #4b5563; padding-top: 6px;">
            <div style="font-weight: 700; color: #111827;">Authorized Signatory</div>
            <div style="color: #4b5563; margin-top: 2px;">${b.approved_by || 'Facility Head / Accounts'}</div>
            <div style="font-size: 10px; color: #9ca3af;">${b.approved_at ? window.formatDate(b.approved_at) : 'Official Seal'}</div>
          </div>
        </div>

        <div style="margin-top: 20px; text-align: center; font-size: 10px; color: #9ca3af; border-top: 1px solid #e5e7eb; padding-top: 6px;">
          Generated via ISCM Intelligent Supply Chain Management &bull; Computer Generated Opening Stock Document
        </div>
      </div>
      `;
    }

    window.State.showModal({
      title: `🖨️ Print Opening Stock Voucher: ${b.batch_no}`,
      contentHtml: printHtml,
      maxWidth: '920px',
      footerHtml: `
        <button class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
        <button class="btn btn-primary" onclick="if (window.DocPrintConfigModule && typeof window.DocPrintConfigModule.printConfiguredDocument === 'function') { window.DocPrintConfigModule.printConfiguredDocument('OPENING_STOCK', '${facId}', '${b.id || b.batch_no}'); } else { window.print(); }">
          🖨️ Print / Save as PDF
        </button>
      `
    });
  },

  deleteInventoryBatch(batchId) {
    const batches = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('openingInventoryBatches') || []) : [];
    const b = batches.find(x => x.id === batchId || x.batch_no === batchId);
    if (!b) {
      if (window.State && window.State.showToast) window.State.showToast('Opening stock batch not found.', 'error');
      return;
    }

    if (b.status === 'POSTED') {
      if (window.State && window.State.showToast) {
        window.State.showToast(`Cannot delete Opening Stock Batch "${b.batch_no}": already POSTED and locked.`, 'error');
      }
      return;
    } else {
      if (!confirm(`Are you sure you want to delete Opening Stock Batch "${b.batch_no}"?\n\nThis action cannot be undone.`)) {
        return;
      }
    }

    // Remove from array and save
    const updated = batches.filter(x => x.id !== b.id);
    if (window.DB && window.DB.data) {
      window.DB.data.openingInventoryBatches = updated;
    }
    if (typeof window.DB.saveData === 'function') {
      window.DB.saveData();
    }

    if (window.DB && typeof window.DB.logAudit === 'function') {
      window.DB.logAudit(
        'DELETE_OPENING_BALANCE',
        'INVENTORY',
        b.batch_no,
        `Opening stock batch ${b.batch_no} was deleted.`
      );
    }

    if (window.State && window.State.showToast) {
      window.State.showToast(`Opening stock batch ${b.batch_no} deleted successfully.`, 'success');
    }
    if (window.State && typeof window.State.closeModal === 'function') {
      window.State.closeModal();
    }
    this.render();
  },

  reversePostedBatchStock(b) {
    const balances = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('inventoryBalances') || []) : [];
    const allItems = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('items') || []) : [];
    (b.items || []).forEach(it => {
      const matchedItem = allItems.find(m => m.code === it.item_code || m.id === it.item_code);
      const matchedItemId = matchedItem ? matchedItem.id : null;
      const targetBatch = String(it.batch_no || it.batch_number || 'LOT-2026-OB').trim();
      const bal = balances.find(bal => 
        (bal.item_code === it.item_code || bal.item_sku === it.item_code || (matchedItemId && bal.item_id === matchedItemId)) &&
        (b.warehouse_id ? (bal.warehouse_id === b.warehouse_id || bal.store_id === b.warehouse_id) : (bal.plant_id === b.plant_id)) &&
        String(bal.batch_number || bal.batch_no || 'LOT-GEN').trim().toLowerCase() === targetBatch.toLowerCase()
      );
      if (bal) {
        bal.on_hand = Math.max(0, (Number(bal.on_hand) || 0) - Number(it.opening_qty));
        bal.available = Math.max(0, (Number(bal.available) || 0) - Number(it.opening_qty));
        if (bal.quantity !== undefined) bal.quantity = Math.max(0, (Number(bal.quantity) || 0) - Number(it.opening_qty));
        bal.last_updated = new Date().toISOString();
        window.DB.upsert('inventoryBalances', bal);
      }
    });
  },

  /* -------------------------------------------------------------------------
     MODALS: BULK EXCEL / CSV IMPORT (BRD §7.1 & §8)
     ------------------------------------------------------------------------- */
  showImportExcelModal() {
    const qCfg = this.getQtyValidationConfig();
    const contentHtml = `
      <div style="display: flex; flex-direction: column; gap: 14px;">
        <div style="background: rgba(99, 102, 241, 0.08); border: 1px solid rgba(99, 102, 241, 0.25); border-radius: var(--radius-md); padding: 12px 14px; font-size: 12px;">
          <strong>Bulk Excel / CSV Import Guidelines:</strong>
          <ul style="margin: 6px 0 0 18px; padding: 0; line-height: 1.5;">
            <li>Columns: <code>item_code, item_name, store_id, bin_id, batch_no, opening_qty, uom, unit_cost</code>.</li>
            <li>Opening Qty rules: Mandatory integer between <strong>${qCfg.minQty}</strong> and <strong>${qCfg.maxQty}</strong> (${qCfg.decimalPlaces} decimal places; zero, negative, blank &amp; special characters not allowed; spaces trimmed).</li>
            <li>Item codes &amp; UOM must match Item Master; Batch No is required for batch-managed items; Warehouse/Bin allocation &amp; unique Item + Warehouse + Batch are enforced.</li>
          </ul>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center;">
          <button type="button" class="btn btn-outline btn-sm" onclick="window.OpeningBalanceModule.downloadSampleCsv()" style="display: inline-flex; align-items: center; gap: 6px;">
            <span>📄</span> <span>Download CSV Template (.csv)</span>
          </button>
          <span style="font-size: 11.5px; color: var(--text-muted);">Standard Excel / CSV UTF-8</span>
        </div>

        <!-- File Upload Area -->
        <div style="border: 2px dashed var(--border-color); border-radius: var(--radius-md); padding: 25px; text-align: center; background: rgba(0,0,0,0.15); cursor: pointer;" onclick="document.getElementById('ob-file-input').click()">
          <span style="font-size: 32px;">📊</span>
          <div style="font-weight: 700; margin-top: 6px;">Click or Drag & Drop Opening Stock Spreadsheet</div>
          <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Supported file types: .csv, .txt</div>
          <input type="file" id="ob-file-input" accept=".csv,.txt" style="display: none;" onchange="window.OpeningBalanceModule.handleFileSelected(event)">
        </div>

        <!-- Preview Container -->
        <div id="ob-import-preview" style="display: none;"></div>

        <div style="display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--border-subtle); padding-top: 10px;">
          <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
        </div>
      </div>
    `;

    window.State.showModal({
      title: 'Bulk Excel / CSV Opening Stock Import',
      contentHtml,
      maxWidth: '820px'
    });
  },

  downloadSampleCsv() {
    const items = (window.DB && window.DB.getAll('items')) || [];
    const stores = (window.DB && window.DB.getAll('warehouses')) || [];
    const defStore = (stores[0] && stores[0].id) || 'WH-PUN-MAIN';
    const sampleItems = items.filter(it => it.stockable_yn !== 'N' && String(it.item_type || '').toLowerCase() !== 'labour').slice(0, 3);
    const lines = ['item_code,item_name,store_id,bin_id,batch_no,opening_qty,uom,unit_cost'];
    if (sampleItems.length > 0) {
      sampleItems.forEach((it, idx) => {
        const code = it.item_code || it.code || it.id;
        const name = String(it.item_name || it.name || code).replace(/,/g, ' ');
        const mapped = (window.DB && typeof window.DB.resolveItemMappedBin === 'function')
          ? window.DB.resolveItemMappedBin(it)
          : { bin_id: it.bin_id || '' };
        const binId = mapped.bin_id || ((window.DB && window.DB.getBinMasterOptions && (window.DB.getBinMasterOptions(defStore)[0] || {}).id) || 'BIN-PUN-A01');
        const uom = this.getItemConfiguredUom(it);
        const cost = Number(it.standard_cost || it.cost_price || it.purchase_price || 150);
        const qtys = [25, 40, 15];
        lines.push(`${code},${name},${defStore},${binId},LOT-2026-IMP-${idx + 1},${qtys[idx] || 10},${uom},${cost}`);
      });
    } else {
      lines.push(`ITEM-2W-001,Front Brake Pad Set,${defStore},BIN-PUN-A01,LOT-2026-001,25,SET,150`);
    }

    const csvContent = "data:text/csv;charset=utf-8," + lines.join('\n') + '\n';
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "ISCM_Opening_Stock_Template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.State.showToast('Sample CSV template downloaded successfully.', 'success');
  },

  handleFileSelected(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target.result;
      this.parseAndPreviewCsv(text);
    };
    reader.readAsText(file);
  },

  parseAndPreviewCsv(text) {
    const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      window.State.showToast('CSV file is empty or invalid format.', 'warning');
      return;
    }

    const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
    const colIdx = (names, fallback) => {
      for (const n of names) {
        const i = headers.indexOf(n);
        if (i !== -1) return i;
      }
      return fallback;
    };

    const idxCode = colIdx(['item_code', 'code', 'sku'], 0);
    const idxName = colIdx(['item_name', 'name', 'description'], 1);
    const idxStore = colIdx(['store_id', 'warehouse_id', 'store', 'warehouse'], 2);
    const idxBin = colIdx(['bin_id', 'bin', 'bin_code'], 3);
    const idxBatch = colIdx(['batch_no', 'batch', 'lot_no'], 4);
    const idxQty = colIdx(['opening_qty', 'qty', 'quantity'], 5);
    const idxUom = headers.indexOf('uom');
    const idxCost = colIdx(['unit_cost', 'cost', 'rate'], idxUom !== -1 ? 7 : 6);

    const allItems = (window.DB && window.DB.getAll('items')) || [];
    const parsedRows = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map(c => c.trim());
      if (cols.length < 2 || cols.every(c => !c)) continue;
      const rawCode = cols[idxCode] || '';
      const matchedItem = rawCode ? allItems.find(it => String(it.item_code || it.code || it.id || '').trim().toUpperCase() === rawCode.toUpperCase()) : null;
      const rawBin = idxBin >= 0 && cols[idxBin] !== undefined ? cols[idxBin] : '';
      const resolvedBin = (rawCode && window.DB && typeof window.DB.resolveItemMappedBin === 'function')
        ? window.DB.resolveItemMappedBin(matchedItem || rawCode, rawBin)
        : { bin_id: rawBin, bin_code: rawBin };
      const rowStoreId = idxStore >= 0 && cols[idxStore] !== undefined ? cols[idxStore] : '';
      const qtyRaw = idxQty >= 0 && cols[idxQty] !== undefined ? String(cols[idxQty]).trim() : '';
      const qRes = this.validateOpeningQty(qtyRaw, matchedItem, rowStoreId ? { store_id: rowStoreId } : null);
      const cleanQty = qRes.valid ? qRes.value : 0;
      const costRaw = idxCost >= 0 && cols[idxCost] !== undefined ? Number(cols[idxCost] || 0) : 100;
      const unitCost = Number.isFinite(costRaw) && costRaw >= 0 ? costRaw : 0;

      parsedRows.push({
        item_code: rawCode,
        item_name: (idxName >= 0 && cols[idxName]) || (matchedItem && (matchedItem.item_name || matchedItem.name)) || rawCode,
        uom: (idxUom !== -1 && cols[idxUom]) ? cols[idxUom].toUpperCase() : (matchedItem ? this.getItemConfiguredUom(matchedItem) : ''),
        store_id: idxStore >= 0 && cols[idxStore] !== undefined ? cols[idxStore] : '',
        bin_id: resolvedBin.bin_id || rawBin || '',
        bin_code: resolvedBin.bin_code || rawBin || '',
        batch_no: idxBatch >= 0 && cols[idxBatch] !== undefined ? cols[idxBatch] : '',
        opening_qty: cleanQty,
        opening_qty_raw: qtyRaw,
        unit_cost: unitCost,
        net_value: cleanQty * unitCost
      });
    }

    if (parsedRows.length === 0) {
      window.State.showToast('No data rows found in CSV file.', 'warning');
      return;
    }

    const validation = this.validateOpeningBatchRows(parsedRows, {
      warehouseId: parsedRows[0].store_id,
      strictItemMaster: true
    });
    window._obLastParsedCsvRows = parsedRows;

    const preview = document.getElementById('ob-import-preview');
    if (!preview) return;

    const errorCount = validation.rowErrors.filter(e => e.general && e.general.length > 0).length;
    preview.style.display = 'block';
    preview.innerHTML = `
      <div style="margin-top: 10px;">
        <div style="font-weight: 700; font-size: 13px; color: ${validation.valid ? 'var(--color-success)' : 'var(--color-danger)'}; margin-bottom: 6px;">
          ${validation.valid
            ? `✓ All ${parsedRows.length} rows passed validation and are ready to import:`
            : `✕ ${errorCount} of ${parsedRows.length} rows failed validation (${this.esc(validation.firstError)}):`
          }
        </div>
        <div class="table-responsive" style="max-height: 220px; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: 4px;">
          <table class="data-table" style="font-size: 11px; width: 100%;">
            <thead><tr><th>Item Code</th><th>Store</th><th>Bin</th><th>Batch</th><th>Qty (UOM)</th><th>Validation Status</th><th class="text-right">Valuation</th></tr></thead>
            <tbody>
              ${parsedRows.map((r, idx) => {
                const rowErrs = (validation.rowErrors[idx] && validation.rowErrors[idx].general) || [];
                const ok = rowErrs.length === 0;
                return `
                <tr style="${ok ? '' : 'background: rgba(239,68,68,0.08);'}">
                  <td class="cell-mono font-bold">${this.esc(r.item_code || '—')}</td>
                  <td>${this.esc(r.store_id || '—')}</td>
                  <td class="cell-mono">${this.esc(r.bin_code || r.bin_id || '—')}</td>
                  <td class="cell-mono">${this.esc(r.batch_no || '—')}</td>
                  <td class="cell-mono font-bold">${this.esc(r.opening_qty_raw !== '' ? r.opening_qty_raw : '(Blank)')} ${this.esc(r.uom || '')}</td>
                  <td style="color: ${ok ? 'var(--color-success)' : 'var(--color-danger)'}; font-weight: 600;">
                    ${ok ? '✓ Valid' : this.esc(rowErrs[0])}
                  </td>
                  <td class="text-right cell-mono font-bold" style="color: var(--color-success);">₹${Number(r.net_value || 0).toFixed(2)}</td>
                </tr>
              `;
              }).join('')}
            </tbody>
          </table>
        </div>
        <div style="margin-top: 10px; text-align: right;">
          <button type="button" class="btn btn-primary btn-sm" ${validation.valid ? '' : 'disabled title="Fix CSV validation errors before importing"'} onclick="window.OpeningBalanceModule.importParsedRows(window._obLastParsedCsvRows)">
            ${validation.valid ? `🚀 Create Batch from ${parsedRows.length} Valid Rows` : `Fix ${errorCount} Invalid Row(s) to Import`}
          </button>
        </div>
      </div>
    `;
  },

  importParsedRows(rows) {
    if (!rows || rows.length === 0) return;

    const allStores = (window.DB && window.DB.getAll('warehouses')) || [];
    const allPlants = (window.DB && window.DB.getAll('plants')) || [];
    const firstStoreId = rows[0].store_id || '';
    const storeObj = allStores.find(s => s.id === firstStoreId || String(s.code || '').toUpperCase() === String(firstStoreId).toUpperCase());
    const effStoreId = storeObj ? storeObj.id : firstStoreId;
    const effPlantId = (storeObj && storeObj.plant_id) || ((allPlants[0] && allPlants[0].id) || 'PLANT-01');
    const plantObj = allPlants.find(p => p.id === effPlantId);

    const todayStr = new Date().toISOString().split('T')[0];
    const pastExpiryRow = rows.find(r => r.expiry_date && String(r.expiry_date).trim() <= todayStr);
    if (pastExpiryRow) {
      const msg = `Invalid Expiry Date for "${pastExpiryRow.item_name || pastExpiryRow.item_code || 'Item'}": Batch expiry must be a future date (after ${todayStr}).`;
      const bannerEl = document.getElementById('ob-batch-error-banner');
      if (bannerEl) {
        bannerEl.style.display = 'block';
        bannerEl.textContent = msg;
      }
      if (window.State && window.State.showToast) window.State.showToast(msg, 'error');
      return;
    }

    const validation = this.validateOpeningBatchRows(rows, {
      plantId: effPlantId,
      warehouseId: effStoreId,
      strictItemMaster: true
    });
    if (!validation.valid) {
      window.State.showToast(validation.firstError, 'error');
      return;
    }

    const sanitized = rows.map(r => {
      const qCheck = this.validateOpeningQty(r.opening_qty_raw !== undefined ? r.opening_qty_raw : r.opening_qty, null, { store_id: r.store_id || effStoreId });
      const qtyVal = qCheck.valid ? qCheck.value : Number(r.opening_qty);
      const copy = { ...r };
      delete copy.opening_qty_raw;
      return {
        ...copy,
        store_id: copy.store_id || effStoreId,
        opening_qty: qtyVal,
        net_value: qtyVal * Number(copy.unit_cost || 0)
      };
    });

    const newBatch = {
      id: `OB-INV-${Date.now()}`,
      batch_no: `OB/INV/2026/${String((window.DB.getAll('openingInventoryBatches') || []).length + 1).padStart(4, '0')}`,
      company_id: 'COMP-01',
      company_name: 'Mauli Service Center Pvt. Ltd.',
      plant_id: effPlantId,
      plant_name: (plantObj && plantObj.name) || effPlantId,
      warehouse_id: effStoreId,
      store_name: (storeObj && storeObj.name) || effStoreId,
      financial_year: this.selectedYear,
      opening_date: this.getTodayDate(),
      ref_no: 'CSV-BULK-IMPORT',
      source_system: 'Bulk CSV Upload',
      status: 'DRAFT',
      created_by: (window.State && window.State.currentUser && window.State.currentUser.display_name) || 'Pravin Patil',
      created_at: new Date().toISOString(),
      items: sanitized
    };

    window.DB.insert('openingInventoryBatches', newBatch);
    const batchDate = this.getRecordDate({ opening_date: newBatch.opening_date });
    if (batchDate) {
      if (this.fromDate && batchDate < this.fromDate) this.fromDate = batchDate;
      if (this.toDate && batchDate > this.toDate) this.toDate = batchDate;
    }
    if (window.PaginationHelper) window.PaginationHelper.reset('opening-balance');
    window.State.closeModal();
    window.State.showToast(`Batch ${newBatch.batch_no} created with ${sanitized.length} imported items (Draft).`, 'success');
    this.render();
  },

  /* -------------------------------------------------------------------------
     HELPERS & UTILS
     ------------------------------------------------------------------------- */
  getStatusBadge(status) {
    switch (status) {
      case 'DRAFT': return '<span class="badge badge-subtle" style="font-size: 10.5px;">Draft</span>';
      case 'SUBMITTED': return '<span class="badge badge-primary" style="font-size: 10.5px;">Submitted</span>';
      case 'APPROVED': return '<span class="badge badge-warning" style="font-size: 10.5px;">Approved</span>';
      case 'POSTED': return '<span class="badge badge-success" style="font-size: 10.5px; font-weight: 700;">✓ Posted</span>';
      case 'REJECTED': return '<span class="badge badge-danger" style="font-size: 10.5px;">Rejected</span>';
      default: return `<span class="badge badge-subtle">${status || 'Draft'}</span>`;
    }
  },

  setPage(page) {
    if (window.PaginationHelper) window.PaginationHelper.setPage('opening-balance', page);
    const body = document.getElementById('ob-tab-body');
    if (body) body.innerHTML = this.renderActiveTabContent();
    else this.render();
  },

  setPageSize(size) {
    if (window.PaginationHelper) window.PaginationHelper.setPageSize('opening-balance', size);
    const body = document.getElementById('ob-tab-body');
    if (body) body.innerHTML = this.renderActiveTabContent();
    else this.render();
  },

  setSearch(q) {
    this.searchQuery = q;
    if (window.PaginationHelper) window.PaginationHelper.reset('opening-balance');
    const body = document.getElementById('ob-tab-body');
    if (body) body.innerHTML = this.renderActiveTabContent();
    else this.render();
  },

  setStoreFilter(st) {
    this.selectedStore = st;
    if (window.PaginationHelper) window.PaginationHelper.reset('opening-balance');
    const body = document.getElementById('ob-tab-body');
    if (body) body.innerHTML = this.renderActiveTabContent();
    else this.render();
  },

  setStatusFilter(stat) {
    this.statusFilter = stat;
    if (window.PaginationHelper) window.PaginationHelper.reset('opening-balance');
    const body = document.getElementById('ob-tab-body');
    if (body) body.innerHTML = this.renderActiveTabContent();
    else this.render();
  }
};
