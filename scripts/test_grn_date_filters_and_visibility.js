// scripts/test_grn_date_filters_and_visibility.js
const assert = require('assert');
const fs = require('fs');

console.log('=== Test GRN Date Filters, Visibility & Pagination Footer ===');

// Setup mock DOM & browser environment
global.window = {
  formatDate: (d) => {
    if (!d) return '--';
    const date = new Date(d);
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}-${month}-${year}`;
  },
  State: {
    currentUser: { name: 'Pravin Patil', username: 'pravin' },
    currentPlantId: 'PLANT-01', // Notice: current plant is PLANT-01
    showToast: (msg, type) => {
      console.log(`[Toast ${type || 'info'}]: ${msg}`);
      global.window.State._lastToast = { msg, type };
    },
    closeModal: () => {
      global.window.State._modalClosed = true;
    }
  },
  DB: {
    data: {
      goodsReceipts: [
        {
          id: 'GRN-01',
          grn_number: 'GRN-DIR-2026-845',
          grn_type: 'DIRECT',
          po_id: null,
          po_number: 'Direct Inward',
          plant_id: 'PLANT-02', // Store in PLANT-02
          warehouse_id: 'WH-002',
          supplier_id: 'SUP-01',
          supplier_name: 'Direct / Local Spot Purchase',
          challan_no: '453534',
          invoice_no: 'INV-101',
          received_date: '2026-11-03',
          status: 'APPROVED',
          items: [{ item_id: 'ITEM-01', item_name: 'Engine Oil', received_qty: 10, unit_price: 100 }]
        },
        {
          id: 'GRN-02',
          grn_number: 'GRN-DIR-2026-327',
          grn_type: 'DIRECT',
          po_id: null,
          po_number: 'Direct Inward',
          plant_id: 'PLANT-02',
          warehouse_id: 'WH-002',
          supplier_id: 'SUP-01',
          supplier_name: 'Direct / Local Spot Purchase',
          challan_no: '43534',
          invoice_no: '',
          received_date: '2026-11-04',
          status: 'APPROVED',
          items: [{ item_id: 'ITEM-01', item_name: 'Engine Oil', received_qty: 20, unit_price: 100 }]
        }
      ],
      suppliers: [
        { id: 'SUP-01', name: 'Direct / Local Spot Purchase' }
      ],
      warehouses: [
        { id: 'WH-002', name: 'Mauli Store I', plant_id: 'PLANT-02' }
      ],
      purchaseOrders: [],
      inventoryItems: [
        { id: 'ITEM-01', item_code: 'ITEM-2W-003', item_name: 'Engine Oil 10W-30 1L (4T)', cost_price: 100 }
      ]
    },
    getAll: function(col) {
      return this.data[col] || [];
    },
    getById: function(col, id) {
      return (this.data[col] || []).find(x => x.id === id);
    },
    insert: function(col, item) {
      if (!this.data[col]) this.data[col] = [];
      item.id = item.id || `ID-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      item.created_at = item.created_at || new Date().toISOString();
      this.data[col].push(item);
      return item;
    },
    update: function(col, id, updates) {
      const item = this.getById(col, id);
      if (item) Object.assign(item, updates);
      return item;
    },
    delete: function(col, id) {
      if (!this.data[col]) return;
      this.data[col] = this.data[col].filter(x => x.id !== id);
    },
    isPlantActive: function() { return true; },
    emitChange: function() {},
    logAudit: function() {},
    saveData: function() {},
    upsert: function(col, item) { return this.insert(col, item); }
  }
};

global.document = {
  elements: {},
  getElementById: function(id) {
    if (!this.elements[id]) {
      this.elements[id] = {
        id,
        innerHTML: '',
        value: '',
        style: {},
        remove: () => {}
      };
    }
    return this.elements[id];
  },
  querySelector: function() { return null; }
};

// Load pagination.js and goods-receipt.js
require('../js/pagination.js');
require('../js/modules/goods-receipt.js');

const GRN = global.window.GoodsReceiptModule;
const Paging = global.window.PaginationHelper;

console.log('\n--- 1. Testing PaginationHelper with options.pagination ---');
const pagedTest = Paging.paginate([1, 2], 'test');
const paginationHtml = Paging.render({
  key: 'test',
  pagination: pagedTest
});
assert(paginationHtml.includes('Showing <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">1</strong> to <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">2</strong> of <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">2</strong> entries'), 'Pagination helper must show 1 to 2 of 2 entries');
console.log('✓ PaginationHelper.render correctly unpacked options.pagination and rendered 1 to 2 of 2 entries!');

console.log('\n--- 2. Testing Initial GRN Screen Render (Default to Today) ---');
const container = { innerHTML: '' };
GRN.render(container);

const todayStr = GRN.getTodayDate();
console.log(`Today's date is: ${todayStr}`);
assert.strictEqual(GRN.fromDate, todayStr, 'fromDate must default to today');
assert.strictEqual(GRN.toDate, todayStr, 'toDate must default to today');
// Because existing records are 2026-11-03 and 2026-11-04, today's list is empty
assert(container.innerHTML.includes('No Goods Receipt Notes found for today'), 'Must show empty state message for today');
assert(container.innerHTML.includes('There are 2 GRN records on other dates'), 'Must show count of records on other dates');
// Verify "All Dates" button is removed from toolbar
const pageActions = document.getElementById('page-actions-container');
assert(!pageActions || !pageActions.innerHTML.includes('>All Dates<'), 'All Dates button must NOT be present in toolbar');
console.log('✓ GRN initial render defaults to today and identifies records on other dates (without All Dates button)!');

