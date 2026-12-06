/* ==========================================================================
   ENTERPRISE ISCM - STOCK ADJUSTMENT MODULE
   Two-Wheeler Workshop Stock Adjustment, Multi-Item Voucher Management,
   Damage / Scrap Write-Off & Stock Ledger Posting
   ========================================================================== */

window.AdjustmentsModule = {
  searchQuery: '',
  storeFilter: 'ALL',
  directionFilter: 'ALL',
  statusFilter: 'ALL',
  fromDate: undefined,
  toDate: undefined,

  getTodayDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  getRecordDate(a) {
    if (!a) return '';
    const raw = a.date || a.adjustment_date || a.created_at || a.createdAt;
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

  clearDateFilter() {
    this.fromDate = '';
    this.toDate = '';
    if (window.PaginationHelper) window.PaginationHelper.reset('stock-adjustments');
    this.render();
  },

  setAllDatesFilter() {
    this.clearDateFilter();
  },

  setTodayFilter() {
    const today = this.getTodayDate();
    this.fromDate = today;
    this.toDate = today;
    if (window.PaginationHelper) window.PaginationHelper.reset('stock-adjustments');
    this.render();
  },

  // ---------------------------------------------------------------------------
  // RBAC & PERMISSION MATRIX HELPERS
  // ---------------------------------------------------------------------------
  canApproveAdjustment(totalAmount = 0) {
    if (!window.State || typeof window.State.hasPermission !== 'function') return true;
    const hasPerm = window.State.hasPermission('ADJUSTMENTS', 'APPROVE') ||
                    window.State.hasPermission('STORE_TX_STOCK_ADJUSTMENT', 'APPROVE') ||
                    window.State.hasPermission('STOCK_ADJUSTMENT', 'APPROVE');
    if (!hasPerm) return false;

    // If financial limit is configured, also verify transaction amount
    if (totalAmount > 0 && typeof window.State.checkAmountApprovalLimit === 'function') {
      return window.State.checkAmountApprovalLimit('STOCK_ADJUSTMENT', totalAmount);
    }
    return true;
  },

  canDeleteAdjustment() {
    if (!window.State || typeof window.State.hasPermission !== 'function') return true;
    return window.State.hasPermission('ADJUSTMENTS', 'DELETE') ||
           window.State.hasPermission('STORE_TX_STOCK_ADJUSTMENT', 'DELETE') ||
           window.State.hasPermission('STOCK_ADJUSTMENT', 'DELETE');
  },

  canEditAdjustment() {
    if (!window.State || typeof window.State.hasPermission !== 'function') return true;
    return window.State.hasPermission('ADJUSTMENTS', 'EDIT') ||
           window.State.hasPermission('STORE_TX_STOCK_ADJUSTMENT', 'EDIT') ||
           window.State.hasPermission('STOCK_ADJUSTMENT', 'EDIT');
  },

  // Multi-item modal state
  modalMode: 'QUANTITY', // 'QUANTITY' | 'COUNT'
  modalItems: [],

  getItem(id) {
    if (!id || !window.DB) return null;
    if (typeof window.DB.getById === 'function') {
      const it = window.DB.getById('items', id);
      if (it) return it;
    }
    const all = (typeof window.DB.getAll === 'function') ? (window.DB.getAll('items') || []) : (window.DB.data?.items || []);
    const target = String(id).trim().toLowerCase();
    return all.find(i => (i.id && String(i.id).toLowerCase() === target) || (i.code && String(i.code).toLowerCase() === target)) || null;
  },

  getWarehouse(id) {
    if (!id || !window.DB) return null;
    if (typeof window.DB.getById === 'function') {
      const wh = window.DB.getById('warehouses', id);
      if (wh) return wh;
    }
    const all = (typeof window.DB.getAll === 'function') ? (window.DB.getAll('warehouses') || []) : (window.DB.data?.warehouses || []);
    const target = String(id).trim().toLowerCase();
    return all.find(w => (w.id && String(w.id).toLowerCase() === target) || (w.code && String(w.code).toLowerCase() === target)) || null;
  },

  getAllMasterItems() {
    let items = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('items') || []) : [];
    if (items.length === 0 && window.BillingModule && typeof window.BillingModule.ensureDefaultMasterItems === 'function') {
      items = window.BillingModule.ensureDefaultMasterItems() || [];
    }
    const seen = new Set();
    return items.filter(it => {
      const key = String(it.code || it.id || '').trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  },

  getItemTotalStock(storeId, itemId) {
    if (!itemId || !window.DB) return 0;
    const itemObj = this.getItem(itemId);
    const targetWh = String(storeId || '').trim().toLowerCase();
    const targetItem = String(itemId || '').trim().toLowerCase();
    const targetCode = String(itemObj?.code || '').trim().toLowerCase();

    const balances = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('inventoryBalances') || []) : (window.DB?.data?.inventoryBalances || []);
    let total = 0;
    balances.forEach(b => {
      const bWh = String(b.warehouse_id || b.store_id || '').trim().toLowerCase();
      const bItem = String(b.item_id || '').trim().toLowerCase();
      const bCode = String(b.item_code || '').trim().toLowerCase();
      if ((!targetWh || bWh === targetWh) && (bItem === targetItem || bCode === targetCode || (targetCode && bItem === targetCode))) {
        total += Number(b.on_hand ?? b.on_hand_qty ?? b.quantity_on_hand ?? b.quantity ?? b.available ?? 0);
      }
    });
    return total;
  },

  getItemBatches(storeId, itemId) {
    if (!itemId || !window.DB) return [];
    const itemObj = this.getItem(itemId);
    const targetWh = String(storeId || '').trim().toLowerCase();
    const targetItem = String(itemId || '').trim().toLowerCase();
    const targetCode = String(itemObj?.code || '').trim().toLowerCase();

    const balances = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('inventoryBalances') || []) : (window.DB?.data?.inventoryBalances || []);
    const batchMap = new Map();

    balances.forEach(b => {
      const bWh = String(b.warehouse_id || b.store_id || '').trim().toLowerCase();
      const bItem = String(b.item_id || '').trim().toLowerCase();
      const bCode = String(b.item_code || '').trim().toLowerCase();
      if ((!targetWh || bWh === targetWh) && (bItem === targetItem || bCode === targetCode || (targetCode && bItem === targetCode))) {
        const bNum = String(b.batch_number || b.batch_no || b.batch || '').trim();
        if (bNum) {
          const qty = Number(b.on_hand ?? b.on_hand_qty ?? b.quantity_on_hand ?? b.quantity ?? b.available ?? 0);
          if (!batchMap.has(bNum)) {
            batchMap.set(bNum, { batch_number: bNum, onHand: qty });
          } else {
            batchMap.get(bNum).onHand += qty;
          }
        }
      }
    });

    // Also check itemBatches table if no balances recorded yet
    if (batchMap.size === 0) {
      const itemBatches = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('itemBatches') || []) : [];
      itemBatches.forEach(ib => {
        const iItem = String(ib.item_id || '').trim().toLowerCase();
        const iCode = String(ib.item_code || '').trim().toLowerCase();
        if (iItem === targetItem || iCode === targetCode || (targetCode && iItem === targetCode)) {
          const bNum = String(ib.batch_number || ib.batch_no || ib.batch || '').trim();
          if (bNum && !batchMap.has(bNum)) {
            batchMap.set(bNum, { batch_number: bNum, onHand: Number(ib.current_quantity || ib.initial_quantity || 0) });
          }
        }
      });
    }

    return Array.from(batchMap.values());
  },

  getStoreStock(storeId, itemId, batchNumber = null) {
    const balances = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('inventoryBalances') || []) : (window.DB?.data?.inventoryBalances || []);
    const itemObj = this.getItem(itemId);
    const targetWh = String(storeId || '').trim().toLowerCase();
    const targetItem = String(itemId || '').trim().toLowerCase();
    const targetCode = String(itemObj?.code || '').trim().toLowerCase();
    const targetBatch = batchNumber ? String(batchNumber).trim().toLowerCase() : null;

    const matchingBalances = balances.filter(b => {
      const bWh = String(b.warehouse_id || b.store_id || '').trim().toLowerCase();
      const bItem = String(b.item_id || '').trim().toLowerCase();
      const bCode = String(b.item_code || '').trim().toLowerCase();
      return (!targetWh || bWh === targetWh) && (bItem === targetItem || bCode === targetCode || (targetCode && bItem === targetCode));
    });

    if (matchingBalances.length === 0) {
      return { onHand: 0, batch: batchNumber || 'LOT-GEN' };
    }

    if (targetBatch) {
      const batchRecord = matchingBalances.find(b => {
        const bBatch = String(b.batch_number || b.batch_no || b.batch || '').trim().toLowerCase();
        return bBatch === targetBatch;
      });
      if (batchRecord) {
        const onHand = Number(batchRecord.on_hand ?? batchRecord.on_hand_qty ?? batchRecord.quantity_on_hand ?? batchRecord.quantity ?? 0);
        return { onHand, batch: batchRecord.batch_number || batchRecord.batch_no || batchNumber };
      }
      return { onHand: 0, batch: batchNumber };
    }

    const first = matchingBalances[0];
    const onHand = Number(first.on_hand ?? first.on_hand_qty ?? first.quantity_on_hand ?? first.quantity ?? 0);
    const batch = (first.batch_number || first.batch_no || first.batch) ? (first.batch_number || first.batch_no || first.batch) : 'LOT-GEN';
    return { onHand, batch };
  },

  getVoucherItems(a) {
    if (a.items && Array.isArray(a.items) && a.items.length > 0) return a.items;
    return [{
      item_id: a.item_id,
      item_code: a.item_code,
      item_name: a.item_name,
      base_uom: a.base_uom || 'NOS',
      batch_number: a.batch_number || 'LOT-GEN',
      book_qty: a.book_qty !== undefined ? a.book_qty : 0,
      physical_qty: a.physical_qty !== undefined ? a.physical_qty : a.quantity,
      direction: a.adjustment_type || a.direction || 'DECREASE',
      adjustment_type: a.adjustment_type || a.direction || 'DECREASE',
      quantity: Number(a.quantity) || 1,
      unit_cost: Number(a.unit_cost) || 100,
      total_value: Number(a.total_value) || (Number(a.quantity || 1) * Number(a.unit_cost || 100)),
      reason: a.reason_category || a.notes || 'General Adjustment'
    }];
  },

  // Ensure initial realistic sample adjustments exist in DB if empty (skipped after clean-slate reset)
  ensureInitialData() {
    if (!window.DB) return;
    if (!window.DB.data.stockAdjustments) {
      window.DB.data.stockAdjustments = [];
    }
    if (typeof localStorage !== 'undefined' && (localStorage.getItem('STOCKIQ_CLEAN_SLATE_20261129_V3') === 'done' || localStorage.getItem('STOCKIQ_CLEAN_SLATE_20261129_V4') === 'done')) {
      return;
    }
    if (window.DB.data.stockAdjustments.length === 0) {
      const activeWarehouses = (typeof window.DB.getAll === 'function') ? window.DB.getAll('warehouses') : [];
      const defaultWh = activeWarehouses[0] || { id: 'WH-MSC-001', name: 'Mauli Store I (Main Store)', plant_id: 'PLANT-01' };
      const items = (typeof window.DB.getAll === 'function') ? window.DB.getAll('items') : [];
      const itemOil = items.find(i => i.code === 'ITEM-2W-003' || i.name?.includes('Oil')) || items[0] || { id: 'ITEM-2W-003', code: 'ITEM-2W-003', name: 'Engine Oil 10W-30 1L (4T)', standard_cost: 100, base_uom: 'NOS' };
      const itemPlug = items.find(i => i.code === 'ITEM-2W-002' || i.name?.includes('Spark')) || items[1] || { id: 'ITEM-2W-002', code: 'ITEM-2W-002', name: 'Spark Plug (RG4HC)', standard_cost: 85, base_uom: 'NOS' };
      const itemChain = items.find(i => i.code === 'ITEM-2W-010' || i.name?.includes('Chain')) || items[2] || { id: 'ITEM-2W-010', code: 'ITEM-2W-010', name: 'Chain & Sprocket Kit', standard_cost: 1200, base_uom: 'SET' };

      window.DB.data.stockAdjustments = [
        {
          id: 'SA/2026-27/00001',
          adjustment_number: 'SA/2026-27/00001',
          voucher_number: 'SA/2026-27/00001',
          date: '2026-11-05',
          plant_id: defaultWh.plant_id || 'PLANT-01',
          warehouse_id: defaultWh.id,
          store_name: defaultWh.name,
          mode: 'QUANTITY',
          reason_category: 'Handling Damage & Breakage',
          reason_code: 'Handling Damage & Breakage: Dropped during store picking on floor',
          notes: 'Two bottles damaged and punctured during rack stocking. Oil leaked completely.',
          status: 'APPROVED',
          created_by: 'Storekeeper Pravin',
          approved_by: 'Pravin Patil (Inventory Manager)',
          created_at: '2026-11-05T10:15:00.000Z',
          total_items: 1,
          quantity: 2,
          total_value: 200.00,
          net_valuation_impact: -200.00,
          adjustment_type: 'DECREASE',
          item_id: itemOil.id,
          item_code: itemOil.code,
          item_name: itemOil.name,
          base_uom: itemOil.base_uom || 'NOS',
          batch_number: 'LOT-ENG-2601',
          unit_cost: itemOil.standard_cost || 100,
          items: [
            {
              item_id: itemOil.id,
              item_code: itemOil.code,
              item_name: itemOil.name,
              base_uom: itemOil.base_uom || 'NOS',
              batch_number: 'LOT-ENG-2601',
              direction: 'DECREASE',
              adjustment_type: 'DECREASE',
              book_qty: 50,
              physical_qty: 48,
              quantity: 2,
              unit_cost: itemOil.standard_cost || 100,
              total_value: 200.00,
              reason: 'Handling Damage & Breakage'
            }
          ]
        },
        {
          id: 'SA/2026-27/00002',
          adjustment_number: 'SA/2026-27/00002',
          voucher_number: 'SA/2026-27/00002',
          date: '2026-11-05',
          plant_id: defaultWh.plant_id || 'PLANT-01',
          warehouse_id: defaultWh.id,
          store_name: defaultWh.name,
          mode: 'COUNT',
          reason_category: 'Physical Count Variance',
          reason_code: 'Physical Count Variance: Found unrecorded surplus in Bin B-03',
          notes: 'Discrepancy verified during weekly shelf audit. Two genuine plugs found untracked.',
          status: 'APPROVED',
          created_by: 'Storekeeper Pravin',
          approved_by: 'Pravin Patil (Inventory Manager)',
          created_at: '2026-11-05T14:30:00.000Z',
          total_items: 1,
          quantity: 2,
          total_value: 170.00,
          net_valuation_impact: 170.00,
          adjustment_type: 'INCREASE',
          item_id: itemPlug.id,
          item_code: itemPlug.code,
          item_name: itemPlug.name,
          base_uom: itemPlug.base_uom || 'NOS',
          batch_number: 'LOT-SPK-2602',
          unit_cost: itemPlug.standard_cost || 85,
          items: [
            {
              item_id: itemPlug.id,
              item_code: itemPlug.code,
              item_name: itemPlug.name,
              base_uom: itemPlug.base_uom || 'NOS',
              batch_number: 'LOT-SPK-2602',
              direction: 'INCREASE',
              adjustment_type: 'INCREASE',
              book_qty: 20,
              physical_qty: 22,
              quantity: 2,
              unit_cost: itemPlug.standard_cost || 85,
              total_value: 170.00,
              reason: 'Physical Count Variance'
            }
          ]
        },
        {
          id: 'SA/2026-27/00003',
          adjustment_number: 'SA/2026-27/00003',
          voucher_number: 'SA/2026-27/00003',
          date: '2026-11-06',
          plant_id: defaultWh.plant_id || 'PLANT-01',
          warehouse_id: defaultWh.id,
          store_name: defaultWh.name,
          mode: 'QUANTITY',
          reason_category: 'Supplier / Quality Defect',
          reason_code: 'Supplier / Quality Defect: Broken link pin found inside sealed pack',
          notes: 'Pre-fitment inspection showed manufacturing defect. Returned to warranty scrap store.',
          status: 'APPROVED',
          created_by: 'Pravin Patil',
          approved_by: 'Pravin Patil (Inventory Manager)',
          created_at: '2026-11-06T09:20:00.000Z',
          total_items: 1,
          quantity: 1,
          total_value: 1200.00,
          net_valuation_impact: -1200.00,
          adjustment_type: 'DECREASE',
          item_id: itemChain.id,
          item_code: itemChain.code,
          item_name: itemChain.name,
          base_uom: itemChain.base_uom || 'SET',
          batch_number: 'LOT-CHN-2601',
          unit_cost: itemChain.standard_cost || 1200,
          items: [
            {
              item_id: itemChain.id,
              item_code: itemChain.code,
              item_name: itemChain.name,
              base_uom: itemChain.base_uom || 'SET',
              batch_number: 'LOT-CHN-2601',
              direction: 'DECREASE',
              adjustment_type: 'DECREASE',
              book_qty: 15,
              physical_qty: 14,
              quantity: 1,
              unit_cost: itemChain.standard_cost || 1200,
              total_value: 1200.00,
              reason: 'Supplier / Quality Defect'
            }
          ]
        }
      ];
    }

    // Ensure realistic multi-batch inventory balances exist
    if (window.DB) {
      if (!Array.isArray(window.DB.data.inventoryBalances)) {
        window.DB.data.inventoryBalances = [];
      }
      const balances = window.DB.data.inventoryBalances;
      const hasBRK01 = balances.some(b => (b.item_id === 'ITEM-2W-001' || b.item_code === 'ITEM-2W-001') && (b.batch_number === 'LOT-2026-BRK-01' || b.batch_no === 'LOT-2026-BRK-01'));
      if (!hasBRK01) {
        const activeWarehouses = (typeof window.DB.getAll === 'function') ? window.DB.getAll('warehouses') : [];
        const primaryStore = activeWarehouses.find(w => w.id === 'WH-MSC-001' || w.plant_id === 'PLANT-01') || activeWarehouses[0] || { id: 'WH-MSC-001', name: 'Mauli Store I', plant_id: 'PLANT-01' };
        const whList = [primaryStore];

        const seedBatches = [
          { item_id: 'ITEM-2W-001', item_code: 'ITEM-2W-001', batch: 'LOT-2026-BRK-01', qty: 35, uom: 'SET', rate: 180 },
          { item_id: 'ITEM-2W-001', item_code: 'ITEM-2W-001', batch: 'LOT-2026-BRK-02', qty: 15, uom: 'SET', rate: 185 },
          { item_id: 'ITEM-2W-002', item_code: 'ITEM-2W-002', batch: 'LOT-2026-SH-A', qty: 40, uom: 'SET', rate: 140 },
          { item_id: 'ITEM-2W-002', item_code: 'ITEM-2W-002', batch: 'LOT-2026-SH-B', qty: 25, uom: 'SET', rate: 145 },
          { item_id: 'ITEM-2W-003', item_code: 'ITEM-2W-003', batch: 'LOT-ENG-2601', qty: 50, uom: 'BTL', rate: 220 },
          { item_id: 'ITEM-2W-003', item_code: 'ITEM-2W-003', batch: 'LOT-ENG-2602', qty: 30, uom: 'BTL', rate: 225 },
          { item_id: 'ITEM-2W-004', item_code: 'ITEM-2W-004', batch: 'LOT-FLT-26A', qty: 25, uom: 'NOS', rate: 90 },
          { item_id: 'ITEM-2W-004', item_code: 'ITEM-2W-004', batch: 'LOT-FLT-26B', qty: 20, uom: 'NOS', rate: 90 },
          { item_id: 'ITEM-2W-005', item_code: 'ITEM-2W-005', batch: 'LOT-JUP-2601', qty: 30, uom: 'NOS', rate: 110 },
          { item_id: 'ITEM-2W-005', item_code: 'ITEM-2W-005', batch: 'LOT-JUP-2602', qty: 18, uom: 'NOS', rate: 110 },
          { item_id: 'ITEM-2W-006', item_code: 'ITEM-2W-006', batch: 'LOT-SPK-2601', qty: 60, uom: 'NOS', rate: 85 },
          { item_id: 'ITEM-2W-006', item_code: 'ITEM-2W-006', batch: 'LOT-SPK-2602', qty: 40, uom: 'NOS', rate: 85 },
          { item_id: 'ITEM-2W-007', item_code: 'ITEM-2W-007', batch: 'LOT-BAT-26A', qty: 12, uom: 'NOS', rate: 950 },
          { item_id: 'ITEM-2W-007', item_code: 'ITEM-2W-007', batch: 'LOT-BAT-26B', qty: 8, uom: 'NOS', rate: 950 },
          { item_id: 'ITEM-2W-008', item_code: 'ITEM-2W-008', batch: 'LOT-TYR-2601', qty: 20, uom: 'NOS', rate: 1100 },
          { item_id: 'ITEM-2W-008', item_code: 'ITEM-2W-008', batch: 'LOT-TYR-2602', qty: 14, uom: 'NOS', rate: 1100 },
          { item_id: 'ITEM-2W-009', item_code: 'ITEM-2W-009', batch: 'LOT-CLU-2601', qty: 28, uom: 'SET', rate: 380 },
          { item_id: 'ITEM-2W-010', item_code: 'ITEM-2W-010', batch: 'LOT-CHN-2601', qty: 22, uom: 'SET', rate: 850 },
          { item_id: 'ITEM-2W-011', item_code: 'ITEM-2W-011', batch: 'LOT-BLT-2601', qty: 32, uom: 'NOS', rate: 320 },
          { item_id: 'ITEM-2W-012', item_code: 'ITEM-2W-012', batch: 'LOT-FRK-2601', qty: 45, uom: 'CAN', rate: 130 },
          { item_id: 'ITEM-2W-013', item_code: 'ITEM-2W-013', batch: 'LOT-BRK-FL-26', qty: 38, uom: 'BTL', rate: 115 }
        ];

        whList.forEach(targetWh => {
          const whId = targetWh.id;
          const plantId = targetWh.plant_id || 'PLANT-01';

          seedBatches.forEach((sb, idx) => {
            const existing = balances.find(b => 
              (b.warehouse_id === whId || b.store_id === whId) && 
              (b.item_id === sb.item_id || b.item_code === sb.item_code) &&
              (b.batch_number === sb.batch || b.batch_no === sb.batch)
            );
            if (!existing) {
              balances.push({
                id: `BAL-SEED-${whId}-${Date.now().toString(36)}-${idx}`,
                plant_id: plantId,
                warehouse_id: whId,
                store_id: whId,
                item_id: sb.item_id,
                item_code: sb.item_code,
                batch_number: sb.batch,
                batch_no: sb.batch,
                on_hand: sb.qty,
                on_hand_qty: sb.qty,
                quantity_on_hand: sb.qty,
                available: sb.qty,
                available_qty: sb.qty,
                reserved: 0,
                valuation_rate: sb.rate,
                stock_status: 'AVAILABLE',
                created_at: new Date().toISOString()
              });
            }
          });
        });
        if (typeof window.DB.saveData === 'function') window.DB.saveData();
        if (typeof window.DB.emitChange === 'function') window.DB.emitChange('inventoryBalances');
      }
    }
  },

  render(container) {
    if (container) this.container = container;
    const target = this.container || document.getElementById('view-container') || document.getElementById('main-content');
    if (!target) return;

    // Show top bar with title positioned at the top-left (towards arrow)
    const pageTopBar = (typeof document !== 'undefined') ? document.getElementById('page-top-bar') : null;
    if (pageTopBar) pageTopBar.style.display = '';

    const pageTitle = (typeof document !== 'undefined') ? document.getElementById('page-title-text') : null;
    if (pageTitle) pageTitle.textContent = 'Stock Adjustment';

    const breadcrumbsWrap = (typeof document !== 'undefined') ? document.querySelector('.breadcrumbs') : null;
    if (breadcrumbsWrap) breadcrumbsWrap.style.display = 'none';

    this.ensureInitialData();

    // Clean up any legacy stockCounts from DB if present
    if (window.DB && window.DB.data && window.DB.data.stockCounts) {
      delete window.DB.data.stockCounts;
    }

    const plantId = window.State ? window.State.currentPlantId : 'ALL';
    const allAdjustments = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : [];
    const allWarehouses = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('warehouses') || []) : [];

    if (this.fromDate === undefined) this.fromDate = this.getTodayDate();
    if (this.toDate === undefined) this.toDate = this.getTodayDate();
    const fromDate = this.fromDate;
    const toDate = this.toDate;

    // Filter adjustments
    const search = (this.searchQuery || '').toLowerCase().trim();
    const filteredAdjustments = allAdjustments.filter(a => {
      // Store filter
      if (this.storeFilter !== 'ALL' && a.warehouse_id !== this.storeFilter) return false;
      // Direction filter
      if (this.directionFilter !== 'ALL' && a.adjustment_type !== this.directionFilter) return false;
      // Status filter
      if (this.statusFilter !== 'ALL' && a.status !== this.statusFilter) return false;

      // Date range filter
      if (fromDate || toDate) {
        const recDate = this.getRecordDate(a);
        if (recDate) {
          if (fromDate && recDate < fromDate) return false;
          if (toDate && recDate > toDate) return false;
        }
      }

      // Search query
      if (search) {
        const lineItems = this.getVoucherItems(a);
        const matchVoucher = (a.adjustment_number && a.adjustment_number.toLowerCase().includes(search)) ||
          (a.voucher_number && a.voucher_number.toLowerCase().includes(search)) ||
          (a.store_name && a.store_name.toLowerCase().includes(search)) ||
          (a.reason_category && a.reason_category.toLowerCase().includes(search));
        const matchItem = lineItems.some(it =>
          (it.item_code && it.item_code.toLowerCase().includes(search)) ||
          (it.item_name && it.item_name.toLowerCase().includes(search)) ||
          (it.batch_number && it.batch_number.toLowerCase().includes(search))
        );
        if (!matchVoucher && !matchItem) return false;
      }
      return true;
    });

    // Pagination for adjustments
    const pagedAdjustments = (typeof window !== 'undefined' && window.PaginationHelper)
      ? window.PaginationHelper.paginate(filteredAdjustments, 'stock-adjustments')
      : { items: filteredAdjustments, totalRecords: filteredAdjustments.length, totalPages: 1, currentPage: 1, pageSize: 15 };

    target.innerHTML = `
      ${this.renderAdjustmentsTab(filteredAdjustments, pagedAdjustments, allWarehouses, allAdjustments)}
    `;
  },

  // ---------------------------------------------------------------------------
  // STOCK ADJUSTMENT REGISTER
  // ---------------------------------------------------------------------------
  renderAdjustmentsTab(filtered, paged, warehouses, allAdjustments = []) {
    return `
      <div class="content-card" style="margin-top: 0; border-top: none; border-top-left-radius: 0; border-top-right-radius: 0;">
        <!-- Master Header: Title, Controls, Search & Filter -->
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 16px; border-bottom: 1px solid var(--border-subtle); margin: 0;">
          <div>
            <div style="font-size: 15px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
              <span>Stock Adjustment</span>
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <!-- Date Filter (From / To) -->
            <div style="display: flex; align-items: center; gap: 6px;">
              <div style="display: flex; align-items: center; gap: 4px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 2px 6px;">
                <span style="font-size: 11px; color: var(--text-muted); font-weight: 500;">From:</span>
                <input 
                  type="date" 
                  id="adj-from-date" 
                  class="form-control form-control-sm" 
                  style="width: 125px; height: 28px; font-size: 11.5px; padding: 2px 4px; border: none; background: transparent; color: var(--text-primary);" 
                  value="${this.fromDate || ''}" 
                  title="From Date (Default: Today)" 
                  onchange="window.AdjustmentsModule.setFromDate(this.value)"
                />
              </div>
              <div style="display: flex; align-items: center; gap: 4px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 2px 6px;">
                <span style="font-size: 11px; color: var(--text-muted); font-weight: 500;">To:</span>
                <input 
                  type="date" 
                  id="adj-to-date" 
                  class="form-control form-control-sm" 
                  style="width: 125px; height: 28px; font-size: 11.5px; padding: 2px 4px; border: none; background: transparent; color: var(--text-primary);" 
                  value="${this.toDate || ''}" 
                  title="To Date (Default: Today)" 
                  onchange="window.AdjustmentsModule.setToDate(this.value)"
                />
              </div>
            </div>

            <select id="adj-wh-filter" class="form-control form-control-sm" style="width: auto; min-width: 140px;" onchange="window.AdjustmentsModule.onStoreFilterChange(this.value)">
              <option value="ALL" ${this.storeFilter === 'ALL' ? 'selected' : ''}>All Stores / Warehouses</option>
              ${warehouses.map(w => `<option value="${w.id}" ${this.storeFilter === w.id ? 'selected' : ''}>${w.name}</option>`).join('')}
            </select>

            <select id="adj-dir-filter" class="form-control form-control-sm" style="width: auto; min-width: 130px;" onchange="window.AdjustmentsModule.onDirectionFilterChange(this.value)">
              <option value="ALL" ${this.directionFilter === 'ALL' ? 'selected' : ''}>All Directions</option>
              <option value="DECREASE" ${this.directionFilter === 'DECREASE' ? 'selected' : ''}>▼ Decrease</option>
              <option value="INCREASE" ${this.directionFilter === 'INCREASE' ? 'selected' : ''}>▲ Increase</option>
            </select>

            <select id="adj-status-filter" class="form-control form-control-sm" style="width: auto; min-width: 130px;" onchange="window.AdjustmentsModule.onStatusFilterChange(this.value)">
              <option value="ALL" ${this.statusFilter === 'ALL' ? 'selected' : ''}>All Statuses</option>
              <option value="APPROVED" ${this.statusFilter === 'APPROVED' ? 'selected' : ''}>Approved / In Stock</option>
              <option value="PENDING_APPROVAL" ${this.statusFilter === 'PENDING_APPROVAL' ? 'selected' : ''}>Pending Approval</option>
              <option value="REJECTED" ${this.statusFilter === 'REJECTED' ? 'selected' : ''}>Rejected</option>
            </select>

            <!-- Search Input -->
            <div style="position: relative; min-width: 180px; max-width: 230px;">
              <span style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); font-size: 12px; color: var(--text-muted); pointer-events: none;">🔍</span>
              <input 
                type="text" 
                id="adj-search" 
                class="form-control form-control-sm" 
                style="padding-left: 32px !important; padding-right: 28px !important;" 
                placeholder="Search voucher, SKU..." 
                value="${this.searchQuery || ''}" 
                oninput="window.AdjustmentsModule.onSearchInput(this.value)"
              />
              ${this.searchQuery ? `
                <button type="button" onclick="window.AdjustmentsModule.onSearchInput(''); window.AdjustmentsModule.render();" style="position: absolute; right: 8px; top: 50%; transform: translateY(-50%); background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 12px;" title="Clear search">✕</button>
              ` : ''}
            </div>

            ${(this.searchQuery || this.storeFilter !== 'ALL' || this.directionFilter !== 'ALL' || this.statusFilter !== 'ALL') ? `
              <button type="button" class="btn btn-ghost btn-sm" onclick="window.AdjustmentsModule.resetFilters()" style="color: var(--text-muted); font-size: 11.5px; height: 28px;">
                ✕ Reset
              </button>
            ` : ''}

            <button type="button" class="btn btn-primary btn-sm" onclick="window.AdjustmentsModule.showNewAdjustmentModal()" style="display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
              <span>+ New Stock Adjustment</span>
            </button>
          </div>
        </div>

        <!-- Adjustments Data Table -->
        <div class="table-responsive">
          <table class="data-table" style="width: 100%; border-collapse: collapse;">
            <thead>
              <tr>
                <th style="width: 170px;">Voucher #</th>
                <th style="width: 110px;">Date</th>
                <th>Store / Warehouse</th>
                <th>Reason</th>
                <th style="width: 150px;">Status</th>
                <th class="text-right" style="white-space: nowrap; min-width: 190px;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${paged.items.length === 0 ? `
                <tr>
                  <td colspan="6" style="text-align: center; padding: 40px 20px; color: var(--text-muted);">
                    <div style="font-size: 28px; margin-bottom: 8px;">📅</div>
                    <div style="font-size: 14px; font-weight: 600; color: var(--text-secondary);">
                      ${(this.fromDate === this.toDate && this.fromDate === this.getTodayDate())
                        ? `No Stock Adjustment Vouchers found for today (${this.fromDate}).`
                        : `No Stock Adjustment Vouchers found matching the selected date range and criteria.`}
                    </div>
                    ${allAdjustments.length > 0 ? `
                      <div style="font-size: 12px; margin-top: 6px; color: var(--text-muted);">
                        There are ${allAdjustments.length} adjustment records on other dates. <button type="button" class="btn btn-link btn-xs" style="text-decoration: underline; padding: 0; color: var(--primary-400, #38bdf8); cursor: pointer;" onclick="window.AdjustmentsModule.clearDateFilter()">View All Dates</button>
                      </div>
                    ` : ''}
                    <div style="font-size: 12px; margin-top: 8px;">Click "+ New Stock Adjustment" above to record an audited stock adjustment.</div>
                  </td>
                </tr>
              ` : paged.items.map(a => {
                const wh = this.getWarehouse(a.warehouse_id);
                const isApproved = a.status === 'APPROVED';
                const isPending = a.status === 'PENDING_APPROVAL' || a.status === 'PENDING';
                const canApprove = this.canApproveAdjustment(a.total_value || 0);
                const canDelete = this.canDeleteAdjustment();
                const canEdit = this.canEditAdjustment();

                return `
                  <tr style="border-bottom: 1px solid var(--border-subtle);">
                    <td class="cell-mono cell-strong">
                      <a href="javascript:void(0)" onclick="window.AdjustmentsModule.viewVoucher('${a.id || a.adjustment_number}')" style="color: var(--primary-300); text-decoration: none; font-weight: 700;">
                        ${a.voucher_number || a.adjustment_number}
                      </a>
                    </td>
                    <td style="white-space: nowrap; font-size: 12px; color: var(--text-secondary);">
                      ${a.date ? window.formatDate(a.date) : (a.created_at ? window.formatDate(a.created_at) : '—')}
                    </td>
                    <td class="cell-strong" style="font-size: 12px;">
                      ${wh ? wh.name : (a.store_name || a.warehouse_id)}
                    </td>
                    <td style="max-width: 280px;">
                      <div style="font-size: 12px; font-weight: 600; color: var(--text-primary);">${a.reason_category || a.notes || 'General Adjustment'}</div>
                      ${(a.notes && a.notes !== a.reason_category) ? `<div style="font-size: 11px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${a.notes}">${a.notes}</div>` : ''}
                    </td>
                    <td>
                      ${isApproved ? `
                        <span class="status-pill status-approved">✓ Approved / In Stock</span>
                      ` : (isPending ? `
                        <span class="status-pill status-pending">⏳ Pending Approval</span>
                      ` : `
                        <span class="status-pill status-rejected">✕ Rejected</span>
                      `)}
                    </td>
                    <td class="text-right" style="white-space: nowrap;">
                      <div style="display: inline-flex; align-items: center; gap: 4px; justify-content: flex-end;">
                        <!-- View Button -->
                        <button type="button" class="btn btn-icon btn-sm" onclick="window.AdjustmentsModule.viewVoucher('${a.id || a.adjustment_number}')" title="View Voucher Details">
                          ${window.AppIcons ? window.AppIcons.svgView : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>'}
                        </button>

                        <!-- Edit Button -->
                        ${isApproved ? `
                          <button type="button" class="btn btn-icon btn-sm" disabled title="Approved stock adjustments cannot be edited" style="color: var(--text-muted); opacity: 0.35; cursor: not-allowed;">
                            ${window.AppIcons ? window.AppIcons.svgEdit : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>'}
                          </button>
                        ` : (canEdit ? `
                          <button type="button" class="btn btn-icon btn-sm" onclick="window.AdjustmentsModule.editAdjustment('${a.id || a.adjustment_number}')" title="Edit this Stock Adjustment" style="color: var(--primary-300, #38bdf8);">
                            ${window.AppIcons ? window.AppIcons.svgEdit : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>'}
                          </button>
                        ` : `
                          <button type="button" class="btn btn-icon btn-sm" disabled title="Only authorized users with EDIT permission in Permission Matrix can edit stock adjustments" style="color: var(--text-muted); opacity: 0.35; cursor: not-allowed;">
                            ${window.AppIcons ? window.AppIcons.svgEdit : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>'}
                          </button>
                        `)}

                        <!-- Print Button -->
                        <button type="button" class="btn btn-icon btn-sm" onclick="window.AdjustmentsModule.printVoucher('${a.id || a.adjustment_number}')" title="Print Official Voucher" style="color: #a855f7;">
                          ${window.AppIcons && window.AppIcons.svgPrint ? window.AppIcons.svgPrint : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>'}
                        </button>

                        <!-- Delete Button -->
                        ${isApproved ? `
                          <button type="button" class="btn btn-icon btn-sm" disabled title="Approved stock adjustment cannot be deleted (Stock ledger already posted)" style="color: var(--text-muted); opacity: 0.35; cursor: not-allowed;">
                            ${window.AppIcons ? window.AppIcons.svgDelete : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>'}
                          </button>
                        ` : `
                          <button type="button" class="btn btn-icon btn-sm" onclick="window.AdjustmentsModule.deleteAdjustment('${a.id || a.adjustment_number}')" title="Delete this Stock Adjustment" style="color: var(--color-danger, #ef4444);">
                            ${window.AppIcons ? window.AppIcons.svgDelete : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>'}
                          </button>
                        `}

                        <!-- Approval Workflow Button -->
                        ${isApproved ? `
                          <button type="button" class="btn btn-success btn-xs" disabled title="Stock adjustment is approved and posted to live stock ledger" style="height: 26px; padding: 0 8px; font-weight: 600; cursor: default;">✓ Approved</button>
                        ` : (canApprove ? `
                          <button type="button" class="btn btn-warning btn-xs" onclick="window.AdjustmentsModule.approveAdjustment('${a.id || a.adjustment_number}')" title="Approve & Post to Stock Ledger" style="height: 26px; padding: 0 8px; font-weight: 600;">✓ Approve</button>
                        ` : `
                          <button type="button" class="btn btn-secondary btn-xs" disabled title="Only authorized users with APPROVE permission in Permission Matrix can approve stock adjustments" style="height: 26px; padding: 0 8px; font-weight: 600; opacity: 0.45; cursor: not-allowed;">✓ Approve</button>
                        `)}
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        ${(typeof window !== 'undefined' && window.PaginationHelper) ? window.PaginationHelper.render({
          key: 'stock-adjustments',
          pagination: paged,
          onPageChange: 'window.AdjustmentsModule.setAdjustmentsPage',
          onPageSizeChange: 'window.AdjustmentsModule.setAdjustmentsPageSize'
        }) : ''}
      </div>
    `;
  },

  onSearchInput(val) {
    this.searchQuery = val;
    this.render();
  },

  onStoreFilterChange(val) {
    this.storeFilter = val;
    this.render();
  },

  onDirectionFilterChange(val) {
    this.directionFilter = val;
    this.render();
  },

  onStatusFilterChange(val) {
    this.statusFilter = val;
    this.render();
  },

  resetFilters() {
    this.searchQuery = '';
    this.storeFilter = 'ALL';
    this.directionFilter = 'ALL';
    this.statusFilter = 'ALL';
    this.fromDate = this.getTodayDate();
    this.toDate = this.getTodayDate();
    this.render();
  },

  setAdjustmentsPage(page) {
    if (window.PaginationHelper) window.PaginationHelper.setPage('stock-adjustments', page);
    this.render();
  },

  setAdjustmentsPageSize(size) {
    if (window.PaginationHelper) window.PaginationHelper.setPageSize('stock-adjustments', size);
    this.render();
  },

  showQuickAdjustmentModal() {
    return this.showNewAdjustmentModal();
  },

  // ---------------------------------------------------------------------------
  getDefaultStoreId() {
    const currentPlant = (window.State && window.State.currentPlantId) || 'PLANT-01';
    const allWhs = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('warehouses') || []) : [];
    const plantWh = allWhs.find(w => w.id === 'WH-MSC-001' || (currentPlant !== 'ALL' && w.plant_id === currentPlant));
    return plantWh ? plantWh.id : (allWhs[0]?.id || 'WH-MSC-001');
  },

  // FULL-SCREEN MULTI-ITEM STOCK ADJUSTMENT MODAL (CREATE & EDIT)
  // ---------------------------------------------------------------------------
  showNewAdjustmentModal(existingAdj = null) {
    if (existingAdj && existingAdj.status === 'APPROVED') {
      if (window.State && window.State.showToast) {
        window.State.showToast('Approved stock adjustments cannot be edited because inventory ledger postings are locked. Opening in read-only view.', 'info');
      }
      return this.viewVoucher(existingAdj.id || existingAdj.adjustment_number || existingAdj.voucher_number);
    }

    this.editingAdjId = existingAdj ? (existingAdj.id || existingAdj.adjustment_number) : null;
    const isEdit = Boolean(existingAdj);

    const currentPlant = (window.State && window.State.currentPlantId) || 'PLANT-01';
    const allWhs = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('warehouses') || []) : [];
    const plantWhs = allWhs.filter(w => {
      if (w.status === 'Inactive') return false;
      if (currentPlant && currentPlant !== 'ALL' && w.plant_id && w.plant_id !== currentPlant) return false;
      return true;
    });
    const warehouses = plantWhs.length > 0 ? plantWhs : (allWhs.length > 0 ? allWhs : [{ id: 'WH-MSC-001', name: 'Mauli Store I', code: 'MSC-001' }]);
    let targetWhId = existingAdj?.warehouse_id || (existingAdj?.store_id === 'WH-001' ? 'WH-MSC-001' : existingAdj?.store_id);
    if (targetWhId === 'WH-001') targetWhId = 'WH-MSC-001';
    const defaultWh = existingAdj 
      ? (warehouses.find(w => w.id === targetWhId) || warehouses[0])
      : warehouses[0];

    // Next sequential voucher number format SA/YYYY-YY/XXXXX or existing voucher number
    let nextVoucherNo = existingAdj?.voucher_number || existingAdj?.adjustment_number;
    if (!nextVoucherNo) {
      const allAdjustments = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : [];
      const currYear = new Date().getFullYear();
      const nextYear = String(currYear + 1).slice(-2);
      const fyStr = `${currYear}-${nextYear}`;
      const nextSeq = String(allAdjustments.length + 1).padStart(5, '0');
      nextVoucherNo = `SA/${fyStr}/${nextSeq}`;
    }
    const todayStr = existingAdj?.date || new Date().toISOString().split('T')[0];

    this.modalMode = existingAdj?.mode || 'QUANTITY';

    // Populate modalItems
    if (isEdit) {
      if (existingAdj.items && Array.isArray(existingAdj.items) && existingAdj.items.length > 0) {
        this.modalItems = existingAdj.items.map((it, idx) => ({
          id: 'row_' + Date.now() + '_' + idx,
          item_id: it.item_id || '',
          batch_number: it.batch_number || '',
          direction: it.direction || it.adjustment_type || 'DECREASE',
          quantity: it.quantity !== undefined ? it.quantity : '',
          physical_qty: it.physical_qty !== undefined ? it.physical_qty : '',
          unit_cost: Number(it.unit_cost) || 0,
          reason: it.reason || ''
        }));
      } else {
        this.modalItems = [
          {
            id: 'row_' + Date.now() + '_1',
            item_id: existingAdj.item_id || '',
            batch_number: existingAdj.batch_number || '',
            direction: existingAdj.direction || existingAdj.adjustment_type || 'DECREASE',
            quantity: existingAdj.quantity !== undefined ? existingAdj.quantity : '',
            physical_qty: existingAdj.physical_qty !== undefined ? existingAdj.physical_qty : '',
            unit_cost: Number(existingAdj.unit_cost) || 0,
            reason: existingAdj.notes || ''
          }
        ];
      }
    } else {
      // Initialize with 1 blank item row (+new item row is blank)
      this.modalItems = [
        {
          id: 'row_' + Date.now() + '_1',
          item_id: '',
          batch_number: '',
          direction: 'DECREASE',
          quantity: 0,
          physical_qty: '',
          unit_cost: 0,
          reason: ''
        }
      ];
    }

    // Ensure realistic multi-batch inventory balances exist
    if (window.DB) {
      if (!Array.isArray(window.DB.data.inventoryBalances)) {
        window.DB.data.inventoryBalances = [];
      }
      const balances = window.DB.data.inventoryBalances;
      const hasBRK01 = balances.some(b => (b.item_id === 'ITEM-2W-001' || b.item_code === 'ITEM-2W-001') && (b.batch_number === 'LOT-2026-BRK-01' || b.batch_no === 'LOT-2026-BRK-01'));
      if (!hasBRK01) {
        const activeWarehouses = (typeof window.DB.getAll === 'function') ? window.DB.getAll('warehouses') : [];
        const primaryStore = activeWarehouses.find(w => w.id === 'WH-MSC-001' || w.plant_id === 'PLANT-01') || activeWarehouses[0] || { id: 'WH-MSC-001', name: 'Mauli Store I', plant_id: 'PLANT-01' };
        const whList = [primaryStore];

        const seedBatches = [
          { item_id: 'ITEM-2W-001', item_code: 'ITEM-2W-001', batch: 'LOT-2026-BRK-01', qty: 35, uom: 'SET', rate: 180 },
          { item_id: 'ITEM-2W-001', item_code: 'ITEM-2W-001', batch: 'LOT-2026-BRK-02', qty: 15, uom: 'SET', rate: 185 },
          { item_id: 'ITEM-2W-002', item_code: 'ITEM-2W-002', batch: 'LOT-2026-SH-A', qty: 40, uom: 'SET', rate: 140 },
          { item_id: 'ITEM-2W-002', item_code: 'ITEM-2W-002', batch: 'LOT-2026-SH-B', qty: 25, uom: 'SET', rate: 145 },
          { item_id: 'ITEM-2W-003', item_code: 'ITEM-2W-003', batch: 'LOT-ENG-2601', qty: 50, uom: 'BTL', rate: 220 },
          { item_id: 'ITEM-2W-003', item_code: 'ITEM-2W-003', batch: 'LOT-ENG-2602', qty: 30, uom: 'BTL', rate: 225 },
          { item_id: 'ITEM-2W-004', item_code: 'ITEM-2W-004', batch: 'LOT-FLT-26A', qty: 25, uom: 'NOS', rate: 90 },
          { item_id: 'ITEM-2W-004', item_code: 'ITEM-2W-004', batch: 'LOT-FLT-26B', qty: 20, uom: 'NOS', rate: 90 },
          { item_id: 'ITEM-2W-005', item_code: 'ITEM-2W-005', batch: 'LOT-JUP-2601', qty: 30, uom: 'NOS', rate: 110 },
          { item_id: 'ITEM-2W-005', item_code: 'ITEM-2W-005', batch: 'LOT-JUP-2602', qty: 18, uom: 'NOS', rate: 110 },
          { item_id: 'ITEM-2W-006', item_code: 'ITEM-2W-006', batch: 'LOT-SPK-2601', qty: 60, uom: 'NOS', rate: 85 },
          { item_id: 'ITEM-2W-006', item_code: 'ITEM-2W-006', batch: 'LOT-SPK-2602', qty: 40, uom: 'NOS', rate: 85 },
          { item_id: 'ITEM-2W-007', item_code: 'ITEM-2W-007', batch: 'LOT-BAT-26A', qty: 12, uom: 'NOS', rate: 950 },
          { item_id: 'ITEM-2W-007', item_code: 'ITEM-2W-007', batch: 'LOT-BAT-26B', qty: 8, uom: 'NOS', rate: 950 },
          { item_id: 'ITEM-2W-008', item_code: 'ITEM-2W-008', batch: 'LOT-TYR-2601', qty: 20, uom: 'NOS', rate: 1100 },
          { item_id: 'ITEM-2W-008', item_code: 'ITEM-2W-008', batch: 'LOT-TYR-2602', qty: 14, uom: 'NOS', rate: 1100 },
          { item_id: 'ITEM-2W-009', item_code: 'ITEM-2W-009', batch: 'LOT-CLU-2601', qty: 28, uom: 'SET', rate: 380 },
          { item_id: 'ITEM-2W-010', item_code: 'ITEM-2W-010', batch: 'LOT-CHN-2601', qty: 22, uom: 'SET', rate: 850 },
          { item_id: 'ITEM-2W-011', item_code: 'ITEM-2W-011', batch: 'LOT-BLT-2601', qty: 32, uom: 'NOS', rate: 320 },
          { item_id: 'ITEM-2W-012', item_code: 'ITEM-2W-012', batch: 'LOT-FRK-2601', qty: 45, uom: 'CAN', rate: 130 },
          { item_id: 'ITEM-2W-013', item_code: 'ITEM-2W-013', batch: 'LOT-BRK-FL-26', qty: 38, uom: 'BTL', rate: 115 }
        ];

        whList.forEach(targetWh => {
          const whId = targetWh.id;
          const plantId = targetWh.plant_id || 'PLANT-01';

          seedBatches.forEach((sb, idx) => {
            const existing = balances.find(b => 
              (b.warehouse_id === whId || b.store_id === whId) && 
              (b.item_id === sb.item_id || b.item_code === sb.item_code) &&
              (b.batch_number === sb.batch || b.batch_no === sb.batch)
            );
            if (!existing) {
              balances.push({
                id: `BAL-SEED-${whId}-${Date.now().toString(36)}-${idx}`,
                plant_id: plantId,
                warehouse_id: whId,
                store_id: whId,
                item_id: sb.item_id,
                item_code: sb.item_code,
                batch_number: sb.batch,
                batch_no: sb.batch,
                on_hand: sb.qty,
                on_hand_qty: sb.qty,
                quantity_on_hand: sb.qty,
                available: sb.qty,
                available_qty: sb.qty,
                reserved: 0,
                valuation_rate: sb.rate,
                stock_status: 'AVAILABLE',
                created_at: new Date().toISOString()
              });
            }
          });
        });
        if (typeof window.DB.saveData === 'function') window.DB.saveData();
        if (typeof window.DB.emitChange === 'function') window.DB.emitChange('inventoryBalances');
      }
    }

    const modalTitle = isEdit ? '⚖️ Edit Stock Adjustment' : '⚖️ Create Stock Adjustment';
    const reasonVal = existingAdj?.reason_category || 'Handling Damage & Breakage';
    const notesVal = existingAdj?.notes || '';

    window.State.showModal({
      title: modalTitle,
      maxWidth: '98vw',
      isFullScreen: true,
      compactHeader: true,
      bodyPadding: '6px 14px',
      contentHtml: `
        <style>
          #new-adj-form input::-webkit-outer-spin-button,
          #new-adj-form input::-webkit-inner-spin-button,
          .adj-qty-input::-webkit-inner-spin-button,
          .adj-qty-input::-webkit-outer-spin-button,
          .no-spinners::-webkit-inner-spin-button,
          .no-spinners::-webkit-outer-spin-button,
          #adj-modal-items-table input[type="number"]::-webkit-inner-spin-button,
          #adj-modal-items-table input[type="number"]::-webkit-outer-spin-button {
            -webkit-appearance: none !important;
            margin: 0 !important;
          }
          #new-adj-form input[type="number"],
          .adj-qty-input,
          .no-spinners,
          #adj-modal-items-table input[type="number"] {
            -moz-appearance: textfield !important;
            appearance: textfield !important;
          }
        </style>
        <form id="new-adj-form" onsubmit="window.AdjustmentsModule.submitAdjustment(event)" style="display: flex; flex-direction: column; gap: 6px; min-height: 100%;">
          <!-- Voucher Header Particulars -->
          <div style="background: rgba(99, 102, 241, 0.05); border: 1px solid rgba(99, 102, 241, 0.2); border-radius: var(--radius-md); padding: 8px 12px; display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px;">
            <div>
              <label class="form-label" style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 2px;">Adjustment Voucher #</label>
              <input type="text" id="adj-voucher-no" class="form-control cell-mono cell-strong" value="${nextVoucherNo}" readonly style="background: rgba(255, 255, 255, 0.05); color: var(--primary-300); font-weight: 700; height: 30px; font-size: 12.5px;">
            </div>
            <div>
              <label class="form-label" style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 2px;">Store / Warehouse <span class="required" style="color: var(--color-danger);">*</span></label>
              <select id="adj-store-select" class="form-control" onchange="window.AdjustmentsModule.onModalStoreChange(this.value)" required style="height: 30px; font-size: 12px;">
                ${warehouses.map(w => `<option value="${w.id}" ${w.id === defaultWh.id ? 'selected' : ''}>${w.name}${w.code ? ` (${w.code})` : ''}</option>`).join('')}
              </select>
            </div>
          </div>

          <!-- Multi-Item Line Items Card -->
          <div style="background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 10px 12px; flex: 1; display: flex; flex-direction: column;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; gap: 10px; flex-wrap: wrap;">
              <div style="font-size: 12.5px; font-weight: 700; color: var(--primary-300); text-transform: uppercase; display: flex; align-items: center; gap: 8px;">
                <span>📦 Material Line Items</span>
                <span id="adj-items-count-badge" style="background: rgba(99, 102, 241, 0.15); color: var(--primary-300); font-size: 11px; padding: 1px 7px; border-radius: 10px;">${this.modalItems.length} Item${this.modalItems.length === 1 ? '' : 's'}</span>
              </div>
              <div style="display: flex; align-items: center; gap: 8px;">
                <div style="position: relative; display: flex; align-items: center;">
                  <input
                    type="text"
                    id="adj-quick-search-input"
                    list="adj-items-datalist"
                    class="form-control"
                    placeholder="🔍 Search Item Code or Name to Add..."
                    style="width: 320px; height: 30px; font-size: 11.5px; font-weight: 600;"
                    onfocus="this.select()"
                    onchange="window.AdjustmentsModule.handleQuickSearchAdd(this)"
                  />
                </div>
                <button type="button" class="btn btn-sm btn-primary" onclick="window.AdjustmentsModule.addModalItemRow()" style="font-size: 11.5px; height: 30px; padding: 0 12px; font-weight: 700; background: var(--primary-500); display: inline-flex; align-items: center; gap: 4px;">
                  <span>+ Add Item Row</span>
                </button>
              </div>
            </div>

            <!-- Multi-Item Table Container -->
            <div class="table-responsive" style="flex: 1; max-height: calc(100vh - 280px); min-height: 200px; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm);">
              <table class="data-table" id="adj-modal-items-table" style="width: 100%; border-collapse: collapse;">
                <thead id="adj-modal-table-thead" style="position: sticky; top: 0; z-index: 2; background: var(--bg-surface-elevated, #1f2937);">
                  <!-- Dynamically rendered by renderModalItemsRows -->
                </thead>
                <tbody id="adj-modal-items-tbody">
                  <!-- Dynamically rendered by renderModalItemsRows -->
                </tbody>
              </table>
            </div>

            <!-- Table Summary & Net Valuation Banner -->
            <div style="margin-top: 6px; background: rgba(99, 102, 241, 0.05); border: 1px solid rgba(99, 102, 241, 0.2); border-radius: var(--radius-sm); padding: 6px 12px; display: flex; justify-content: flex-end; align-items: center;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 12px; font-weight: 600; color: var(--text-secondary);">Total Net Valuation Impact on Inventory Ledger:</span>
                <span id="adj-summary-net-val" style="font-size: 15px; font-weight: 800; color: var(--text-primary);">₹0.00</span>
              </div>
            </div>
          </div>

          <!-- Bottom Controls: Reason Fields & Action Buttons -->
          <div style="padding: 4px 0 0 0; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap;">
            <!-- Reason Fields -->
            <div style="display: flex; gap: 14px; flex: 1; min-width: 320px; max-width: 780px;">
              <!-- Reason Dropdown -->
              <div style="width: 260px; min-width: 200px;">
                <label class="form-label" style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">
                  Reason <span class="required" style="color: var(--color-danger);">*</span>
                </label>
                <select id="adj-reason-category" class="form-control" style="height: 34px; font-size: 12px;">
                  <option value="Handling Damage & Breakage" ${reasonVal === 'Handling Damage & Breakage' ? 'selected' : ''}>Handling Damage & Breakage (Dropped / Punctured)</option>
                  <option value="Physical Count Variance" ${reasonVal === 'Physical Count Variance' ? 'selected' : ''}>Physical Count Variance (Stocktake Discrepancy)</option>
                  <option value="Supplier / Quality Defect" ${reasonVal === 'Supplier / Quality Defect' ? 'selected' : ''}>Supplier / Quality Defect (Defective component)</option>
                  <option value="Shelf-Life / Expiry Scrap" ${reasonVal === 'Shelf-Life / Expiry Scrap' ? 'selected' : ''}>Shelf-Life / Expiry Scrap (Expired fluids/oils)</option>
                  <option value="System Entry Correction" ${reasonVal === 'System Entry Correction' ? 'selected' : ''}>System Entry Correction (Clerical / GRN fix)</option>
                  <option value="Internal Workshop Consumption" ${reasonVal === 'Internal Workshop Consumption' ? 'selected' : ''}>Internal Workshop Consumption (Shop-floor grease/solvent)</option>
                  <option value="Surplus Stock Found" ${reasonVal === 'Surplus Stock Found' ? 'selected' : ''}>Surplus Stock Found (Untracked extra parts)</option>
                  <option value="Other Justified Adjustment" ${reasonVal === 'Other Justified Adjustment' ? 'selected' : ''}>Other Justified Adjustment</option>
                </select>
              </div>

              <!-- Remark Text Input (Mandatory) -->
              <div style="flex: 1; min-width: 220px;">
                <label class="form-label" style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">
                  Remark <span class="required" style="color: var(--color-danger);">*</span>
                </label>
                <input type="text" id="adj-notes" class="form-control" placeholder="Enter remarks..." value="${notesVal}" required style="height: 34px; font-size: 12px;">
              </div>
            </div>

            <!-- Modal Action Buttons: Cancel and single Save Stock Adjustment button -->
            <div class="modal-footer" style="padding: 0; border: none; display: flex; gap: 8px; align-items: center; margin-bottom: 0;">
              <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()" style="height: 34px;">Cancel</button>
              <button type="submit" class="btn btn-primary" style="font-weight: 700; background: var(--primary-500); height: 34px;">
                Save Stock Adjustment
              </button>
            </div>
          </div>
        </form>
      `
    });

    // Populate initial rows
    setTimeout(() => {
      this.renderModalItemsRows();
    }, 40);
  },

  toggleAdjustmentMode(mode) {
    this.modalMode = mode;
    this.renderModalItemsRows();
  },

  onModalStoreChange(newStoreId) {
    // When store changes, update each modal row's batches and stock
    const items = this.getAllMasterItems();
    this.modalItems.forEach(row => {
      if (row.item_id) {
        row.quantity = 0; // Default to 0 on store change
        const batches = this.getItemBatches(newStoreId, row.item_id);
        const currentBatchExists = batches.some(b => b.batch_number === row.batch_number);
        if (!currentBatchExists && !row.isCustomBatch) {
          row.batch_number = batches.length > 0 ? batches[0].batch_number : 'LOT-GEN';
        }
        const stock = this.getStoreStock(newStoreId, row.item_id, row.batch_number);
        if (this.modalMode === 'COUNT') {
          row.physical_qty = stock.onHand;
        }
      }
    });

    // Update available stock in quick-add select
    const quickSelect = document.getElementById('adj-quick-add-item-select');
    if (quickSelect) {
      quickSelect.innerHTML = `
        <option value="">-- Quick Search & Add Item --</option>
        ${items.map(i => {
          const avail = this.getItemTotalStock(newStoreId, i.id);
          return `<option value="${i.id}">${i.code} - ${i.name} [Avail: ${avail} ${i.base_uom || 'NOS'}]</option>`;
        }).join('')}
      `;
    }

    this.renderModalItemsRows();
  },

  onModalRowBatchChange(rowId, batchValue) {
    const row = this.modalItems.find(r => r.id === rowId);
    if (!row) return;

    // Disallow choosing a batch already used in another row for this item
    const duplicateRow = this.modalItems.find(r => r.id !== rowId && r.item_id === row.item_id && r.batch_number === batchValue);
    if (duplicateRow) {
      if (window.State && window.State.showToast) {
        window.State.showToast(`Batch "${batchValue}" is already selected in another line for this item. Each batch can only be adjusted once per voucher.`, 'warning');
      }
      this.renderModalItemsRows();
      return;
    }

    row.batch_number = batchValue;
    row.isCustomBatch = false;
    row.quantity = 0; // Default to 0 on batch change

    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);

    if (this.modalMode === 'COUNT') {
      row.physical_qty = stock.onHand;
    }

    this.renderModalItemsRows();
  },

  cancelCustomBatch(rowId) {
    const row = this.modalItems.find(r => r.id === rowId);
    if (!row) return;

    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const batches = this.getItemBatches(storeId, row.item_id);
    row.isCustomBatch = false;
    row.batch_number = batches.length > 0 ? batches[0].batch_number : 'LOT-GEN';
    row.quantity = 0; // Default to 0 on batch change

    const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
    if (this.modalMode === 'COUNT') {
      row.physical_qty = stock.onHand;
    }

    this.renderModalItemsRows();
  },

  getAvailableBatchesForItem(storeId, itemId, currentRowId = null) {
    if (!itemId) return [];
    const allBatches = this.getItemBatches(storeId, itemId);
    const usedBatches = (this.modalItems || [])
      .filter(r => r.id !== currentRowId && r.item_id === itemId && r.batch_number)
      .map(r => r.batch_number);
    return allBatches.filter(b => !usedBatches.includes(b.batch_number));
  },

  findItemBySearchTerm(term) {
    if (!term) return null;
    const clean = String(term).trim().toLowerCase();
    const allItems = this.getAllMasterItems();
    // 1. Exact code match
    let match = allItems.find(i => String(i.code || '').trim().toLowerCase() === clean || String(i.id || '').trim().toLowerCase() === clean);
    if (match) return match;
    // 2. Exact "code - name" match
    match = allItems.find(i => `${String(i.code || '').trim().toLowerCase()} - ${String(i.name || '').trim().toLowerCase()}` === clean);
    if (match) return match;
    // 3. Exact name match
    match = allItems.find(i => String(i.name || '').trim().toLowerCase() === clean);
    if (match) return match;
    // 4. Starts with code
    match = allItems.find(i => clean.startsWith(String(i.code || '').trim().toLowerCase()));
    if (match) return match;
    // 5. Substring match by code or name
    match = allItems.find(i => String(i.code || '').trim().toLowerCase().includes(clean) || String(i.name || '').trim().toLowerCase().includes(clean));
    return match || null;
  },

  onRowItemInputSearch(rowId, val) {
    const item = this.findItemBySearchTerm(val);
    if (item) {
      this.onModalRowItemChange(rowId, item.id);
    } else {
      if (val && val.trim().length > 0) {
        if (window.State && window.State.showToast) {
          window.State.showToast(`Item "${val}" not found in Item Master.`, 'warning');
        }
      }
    }
  },

  handleQuickSearchAdd(inputEl) {
    if (!inputEl || !inputEl.value) return;
    const item = this.findItemBySearchTerm(inputEl.value);
    if (item) {
      this.quickAddModalItem(item.id);
      inputEl.value = '';
    } else {
      if (window.State && window.State.showToast) {
        window.State.showToast(`Item "${inputEl.value}" not found in Item Master.`, 'warning');
      }
    }
  },

  addModalItemRow(preselectedItemId = null) {
    const items = this.getAllMasterItems();
    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const chosenItem = preselectedItemId ? items.find(i => i.id === preselectedItemId || i.code === preselectedItemId) : null;

    if (chosenItem) {
      const allBatches = this.getItemBatches(storeId, chosenItem.id);
      const usedBatches = (this.modalItems || [])
        .filter(r => r.item_id === chosenItem.id && r.batch_number)
        .map(r => r.batch_number);
      const availableBatches = allBatches.filter(b => !usedBatches.includes(b.batch_number));

      if (allBatches.length > 0 && availableBatches.length === 0) {
        if (window.State && window.State.showToast) {
          window.State.showToast(`All available batches for ${chosenItem.code} - ${chosenItem.name} are already added to this adjustment voucher.`, 'warning');
        }
        return;
      }

      const defaultBatch = availableBatches.length > 0 ? availableBatches[0].batch_number : (allBatches.length > 0 ? allBatches[0].batch_number : 'LOT-GEN');
      const stock = this.getStoreStock(storeId, chosenItem.id, defaultBatch);
      this.modalItems.push({
        id: 'row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        item_id: chosenItem.id,
        batch_number: defaultBatch,
        isCustomBatch: false,
        direction: 'DECREASE',
        quantity: 0,
        physical_qty: stock.onHand,
        unit_cost: Number(chosenItem.standard_cost) || 100,
        reason: ''
      });
    } else {
      // New item row is blank
      this.modalItems.push({
        id: 'row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        item_id: '',
        batch_number: '',
        isCustomBatch: false,
        direction: 'DECREASE',
        quantity: 0,
        physical_qty: '',
        unit_cost: 0,
        reason: ''
      });
    }

    this.renderModalItemsRows();
  },

  quickAddModalItem(itemId) {
    if (!itemId) return;
    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const itemObj = this.getItem(itemId);
    const allBatches = this.getItemBatches(storeId, itemId);
    const usedBatches = (this.modalItems || [])
      .filter(r => r.item_id === itemId && r.batch_number)
      .map(r => r.batch_number);
    const availableBatches = allBatches.filter(b => !usedBatches.includes(b.batch_number));

    if (allBatches.length > 0 && availableBatches.length === 0) {
      if (window.State && window.State.showToast) {
        window.State.showToast(`All available batches for ${itemObj?.code || itemId} - ${itemObj?.name || ''} are already added to this adjustment voucher.`, 'warning');
      }
      return;
    }

    const blankRow = this.modalItems.find(r => !r.item_id);
    if (blankRow) {
      this.onModalRowItemChange(blankRow.id, itemId);
    } else {
      this.addModalItemRow(itemId);
    }
  },

  removeModalItemRow(rowId) {
    if (this.modalItems.length <= 1) {
      if (window.State && window.State.showToast) {
        window.State.showToast('A minimum of one line item is required in the adjustment voucher.', 'warning');
      }
      return;
    }
    this.modalItems = this.modalItems.filter(r => r.id !== rowId);
    this.renderModalItemsRows();
  },

  onModalRowItemChange(rowId, itemId) {
    const row = this.modalItems.find(r => r.id === rowId);
    if (!row) return;

    if (!itemId) {
      row.item_id = '';
      row.unit_cost = 0;
      row.batch_number = '';
      row.quantity = '';
      row.physical_qty = '';
      row.isCustomBatch = false;
      this.renderModalItemsRows();
      return;
    }

    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const itemObj = this.getItem(itemId);
    const allBatches = this.getItemBatches(storeId, itemId);
    const usedBatches = (this.modalItems || [])
      .filter(r => r.id !== rowId && r.item_id === itemId && r.batch_number)
      .map(r => r.batch_number);
    const availableBatches = allBatches.filter(b => !usedBatches.includes(b.batch_number));

    if (allBatches.length > 0 && availableBatches.length === 0) {
      if (window.State && window.State.showToast) {
        window.State.showToast(`All available batches for ${itemObj?.code || itemId} - ${itemObj?.name || ''} are already added to this adjustment voucher.`, 'warning');
      }
      row.item_id = '';
      row.batch_number = '';
      row.quantity = '';
      row.physical_qty = '';
      this.renderModalItemsRows();
      return;
    }

    row.item_id = itemId;
    row.isCustomBatch = false;
    row.batch_number = availableBatches.length > 0 ? availableBatches[0].batch_number : (allBatches.length > 0 ? allBatches[0].batch_number : 'LOT-GEN');
    const stock = this.getStoreStock(storeId, itemId, row.batch_number);

    row.unit_cost = Number(itemObj?.standard_cost) || Number(itemObj?.purchase_price) || 100;
    row.quantity = 0; // Default to 0 on item change
    row.physical_qty = stock.onHand;

    this.renderModalItemsRows();
  },

  getActiveAdjQtyRule(storeIdOverride = null) {
    const storeId = storeIdOverride || document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    const txType = this.modalMode === 'COUNT' ? 'PHYSICAL_STOCK_VERIFICATION' : 'STOCK_ADJUSTMENT';
    if (window.DB && typeof window.DB.getStoreTransactionRule === 'function') {
      return window.DB.getStoreTransactionRule(storeId, txType);
    }
    return { min_qty: 1, max_qty: 999, allow_decimal: false, decimal_places: 2, effective_decimal_places: 0, step: '1', store_name: storeId, tx_name: 'Stock Adjustment' };
  },

  getQuantityCondition(dir, qty, onHand, uom, hasQty, storeIdOverride = null) {
    if (!hasQty || qty === '' || qty === undefined || isNaN(qty)) {
      return {
        status: 'EMPTY',
        isValid: false,
        isError: false,
        message: '',
        messageColor: 'var(--text-muted)'
      };
    }
    const storeId = storeIdOverride || document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    const txType = this.modalMode === 'COUNT' ? 'PHYSICAL_STOCK_VERIFICATION' : 'STOCK_ADJUSTMENT';
    const rule = this.getActiveAdjQtyRule(storeId);
    const numQty = Number(qty);
    const MAX_ADJ_QTY = Number(rule.max_qty) || 999;

    if (numQty === 0) {
      return {
        status: 'DEFAULT_ZERO',
        isValid: false,
        isError: false,
        message: '',
        messageColor: 'var(--text-muted)',
        toast: null,
        resultingHtml: `<span style="color: var(--text-muted); font-weight: 600;">${onHand} ${uom}</span>`,
        valHtml: `<span style="color: var(--text-muted); font-weight: 600;">₹0.00</span>`
      };
    }

    if (numQty < 0) {
      return {
        status: 'ZERO_OR_NEGATIVE',
        isValid: false,
        isError: true,
        message: `⚠️ ${dir === 'DECREASE' ? 'Decrease' : 'Increase'} count must be greater than 0`,
        messageColor: 'var(--color-danger, #ef4444)',
        toast: `${dir === 'DECREASE' ? 'Decrease' : 'Increase'} count must be greater than 0.`,
        resultingHtml: `<span style="color: var(--color-danger, #ef4444); font-weight: 700;">⚠️ Invalid Qty</span>`,
        valHtml: `<span style="color: var(--color-danger, #ef4444); font-weight: 700;">—</span>`
      };
    }

    if (window.DB && typeof window.DB.validateStoreTransactionQty === 'function') {
      const ruleRes = window.DB.validateStoreTransactionQty(storeId, txType, qty, {
        label: dir === 'DECREASE' ? 'Decrease Qty' : 'Increase Qty',
        uom
      });
      if (!ruleRes.valid) {
        return {
          status: 'STORE_RULE_VIOLATION',
          isValid: false,
          isError: true,
          message: `⚠️ ${ruleRes.error}`,
          messageColor: 'var(--color-danger, #ef4444)',
          toast: ruleRes.error,
          resultingHtml: `<span style="color: var(--color-danger, #ef4444); font-weight: 700;">⚠️ Rule Limit</span>`,
          valHtml: `<span style="color: var(--color-danger, #ef4444); font-weight: 700;">Invalid</span>`
        };
      }
    }

    if (dir === 'DECREASE') {
      if (numQty > onHand) {
        return {
          status: 'DECREASE_EXCEEDED',
          isValid: false,
          isError: true,
          message: `⚠️ Decrease count cannot be more than available quantity (${onHand} ${uom})`,
          messageColor: 'var(--color-danger, #ef4444)',
          toast: `Decrease count (${numQty.toLocaleString('en-IN')} ${uom}) cannot be more than available batch quantity (${onHand} ${uom}).`,
          resultingHtml: `<span style="color: var(--color-danger, #ef4444); font-weight: 800;">⚠️ Exceeds Available (${onHand} ${uom})</span>`,
          valHtml: `<span style="color: var(--color-danger, #ef4444); font-weight: 700;">Exceeds Stock</span>`
        };
      } else if (numQty === onHand) {
        return {
          status: 'DECREASE_FULL',
          isValid: true,
          isError: false,
          message: '',
          messageColor: 'var(--color-warning, #f59e0b)',
          resultingHtml: `<span style="color: var(--color-warning, #f59e0b); font-weight: 800;">0 ${uom}</span>`,
          valHtml: null
        };
      } else {
        const remaining = onHand - numQty;
        return {
          status: 'DECREASE_VALID',
          isValid: true,
          isError: false,
          message: '',
          messageColor: 'var(--color-success, #10b981)',
          resultingHtml: `<span style="color: var(--text-primary); font-weight: 800;">${remaining} ${uom}</span>`,
          valHtml: null
        };
      }
    } else {
      // dir === 'INCREASE'
      if (numQty > MAX_ADJ_QTY) {
        return {
          status: 'EXCEEDS_MAX_LIMIT',
          isValid: false,
          isError: true,
          message: `⚠️ Increase count exceeds maximum allowable limit (${MAX_ADJ_QTY.toLocaleString('en-IN')} ${uom})`,
          messageColor: 'var(--color-danger, #ef4444)',
          toast: `Increase count cannot exceed maximum allowable limit of ${MAX_ADJ_QTY.toLocaleString('en-IN')} ${uom}.`,
          resultingHtml: `<span style="color: var(--color-danger, #ef4444); font-weight: 700;">⚠️ Limit Exceeded</span>`,
          valHtml: `<span style="color: var(--color-danger, #ef4444); font-weight: 700;">Exceeds Limit</span>`
        };
      }

      const resulting = onHand + numQty;
      return {
        status: 'INCREASE_VALID',
        isValid: true,
        isError: false,
        message: '',
        messageColor: 'var(--color-success, #10b981)',
        resultingHtml: `<span style="color: var(--color-success, #10b981); font-weight: 800;">${resulting} ${uom}</span>`,
        valHtml: null
      };
    }
  },

  onModalRowQtyKeydown(rowId, inputEl, event) {
    if (['e', 'E', '+', '-'].includes(event.key)) {
      event.preventDefault();
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const navigationKeys = ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter', 'Escape', 'Home', 'End'];
    if (navigationKeys.includes(event.key)) {
      return;
    }

    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      return;
    }

    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const rule = this.getActiveAdjQtyRule(storeId);

    // Only allow numeric input (0-9 and optionally decimal point .)
    if (!/^[0-9.]$/.test(event.key)) {
      event.preventDefault();
      return;
    }

    // Disallow decimal point if decimal check box is disabled
    if (event.key === '.' || event.key === 'Decimal') {
      if (!rule.allow_decimal) {
        event.preventDefault();
        return;
      }
      if (inputEl && inputEl.value && inputEl.value.includes('.')) {
        event.preventDefault();
        return;
      }
    }

    const currentVal = String(inputEl.value ?? '');
    const selStart = (typeof inputEl.selectionStart === 'number') ? inputEl.selectionStart : 0;
    const selEnd = (typeof inputEl.selectionEnd === 'number') ? inputEl.selectionEnd : 0;
    const hasSelection = selStart !== selEnd;

    // Disallow more than 6 digits (999999)
    if (/^[0-9]$/.test(event.key) && !hasSelection) {
      const dotIdx = currentVal.indexOf('.');
      const inIntPart = (dotIdx === -1 || selStart <= dotIdx);
      if (inIntPart) {
        const intDigits = (dotIdx === -1 ? currentVal : currentVal.slice(0, dotIdx)).replace(/^0+/, '');
        if (intDigits.length >= 6) {
          event.preventDefault();
          return;
        }
      }
    }

    const row = this.modalItems.find(r => r.id === rowId);
    if (!row) return;

    const itemObj = this.getItem(row.item_id);
    const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
    const uom = itemObj?.base_uom || 'NOS';
    const dir = row.direction || 'DECREASE';

    let futureVal = currentVal + event.key;
    try {
      if (typeof inputEl.selectionStart === 'number') {
        futureVal = currentVal.slice(0, inputEl.selectionStart) + event.key + currentVal.slice(inputEl.selectionEnd);
      }
    } catch (e) {
      futureVal = currentVal + event.key;
    }

    if (dir === 'DECREASE') {
      const maxAllowed = Number(stock.onHand) || 0;
      if (maxAllowed <= 0) {
        event.preventDefault();
        inputEl.value = '0';
        this.handleQtyInput(rowId, inputEl);
        if (window.State && window.State.showToast) {
          window.State.showToast(`Cannot decrease: available batch quantity is 0 ${uom}.`, 'warning');
        }
        return;
      }

      const numFuture = Number(futureVal);
      if (!isNaN(numFuture) && numFuture > maxAllowed) {
        event.preventDefault();
        inputEl.value = String(maxAllowed);
        this.handleQtyInput(rowId, inputEl);
        if (window.State && window.State.showToast) {
          window.State.showToast(`Cannot type more than available quantity (${maxAllowed} ${uom}). Set to maximum available.`, 'warning');
        }
        return;
      }
    } else {
      // dir === 'INCREASE'
      const MAX_ADJ_QTY = Math.min(999999, rule.max_qty || 999);
      const numFuture = Number(futureVal);
      if (!isNaN(numFuture) && numFuture > MAX_ADJ_QTY) {
        event.preventDefault();
        inputEl.value = String(MAX_ADJ_QTY);
        this.handleQtyInput(rowId, inputEl);
        if (window.State && window.State.showToast) {
          window.State.showToast(`Increase count cannot exceed ${MAX_ADJ_QTY.toLocaleString('en-IN')} ${uom}.`, 'warning');
        }
        return;
      }
    }
  },

  handleQtyInput(rowId, inputEl) {
    const row = this.modalItems.find(r => r.id === rowId);
    if (!row) return;

    let val = String(inputEl.value ?? '');
    // Sanitize negative signs
    val = val.replace(/[-+eE]/g, '');

    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const adjRule = this.getActiveAdjQtyRule(storeId);
    const itemObj = this.getItem(row.item_id);
    const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
    const uom = itemObj?.base_uom || 'NOS';
    const dir = row.direction || 'DECREASE';

    // System should not allow decimal point if decimal check box is disabled
    if (!adjRule.allow_decimal) {
      val = val.replace(/\..*$/, '');
      if (val.length > 6) {
        val = val.slice(0, 6);
      }
    } else {
      const parts = val.split('.');
      let intPart = parts[0] || '';
      if (intPart.length > 6) {
        intPart = intPart.slice(0, 6);
      }
      if (parts.length > 1) {
        let decPart = parts.slice(1).join('').slice(0, adjRule.decimal_places || 2);
        val = intPart + '.' + decPart;
      } else {
        val = intPart;
      }
    }

    if (inputEl.value !== val) {
      inputEl.value = val;
    }

    if (val === '') {
      row.quantity = '';
      this.updateModalRowCalculations(rowId);
      this.updateModalTotals();
      return;
    }

    const numVal = Number(val);
    if (isNaN(numVal) || numVal < 0) {
      inputEl.value = '0';
      row.quantity = 0;
      this.updateModalRowCalculations(rowId);
      this.updateModalTotals();
      return;
    }

    if (dir === 'DECREASE') {
      const maxAllowed = Number(stock.onHand) || 0;
      if (numVal > maxAllowed) {
        inputEl.value = String(maxAllowed);
        row.quantity = maxAllowed;
        if (window.State && window.State.showToast) {
          window.State.showToast(`Cannot enter more than available quantity (${maxAllowed} ${uom}). Set to maximum available.`, 'warning');
        }
      } else {
        row.quantity = val;
      }
    } else {
      // dir === 'INCREASE'
      const MAX_ADJ_QTY = Math.min(999999, adjRule.max_qty || 999);
      if (numVal > MAX_ADJ_QTY) {
        inputEl.value = String(MAX_ADJ_QTY);
        row.quantity = MAX_ADJ_QTY;
        if (window.State && window.State.showToast) {
          window.State.showToast(`Increase count cannot exceed ${MAX_ADJ_QTY.toLocaleString('en-IN')} ${uom}.`, 'warning');
        }
      } else {
        row.quantity = val;
      }
    }

    this.updateModalRowCalculations(rowId);
    this.updateModalTotals();
  },

  onModalRowQtyBlur(rowId) {
    const row = this.modalItems.find(r => r.id === rowId);
    if (!row || !row.item_id) return;
    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const itemObj = this.getItem(row.item_id);
    const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
    const uom = itemObj?.base_uom || 'NOS';
    const dir = row.direction || 'DECREASE';
    const hasQty = row.quantity !== '' && row.quantity !== undefined;
    const cond = this.getQuantityCondition(dir, row.quantity, stock.onHand, uom, hasQty);
    if (cond.isError && cond.toast) {
      if (window.State && window.State.showToast) {
        window.State.showToast(cond.toast, 'warning');
      }
    }
  },

  onModalRowFieldChange(rowId, field, value) {
    const row = this.modalItems.find(r => r.id === rowId);
    if (!row) return;

    row[field] = value;

    if (field === 'direction') {
      row.quantity = 0; // Reset adjust qty to default 0 when direction changes
      const inputEl = document.getElementById(`row-qty-input-${row.id}`);
      if (inputEl) {
        inputEl.value = '0';
      }
    }

    if (field === 'quantity') {
      let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
      const itemObj = this.getItem(row.item_id);
      const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
      const uom = itemObj?.base_uom || 'NOS';
      const dir = row.direction || 'DECREASE';

      if (dir === 'DECREASE') {
        const maxAllowed = Number(stock.onHand) || 0;
        const numVal = Number(value);
        if (!isNaN(numVal) && value !== '' && numVal > maxAllowed) {
          row.quantity = maxAllowed;
          const inputEl = document.getElementById(`row-qty-input-${row.id}`);
          if (inputEl) inputEl.value = String(maxAllowed);
        }
      } else {
        // dir === 'INCREASE'
        const adjRule = this.getActiveAdjQtyRule(storeId);
        const MAX_ADJ_QTY = Math.min(999999, adjRule.max_qty || 999);
        const numVal = Number(value);
        if (!isNaN(numVal) && value !== '' && numVal > MAX_ADJ_QTY) {
          row.quantity = MAX_ADJ_QTY;
          const inputEl = document.getElementById(`row-qty-input-${row.id}`);
          if (inputEl) inputEl.value = String(MAX_ADJ_QTY);
        }
      }
    }

    this.updateModalRowCalculations(rowId);
    this.updateModalTotals();

    if (field === 'direction') {
      let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
      const itemObj = this.getItem(row.item_id);
      const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
      const uom = itemObj?.base_uom || 'NOS';
      const hasQty = row.quantity !== '' && row.quantity !== undefined;
      const cond = this.getQuantityCondition(row.direction, row.quantity, stock.onHand, uom, hasQty);
      if (cond.isError && cond.toast) {
        if (window.State && window.State.showToast) {
          window.State.showToast(cond.toast, 'warning');
        }
      }
    }
  },

  updateModalRowCalculations(rowId) {
    const row = this.modalItems.find(r => r.id === rowId);
    if (!row || !row.item_id) return;

    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const itemObj = this.getItem(row.item_id);
    const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
    const uom = itemObj?.base_uom || 'NOS';
    const unitCost = Number(row.unit_cost) || Number(itemObj?.standard_cost) || 100;

    // Update System Book display element
    const bookEl = document.getElementById(`row-system-book-${row.id}`);
    if (bookEl) {
      bookEl.innerHTML = `<span style="font-weight: 800; color: var(--text-primary);">${stock.onHand}</span> <span style="font-size: 10px; color: var(--text-muted);">${uom}</span>`;
    }

    if (this.modalMode === 'COUNT') {
      const physicalQty = row.physical_qty !== '' && row.physical_qty !== undefined ? Number(row.physical_qty) : stock.onHand;
      const variance = physicalQty - stock.onHand;
      const dir = variance >= 0 ? 'INCREASE' : 'DECREASE';
      const qty = Math.abs(variance);
      const val = Number((qty * unitCost).toFixed(2));

      const varEl = document.getElementById(`row-var-${row.id}`);
      const dirEl = document.getElementById(`row-dir-${row.id}`);
      const valEl = document.getElementById(`row-val-${row.id}`);

      if (varEl) {
        varEl.innerText = `${variance > 0 ? '+' : ''}${variance} ${uom}`;
        varEl.style.color = variance > 0 ? 'var(--color-success)' : (variance < 0 ? 'var(--color-danger)' : 'var(--text-muted)');
      }
      if (dirEl) {
        dirEl.innerHTML = variance >= 0
          ? `<span class="status-pill status-approved" style="font-size:11px; padding:1px 5px;">▲ Surplus</span>`
          : `<span class="status-pill status-rejected" style="font-size:11px; padding:1px 5px;">▼ Shortage</span>`;
      }
      if (valEl) {
        valEl.innerText = `${variance >= 0 ? '+' : '-'}₹${val.toFixed(2)}`;
        valEl.style.color = variance >= 0 ? 'var(--color-success)' : 'var(--color-danger)';
      }
    } else {
      const hasQty = row.quantity !== '' && row.quantity !== undefined;
      const qty = hasQty ? Number(row.quantity) : 0;
      const dir = row.direction || 'DECREASE';
      const cond = this.getQuantityCondition(dir, row.quantity, stock.onHand, uom, hasQty);
      const resulting = dir === 'INCREASE' ? (stock.onHand + qty) : (stock.onHand - qty);
      const val = Number((qty * unitCost).toFixed(2));

      const resEl = document.getElementById(`row-resulting-${row.id}`);
      const valEl = document.getElementById(`row-val-${row.id}`);
      const inputEl = document.getElementById(`row-qty-input-${row.id}`);
      const msgEl = document.getElementById(`row-msg-${row.id}`);
      const dirSelect = document.getElementById(`row-dir-select-${row.id}`);

      if (dirSelect && dirSelect.value !== dir) {
        dirSelect.value = dir;
      }

      if (inputEl) {
        const adjRule = this.getActiveAdjQtyRule(storeId);
        inputEl.max = dir === 'DECREASE' ? Math.min(stock.onHand, adjRule.max_qty) : adjRule.max_qty;
        inputEl.step = adjRule.step;
        if (document.activeElement !== inputEl && String(inputEl.value) !== String(row.quantity ?? '')) {
          inputEl.value = row.quantity !== undefined && row.quantity !== null ? row.quantity : '';
        }
        if (cond.isError) {
          inputEl.style.borderColor = 'var(--color-danger, #ef4444)';
          inputEl.style.backgroundColor = 'rgba(239, 68, 68, 0.1)';
          inputEl.style.color = 'var(--color-danger, #ef4444)';
        } else {
          inputEl.style.borderColor = '';
          inputEl.style.backgroundColor = '';
          inputEl.style.color = '';
        }
      }

      if (msgEl) {
        msgEl.innerHTML = cond.isError ? (cond.message || '') : '';
        msgEl.style.color = cond.messageColor || 'var(--text-muted)';
        msgEl.style.display = (cond.isError && cond.message) ? 'block' : 'none';
      }

      if (resEl) {
        if (cond.resultingHtml) {
          resEl.innerHTML = cond.resultingHtml;
        } else if (hasQty && qty > 0) {
          resEl.innerHTML = `<span style="color: ${dir === 'INCREASE' ? 'var(--color-success, #10b981)' : 'var(--text-primary)'}; font-weight: 800;">${resulting} ${uom}</span>`;
        } else {
          resEl.innerHTML = hasQty ? `<span style="color: var(--text-muted); font-weight: 600;">${stock.onHand} ${uom}</span>` : '—';
        }
      }

      if (valEl) {
        if (cond.valHtml) {
          valEl.innerHTML = cond.valHtml;
        } else if (hasQty && qty > 0) {
          valEl.innerText = `${dir === 'INCREASE' ? '+' : '-'}₹${val.toFixed(2)}`;
          valEl.style.color = dir === 'INCREASE' ? 'var(--color-success)' : 'var(--color-danger)';
        } else {
          valEl.innerText = '—';
          valEl.style.color = 'var(--text-muted)';
        }
      }
    }
  },

  renderModalItemsRows() {
    const tbody = document.getElementById('adj-modal-items-tbody');
    const thead = document.getElementById('adj-modal-table-thead');
    if (!tbody || !thead) return;

    const allItems = this.getAllMasterItems();
    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const isCountMode = this.modalMode === 'COUNT';

    // Populate or update the global datalist for item search by code or name
    let datalist = document.getElementById('adj-items-datalist');
    if (!datalist) {
      datalist = document.createElement('datalist');
      datalist.id = 'adj-items-datalist';
      document.body.appendChild(datalist);
    }
    datalist.innerHTML = allItems.map(i => {
      const avail = this.getItemTotalStock(storeId, i.id);
      return `<option value="${i.code} - ${i.name}">${i.name} [Avail: ${avail} ${i.base_uom || 'NOS'}]</option>`;
    }).join('');

    // 1. Render Table Header
    thead.innerHTML = `
      <tr>
        <th style="width: 35px; text-align: center;">#</th>
        <th style="min-width: 270px;">Material Item (Code & Name) <span class="required" style="color:var(--color-danger);">*</span></th>
        <th style="min-width: 230px;">Batch / Lot #</th>
        <th style="width: 110px; text-align: right;">System Book</th>
        ${isCountMode ? `
          <th style="width: 110px; text-align: right;">Physical Count <span class="required" style="color:var(--color-danger);">*</span></th>
          <th style="width: 105px; text-align: right;">Variance</th>
          <th style="width: 110px;">Direction</th>
        ` : `
          <th style="width: 120px;">Direction <span class="required" style="color:var(--color-danger);">*</span></th>
          <th style="min-width: 190px; text-align: right;">Adjust Qty <span class="required" style="color:var(--color-danger);">*</span></th>
          <th style="min-width: 130px; text-align: right;">Resulting Stock</th>
        `}
        <th style="width: 95px; text-align: right;">Unit Cost (₹)</th>
        <th style="min-width: 120px; text-align: right;">Valuation Impact</th>
        <th style="min-width: 160px;">Line Justification / Note</th>
        <th style="width: 45px; text-align: center;">Act</th>
      </tr>
    `;

    // 2. Render Table Body Rows
    tbody.innerHTML = this.modalItems.map((row, idx) => {
      const hasItem = Boolean(row.item_id);
      const itemObj = hasItem ? this.getItem(row.item_id) : null;
      const batches = hasItem ? this.getItemBatches(storeId, row.item_id) : [];

      if (hasItem && !row.batch_number && batches.length > 0 && !row.isCustomBatch) {
        const usedBatches = this.modalItems.filter(r => r.id !== row.id && r.item_id === row.item_id && r.batch_number).map(r => r.batch_number);
        const availB = batches.filter(b => !usedBatches.includes(b.batch_number));
        row.batch_number = availB.length > 0 ? availB[0].batch_number : batches[0].batch_number;
      }

      const stock = hasItem ? this.getStoreStock(storeId, row.item_id, row.batch_number) : { onHand: 0, batch: '' };
      const uom = itemObj?.base_uom || 'NOS';
      const unitCost = hasItem ? (Number(row.unit_cost) || Number(itemObj?.standard_cost) || 0) : 0;

      // Batch selection control with used batch annotation & restriction
      let batchHtml = '';
      if (!hasItem) {
        batchHtml = `<input type="text" class="form-control cell-mono" disabled placeholder="Select Item first" style="height: 30px; font-size: 11.5px; opacity: 0.6; background: rgba(255, 255, 255, 0.03);">`;
      } else if (batches.length > 0) {
        batchHtml = `
          <select class="form-control cell-mono adj-batch-select" data-row-id="${row.id}" onchange="window.AdjustmentsModule.onModalRowBatchChange('${row.id}', this.value)" style="height: 30px; font-size: 11.5px; font-weight: 600; width: 100%;">
            ${batches.map(b => {
              const isUsedInOtherRow = this.modalItems.some(r => r.id !== row.id && r.item_id === row.item_id && r.batch_number === b.batch_number);
              return `<option value="${b.batch_number}" ${b.batch_number === row.batch_number ? 'selected' : ''} ${isUsedInOtherRow ? 'disabled style="color: #94a3b8;"' : ''}>${b.batch_number} (Stock: ${b.onHand} ${uom})${isUsedInOtherRow ? ' — [Already added]' : ''}</option>`;
            }).join('')}
          </select>
        `;
      } else {
        batchHtml = `
          <input type="text" class="form-control cell-mono" value="${row.batch_number || 'LOT-GEN'}" placeholder="LOT-GEN" readonly style="height: 30px; font-size: 11.5px; opacity: 0.8; background: rgba(255, 255, 255, 0.03);">
        `;
      }

      if (isCountMode) {
        const physicalQty = row.physical_qty !== undefined && row.physical_qty !== '' ? Number(row.physical_qty) : (hasItem ? stock.onHand : '');
        const variance = (hasItem && physicalQty !== '') ? (physicalQty - stock.onHand) : 0;
        const dir = variance >= 0 ? 'INCREASE' : 'DECREASE';
        const qty = Math.abs(variance);
        const val = Number((qty * unitCost).toFixed(2));

        return `
          <tr id="row-${row.id}" style="border-bottom: 1px solid var(--border-subtle);">
            <td style="text-align: center; font-size: 11.5px; color: var(--text-muted);">${idx + 1}</td>
            <td>
              <div style="position: relative; width: 100%;">
                <input 
                  type="text" 
                  list="adj-items-datalist" 
                  class="form-control adj-item-search-input" 
                  data-row-id="${row.id}" 
                  placeholder="Search item code or name..." 
                  value="${hasItem ? `${itemObj?.code || ''} - ${itemObj?.name || ''}` : ''}" 
                  onfocus="this.select()" 
                  onchange="window.AdjustmentsModule.onRowItemInputSearch('${row.id}', this.value)" 
                  style="height: 30px; font-size: 11.5px; width: 100%; font-weight: 600;" 
                />
              </div>
            </td>
            <td>
              ${batchHtml}
            </td>
            <td class="cell-num cell-strong" id="row-system-book-${row.id}" style="font-size: 12px; text-align: right;">
              ${hasItem ? `<span style="font-weight: 800; color: var(--text-primary);">${stock.onHand}</span> <span style="font-size: 10px; color: var(--text-muted);">${uom}</span>` : '<span style="color:var(--text-muted);">—</span>'}
            </td>
            <td>
              ${(() => {
                const countRule = this.getActiveAdjQtyRule(storeId);
                return `<input type="number" min="0" max="${Math.min(999999, countRule.max_qty)}" step="${countRule.step}" class="form-control cell-strong adj-qty-input no-spinners" value="${physicalQty !== '' ? physicalQty : ''}" placeholder="0" onkeydown="window.AdjustmentsModule.onModalRowQtyKeydown('${row.id}', this, event)" oninput="window.AdjustmentsModule.onModalRowFieldChange('${row.id}', 'physical_qty', this.value)" style="height: 30px; font-size: 12.5px; text-align: right; font-weight: 800; color: var(--primary-300); -moz-appearance: textfield !important; appearance: textfield !important;">`;
              })()}
            </td>
            <td class="cell-num cell-strong" id="row-var-${row.id}" style="font-size: 12px; text-align: right; color: ${hasItem && physicalQty !== '' ? (variance > 0 ? 'var(--color-success)' : (variance < 0 ? 'var(--color-danger)' : 'var(--text-muted)')) : 'var(--text-muted)'}; font-weight: 800;">
              ${hasItem && physicalQty !== '' ? `${variance > 0 ? `+${variance}` : variance} ${uom}` : '—'}
            </td>
            <td id="row-dir-${row.id}">
              ${hasItem && physicalQty !== '' ? (variance >= 0
                ? `<span class="status-pill status-approved" style="font-size:11px; padding:1px 5px;">▲ Surplus</span>`
                : `<span class="status-pill status-rejected" style="font-size:11px; padding:1px 5px;">▼ Shortage</span>`) : '<span style="color:var(--text-muted);">—</span>'}
            </td>
            <td>
              <input type="number" step="0.01" class="form-control cell-num adj-qty-input no-spinners" value="${hasItem && unitCost ? unitCost.toFixed(2) : ''}" placeholder="0.00" oninput="window.AdjustmentsModule.onModalRowFieldChange('${row.id}', 'unit_cost', this.value)" style="height: 30px; font-size: 12px; text-align: right; -moz-appearance: textfield !important; appearance: textfield !important;">
            </td>
            <td class="cell-num cell-strong" id="row-val-${row.id}" style="font-size: 12.5px; text-align: right; font-weight: 800; color: ${hasItem && physicalQty !== '' ? (variance >= 0 ? 'var(--color-success)' : 'var(--color-danger)') : 'var(--text-muted)'};">
              ${hasItem && physicalQty !== '' ? `${variance >= 0 ? '+' : '-'}₹${val.toFixed(2)}` : '—'}
            </td>
            <td>
              <input type="text" class="form-control" value="${row.reason || ''}" placeholder="Line root cause / note..." onchange="window.AdjustmentsModule.onModalRowFieldChange('${row.id}', 'reason', this.value)" style="height: 30px; font-size: 11.5px;">
            </td>
            <td style="text-align: center;">
              <button type="button" class="btn btn-sm btn-ghost" onclick="window.AdjustmentsModule.removeModalItemRow('${row.id}')" title="Delete Line" style="color: var(--color-danger); padding: 2px 6px; font-size: 14px;">
                🗑️
              </button>
            </td>
          </tr>
        `;
      } else {
        const hasQty = row.quantity !== '' && row.quantity !== undefined;
        const qty = hasQty ? Number(row.quantity) : 0;
        const dir = row.direction || 'DECREASE';
        const cond = this.getQuantityCondition(dir, row.quantity, stock.onHand, uom, hasQty);
        const resulting = dir === 'INCREASE' ? (stock.onHand + qty) : (stock.onHand - qty);
        const val = Number((qty * unitCost).toFixed(2));

        return `
          <tr id="row-${row.id}" style="border-bottom: 1px solid var(--border-subtle);">
            <td style="text-align: center; font-size: 11.5px; color: var(--text-muted);">${idx + 1}</td>
            <td>
              <div style="position: relative; width: 100%;">
                <input 
                  type="text" 
                  list="adj-items-datalist" 
                  class="form-control adj-item-search-input" 
                  data-row-id="${row.id}" 
                  placeholder="Search item code or name..." 
                  value="${hasItem ? `${itemObj?.code || ''} - ${itemObj?.name || ''}` : ''}" 
                  onfocus="this.select()" 
                  onchange="window.AdjustmentsModule.onRowItemInputSearch('${row.id}', this.value)" 
                  style="height: 30px; font-size: 11.5px; width: 100%; font-weight: 600;" 
                />
              </div>
            </td>
            <td>
              ${batchHtml}
            </td>
            <td class="cell-num cell-strong" id="row-system-book-${row.id}" style="font-size: 12px; text-align: right;">
              ${hasItem ? `<span style="font-weight: 800; color: var(--text-primary);">${stock.onHand}</span> <span style="font-size: 10px; color: var(--text-muted);">${uom}</span>` : '<span style="color:var(--text-muted);">—</span>'}
            </td>
            <td>
              <select id="row-dir-select-${row.id}" class="form-control" onchange="window.AdjustmentsModule.onModalRowFieldChange('${row.id}', 'direction', this.value)" style="height: 30px; font-size: 11.5px; font-weight: 700; width: 100%; min-width: 110px;">
                <option value="DECREASE" ${dir === 'DECREASE' ? 'selected' : ''}>▼ Decrease</option>
                <option value="INCREASE" ${dir === 'INCREASE' ? 'selected' : ''}>▲ Increase</option>
              </select>
            </td>
            <td>
              <div style="position: relative;">
                ${(() => {
                  const adjRule = this.getActiveAdjQtyRule(storeId);
                  return `<input 
                    type="number" 
                    id="row-qty-input-${row.id}"
                    min="0" 
                    max="${dir === 'DECREASE' ? Math.min(stock.onHand, adjRule.max_qty) : Math.min(999999, adjRule.max_qty)}" 
                    step="${adjRule.step}" 
                    class="form-control cell-strong adj-qty-input no-spinners" 
                    value="${row.quantity !== '' && row.quantity !== undefined ? row.quantity : '0'}" 
                    placeholder="0" 
                    onkeydown="window.AdjustmentsModule.onModalRowQtyKeydown('${row.id}', this, event)" 
                    oninput="window.AdjustmentsModule.handleQtyInput('${row.id}', this)" 
                    onpaste="setTimeout(() => window.AdjustmentsModule.handleQtyInput('${row.id}', this), 10)"
                    onchange="window.AdjustmentsModule.onModalRowQtyBlur('${row.id}')"
                    style="height: 30px; font-size: 12.5px; text-align: right; font-weight: 800; -moz-appearance: textfield !important; appearance: textfield !important; ${cond.isError ? 'border-color: var(--color-danger, #ef4444) !important; background: rgba(239, 68, 68, 0.1) !important; color: var(--color-danger, #ef4444);' : ''}"
                  />`;
                })()}
                <div id="row-msg-${row.id}" style="font-size: 10px; color: ${cond.messageColor || 'var(--text-muted)'}; font-weight: 700; margin-top: 3px; line-height: 1.25; display: ${cond.isError && cond.message ? 'block' : 'none'};">
                  ${cond.isError ? (cond.message || '') : ''}
                </div>
              </div>
            </td>
            <td class="cell-num cell-strong" id="row-resulting-${row.id}" style="font-size: 12px; text-align: right;">
              ${cond.resultingHtml ? cond.resultingHtml : (hasItem && hasQty && qty > 0 ? `<span style="color: ${dir === 'INCREASE' ? 'var(--color-success, #10b981)' : 'var(--text-primary)'}; font-weight: 800;">${resulting} ${uom}</span>` : '—')}
            </td>
            <td>
              <input type="number" step="0.01" class="form-control cell-num" value="${hasItem && unitCost ? unitCost.toFixed(2) : ''}" placeholder="0.00" oninput="window.AdjustmentsModule.onModalRowFieldChange('${row.id}', 'unit_cost', this.value)" style="height: 30px; font-size: 12px; text-align: right;">
            </td>
            <td class="cell-num cell-strong" id="row-val-${row.id}" style="font-size: 12.5px; text-align: right; font-weight: 800; color: ${cond.isError ? 'var(--color-danger, #ef4444)' : (hasItem && hasQty && qty > 0 ? (dir === 'INCREASE' ? 'var(--color-success)' : 'var(--color-danger)') : 'var(--text-muted)')};">
              ${cond.valHtml ? cond.valHtml : (hasItem && hasQty && qty > 0 ? `${dir === 'INCREASE' ? '+' : '-'}₹${val.toFixed(2)}` : '—')}
            </td>
            <td>
              <input type="text" class="form-control" value="${row.reason || ''}" placeholder="Line root cause / note..." onchange="window.AdjustmentsModule.onModalRowFieldChange('${row.id}', 'reason', this.value)" style="height: 30px; font-size: 11.5px;">
            </td>
            <td style="text-align: center;">
              <button type="button" class="btn btn-sm btn-ghost" onclick="window.AdjustmentsModule.removeModalItemRow('${row.id}')" title="Delete Line" style="color: var(--color-danger); padding: 2px 6px; font-size: 14px;">
                🗑️
              </button>
            </td>
          </tr>
        `;
      }
    }).join('');

    // Update count badge & totals
    const countBadge = document.getElementById('adj-items-count-badge');
    if (countBadge) {
      countBadge.innerText = `${this.modalItems.length} Item${this.modalItems.length === 1 ? '' : 's'}`;
    }

    this.updateModalTotals();
  },

  updateModalTotals() {
    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const isCountMode = this.modalMode === 'COUNT';

    let totalUnits = 0;
    let netValuation = 0;
    let validItemsCount = 0;

    this.modalItems.forEach(row => {
      if (!row.item_id) return;
      const itemObj = this.getItem(row.item_id);
      const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
      const unitCost = Number(row.unit_cost) || Number(itemObj?.standard_cost) || 0;
      const uom = itemObj?.base_uom || 'NOS';

      if (isCountMode) {
        if (row.physical_qty === '' || row.physical_qty === undefined) return;
        validItemsCount++;
        const physicalQty = Number(row.physical_qty);
        const variance = physicalQty - stock.onHand;
        const qty = Math.abs(variance);
        totalUnits += qty;
        if (variance >= 0) {
          netValuation += qty * unitCost;
        } else {
          netValuation -= qty * unitCost;
        }
      } else {
        if (row.quantity === '' || row.quantity === undefined || Number(row.quantity) <= 0) return;
        const qty = Number(row.quantity);
        const dir = row.direction || 'DECREASE';
        const cond = this.getQuantityCondition(dir, qty, stock.onHand, uom, true);
        if (cond.isError) {
          // Do not count invalid rows into ledger totals
          return;
        }
        validItemsCount++;
        totalUnits += qty;
        if (dir === 'INCREASE') {
          netValuation += qty * unitCost;
        } else {
          netValuation -= qty * unitCost;
        }
      }
    });

    const valEl = document.getElementById('adj-summary-net-val');
    if (valEl) {
      if (validItemsCount === 0 || netValuation === 0) {
        valEl.innerText = `₹0.00`;
        valEl.style.color = 'var(--text-primary)';
      } else {
        valEl.innerText = `${netValuation >= 0 ? '+' : '-'}₹${Math.abs(netValuation).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        valEl.style.color = netValuation >= 0 ? 'var(--color-success)' : 'var(--color-danger)';
      }
    }

    // Toggle save button disable state if any row has an invalid condition or if all rows are 0
    let hasConditionError = false;
    let errorSummary = '';
    let hasValidQtyToSave = false;

    this.modalItems.forEach((r, idx) => {
      if (!r.item_id) return;
      const stock = this.getStoreStock(storeId, r.item_id, r.batch_number);
      const dir = r.direction || 'DECREASE';
      const uom = this.getItem(r.item_id)?.base_uom || 'NOS';
      const hasQty = r.quantity !== '' && r.quantity !== undefined && r.quantity !== null;
      const cond = this.getQuantityCondition(dir, r.quantity, stock.onHand, uom, hasQty);
      if (cond.isError) {
        hasConditionError = true;
        errorSummary = cond.toast || cond.message;
      }
      if (isCountMode) {
        if (r.physical_qty !== '' && r.physical_qty !== undefined) {
          hasValidQtyToSave = true;
        }
      } else {
        if (hasQty && Number(r.quantity) > 0 && cond.isValid) {
          hasValidQtyToSave = true;
        }
      }
    });

    const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');
    if (submitBtn) {
      if (hasConditionError) {
        submitBtn.disabled = true;
        submitBtn.style.opacity = '0.5';
        submitBtn.style.cursor = 'not-allowed';
        submitBtn.title = errorSummary;
      } else if (!hasValidQtyToSave) {
        submitBtn.disabled = true;
        submitBtn.style.opacity = '0.5';
        submitBtn.style.cursor = 'not-allowed';
        submitBtn.title = 'Please enter an adjustment quantity greater than 0';
      } else {
        submitBtn.disabled = false;
        submitBtn.style.opacity = '1';
        submitBtn.style.cursor = 'pointer';
        submitBtn.title = 'Save Stock Adjustment';
      }
    }
  },

  // ---------------------------------------------------------------------------
  // SUBMIT MULTI-ITEM STOCK ADJUSTMENT
  // ---------------------------------------------------------------------------
  submitAdjustment(e) {
    if (e && e.preventDefault) e.preventDefault();

    const voucherNo = document.getElementById('adj-voucher-no')?.value?.trim() || '';
    const nowIso = new Date().toISOString();
    const currentDate = nowIso.split('T')[0];
    let storeId = document.getElementById('adj-store-select')?.value || this.getDefaultStoreId();
    if (storeId === 'WH-001') storeId = 'WH-MSC-001';
    const reasonCat = document.getElementById('adj-reason-category')?.value || 'General Adjustment';
    const approver = document.getElementById('adj-approver-name')?.value?.trim() || ((window.State && window.State.currentUser) ? `${window.State.currentUser.name} (Inventory Manager)` : 'Pravin Patil (Inventory Manager)');
    const notes = document.getElementById('adj-notes')?.value?.trim() || '';

    // Enforce mandatory Remark field
    if (!notes) {
      if (window.State && window.State.showToast) {
        window.State.showToast('Please enter a mandatory remark for this stock adjustment.', 'warning');
      }
      const notesEl = document.getElementById('adj-notes');
      if (notesEl) notesEl.focus();
      return;
    }

    // Filter valid rows that have an item selected and valid quantity
    const isCountMode = this.modalMode === 'COUNT';
    const validRows = (this.modalItems || []).filter(r => {
      if (!r.item_id) return false;
      if (isCountMode) return r.physical_qty !== '' && r.physical_qty !== undefined;
      return Number(r.quantity) > 0;
    });

    if (validRows.length === 0) {
      if (window.State && window.State.showToast) {
        window.State.showToast('Please select at least one item and enter quantity.', 'warning');
      }
      return;
    }

    // Deduplication check: disallow duplicate item + batch
    const seenCombos = new Set();
    for (let i = 0; i < validRows.length; i++) {
      const row = validRows[i];
      const key = `${row.item_id}__${row.batch_number}`;
      if (seenCombos.has(key)) {
        const itemObj = this.getItem(row.item_id);
        const itemName = itemObj ? `${itemObj.code} - ${itemObj.name}` : `Line #${i + 1}`;
        if (window.State && window.State.showToast) {
          window.State.showToast(`Duplicate entry detected for ${itemName} with Batch "${row.batch_number}". Each item batch can only be adjusted once per voucher.`, 'error');
        }
        return;
      }
      seenCombos.add(key);
    }

    // Strict Validation:
    // 1. Decrease count cannot be more than available batch quantity.
    // 2. Increase count cannot be less than available batch quantity.
    for (let i = 0; i < validRows.length; i++) {
      const row = validRows[i];
      const itemObj = this.getItem(row.item_id);
      const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
      const uom = itemObj?.base_uom || 'NOS';
      const itemName = itemObj ? `${itemObj.code} - ${itemObj.name}` : `Line #${i + 1}`;
      const batchStr = row.batch_number ? `Batch ${row.batch_number}` : 'default batch';

      if (isCountMode) {
        if (window.DB && typeof window.DB.validateStoreTransactionQty === 'function') {
          const pCheck = window.DB.validateStoreTransactionQty(storeId, 'PHYSICAL_STOCK_VERIFICATION', row.physical_qty, {
            label: `Physical Count Qty (${itemName})`,
            uom,
            allowZero: true
          });
          if (!pCheck.valid) {
            if (window.State && window.State.showToast) {
              window.State.showToast(`Line ${i + 1}: ${pCheck.error}`, 'error');
            }
            return;
          }
        }
      } else {
        const dir = row.direction || 'DECREASE';
        const qty = Number(row.quantity) || 0;
        const cond = this.getQuantityCondition(dir, qty, stock.onHand, uom, true, storeId);

        if (cond.isError) {
          if (window.State && window.State.showToast) {
            window.State.showToast(`Line ${i + 1}: ${cond.toast || cond.message} (${itemName} - ${batchStr})`, 'warning');
          }
          const inputEl = document.getElementById(`row-qty-input-${row.id}`);
          if (inputEl) inputEl.focus();
          return;
        }
      }
    }

    const whObj = this.getWarehouse(storeId);
    const plantId = whObj?.plant_id || 'PLANT-01';

    // Build line items array
    let netValuation = 0;
    let totalQuantity = 0;
    let hasIncrease = false;
    let hasDecrease = false;

    const items = validRows.map(row => {
      const itemObj = this.getItem(row.item_id);
      const stock = this.getStoreStock(storeId, row.item_id, row.batch_number);
      const unitCost = Number(row.unit_cost) || Number(itemObj?.standard_cost) || 100;

      let dir = row.direction || 'DECREASE';
      let qty = Number(row.quantity) || 1;
      let bookQty = stock.onHand;
      let physicalQty = bookQty;

      if (isCountMode) {
        physicalQty = Number(row.physical_qty !== undefined ? row.physical_qty : stock.onHand);
        const variance = physicalQty - bookQty;
        dir = variance >= 0 ? 'INCREASE' : 'DECREASE';
        qty = Math.abs(variance);
      } else {
        physicalQty = dir === 'INCREASE' ? (bookQty + qty) : (bookQty - qty);
      }

      const totalVal = Number((qty * unitCost).toFixed(2));
      totalQuantity += qty;

      if (dir === 'INCREASE') {
        netValuation += totalVal;
        hasIncrease = true;
      } else {
        netValuation -= totalVal;
        hasDecrease = true;
      }

      return {
        item_id: row.item_id,
        item_code: itemObj?.code || row.item_id,
        item_name: itemObj?.name || row.item_id,
        base_uom: itemObj?.base_uom || 'NOS',
        batch_number: row.batch_number || stock.batch || 'LOT-GEN',
        direction: dir,
        adjustment_type: dir,
        book_qty: bookQty,
        physical_qty: physicalQty,
        quantity: qty,
        unit_cost: unitCost,
        total_value: totalVal,
        reason: row.reason || ''
      };
    });

    const overallType = (hasIncrease && hasDecrease) ? 'MIXED' : (hasIncrease ? 'INCREASE' : 'DECREASE');
    const status = 'PENDING_APPROVAL';

    // If editing existing adjustment:
    if (this.editingAdjId) {
      const all = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : (window.DB?.data?.stockAdjustments || []);
      const existing = all.find(a => a.id === this.editingAdjId || a.adjustment_number === this.editingAdjId || a.voucher_number === this.editingAdjId);
      if (existing) {
        // Strict guard: approved adjustments cannot be edited
        if (existing.status === 'APPROVED') {
          if (window.State && window.State.showToast) {
            window.State.showToast('Approved stock adjustments cannot be edited because inventory ledger postings are locked.', 'error');
          }
          return;
        }

        existing.date = existing.date || currentDate;
        existing.updated_at = nowIso;
        existing.warehouse_id = storeId;
        existing.store_name = whObj ? whObj.name : storeId;
        existing.plant_id = plantId;
        existing.reason_category = reasonCat;
        existing.reason_code = notes ? `${reasonCat}: ${notes}` : reasonCat;
        existing.notes = notes;
        existing.items = items;
        existing.total_items = items.length;
        existing.quantity = totalQuantity;
        existing.total_value = Math.abs(netValuation);
        existing.net_valuation_impact = netValuation;
        existing.adjustment_type = overallType;
        existing.item_id = items[0]?.item_id;
        existing.item_code = items[0]?.item_code;
        existing.item_name = items[0]?.item_name;
        existing.base_uom = items[0]?.base_uom;
        existing.batch_number = items.length === 1 ? items[0]?.batch_number : `${items[0]?.batch_number} (+${items.length - 1})`;
        existing.unit_cost = items[0]?.unit_cost;
        existing.status = 'PENDING_APPROVAL';
        existing.updated_at = new Date().toISOString();

        if (typeof window.DB.saveData === 'function') window.DB.saveData();

        if (window.DB && typeof window.DB.logAudit === 'function') {
          window.DB.logAudit('UPDATE_ADJUSTMENT', 'INVENTORY', voucherNo, `Updated stock adjustment ${voucherNo} with ${items.length} line items.`);
        }

        this.editingAdjId = null;

        if (window.State) {
          window.State.closeModal();
          if (window.State.showToast) {
            window.State.showToast(`Stock adjustment ${voucherNo} updated successfully! Click "✓ Approve" to post into stock ledger.`, 'success');
          }
        }

        this.render();
        return;
      }
    }

    const newAdj = {
      id: voucherNo,
      adjustment_number: voucherNo,
      voucher_number: voucherNo,
      date: currentDate,
      plant_id: plantId,
      warehouse_id: storeId,
      store_name: whObj ? whObj.name : storeId,
      mode: this.modalMode,
      reason_category: reasonCat,
      reason_code: notes ? `${reasonCat}: ${notes}` : reasonCat,
      notes: notes,
      status: 'PENDING_APPROVAL',
      created_by: (window.State && window.State.currentUser) ? window.State.currentUser.name : 'System User',
      approved_by: 'Pending Authorization',
      approved_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      items: items,
      // Aggregates for backward compatibility and fast summary display
      total_items: items.length,
      quantity: totalQuantity,
      total_value: Math.abs(netValuation),
      net_valuation_impact: netValuation,
      adjustment_type: overallType,
      item_id: items[0]?.item_id,
      item_code: items[0]?.item_code,
      item_name: items[0]?.item_name,
      base_uom: items[0]?.base_uom,
      batch_number: items.length === 1 ? items[0]?.batch_number : `${items[0]?.batch_number} (+${items.length - 1})`,
      unit_cost: items[0]?.unit_cost
    };

    if (!window.DB.data.stockAdjustments) window.DB.data.stockAdjustments = [];
    window.DB.data.stockAdjustments.unshift(newAdj);
    if (typeof window.DB.saveData === 'function') window.DB.saveData();

    // Note: Stock movements are NOT applied on save. They are only applied when an authorized user clicks "✓ Approve".

    if (window.DB && typeof window.DB.logAudit === 'function') {
      window.DB.logAudit(
        'STOCK_ADJUST',
        'INVENTORY',
        voucherNo,
        `Created Stock Adjustment ${voucherNo} with ${items.length} line items at ${whObj?.name}. Status: PENDING_APPROVAL`
      );
    }

    if (window.State) {
      window.State.closeModal();
      if (window.State.showToast) {
        window.State.showToast(
          `Stock adjustment ${voucherNo} saved successfully. Click "✓ Approve" to post into stock ledger.`,
          'success'
        );
      }
    }

    this.render();
  },

  // Apply actual ledger stock addition or deduction in inventoryBalances
  _applySingleStockMovement(movement) {
    if (!window.DB) return;
    const balances = (typeof window.DB.getAll === 'function') ? (window.DB.getAll('inventoryBalances') || []) : (window.DB?.data?.inventoryBalances || []);
    const itemObj = this.getItem(movement.item_id);

    // Normalize warehouse_id (remap legacy WH-001 to WH-MSC-001)
    let moveWh = movement.warehouse_id || movement.store_id;
    if (moveWh === 'WH-001') moveWh = 'WH-MSC-001';
    if (!moveWh) moveWh = this.getDefaultStoreId();

    const targetWh = String(moveWh).trim().toLowerCase();
    const targetItem = String(movement.item_id || '').trim().toLowerCase();
    const targetCode = String(movement.item_code || itemObj?.code || '').trim().toLowerCase();
    const targetBatch = String(movement.batch_number || 'LOT-GEN').trim().toLowerCase();

    // STRICT MATCHING: Update that particular store and batch only
    const matchingIndices = [];
    balances.forEach((b, idx) => {
      let bWh = String(b.warehouse_id || b.store_id || '').trim().toLowerCase();
      if (bWh === 'wh-001') bWh = 'wh-msc-001';
      const bItem = String(b.item_id || '').trim().toLowerCase();
      const bCode = String(b.item_code || '').trim().toLowerCase();
      const bBatch = String(b.batch_number || b.batch_no || b.batch || 'LOT-GEN').trim().toLowerCase();

      // Only match for that specific store!
      const matchWh = (bWh === targetWh);
      const matchItem = (bItem === targetItem || bCode === targetCode || (targetCode && bItem === targetCode));
      const matchBatch = (bBatch === targetBatch);

      if (matchWh && matchItem && matchBatch) {
        matchingIndices.push(idx);
      }
    });

    const qtyNum = Number(movement.quantity) || 0;
    const isIncrease = (movement.adjustment_type === 'INCREASE' || movement.direction === 'INCREASE');

    if (matchingIndices.length > 0) {
      // Update the existing record for this item batch in place
      const record = balances[matchingIndices[0]];
      const curOnHand = Number(record.on_hand ?? record.on_hand_qty ?? record.quantity_on_hand ?? 0);
      const curAvail = Number(record.available ?? record.available_qty ?? curOnHand);

      if (isIncrease) {
        record.on_hand = curOnHand + qtyNum;
        record.available = curAvail + qtyNum;
      } else {
        record.on_hand = Math.max(0, curOnHand - qtyNum);
        record.available = Math.max(0, curAvail - qtyNum);
      }

      if (record.on_hand_qty !== undefined) record.on_hand_qty = record.on_hand;
      if (record.available_qty !== undefined) record.available_qty = record.available;
      if (record.quantity_on_hand !== undefined) record.quantity_on_hand = record.on_hand;
      if (movement.unit_cost && isIncrease) record.valuation_rate = Number(movement.unit_cost);
      record.warehouse_id = moveWh;
      record.store_id = moveWh;
      if (movement.plant_id) record.plant_id = movement.plant_id;
      record.updated_at = new Date().toISOString();

      // Purge any duplicate records in this store for this batch
      if (matchingIndices.length > 1) {
        for (let i = matchingIndices.length - 1; i >= 1; i--) {
          balances.splice(matchingIndices[i], 1);
        }
      }
    } else {
      // No existing record in this particular store: create one
      const effectiveBatch = String(movement.batch_number || 'LOT-GEN').trim();
      const initialQty = isIncrease ? qtyNum : 0;
      const record = {
        id: `BAL-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`,
        plant_id: movement.plant_id || 'PLANT-01',
        warehouse_id: moveWh,
        store_id: moveWh,
        item_id: movement.item_id,
        item_code: movement.item_code || (itemObj ? itemObj.code : movement.item_id),
        item_name: (itemObj && itemObj.name) || 'Material Item',
        uom: (itemObj && (itemObj.base_uom || itemObj.stock_uom)) || 'NOS',
        batch_number: effectiveBatch,
        batch_no: effectiveBatch,
        on_hand: initialQty,
        on_hand_qty: initialQty,
        quantity_on_hand: initialQty,
        reserved: 0,
        in_transit: 0,
        available: initialQty,
        available_qty: initialQty,
        stock_status: 'AVAILABLE',
        valuation_rate: Number(movement.unit_cost) || 100,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      balances.push(record);
    }
  },

  applyStockMovement(adj) {
    if (!window.DB) return;
    if (adj.items && Array.isArray(adj.items) && adj.items.length > 0) {
      adj.items.forEach(it => {
        this._applySingleStockMovement({
          warehouse_id: adj.warehouse_id,
          plant_id: adj.plant_id,
          item_id: it.item_id,
          item_code: it.item_code,
          batch_number: it.batch_number,
          quantity: it.quantity,
          direction: it.direction || it.adjustment_type,
          adjustment_type: it.direction || it.adjustment_type,
          unit_cost: it.unit_cost
        });
      });
    } else {
      this._applySingleStockMovement(adj);
    }

    if (typeof window.DB.saveData === 'function') window.DB.saveData();
    if (typeof window.DB.emitChange === 'function') window.DB.emitChange('inventoryBalances');
  },

  // Reverse stock movements previously applied by an adjustment
  reverseStockMovement(adj) {
    if (!window.DB) return;
    const items = (adj.items && Array.isArray(adj.items) && adj.items.length > 0) ? adj.items : [adj];
    items.forEach(it => {
      const origDir = it.direction || it.adjustment_type || 'DECREASE';
      const revDir = origDir === 'INCREASE' ? 'DECREASE' : 'INCREASE';
      this._applySingleStockMovement({
        warehouse_id: adj.warehouse_id,
        plant_id: adj.plant_id,
        item_id: it.item_id,
        item_code: it.item_code,
        batch_number: it.batch_number,
        quantity: it.quantity,
        direction: revDir,
        adjustment_type: revDir,
        unit_cost: it.unit_cost
      });
    });
    if (typeof window.DB.saveData === 'function') window.DB.saveData();
    if (typeof window.DB.emitChange === 'function') window.DB.emitChange('inventoryBalances');
  },

  // Edit an existing adjustment voucher
  editAdjustment(adjId) {
    const all = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : (window.DB?.data?.stockAdjustments || []);
    const adj = all.find(a => a.id === adjId || a.adjustment_number === adjId || a.voucher_number === adjId);
    if (!adj) {
      if (window.State && window.State.showToast) {
        window.State.showToast('Stock adjustment record not found.', 'error');
      }
      return;
    }

    if (adj.status === 'APPROVED') {
      if (window.State && window.State.showToast) {
        window.State.showToast('Approved stock adjustments cannot be edited because inventory movements have already been posted. Opening in read-only view.', 'info');
      }
      return this.viewVoucher(adj.id || adj.adjustment_number || adj.voucher_number);
    }

    this.showNewAdjustmentModal(adj);
  },

  // Delete an existing adjustment voucher
  deleteAdjustment(adjId) {
    const all = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : (window.DB?.data?.stockAdjustments || []);
    const adj = all.find(a => a.id === adjId || a.adjustment_number === adjId || a.voucher_number === adjId);
    if (!adj) {
      if (window.State && window.State.showToast) {
        window.State.showToast('Stock adjustment record not found.', 'error');
      }
      return;
    }

    const vNo = adj.voucher_number || adj.adjustment_number;

    // Strict compliance check: If stock adjustment is approved, system does not allow deletion
    if (adj.status === 'APPROVED') {
      if (window.State && window.State.showToast) {
        window.State.showToast(`Cannot delete approved voucher ${vNo}. Approved stock adjustments cannot be deleted because the inventory ledger has already been posted.`, 'error');
      }
      return;
    }

    if (!this.canDeleteAdjustment()) {
      if (window.State && window.State.showToast) {
        window.State.showToast('Access Denied: You do not have permission to delete stock adjustments.', 'error');
      }
      return;
    }

    if (typeof confirm === 'function' && !confirm(`Are you sure you want to delete pending Stock Adjustment ${vNo}?`)) {
      return;
    }

    // Remove from array
    const idx = all.findIndex(a => a.id === adjId || a.adjustment_number === adjId || a.voucher_number === adjId);
    if (idx !== -1) {
      all.splice(idx, 1);
    }
    if (window.DB?.data?.stockAdjustments) {
      window.DB.data.stockAdjustments = all;
    }

    if (typeof window.DB.saveData === 'function') window.DB.saveData();

    if (window.DB && typeof window.DB.logAudit === 'function') {
      window.DB.logAudit('DELETE_ADJUSTMENT', 'INVENTORY', vNo, `Deleted pending stock adjustment ${vNo}.`);
    }

    if (window.State && window.State.showToast) {
      window.State.showToast(`Stock adjustment ${vNo} deleted successfully!`, 'success');
    }

    this.render();
  },

  // Approve a pending adjustment voucher
  approveAdjustment(adjId) {
    const activeUid = (window.State && window.State.currentUserId) || 'USR-001';
    if (window.DB && typeof window.DB.checkHrTransactionGovernance === 'function') {
      const gov = window.DB.checkHrTransactionGovernance(activeUid, 'Stock Adjustment Approval');
      if (gov && !gov.allowed) {
        if (window.State && window.State.showToast) window.State.showToast(`Blocked by HR Governance (GAR-03): ${gov.reason}`, 'error');
        return;
      } else if (gov && gov.flagged && window.State && window.State.showToast) {
        window.State.showToast(`HR Control Alert (GAR-03): Adjustment approval flagged (${gov.reason}).`, 'warning');
      }
    }
    if (!this.canApproveAdjustment()) {
      if (window.State && window.State.showToast) {
        window.State.showToast('Access Denied: Only authorized users with "Approve" access in the Permission Matrix can approve stock adjustments.', 'error');
      }
      return;
    }

    const all = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : [];
    const adj = all.find(a => a.id === adjId || a.adjustment_number === adjId || a.voucher_number === adjId);
    if (!adj) return;

    if (adj.status === 'APPROVED') {
      if (window.State && window.State.showToast) {
        window.State.showToast(`Adjustment voucher ${adj.voucher_number || adj.adjustment_number} is already approved and posted to stock balances.`, 'info');
      }
      return;
    }

    if (!this.canApproveAdjustment(adj.total_value || 0)) {
      if (window.State && window.State.showToast) {
        window.State.showToast(`Approval Limit Exceeded: Voucher total value ₹${(adj.total_value || 0).toLocaleString('en-IN')} exceeds your role's configured approval limit.`, 'error');
      }
      return;
    }

    adj.status = 'APPROVED';
    adj.approved_by = (window.State && window.State.currentUser) ? `${window.State.currentUser.name} (Manager Sign-Off)` : 'Authorized Signatory';
    adj.approved_at = new Date().toISOString();

    if (adj.warehouse_id === 'WH-001' || adj.store_id === 'WH-001') {
      adj.warehouse_id = 'WH-MSC-001';
      adj.store_id = 'WH-MSC-001';
    }

    this.applyStockMovement(adj);

    if (window.DB && typeof window.DB.logAudit === 'function') {
      window.DB.logAudit('APPROVE_ADJUSTMENT', 'INVENTORY', adj.adjustment_number, `Approved and posted stock adjustment ${adj.adjustment_number} into ledger.`);
    }
    if (typeof window.DB.saveData === 'function') window.DB.saveData();
    if (window.State && window.State.showToast) {
      window.State.showToast(`Adjustment voucher ${adj.voucher_number || adj.adjustment_number} approved and posted to stock balances!`, 'success');
    }
    this.render();
  },

  // Reject a pending adjustment voucher
  rejectAdjustment(adjId) {
    const all = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : [];
    const adj = all.find(a => a.id === adjId || a.adjustment_number === adjId || a.voucher_number === adjId);
    if (!adj) return;

    const reason = prompt(`Enter rejection reason for adjustment voucher ${adj.adjustment_number}:`);
    if (reason === null) return;

    adj.status = 'REJECTED';
    adj.rejection_reason = reason || 'Rejected during manager review';
    adj.rejected_by = (window.State && window.State.currentUser) ? window.State.currentUser.name : 'Authorized Signatory';

    if (window.DB && typeof window.DB.logAudit === 'function') {
      window.DB.logAudit('REJECT_ADJUSTMENT', 'INVENTORY', adj.adjustment_number, `Rejected stock adjustment ${adj.adjustment_number}. Reason: ${adj.rejection_reason}`);
    }
    if (typeof window.DB.saveData === 'function') window.DB.saveData();
    if (window.State && window.State.showToast) {
      window.State.showToast(`Adjustment voucher ${adj.adjustment_number} rejected. Stock balance unchanged.`, 'info');
    }
    this.render();
  },

  // ---------------------------------------------------------------------------
  // VIEW & PRINT MULTI-ITEM VOUCHER MODALS (BRD Section 10 Compliant)
  // ---------------------------------------------------------------------------
  viewVoucher(adjId) {
    const all = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : [];
    const a = all.find(x => x.id === adjId || x.adjustment_number === adjId);
    if (!a) {
      if (window.State && window.State.showToast) window.State.showToast('Voucher record not found.', 'warning');
      return;
    }

    const wh = this.getWarehouse(a.warehouse_id);
    const lineItems = this.getVoucherItems(a);

    let totalNetVal = 0;
    let totalAdjustUnits = 0;
    lineItems.forEach(i => {
      const q = Number(i.quantity) || 0;
      const v = Number(i.total_value) || (q * (Number(i.unit_cost) || 0));
      totalAdjustUnits += q;
      if ((i.direction || i.adjustment_type) === 'INCREASE') totalNetVal += v;
      else totalNetVal -= v;
    });

    window.State.showModal({
      title: `📄 Stock Adjustment Voucher: ${a.voucher_number || a.adjustment_number}`,
      maxWidth: '920px',
      contentHtml: `
        <div style="display: flex; flex-direction: column; gap: 14px;">
          <!-- Header Banner -->
          <div style="background: rgba(99, 102, 241, 0.08); border: 1px solid rgba(99, 102, 241, 0.2); border-radius: var(--radius-md); padding: 14px; display: grid; grid-template-columns: 1fr 1fr; gap: 14px;">
            <div>
              <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Voucher Number & Date</div>
              <div class="cell-mono cell-strong" style="font-size: 15px; color: var(--primary-300); margin-top: 2px;">${a.voucher_number || a.adjustment_number}</div>
              <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">Date: <strong>${a.date ? window.formatDate(a.date) : window.formatDate(a.created_at)}</strong></div>
            </div>
            <div>
              <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Store & Status</div>
              <div style="font-size: 14px; font-weight: 700; color: var(--text-primary); margin-top: 2px;">${wh ? wh.name : (a.store_name || a.warehouse_id)}</div>
              <div style="margin-top: 4px;">
                <span class="status-pill ${a.status === 'APPROVED' ? 'status-approved' : (a.status === 'REJECTED' ? 'status-rejected' : 'status-pending')}">
                  ${a.status === 'APPROVED' ? '✓ Approved / In Stock' : a.status}
                </span>
              </div>
            </div>
          </div>

          <!-- Multi-Item Particulars Breakdown Table -->
          <div class="table-responsive" style="max-height: 380px; overflow-y: auto;">
            <table class="data-table" style="width: 100%;">
              <thead>
                <tr>
                  <th style="width: 35px; text-align: center;">#</th>
                  <th>Material Code & Description</th>
                  <th>Batch #</th>
                  <th class="text-right">System Book</th>
                  <th class="text-right">Physical Found</th>
                  <th class="text-center" style="width: 100px;">Direction</th>
                  <th class="text-right">Adjusted Qty</th>
                  <th class="text-right">Unit Rate</th>
                  <th class="text-right">Valuation Impact</th>
                  <th>Reason / Line Note</th>
                </tr>
              </thead>
              <tbody>
                ${lineItems.map((item, idx) => {
                  const isInc = (item.direction || item.adjustment_type) === 'INCREASE';
                  const itemVal = Number(item.total_value) || (Number(item.quantity || 1) * Number(item.unit_cost || 0));

                  return `
                    <tr>
                      <td style="text-align: center; font-size: 11.5px; color: var(--text-muted);">${idx + 1}</td>
                      <td>
                        <div style="font-weight: 700; color: var(--text-primary); font-size: 12px;">${item.item_code || item.item_id}</div>
                        <div style="font-size: 11px; color: var(--text-muted);">${item.item_name || ''}</div>
                      </td>
                      <td class="cell-mono" style="font-size: 11px;">${item.batch_number || 'LOT-GEN'}</td>
                      <td class="cell-num">${item.book_qty !== undefined ? item.book_qty : '—'}</td>
                      <td class="cell-num font-bold">${item.physical_qty !== undefined ? item.physical_qty : '—'}</td>
                      <td style="text-align: center;">
                        <span class="status-pill ${isInc ? 'status-approved' : 'status-rejected'}" style="font-size: 10.5px; padding: 1px 6px;">
                          ${isInc ? '▲ Increase' : '▼ Decrease'}
                        </span>
                      </td>
                      <td class="cell-num font-bold" style="color: ${isInc ? 'var(--color-success)' : 'var(--color-danger)'};">
                        ${isInc ? '+' : '-'}${item.quantity} ${item.base_uom || 'NOS'}
                      </td>
                      <td class="cell-num">₹${(Number(item.unit_cost) || 0).toFixed(2)}</td>
                      <td class="cell-num font-bold" style="color: ${isInc ? 'var(--color-success)' : 'var(--color-danger)'};">
                        ${isInc ? '+' : '-'}₹${Math.abs(itemVal).toFixed(2)}
                      </td>
                      <td style="font-size: 11.5px; color: var(--text-secondary);">${item.reason || a.reason_category || '—'}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
              <tfoot>
                <tr style="border-top: 2px solid var(--border-subtle); background: var(--bg-surface-elevated, rgba(255,255,255,0.03)); font-weight: 800;">
                  <td colspan="6" style="text-align: right; padding: 10px 8px;">Total (${lineItems.length} SKUs):</td>
                  <td class="cell-num" style="padding: 10px 8px;">${totalAdjustUnits} Units</td>
                  <td></td>
                  <td class="cell-num font-bold" style="padding: 10px 8px; color: ${totalNetVal >= 0 ? 'var(--color-success)' : 'var(--color-danger)'};">
                    ${totalNetVal >= 0 ? '+' : '-'}₹${Math.abs(totalNetVal).toFixed(2)}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <!-- Reason & Justification Details -->
          <div style="background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 12px 14px;">
            <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">Reason Category:</div>
            <div style="font-size: 13px; font-weight: 700; color: var(--text-primary);">${a.reason_category || a.reason_code}</div>
            <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-top: 10px; margin-bottom: 4px;">Detailed Audit Remarks / Root Cause:</div>
            <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.4; background: rgba(0,0,0,0.1); padding: 8px 10px; border-radius: 4px;">
              ${a.notes || a.reason_code || 'No additional remarks provided.'}
            </div>
          </div>

          <!-- Sign-Off Authority Metadata -->
          <div style="display: flex; justify-content: space-between; align-items: center; background: rgba(255,255,255,0.02); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 10px 14px; font-size: 12px;">
            <div>Prepared By: <strong>${a.created_by || 'Storekeeper'}</strong></div>
            <div>Approved By: <strong>${a.approved_by || 'Inventory Manager'}</strong></div>
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
        <button class="btn btn-primary" onclick="window.AdjustmentsModule.printVoucher('${a.id || a.adjustment_number}')">
          🖨️ Print Official Voucher
        </button>
      `
    });
  },

  printVoucher(adjId) {
    const all = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : [];
    const a = all.find(x => x.id === adjId || x.adjustment_number === adjId);
    if (!a) return;

    const facId = a.warehouse_id || a.plant_id || 'PLANT-01';

    let printHtml = '';
    if (window.DocPrintConfigModule && typeof window.DocPrintConfigModule.generatePrintHtml === 'function') {
      printHtml = window.DocPrintConfigModule.generatePrintHtml('STOCK_ADJUSTMENT', facId, a);
    }

    if (!printHtml) {
      const wh = this.getWarehouse(a.warehouse_id);
      const lineItems = this.getVoucherItems(a);

      let totalNetVal = 0;
      let totalAdjustUnits = 0;
      lineItems.forEach(i => {
        const q = Number(i.quantity) || 0;
        const v = Number(i.total_value) || (q * (Number(i.unit_cost) || 0));
        totalAdjustUnits += q;
        if ((i.direction || i.adjustment_type) === 'INCREASE') totalNetVal += v;
        else totalNetVal -= v;
      });

      const isIncrease = totalNetVal >= 0;
      const orgFac = (window.DB && typeof window.DB.resolveOrgAndFacilityDetails === 'function')
        ? window.DB.resolveOrgAndFacilityDetails((wh && wh.plant_id) || a.plant_id || a.warehouse_id || null)
        : null;
      const printOrgName = (orgFac && orgFac.company_name) || '';
      const printFacName = (orgFac && orgFac.facility_name) || 'Service Center';
      const printFacMeta = [
        (orgFac && orgFac.facility_address) || '',
        (orgFac && orgFac.facility_mobile) ? `Ph: ${orgFac.facility_mobile}` : '',
        (orgFac && orgFac.facility_gstin) ? `GSTIN: ${orgFac.facility_gstin}` : ''
      ].filter(Boolean).join(' • ');

      printHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #111827; padding: 24px; max-width: 850px; margin: 0 auto; background: #fff;">
        <!-- Header -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111827; padding-bottom: 14px; margin-bottom: 16px;">
          <div>
            ${printOrgName ? `<h1 style="font-size: 20px; font-weight: 800; color: #111827; margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">${printOrgName}</h1>` : ''}
            <div style="font-size: 12.5px; font-weight: 600; color: #374151; margin-top: 2px;">${printFacName}${orgFac && orgFac.workshop_type ? ` &bull; ${orgFac.workshop_type}` : ''}</div>
            ${printFacMeta ? `<div style="font-size: 11px; color: #6b7280; margin-top: 1px;">${printFacMeta}</div>` : ''}
          </div>
          <div style="text-align: right;">
            <div style="display: inline-block; border: 2px solid #111827; padding: 5px 12px; font-weight: 800; font-size: 13px; text-transform: uppercase;">
              STOCK ADJUSTMENT VOUCHER
            </div>
            <div style="font-family: monospace; font-size: 12px; font-weight: 700; color: #1f2937; margin-top: 5px;">${a.voucher_number || a.adjustment_number}</div>
            <div style="font-size: 11px; color: #4b5563;">Date: <strong>${a.date ? window.formatDate(a.date) : window.formatDate(a.created_at)}</strong></div>
          </div>
        </div>

        <!-- Metadata Grid -->
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 12px;">
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; width: 25%; font-weight: 600;">Store / Warehouse:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; width: 25%; font-weight: 700;">${wh ? wh.name : (a.store_name || a.warehouse_id)}</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; width: 25%; font-weight: 600;">Adjustment Mode:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; width: 25%; font-weight: 700;">${a.mode === 'COUNT' ? 'Physical Count Variance' : 'Quantity Write-Off / Inward'}</td>
          </tr>
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; font-weight: 600;">Reason Category:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-weight: 600;">${a.reason_category || a.reason_code}</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; font-weight: 600;">Voucher Status:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-weight: 700;">${a.status === 'APPROVED' ? 'APPROVED & POSTED' : a.status}</td>
          </tr>
        </table>

        <!-- Particulars Table -->
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 11.5px;">
          <thead>
            <tr style="background: #f3f4f6; border-top: 1px solid #111827; border-bottom: 1px solid #111827;">
              <th style="padding: 8px 6px; text-align: left; width: 30px;">Sr.</th>
              <th style="padding: 8px 6px; text-align: left;">Item Code & Description</th>
              <th style="padding: 8px 6px; text-align: left; width: 85px;">Batch #</th>
              <th style="padding: 8px 6px; text-align: right; width: 75px;">Book Qty</th>
              <th style="padding: 8px 6px; text-align: right; width: 75px;">Count Qty</th>
              <th style="padding: 8px 6px; text-align: center; width: 75px;">Direction</th>
              <th style="padding: 8px 6px; text-align: right; width: 85px;">Adjust Qty</th>
              <th style="padding: 8px 6px; text-align: right; width: 80px;">Rate (₹)</th>
              <th style="padding: 8px 6px; text-align: right; width: 90px;">Net Value (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${lineItems.map((item, idx) => {
              const isInc = (item.direction || item.adjustment_type) === 'INCREASE';
              const itemVal = Number(item.total_value) || (Number(item.quantity || 1) * Number(item.unit_cost || 0));

              return `
                <tr style="border-bottom: 1px solid #e5e7eb;">
                  <td style="padding: 8px 6px;">${idx + 1}</td>
                  <td style="padding: 8px 6px;">
                    <div style="font-weight: 700; color: #111827;">${item.item_code || item.item_id}</div>
                    <div style="font-size: 11px; color: #4b5563;">${item.item_name || ''}</div>
                  </td>
                  <td style="padding: 8px 6px; font-family: monospace;">${item.batch_number || 'LOT-GEN'}</td>
                  <td style="padding: 8px 6px; text-align: right;">${item.book_qty !== undefined ? item.book_qty : '—'}</td>
                  <td style="padding: 8px 6px; text-align: right; font-weight: 700;">${item.physical_qty !== undefined ? item.physical_qty : '—'}</td>
                  <td style="padding: 8px 6px; text-align: center; font-weight: 700; color: ${isInc ? '#059669' : '#dc2626'};">
                    ${isInc ? '▲ Increase' : '▼ Decrease'}
                  </td>
                  <td style="padding: 8px 6px; text-align: right; font-weight: 700; color: ${isInc ? '#059669' : '#dc2626'};">
                    ${isInc ? '+' : '-'}${item.quantity} ${item.base_uom || 'NOS'}
                  </td>
                  <td style="padding: 8px 6px; text-align: right;">${(Number(item.unit_cost) || 0).toFixed(2)}</td>
                  <td style="padding: 8px 6px; text-align: right; font-weight: 700; color: ${isInc ? '#059669' : '#dc2626'};">
                    ${isInc ? '+' : '-'}₹${Math.abs(itemVal).toFixed(2)}
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
          <tfoot>
            <tr style="border-top: 1.5px solid #111827; font-weight: 800; background: #f9fafb;">
              <td colspan="6" style="padding: 8px 6px; text-align: right;">Total Net Valuation Impact (${lineItems.length} SKUs, ${totalAdjustUnits} Units):</td>
              <td colspan="3" style="padding: 8px 6px; text-align: right; color: ${isIncrease ? '#059669' : '#dc2626'};">
                ${isIncrease ? '+' : '-'}₹${Math.abs(totalNetVal).toFixed(2)}
              </td>
            </tr>
          </tfoot>
        </table>

        <!-- Audit Root-Cause Notes -->
        <div style="border: 1px solid #d1d5db; padding: 10px 12px; margin-bottom: 24px; font-size: 11.5px; background: #f9fafb; border-radius: 4px;">
          <div style="font-weight: 700; text-transform: uppercase; color: #4b5563; font-size: 10px; margin-bottom: 3px;">Mandatory Audit Remarks & Investigation Notes:</div>
          <div style="color: #111827; line-height: 1.4;">${a.notes || a.reason_code || 'Standard discrepancy verified against floor inventory count sheets.'}</div>
        </div>

        <!-- Authorization Signatures Block -->
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; text-align: center; margin-top: 40px; padding-top: 10px; font-size: 12px;">
          <div>
            <div style="border-top: 1px solid #111827; padding-top: 6px; font-weight: 700;">Storekeeper / Auditor</div>
            <div style="font-size: 10.5px; color: #6b7280; margin-top: 2px;">${a.created_by || 'Storekeeper'}</div>
          </div>
          <div>
            <div style="border-top: 1px solid #111827; padding-top: 6px; font-weight: 700;">Inventory Manager</div>
            <div style="font-size: 10.5px; color: #6b7280; margin-top: 2px;">${a.approved_by || 'Inventory Sign-Off'}</div>
          </div>
          <div>
            <div style="border-top: 1px solid #111827; padding-top: 6px; font-weight: 700;">Authorized Signatory</div>
            <div style="font-size: 10.5px; color: #6b7280; margin-top: 2px;">${printOrgName || printFacName || 'Authorized Signatory'}</div>
          </div>
        </div>
      </div>
      `;
    }

    window.State.showModal({
      title: `🖨️ Print Stock Adjustment Voucher: ${a.voucher_number || a.adjustment_number}`,
      maxWidth: '890px',
      contentHtml: printHtml,
      footerHtml: `
        <button class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
        <button class="btn btn-primary" onclick="if (window.DocPrintConfigModule && typeof window.DocPrintConfigModule.printConfiguredDocument === 'function') { window.DocPrintConfigModule.printConfiguredDocument('STOCK_ADJUSTMENT', '${facId}', '${a.id || a.adjustment_number}'); } else { window.print(); }">
          🖨️ Print / Save as PDF
        </button>
      `
    });
  }
};
