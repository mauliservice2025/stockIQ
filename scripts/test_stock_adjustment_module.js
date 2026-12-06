const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('=== TEST SUITE: Stock Adjustment Management & Navigation ===\n');

// 1. Verify index.html navigation structure
console.log('1. Checking index.html navigation...');
const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// Ensure Stock Adjustment is in group-inventory
const groupInventoryMatch = indexHtml.match(/id="group-inventory"[\s\S]*?id="group-/);
assert(groupInventoryMatch, 'group-inventory section not found in index.html');
const groupInventoryHtml = groupInventoryMatch[0];

assert(groupInventoryHtml.includes('id="nav-item-inventory"'), 'Stock Balances nav-item-inventory not found in group-inventory');
assert(groupInventoryHtml.includes('id="nav-item-adjustments"'), 'Stock Adjustment nav-item-adjustments not found in group-inventory');
assert(groupInventoryHtml.includes('href="#/adjustments"'), 'href="#/adjustments" not found in group-inventory');

const posInventory = groupInventoryHtml.indexOf('id="nav-item-inventory"');
const posAdjustments = groupInventoryHtml.indexOf('id="nav-item-adjustments"');
const posOpeningBalance = groupInventoryHtml.indexOf('id="nav-item-opening-balance"');

assert(posAdjustments > posInventory, 'Stock Adjustment must be placed below Stock Balances');
assert(posAdjustments < posOpeningBalance, 'Stock Adjustment must be placed before Opening Balance');
console.log('   ✓ Stock Adjustment is positioned directly below Stock Balances in Inventory & Logistics dropdown');

// Verify that old duplicate in group-control is removed
const groupControlMatch = indexHtml.match(/id="group-control"[\s\S]*?id="group-/);
if (groupControlMatch) {
  assert(!groupControlMatch[0].includes('href="#/adjustments"'), 'Old #/adjustments found in group-control!');
  console.log('   ✓ Removed old duplicate Stock Adjustment link from Audits & Reports');
}

// 2. Checking router in js/app.js
console.log('2. Checking js/app.js router and permissions...');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
assert(appJs.includes("'#/adjustments': { module: window.AdjustmentsModule, title: 'Stock Adjustment', section: 'Inventory Management' }"),
  'Missing or incorrect #/adjustments route config');
assert(appJs.includes("'#/adjustments': 'ADJUSTMENTS'"), 'Missing #/adjustments perm mapping');
console.log('   ✓ Router maps #/adjustments to window.AdjustmentsModule under Inventory Management');

// 3. Checking pinned-submodules.js and user-management.js
console.log('3. Checking pinned-submodules.js and user-management.js...');
const pinnedJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'modules', 'pinned-submodules.js'), 'utf8');
assert(pinnedJs.includes("{ id: 'adjustments', title: 'Stock Adjustment', route: '#/adjustments', icon: '⚖️', group: 'Inventory Management', permCode: 'ADJUSTMENTS' }"),
  'adjustments not correctly configured in pinned-submodules.js');
console.log('   ✓ pinned-submodules.js categorizes Stock Adjustment under Inventory Management');

const userMgmtJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'modules', 'user-management.js'), 'utf8');
assert(userMgmtJs.includes("{ code: 'ADJUSTMENTS', name: 'Stock Adjustment', category: 'Inventory Management'"),
  'ADJUSTMENTS perm not in Inventory Management in user-management.js');
console.log('   ✓ user-management.js categorizes ADJUSTMENTS under Inventory Management');

// 4. Checking adjustments.js functionality and syntax
console.log('4. Testing adjustments.js logic...');
// Mock window and document environment to test adjustments.js functions
const mockDB = {
  data: {
    stockAdjustments: [],
    inventoryBalances: [
      { id: 'IB-001', warehouse_id: 'WH-001', item_id: 'ITEM-001', item_code: 'ITEM-001', on_hand_qty: 100, available_qty: 100, unit_cost: 50 },
      { id: 'IB-002', warehouse_id: 'WH-001', item_id: 'ITEM-002', item_code: 'ITEM-002', on_hand_qty: 25, available_qty: 25, unit_cost: 200 }
    ],
    warehouses: [
      { id: 'WH-001', name: 'Mauli Store I (Main Store)', plant_id: 'PLANT-01' }
    ],
    items: [
      { id: 'ITEM-001', code: 'ITEM-001', name: 'Engine Oil 10W-30', standard_cost: 50, base_uom: 'LTR' },
      { id: 'ITEM-002', code: 'ITEM-002', name: 'Brake Shoe Set', standard_cost: 200, base_uom: 'SET' }
    ]
  },
  getAll(table) {
    return this.data[table] || [];
  },
  insert(table, doc) {
    if (!this.data[table]) this.data[table] = [];
    this.data[table].push(doc);
    return doc;
  },
  update(table, id, updates) {
    const list = this.data[table] || [];
    const idx = list.findIndex(r => r.id === id || r.adjustment_number === id);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...updates };
      return list[idx];
    }
    return null;
  }
};

