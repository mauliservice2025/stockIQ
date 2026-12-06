// scripts/test_grn_gst_and_integer_qty.js
const assert = require('assert');
const fs = require('fs');

console.log('=== Test GRN: Integer Quantity & GST % Column with Item Tax Fetching ===');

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
    currentPlantId: 'PLANT-01',
    showToast: (msg, type) => {
      // console.log(`[Toast ${type || 'info'}]: ${msg}`);
    },
    showModal: (opts) => {
      global.window.State._lastModal = opts;
    },
    closeModal: () => {
      global.window.State._modalClosed = true;
    }
  },
  DB: {
    data: {
      items: [
        { id: 'ITEM-OIL', code: 'ITEM-2W-003', name: 'Engine Oil 10W-30 1L (4T)', purchase_price: 100, gst_rate_pct: 18, base_uom: 'NOS', status: 'Active' },
        { id: 'ITEM-BATTERY', code: 'ITEM-2W-007', name: 'Exide 12V 5Ah Maintenance Free Battery', purchase_price: 1200, gst_rate_pct: 28, base_uom: 'NOS', status: 'Active' },
        { id: 'ITEM-FILTER', code: 'ITEM-2W-004', name: 'Air Filter Element', purchase_price: 150, tax_rate: 12, base_uom: 'NOS', status: 'Active' },
        { id: 'ITEM-GEN', code: 'ITEM-GEN-001', name: 'General Bolt', purchase_price: 10, base_uom: 'NOS', status: 'Active' }
      ],
      goodsReceipts: [],
      suppliers: [
        { id: 'SUP-01', name: 'Uttam Supplier (001)' }
      ],
      warehouses: [
        { id: 'WH-001', name: 'Mauli Store I (Main Store)', plant_id: 'PLANT-01' }
      ],
      purchaseOrders: [],
      inventoryBalances: []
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
    logAudit: function() {}
  }
};

global.document = {
  getElementById: (id) => null,
  querySelector: (sel) => null,
  querySelectorAll: (sel) => []
};

// Load goods-receipt.js
const code = fs.readFileSync('js/modules/goods-receipt.js', 'utf8');
eval(code);

const GRN = window.GoodsReceiptModule;

// Test 1: Helper getItemGstRate fetches applicable GST %
console.log('\n--- 1. Testing getItemGstRate ---');
const oilItem = window.DB.getById('items', 'ITEM-OIL');
const batteryItem = window.DB.getById('items', 'ITEM-BATTERY');
const filterItem = window.DB.getById('items', 'ITEM-FILTER');
const genItem = window.DB.getById('items', 'ITEM-GEN');

const oilGst = GRN.getItemGstRate(oilItem);
const batteryGst = GRN.getItemGstRate(batteryItem);
const filterGst = GRN.getItemGstRate(filterItem);
const genGst = GRN.getItemGstRate(genItem);

console.log(`Oil GST: ${oilGst}% (Expected 18%)`);
assert.strictEqual(oilGst, 18);

console.log(`Battery GST: ${batteryGst}% (Expected 28%)`);
assert.strictEqual(batteryGst, 28);

console.log(`Filter GST: ${filterGst}% (Expected 12%)`);
assert.strictEqual(filterGst, 12);

console.log(`General Item Fallback GST: ${genGst}% (Expected 18%)`);
assert.strictEqual(genGst, 18);
console.log('✓ getItemGstRate passed!');

// Test 2: Direct GRN Table Template has GST % Column
console.log('\n--- 2. Testing Direct GRN Table Layout & GST % Column ---');
const directModalHtml = GRN.renderDirectGRNSection();
assert(directModalHtml.includes('class="text-center">GST %</th>'), 'Modal header should contain GST % column');

// Verify position between Discount Amount and Taxable Amount
const discIdx = directModalHtml.indexOf('Discount Amount (₹)');
const gstColIdx = directModalHtml.indexOf('class="text-center">GST %</th>');
const taxableIdx = directModalHtml.indexOf('Taxable Amount (₹)');
assert(discIdx < gstColIdx && gstColIdx < taxableIdx, 'GST % column must be between Discount Amount and Taxable Amount');
console.log('✓ Direct GRN modal table header correctly contains GST % column positioned between Discount Amount and Taxable Amount!');