console.log('\n--- 3. Testing Filter Date Range (Previous Dates) ---');
GRN.setFromDate('2026-11-01');
GRN.setToDate('2026-11-06');
assert.strictEqual(GRN.fromDate, '2026-11-01');
assert.strictEqual(GRN.toDate, '2026-11-06');
assert(container.innerHTML.includes('GRN-DIR-2026-845'), 'Must show GRN-DIR-2026-845');
assert(container.innerHTML.includes('GRN-DIR-2026-327'), 'Must show GRN-DIR-2026-327');
assert(container.innerHTML.includes('Showing <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">1</strong> to <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">2</strong> of <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">2</strong> entries'), 'Footer must show 1 to 2 of 2 entries');
console.log('✓ Setting date range 2026-11-01 to 2026-11-06 shows both records and correct pagination count!');

console.log('\n--- 4. Testing showAllDates() & showTodayOnly() ---');
GRN.showAllDates();
assert.strictEqual(GRN.fromDate, 'ALL');
assert.strictEqual(GRN.toDate, 'ALL');
assert(container.innerHTML.includes('GRN-DIR-2026-845'), 'All dates must show all records');

GRN.showTodayOnly();
assert.strictEqual(GRN.fromDate, todayStr);
assert.strictEqual(GRN.toDate, todayStr);
console.log('✓ showAllDates() and showTodayOnly() toggles work seamlessly!');

console.log('\n--- 5. Testing Direct GRN Creation & Immediate Screen Visibility ---');
// Prepare mock inputs for submitDirectGRN
document.elements['grn-dir-wh-select'] = { value: 'WH-002' }; // WH-002 is PLANT-02, while current user is PLANT-01
document.elements['grn-dir-supplier-select'] = { value: 'SUP-01' };
document.elements['grn-dir-challan'] = { value: 'CH-999' };
document.elements['grn-dir-invoice'] = { value: 'INV-999' };
document.elements['grn-dir-date'] = { value: todayStr }; // Created today
document.elements['grn-dir-receiver'] = { value: 'Pravin Patil' };
document.elements['grn-dir-purpose'] = { value: 'DIRECT_PURCHASE' };
document.elements['grn-dir-remarks'] = { value: 'Urgent direct procurement' };

GRN.directGRNItems = [
  {
    item_id: 'ITEM-01',
    item_code: 'ITEM-2W-003',
    item_name: 'Engine Oil 10W-30 1L (4T)',
    uom: 'NOS',
    received_qty: 50,
    unit_price: 120,
    gross_amount: 6000,
    discount_pct: 0,
    discount_amount: 0,
    taxable_amount: 6000,
    tax_rate: 18,
    tax_amount: 1080,
    net_amount: 7080,
    batch_no: '',
    mfg_date: '',
    expiry_date: '2028-12-31'
  }
];

// Submit direct GRN
GRN.submitDirectGRN({ preventDefault: () => {} });

// Check that new GRN was added to DB
const allGrns = global.window.DB.getAll('goodsReceipts');
assert.strictEqual(allGrns.length, 3, 'There should now be 3 GRNs in the DB');
const newGRN = allGrns.find(g => g.status === 'PENDING_APPROVAL');
assert(newGRN, 'New GRN must exist in DB with PENDING_APPROVAL status');
console.log(`Created new GRN: ${newGRN.grn_number}`);
assert(newGRN.grn_number.startsWith('GRN-DIR-'), 'GRN number format matches');
assert.strictEqual(newGRN.status, 'PENDING_APPROVAL');

// Check that container was updated and shows the newly created GRN
assert(container.innerHTML.includes(newGRN.grn_number), 'Newly created GRN must be immediately visible on screen');
assert(container.innerHTML.includes('Pending Approval'), 'Must show Pending Approval status');
assert(container.innerHTML.includes('Approve GRN'), 'Must show Approve GRN action button');
assert(container.innerHTML.includes('Showing <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">1</strong> to <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">1</strong> of <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">1</strong> entries'), 'Today pagination shows 1 of 1 entry');
console.log('✓ Newly generated GRN appears immediately on the main screen despite different plant ID!');

console.log('\n--- 6. Testing All Dates View with 3 GRNs ---');
GRN.showAllDates();
assert(container.innerHTML.includes(newGRN.grn_number), 'New GRN visible in All Dates');
assert(container.innerHTML.includes('GRN-DIR-2026-845'), 'Old GRN 1 visible');
assert(container.innerHTML.includes('GRN-DIR-2026-327'), 'Old GRN 2 visible');
assert(container.innerHTML.includes('Showing <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">1</strong> to <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">3</strong> of <strong style="color: var(--text-primary); font-weight: 600; font-size: 13px;">3</strong> entries'), 'Pagination shows 1 to 3 of 3 entries');
console.log('✓ All 3 GRNs are displayed cleanly with accurate entry counts!');

console.log('\nALL GRN TESTS PASSED SUCCESSFULLY!');