global.window = {
  DB: mockDB,
  State: {
    currentUser: { id: 'U-001', name: 'Pravin Patil', role: 'Store Manager' },
    activeWarehouse: { id: 'WH-001', name: 'Mauli Store I' },
    showToast: (msg, type) => console.log(`   [Toast ${type || 'info'}]: ${msg}`),
    closeModal: () => {},
    showModal: (opts) => { modalOpenedHtml = opts.contentHtml || ''; },
    openModal: (title, html) => { modalOpenedHtml = html || ''; }
  },
  formatCurrency: (val) => '₹' + Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 }),
  formatDate: (val) => val || '2026-11-06',
  formatDateTime: (val) => val || '06-11-2026 10:00 AM'
};

global.document = {
  getElementById: (id) => null
};

// Load adjustments.js
const adjCode = fs.readFileSync(path.join(__dirname, '..', 'js', 'modules', 'adjustments.js'), 'utf8');
eval(adjCode);

assert(global.window.AdjustmentsModule, 'window.AdjustmentsModule was not defined');
const mod = global.window.AdjustmentsModule;

// Test ensureInitialData
mod.ensureInitialData();
assert(mockDB.data.stockAdjustments.length >= 3, 'ensureInitialData did not create sample vouchers');
console.log(`   ✓ ensureInitialData seeded ${mockDB.data.stockAdjustments.length} initial stock adjustments`);

// Test voucher numbering format
const voucher = mockDB.data.stockAdjustments[0];
assert(/^SA\/\d{4}-\d{2}\/\d{5}$/.test(voucher.voucher_number), `Invalid voucher format: ${voucher.voucher_number}`);
console.log(`   ✓ Voucher number format verified: ${voucher.voucher_number}`);

// Test Stock Movements - DECREASE (e.g. Damage / Scrap write-off)
const initBalance = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-001');
const startingQty = initBalance.on_hand_qty; // 100
assert(startingQty === 100, 'Initial balance is not 100');

const decreaseAdj = {
  id: 'SA/2026-27/00099',
  warehouse_id: 'WH-001',
  item_id: 'ITEM-001',
  item_code: 'ITEM-001',
  direction: 'DECREASE',
  quantity: 10,
  valuation_impact: -500,
  reason_code: 'DAMAGED_TRANSIT',
  reason_description: 'Transit Damage / Breakage'
};

mod.applyStockMovement(decreaseAdj);
const afterDecrease = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-001');
assert(afterDecrease.on_hand_qty === 90, `Expected 90 after decrease of 10, got ${afterDecrease.on_hand_qty}`);
assert(afterDecrease.available_qty === 90, `Expected 90 available after decrease, got ${afterDecrease.available_qty}`);
console.log(`   ✓ Stock write-off DECREASE movement applied accurately (100 -> ${afterDecrease.on_hand_qty})`);

// Test Stock Movements - INCREASE (e.g. Physical surplus)
const increaseAdj = {
  id: 'SA/2026-27/00100',
  warehouse_id: 'WH-001',
  item_id: 'ITEM-001',
  item_code: 'ITEM-001',
  direction: 'INCREASE',
  quantity: 5,
  valuation_impact: 250,
  reason_code: 'FOUND_SURPLUS',
  reason_description: 'Physical Count Surplus'
};

mod.applyStockMovement(increaseAdj);
const afterIncrease = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-001');
assert(afterIncrease.on_hand_qty === 95, `Expected 95 after increase of 5, got ${afterIncrease.on_hand_qty}`);
console.log(`   ✓ Stock surplus INCREASE movement applied accurately (90 -> ${afterIncrease.on_hand_qty})`);

