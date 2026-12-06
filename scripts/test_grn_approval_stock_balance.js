const fs = require('fs');
const assert = require('assert');

// Setup mock browser environment
global.window = global;
global.confirm = () => true;
window.formatDate = d => d || '';
global.document = {
  getElementById: (id) => {
    if (!global._elements) global._elements = {};
    if (!global._elements[id]) {
      global._elements[id] = { innerHTML: '', value: '', style: {}, remove: () => {} };
    }
    return global._elements[id];
  },
  querySelector: () => null,
  querySelectorAll: () => []
};

window.State = {
  currentPlantId: 'PLANT-01',
  currentUser: { id: 'USR-001', name: 'Pravin Patil', role: 'admin' },
  showToast: (msg, type) => console.log('   [Toast]:', msg, type || ''),
  showModal: (cfg) => console.log('   [Modal]:', cfg.title),
  closeModal: () => console.log('   [Modal Closed]')
};

// Mock DB
window.DB = {
  data: {
    warehouses: [
      { id: 'WH-001', code: 'MAIN-RAVET', name: 'Ravet Central Store', plant_id: 'PLANT-01', status: 'Active' },
      { id: 'WH-002', code: 'MAULI-STORE', name: 'Mauli Store I', plant_id: 'PLANT-02', status: 'Active' }
    ],
    plants: [
      { id: 'PLANT-01', name: 'Ravet Plant', status: 'Active' },
      { id: 'PLANT-02', name: 'Kiwale Plant', status: 'Active' }
    ],
    items: [
      { id: 'ITEM-2W-003', code: 'ITEM-2W-003', name: 'Engine Oil 10W-30 1L (4T)', current_stock: 0, available_stock: 0, base_uom: 'NOS', purchase_price: 100 }
    ],
    goodsReceipts: [],
    inventoryBalances: [],
    inventoryTransactions: [],
    auditLogs: []
  },
  getAll(tbl) { return this.data[tbl] || []; },
  getById(tbl, id) { return (this.data[tbl] || []).find(r => r.id === id); },
  isPlantActive(plantId) { return true; },
  isWarehouseActive(whId) { return true; },
  getActiveWarehouses(plantId) {
    return (this.data.warehouses || []).filter(w => !plantId || plantId === 'ALL' || w.plant_id === plantId);
  },
  insert(tbl, record) {
    if (!this.data[tbl]) this.data[tbl] = [];
    this.data[tbl].push(record);
    return record;
  },
  logAudit() {},
  saveData() {},
  emitChange() {}
};

// Load modules
eval(fs.readFileSync('js/modules/goods-receipt.js', 'utf8'));
eval(fs.readFileSync('js/modules/inventory.js', 'utf8'));
eval(fs.readFileSync('js/modules/store-inventory.js', 'utf8'));

console.log('--- TEST 1: Direct GRN Creation & Approval Stock Posting ---');
const grn1 = {
  id: 'GRN-DIR-2026-784',
  grn_number: 'GRN-DIR-2026-784',
  grn_type: 'DIRECT',
  status: 'PENDING_APPROVAL',
  warehouse_id: 'WH-002',
  receiving_store_name: 'Mauli Store I',
  receipt_date: '2026-11-06',
  created_at: '2026-11-06T10:00:00Z',
  items: [
    {
      item_id: 'ITEM-2W-003',
      item_code: 'ITEM-2W-003',
      item_name: 'Engine Oil 10W-30 1L (4T)',
      received_qty: 50,
      unit_price: 100,
      batch_number: 'LOT-2026-001',
      mfg_date: '2026-11-01',
      expiry_date: '2028-11-01'
    }
  ]
};
window.DB.data.goodsReceipts.push(grn1);

window.GoodsReceiptModule.approveGRN('GRN-DIR-2026-784');

assert.strictEqual(grn1.status, 'APPROVED', 'GRN should be marked APPROVED');
const bal1 = window.DB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-002' && b.item_id === 'ITEM-2W-003');
assert(bal1, 'Stock balance should exist for WH-002 and ITEM-2W-003');
assert.strictEqual(bal1.on_hand, 50, 'On hand quantity should be 50');
assert.strictEqual(bal1.available, 50, 'Available quantity should be 50');
console.log('✓ TEST 1 PASSED: Stock ledger balance created with 50 units for Mauli Store I');

console.log('--- TEST 2: Stock Balances Screen Visibility Under Active Plant PLANT-01 ---');
window.State.currentPlantId = 'PLANT-01'; // User is Ravet, store is Mauli Store I (PLANT-02)
const targetDiv = { innerHTML: '' };
window.InventoryModule.render(targetDiv);

assert(targetDiv.innerHTML.includes('Engine Oil 10W-30 1L (4T)'), 'Stock Balances HTML should include Engine Oil');
assert(targetDiv.innerHTML.includes('Mauli Store I') || targetDiv.innerHTML.includes('WH-002'), 'Stock Balances HTML should show Mauli Store');
assert(targetDiv.innerHTML.includes('50'), 'Stock Balances HTML should show 50 units');
assert(targetDiv.innerHTML.includes('inv-wh-filter'), 'HTML should contain warehouse filter');
console.log('✓ TEST 2 PASSED: Stock Balances screen shows 50 units in Mauli Store I even when user plant is PLANT-01');

console.log('--- TEST 3: Auto-Reconciliation of Pre-existing Approved GRN ---');
// Clear balances to test reconciliation
window.DB.data.inventoryBalances = [];
window.DB.data.inventoryTransactions = [];

// Call reconciliation
window.GoodsReceiptModule.reconcileAllApprovedGRNs();

const balRec = window.DB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-002' && b.item_id === 'ITEM-2W-003');
assert(balRec, 'Reconciled stock balance should exist for WH-002');
assert.strictEqual(balRec.on_hand, 50, 'Reconciled stock balance on_hand should be 50');
console.log('✓ TEST 3 PASSED: Auto-reconciliation successfully recovered stock from approved GRN');

console.log('--- TEST 4: Stock Ledger Tab Visibility ---');
const ledgerHtml = window.StoreInventoryModule.renderStockLedgerTab();
assert(ledgerHtml.includes('Engine Oil 10W-30 1L (4T)'), 'Stock Ledger should include Engine Oil');
assert(ledgerHtml.includes('Mauli Store I'), 'Stock Ledger should show Mauli Store I');
assert(ledgerHtml.includes('50'), 'Stock Ledger should show 50 units');
console.log('✓ TEST 4 PASSED: Stock Ledger Tab displays 50 units in Mauli Store I');

console.log('--- ALL 4 TESTS PASSED SUCCESSFULLY! ---');