// Test 3: Direct GRN Rows have GST % dropdown and non-editable Tax Amount
console.log('\n--- 3. Testing Direct GRN Row Rendering ---');
GRN.directGRNItems = [];
const directRowsHtml = GRN.renderDirectGRNTableRows();
assert(directRowsHtml.includes('class="form-control form-control-sm direct-row-tax-rate"'), 'Direct row should have tax rate select dropdown');
assert(directRowsHtml.includes('<select'), 'Direct row tax rate must be a select dropdown');
assert(directRowsHtml.includes('<option value="12"'), 'Dropdown must include 12% GST');
assert(directRowsHtml.includes('<option value="18"'), 'Dropdown must include 18% GST');
assert(directRowsHtml.includes('<option value="28"'), 'Dropdown must include 28% GST');

// Verify Tax Amount is non-editable text cell (not an input)
assert(!directRowsHtml.includes('<input type="number" class="form-control form-control-sm direct-row-tax"'), 'Tax amount must NOT be an editable input');
assert(directRowsHtml.includes('class="text-right cell-num direct-row-tax"'), 'Tax amount must be a styled text table cell');

assert(directRowsHtml.includes('step="1"'), 'Direct row quantity must have step="1"');
assert(directRowsHtml.includes('event.key === \'.\''), 'Direct row quantity onkeydown must prevent decimal key');

// Check that default received_qty is whole number 1, not 1.0
assert(directRowsHtml.includes('value="1"'), 'Direct row should have value="1"');
assert(!directRowsHtml.includes('value="1.0"'), 'Direct row should not have value="1.0"');
console.log('✓ Direct GRN rows render with visible GST % dropdown, non-editable Tax Amount, and whole integer quantity!');

// Test 4: Switching item in Direct GRN fetches applicable GST %
console.log('\n--- 4. Testing Item Selection & Automatic GST % Assignment ---');
GRN.directGRNItems = [
  {
    id: 101,
    item_id: 'ITEM-OIL',
    received_qty: 10,
    unit_price: 100,
    discount_amount: 0,
    tax_rate: 18
  }
];

// Switch item to Battery (which has 28% GST)
GRN.onDirectItemChange(101, 'ITEM-BATTERY');
const updatedRow = GRN.directGRNItems.find(r => r.id === 101);
console.log(`Battery Row Tax Rate: ${updatedRow.tax_rate}% (Expected 28%)`);
assert.strictEqual(updatedRow.tax_rate, 28);
console.log(`Battery Row Net Amount: ₹${updatedRow.net_amount} (10 * 1200 = 12000 + 28% tax (3360) = 15360)`);
assert.strictEqual(updatedRow.gross_amount, 12000);
assert.strictEqual(updatedRow.taxable_amount, 12000);
assert.strictEqual(updatedRow.tax_amount, 3360);
assert.strictEqual(updatedRow.net_amount, 15360);
console.log('✓ On item change, tax_rate was automatically fetched as 28% and calculations updated properly!');

// Test 4b: Changing GST % from 5% to 12% recalculates Tax Amount automatically
console.log('\n--- 4b. Testing Changing GST % from 5% to 12% ---');
// Initial calculation with 5%
GRN.onDirectFinancialChange(101, 'tax_rate', '5');
let row101 = GRN.directGRNItems.find(r => r.id === 101);
assert.strictEqual(row101.tax_rate, 5, 'Tax rate should initially be 5%');
assert.strictEqual(row101.tax_amount, 600, 'Tax amount for ₹12000 @ 5% should be ₹600.00');
assert.strictEqual(row101.net_amount, 12600, 'Net amount should be ₹12600.00');