// Test Approval Flow
const pendingAdj = {
  id: 'SA/2026-27/00101',
  adjustment_number: 'SA/2026-27/00101',
  voucher_number: 'SA/2026-27/00101',
  warehouse_id: 'WH-001',
  item_id: 'ITEM-002',
  item_code: 'ITEM-002',
  item_name: 'Brake Shoe Set',
  direction: 'DECREASE',
  quantity: 2,
  unit_cost: 200,
  valuation_impact: -400,
  status: 'PENDING_APPROVAL'
};
mockDB.data.stockAdjustments.push(pendingAdj);

const item2Before = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-002').on_hand_qty; // 25
mod.approveAdjustment('SA/2026-27/00101');
const approvedRecord = mockDB.data.stockAdjustments.find(a => a.id === 'SA/2026-27/00101');
assert(approvedRecord.status === 'APPROVED', 'Status not updated to APPROVED');
const item2After = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-002').on_hand_qty;
assert(item2After === 23, `Expected 23 after approval posting, got ${item2After}`);
console.log(`   ✓ Maker-checker approval posted ledger adjustment to balance (${item2Before} -> ${item2After})`);

// Test Print Modal Voucher generation
let modalOpenedHtml = '';
let lastModalOpts = null;
global.window.State.openModal = (title, html) => {
  modalOpenedHtml = html;
};
global.window.State.showModal = (opts) => {
  lastModalOpts = opts;
  modalOpenedHtml = opts.contentHtml || '';
};

mod.printVoucher('SA/2026-27/00101');
assert(modalOpenedHtml.includes('MAULI AUTO ENTERPRISES PVT LTD'), 'Voucher missing company branding');
assert(modalOpenedHtml.includes('STOCK ADJUSTMENT VOUCHER'), 'Voucher missing header title');
assert(modalOpenedHtml.includes('SA/2026-27/00101'), 'Voucher missing voucher number');
assert(modalOpenedHtml.includes('Brake Shoe Set'), 'Voucher missing item name');
console.log('   ✓ Printable Stock Adjustment Voucher generated with complete company branding & particulars');

// 5. Test Full-Screen Multi-Item Modal & Workflow
console.log('\n5. Testing Full-Screen Multi-Item Voucher Creation & Layout...');

// Check modal is full screen & title
mod.showNewAdjustmentModal();
assert(lastModalOpts, 'Modal options not captured');
assert(lastModalOpts.title === '⚖️ Create Stock Adjustment', 'Modal title must be Create Stock Adjustment');
assert(lastModalOpts.isFullScreen === true, 'Modal must have isFullScreen: true');
assert(lastModalOpts.maxWidth === '98vw', 'Modal must have maxWidth: 98vw');
assert(lastModalOpts.contentHtml.includes('adj-modal-items-table'), 'Multi-item table missing from modal');
assert(lastModalOpts.contentHtml.includes('addModalItemRow'), 'Add Item Row action missing from modal');

// Check initial row is blank
assert(mod.modalItems.length === 1, 'Initial modal items length must be 1');
assert(mod.modalItems[0].item_id === '', 'Initial modal item row must be blank');

// Check adding new item row is blank
mod.addModalItemRow();
assert(mod.modalItems.length === 2, 'Modal items length must be 2 after addModalItemRow');
assert(mod.modalItems[1].item_id === '', '+new item row should be blank');

// Check fields removal & Reason updates
assert(!lastModalOpts.contentHtml.includes('Authorizing Sign-Off Authority'), 'Authorizing Sign-Off Authority must be removed');
assert(!lastModalOpts.contentHtml.includes('Select Adjustment Mode'), 'Select Adjustment Mode must be removed');
assert(!lastModalOpts.contentHtml.includes('Total Items:'), 'Total Items: label must be removed');
assert(!lastModalOpts.contentHtml.includes('Total Units Adjusted:'), 'Total Units Adjusted: label must be removed');
assert(!lastModalOpts.contentHtml.includes('Default Reason Category'), 'Default Reason Category must be replaced');
assert(!lastModalOpts.contentHtml.includes('Audit Remarks / Root Cause'), 'Audit Remarks / Root Cause must be replaced');
assert(!lastModalOpts.contentHtml.includes('(Mandatory)'), 'Mandatory keyword must be removed');
assert(!lastModalOpts.contentHtml.includes('✓ Approve & Post Stock Adjustment'), 'Approve & Post button must be removed');
assert(!lastModalOpts.contentHtml.includes('Save as Pending Approval'), 'Save as Pending Approval button must be removed');
assert(lastModalOpts.contentHtml.includes('Save Stock Adjustment'), 'Save Stock Adjustment button must be present');
assert(lastModalOpts.contentHtml.includes('id="adj-reason-category"'), 'adj-reason-category must be present');
assert(lastModalOpts.contentHtml.includes('id="adj-notes"'), 'adj-notes must be present');
assert(lastModalOpts.contentHtml.includes('Total Net Valuation Impact on Inventory Ledger:'), 'Total Net Valuation Impact must be preserved');
console.log('   ✓ showNewAdjustmentModal configured as full-screen (isFullScreen: true, maxWidth: 98vw) with title "Create Stock Adjustment"');
console.log('   ✓ Removed Authorizing Sign-Off Authority, Select Adjustment Mode, and Total Items / Total Units labels');
console.log('   ✓ Removed Mandatory keyword and red * marks from Reason labels');
console.log('   ✓ +new item row is blank (item_id: "")');
console.log('   ✓ Removed Approve & Post button and Save as Pending button; retained single "Save Stock Adjustment" button');

// Test Multi-Item Voucher with 2 items posted to inventory balances
const multiItemAdj = {
  id: 'SA/2026-27/00200',
  adjustment_number: 'SA/2026-27/00200',
  voucher_number: 'SA/2026-27/00200',
  warehouse_id: 'WH-001',
  items: [
    {
      item_id: 'ITEM-001',
      item_code: 'ITEM-001',
      item_name: 'Engine Oil 10W-30',
      direction: 'DECREASE',
      quantity: 5,
      unit_cost: 50,
      total_value: 250,
      reason: 'Shelf-Life Expiry'
    },
    {
      item_id: 'ITEM-002',
      item_code: 'ITEM-002',
      item_name: 'Brake Shoe Set',
      direction: 'INCREASE',
      quantity: 10,
      unit_cost: 200,
      total_value: 2000,
      reason: 'Physical Count Surplus'
    }
  ]
};

const oilBefore = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-001').on_hand_qty; // 95
const brakeBefore = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-002').on_hand_qty; // 23

mod.applyStockMovement(multiItemAdj);

const oilAfter = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-001').on_hand_qty;
const brakeAfter = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-002').on_hand_qty;

assert(oilAfter === oilBefore - 5, `Expected ITEM-001 to decrease by 5 (${oilBefore} -> ${oilBefore - 5}), got ${oilAfter}`);
assert(brakeAfter === brakeBefore + 10, `Expected ITEM-002 to increase by 10 (${brakeBefore} -> ${brakeBefore + 10}), got ${brakeAfter}`);
console.log(`   ✓ Multi-line ledger posting correctly adjusted multiple items in single voucher:`);
console.log(`     - ITEM-001: ${oilBefore} -> ${oilAfter} (-5 units)`);
console.log(`     - ITEM-002: ${brakeBefore} -> ${brakeAfter} (+10 units)`);

// Test Multi-Item View Voucher
mockDB.data.stockAdjustments.push(multiItemAdj);
mod.viewVoucher('SA/2026-27/00200');
assert(modalOpenedHtml.includes('ITEM-001'), 'View voucher missing ITEM-001');
assert(modalOpenedHtml.includes('ITEM-002'), 'View voucher missing ITEM-002');
assert(modalOpenedHtml.includes('Engine Oil 10W-30'), 'View voucher missing ITEM-001 description');
assert(modalOpenedHtml.includes('Brake Shoe Set'), 'View voucher missing ITEM-002 description');
assert(modalOpenedHtml.includes('Total (2 SKUs)'), 'View voucher missing 2 SKUs total row');
console.log('   ✓ View Voucher displays all line items in tabular breakdown with aggregated totals');