// User changes GST % from 5% to 12%
GRN.onDirectFinancialChange(101, 'tax_rate', '12');
row101 = GRN.directGRNItems.find(r => r.id === 101);
console.log(`Changed GST to 12%: Tax Amount is ₹${row101.tax_amount} (Expected ₹1440.00), Net Amount is ₹${row101.net_amount} (Expected ₹13440.00)`);
assert.strictEqual(row101.tax_rate, 12, 'Tax rate should now be 12%');
assert.strictEqual(row101.tax_amount, 1440, 'Tax amount for ₹12000 @ 12% must be ₹1440.00');
assert.strictEqual(row101.net_amount, 13440, 'Net amount must be ₹13440.00');
console.log('✓ Successfully verified: Changing GST % from 5% to 12% automatically updates Tax Amount from ₹600.00 to ₹1440.00!');

// Test 5: Integer Quantity Enforcement
console.log('\n--- 5. Testing Integer Quantity Enforcement (no decimals) ---');
// Test onDirectQtyInput with decimal
const fakeInput = { value: '50.8876' };
GRN.onDirectQtyInput(fakeInput, 101);
assert.strictEqual(fakeInput.value, '50', 'onDirectQtyInput must strip decimals immediately');

// Test onDirectQtyBlur
fakeInput.value = '25.6';
GRN.onDirectQtyBlur(fakeInput, 101);
assert.strictEqual(fakeInput.value, '26', 'onDirectQtyBlur must round to integer');
assert.strictEqual(updatedRow.received_qty, 26, 'Row received_qty must be integer 26');
console.log('✓ Integer quantity enforcement verified!');

// Test 6: Totals formatting is integer without decimals
console.log('\n--- 6. Testing Totals Formatting ---');
let lastSetTotals = {};
global.document.getElementById = (id) => {
  return {
    set innerText(val) { lastSetTotals[id] = val; },
    get innerText() { return lastSetTotals[id]; }
  };
};

GRN.directGRNItems = [
  { received_qty: 50, unit_price: 100, discount_amount: 0, tax_rate: 18 },
  { received_qty: 25, unit_price: 200, discount_amount: 0, tax_rate: 28 }
];
GRN.calcDirectGRNTotals();

console.log(`Total Qty: "${lastSetTotals['direct-grn-total-qty']}" (Expected "75", without decimal)`);
assert.strictEqual(lastSetTotals['direct-grn-total-qty'], '75');
assert(!lastSetTotals['direct-grn-total-qty'].includes('.'), 'Total quantity must not contain decimal points');
console.log('✓ Direct GRN total quantity formats as whole integer!');

// Test 7: View GRN modal displays GST % column and integer quantities
console.log('\n--- 7. Testing View GRN Modal Display ---');
const testGRN = {
  id: 'GRN-TEST-1',
  grn_number: 'GRN-DIR-2026-784',
  grn_type: 'DIRECT',
  status: 'PENDING_APPROVAL',
  warehouse_id: 'WH-001',
  supplier_id: 'SUP-01',
  total_gross_amount: 5000,
  total_taxable_amount: 5000,
  total_tax_amount: 900,
  total_net_amount: 5900,
  items: [
    {
      item_id: 'ITEM-OIL',
      received_qty: 50,
      unit_price: 100,
      tax_rate: 18,
      gross_amount: 5000,
      taxable_amount: 5000,
      tax_amount: 900,
      net_amount: 5900,
      uom: 'NOS'
    }
  ]
};
window.DB.data.goodsReceipts.push(testGRN);
GRN.viewGRN('GRN-TEST-1');
const viewHtml = window.State._lastModal.contentHtml;

assert(viewHtml.includes('<th class="text-center" style="width: 70px;">GST %</th>'), 'View GRN modal should contain GST % column header');
assert(viewHtml.includes('<td class="cell-num text-center">18%</td>'), 'View GRN modal row should display 18%');
assert(viewHtml.includes('<td class="cell-num text-right">50 NOS</td>'), 'View GRN modal row should display integer quantity "50 NOS" (not 50.0 NOS)');
assert(!viewHtml.includes('50.0 NOS'), 'View GRN modal row should not display 50.0 NOS');
console.log('✓ View GRN modal correctly displays GST % column and integer quantities!');

console.log('\n>>> ALL GRN GST % AND INTEGER QUANTITY TESTS PASSED! <<<');