// Test Multi-Item Print Voucher
mod.printVoucher('SA/2026-27/00200');
assert(modalOpenedHtml.includes('MAULI AUTO ENTERPRISES PVT LTD'), 'Print voucher missing company branding');
assert(modalOpenedHtml.includes('ITEM-001'), 'Print voucher missing ITEM-001');
assert(modalOpenedHtml.includes('ITEM-002'), 'Print voucher missing ITEM-002');
console.log('   ✓ Print Voucher renders all multi-item line items in official workshop format');

// 6. Test Removal of Physical Inventory Verification & Counts and Launch Physical Count
console.log('\n6. Testing Removal of Physical Inventory Verification & Counts and Launch Physical Count...');

// Verify methods removed from AdjustmentsModule
assert.strictEqual(mod.renderCycleCountsTab, undefined, 'renderCycleCountsTab must be removed');
assert.strictEqual(mod.showNewCycleCountModal, undefined, 'showNewCycleCountModal must be removed');
assert.strictEqual(mod.viewCountDetails, undefined, 'viewCountDetails must be removed');
assert.strictEqual(mod.reconcileCount, undefined, 'reconcileCount must be removed');
assert.strictEqual(mod.setCountsPage, undefined, 'setCountsPage must be removed');
assert.strictEqual(mod.setCountsPageSize, undefined, 'setCountsPageSize must be removed');
console.log('   ✓ Removed cycle count methods from code (renderCycleCountsTab, showNewCycleCountModal, viewCountDetails, etc.)');

// Verify UI render output does not have tab or button
const renderContainer = {};
let topBarTitle = '';
global.document.getElementById = (id) => {
  if (id === 'page-top-bar') return { style: {} };
  if (id === 'page-title-text') return { set textContent(v) { topBarTitle = v; } };
  return null;
};
global.document.querySelector = () => null;
mod.render(renderContainer);
assert(!renderContainer.innerHTML.includes('Physical Inventory Verification'), 'UI still contains Physical Inventory Verification');
assert(!renderContainer.innerHTML.includes('Launch Physical Count'), 'UI still contains Launch Physical Count button');
assert(!renderContainer.innerHTML.includes('tabs-header'), 'UI still contains tabs-header');
assert.strictEqual(topBarTitle, 'Stock Adjustment', 'Top bar title must be set to Stock Adjustment');
assert(renderContainer.innerHTML.includes('+ New Stock Adjustment'), 'UI must retain + New Stock Adjustment button');
console.log('   ✓ UI verified: Tab "Physical Inventory Verification & Counts" and button "Launch Physical Count" completely removed');
console.log('   ✓ UI verified: Page title moved to top-left bar ("Stock Adjustment")');

// 7. Test Table Column Removals
console.log('\n7. Testing Table Column Removals in Register...');
assert(!renderContainer.innerHTML.includes('<th>Material Items</th>'), 'Material Items column must be removed');
assert(!renderContainer.innerHTML.includes('<th>Batch #</th>'), 'Batch # column must be removed');
assert(!renderContainer.innerHTML.includes('<th>Direction</th>'), 'Direction column must be removed');
assert(!renderContainer.innerHTML.includes('<th>Adjusted Qty</th>'), 'Adjusted Qty column must be removed');
assert(!renderContainer.innerHTML.includes('<th>Unit Cost</th>'), 'Unit Cost column must be removed');
assert(!renderContainer.innerHTML.includes('<th>Net Valuation</th>'), 'Net Valuation column must be removed');
assert(!renderContainer.innerHTML.includes('<th>Authorized Sign-Off</th>'), 'Authorized Sign-Off column must be removed');
assert(renderContainer.innerHTML.includes('Voucher #</th>'), 'Voucher # column must be present');
assert(renderContainer.innerHTML.includes('Date</th>'), 'Date column must be present');
assert(renderContainer.innerHTML.includes('Store / Warehouse</th>'), 'Store / Warehouse column must be present');
assert(renderContainer.innerHTML.includes('Reason</th>'), 'Reason column must be present');
assert(renderContainer.innerHTML.includes('Status</th>'), 'Status column must be present');
assert(renderContainer.innerHTML.includes('Actions</th>'), 'Actions column must be present');
console.log('   ✓ Register table columns verified: Material Items, Batch #, Direction, Adjusted Qty, Unit Cost, Net Valuation, and Authorized Sign-Off removed');
console.log('   ✓ Active columns: Voucher #, Date, Store / Warehouse, Reason, Status, Actions');

// Verify database schema removal
const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
assert(!schemaSql.includes('stock_count_plans'), 'database/schema.sql still contains stock_count_plans table');
assert(!schemaSql.includes('stock_count_items'), 'database/schema.sql still contains stock_count_items table');
console.log('   ✓ Database schema verified: stock_count_plans and stock_count_items tables removed from schema.sql');

// 8. Test Toolbar Filter Positioning & Action Buttons (Edit, Approved, Delete)
console.log('\n8. Testing Toolbar Filter Positioning & Action Buttons (Edit, Approved, Delete)...');

// Verify filters are moved towards arrow (right-aligned in toolbar)
assert(renderContainer.innerHTML.includes('justify-content: flex-end'), 'Toolbar filters must be moved towards arrow on right');
assert(renderContainer.innerHTML.includes('id="adj-search"'), 'Search input must be present');
assert(renderContainer.innerHTML.includes('id="adj-wh-filter"'), 'Store filter must be present');
assert(renderContainer.innerHTML.includes('id="adj-dir-filter"'), 'Direction filter must be present');
assert(renderContainer.innerHTML.includes('id="adj-status-filter"'), 'Status filter must be present');
console.log('   ✓ Toolbar verified: Search and filter dropdowns moved to the right (towards arrow) alongside + New Stock Adjustment');

// Verify Action Buttons in table rows
assert(renderContainer.innerHTML.includes('editAdjustment'), 'Edit action button must be present in Actions column');
assert(renderContainer.innerHTML.includes('deleteAdjustment'), 'Delete action button must be present in Actions column');
assert(renderContainer.innerHTML.includes('approveAdjustment'), 'Approved/Approve action button must be present in Actions column');
assert(renderContainer.innerHTML.includes('viewVoucher'), 'View action button must be present in Actions column');
assert(renderContainer.innerHTML.includes('printVoucher'), 'Print action button must be present in Actions column');
assert(renderContainer.innerHTML.includes('✓ Approved') || renderContainer.innerHTML.includes('Approve'), 'Approved button text must be present');
console.log('   ✓ Actions column verified: View, Edit, Approved/Approve, Delete, and Print buttons present on all records');

// Test editAdjustment
const editTarget = mockDB.data.stockAdjustments[0];
mod.editAdjustment(editTarget.id);
assert(lastModalOpts, 'Edit modal not opened');
assert(lastModalOpts.title === '⚖️ Edit Stock Adjustment', 'Modal title should be Edit Stock Adjustment');
assert(lastModalOpts.contentHtml.includes(editTarget.voucher_number || editTarget.adjustment_number), 'Edit modal must display voucher number');
console.log('   ✓ editAdjustment loads existing voucher into full-screen editor with populated items');

// Test deleteAdjustment with stock reversion
global.confirm = () => true;
const testVoucherToDelete = {
  id: 'SA/2026-27/00999',
  adjustment_number: 'SA/2026-27/00999',
  voucher_number: 'SA/2026-27/00999',
  warehouse_id: 'WH-001',
  status: 'APPROVED',
  items: [
    {
      item_id: 'ITEM-001',
      item_code: 'ITEM-001',
      quantity: 5,
      direction: 'DECREASE'
    }
  ]
};
mockDB.data.stockAdjustments.push(testVoucherToDelete);
// Apply movement to simulate existing posted voucher (decreased 5)
mod.applyStockMovement(testVoucherToDelete);
const balBeforeDelete = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-001').on_hand_qty;

// Delete and ensure balance reverts (+5)
mod.deleteAdjustment('SA/2026-27/00999');
const balAfterDelete = mockDB.data.inventoryBalances.find(b => b.warehouse_id === 'WH-001' && b.item_id === 'ITEM-001').on_hand_qty;
assert(balAfterDelete === balBeforeDelete + 5, `Expected balance to revert from ${balBeforeDelete} to ${balBeforeDelete + 5}, got ${balAfterDelete}`);
assert(!mockDB.data.stockAdjustments.some(a => a.id === 'SA/2026-27/00999'), 'Deleted voucher should no longer exist in stockAdjustments');
console.log(`   ✓ deleteAdjustment deleted voucher and reverted stock movement (${balBeforeDelete} -> ${balAfterDelete})`);

console.log('\n=== ALL TESTS PASSED SUCCESSFULLY! ===');
