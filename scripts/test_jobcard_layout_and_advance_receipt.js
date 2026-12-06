// scripts/test_jobcard_layout_and_advance_receipt.js
const assert = require('assert');
const fs = require('fs');

console.log('--- Testing Job Card Layout & Advance Receipt Workflow ---');

// Mock browser environment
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
    showToast: (msg, type) => {
      console.log(`[Toast ${type}]: ${msg}`);
      global.window.State._lastToast = { msg, type };
    },
    closeModal: () => {
      global.window.State._modalClosed = true;
    },
    showModal: ({ title, contentHtml, maxWidth }) => {
      global.window.State._lastModal = { title, contentHtml, maxWidth };
    },
    currentUser: { name: 'Pravin Patil', username: 'pravin' }
  },
  DB: {
    data: {
      jobCards: [
        {
          id: 'JC-007',
          job_card_no: 'JC/MSC1/2026/000007',
          date: '2026-11-06T00:00:00.000Z',
          customer_name: 'Sumit Patil',
          customer_mobile: '7888885454',
          cin_number: 'CIN/ALL/2026/000007',
          vehicle_reg_no: 'MH19HY4876',
          vehicle_model: 'Yamaha Ray Z',
          odometer_km: 66776,
          fuel_level: '50%',
          status: 'ESTIMATE_PENDING',
          parts_required: []
        }
      ],
      billingEstimates: [],
      finalBills: [],
      draftBills: [],
      customers: [],
      customerAdvances: []
    },
    getAll: function(col) {
      return this.data[col] || [];
    },
    getById: function(col, id) {
      return (this.data[col] || []).find(x => x.id === id || x.job_card_no === id);
    },
    insert: function(col, item) {
      if (!this.data[col]) this.data[col] = [];
      this.data[col].unshift(item);
      return item;
    },
    update: function(col, id, item) {
      const arr = this.data[col] || [];
      const idx = arr.findIndex(x => x.id === id);
      if (idx >= 0) arr[idx] = item;
      return item;
    },
    emitChange: function() {},
    saveData: function() {}
  },
  document: {
    getElementById: (id) => null
  }
};

// Global DOM mock
global.document = {
  getElementById: (id) => null,
  createElement: (tag) => ({
    style: {},
    appendChild: () => {},
    click: () => {},
    setAttribute: () => {}
  }),
  body: {
    appendChild: () => {},
    removeChild: () => {}
  }
};

// Load billing module
require('../js/modules/billing.js');
const Billing = global.window.BillingModule;

// Test 1: Verify Table Header and Row Layout
console.log('\n[Test 1] Job Card & Date merged header and row column check...');
Billing.jobCardFromDate = 'ALL';
Billing.jobCardToDate = 'ALL';
Billing.jobCardStatusFilter = 'ALL';
const tabHtml = Billing.renderJobCardsTab();

// Verify Job Card & Date merged header
assert(tabHtml.includes('>Job Card & Date</th>'), 'Table header must have merged "Job Card & Date"');
assert(!tabHtml.includes('>Job Card No</th>'), 'Separate "Job Card No" header must be removed');
assert(!tabHtml.includes('>Date</th>'), 'Separate "Date" header must be removed');

// Test empty state colspan="8"
const savedCards = global.window.DB.data.jobCards;
global.window.DB.data.jobCards = [];
const emptyTabHtml = Billing.renderJobCardsTab();
assert(emptyTabHtml.includes('colspan="8"'), 'Empty states must have colspan="8"');
global.window.DB.data.jobCards = savedCards;

// Verify Row cell has Job Card No and Date together
assert(tabHtml.includes('JC/MSC1/2026/000007'), 'Row must contain job card no');
assert(tabHtml.includes('06-11-2026'), 'Row must contain formatted date');

// Test 2: Verify Mobile number in front of Customer Name
console.log('\n[Test 2] Customer Name & Mobile positioning check...');
// Expect: Sumit Patil</span> ... - 7888885454</span>
assert(tabHtml.includes('<span>Sumit Patil</span>'), 'Must contain Customer Name');
assert(tabHtml.includes('- 7888885454</span>'), 'Mobile number must be in front of name with "-" separator');
console.log('✓ Mobile number is cleanly positioned in front of customer name.');

// Test 3: Flexible Advance Balance Calculation
console.log('\n[Test 3] Flexible advance balance lookup...');
// Initially 0 advances
let bal = Billing.getCustomerAvailableAdvanceBalance('CIN/ALL/2026/000007', 'JC/MSC1/2026/000007', '7888885454', 'MH19HY4876');
assert.strictEqual(bal, 0, 'Initial advance balance should be 0');

// Insert an advance record
const testAdvance = {
  id: 'ADV-12345',
  receipt_no: 'ADV/2026-27/00073',
  customer_cin: 'CIN/ALL/2026/000007',
  customer_name: 'Sumit Patil',
  customer_mobile: '7888885454',
  vehicle_reg_no: 'MH19HY4876',
  vehicle_model: 'Yamaha Ray Z',
  job_card_no: 'JC/MSC1/2026/000007',
  total_amount: 2000.00,
  available_balance: 2000.00,
  payment_mode: 'UPI',
  payment_ref: 'UPI/93849182390',
  purpose_tag: 'General Service / Periodic Maintenance',
  status: 'ACTIVE',
  collected_at: new Date().toISOString(),
  collected_by: 'Pravin Patil'
};

global.window.DB.insert('customerAdvances', testAdvance);

// Test lookup by CIN
assert.strictEqual(Billing.getCustomerAvailableAdvanceBalance('CIN/ALL/2026/000007'), 2000, 'Lookup by CIN');
// Test lookup by Job Card No even if CIN is empty
assert.strictEqual(Billing.getCustomerAvailableAdvanceBalance('', 'JC/MSC1/2026/000007'), 2000, 'Lookup by Job Card No');
// Test lookup by Mobile even if CIN and JC are empty
assert.strictEqual(Billing.getCustomerAvailableAdvanceBalance('', '', '7888885454'), 2000, 'Lookup by Mobile');
// Test lookup by Vehicle Reg No
assert.strictEqual(Billing.getCustomerAvailableAdvanceBalance('', '', '', 'MH19HY4876'), 2000, 'Lookup by Vehicle Reg');
console.log('✓ Multi-key flexible advance lookup verified across all dimensions.');

// Test 4: Job Card row reflects Advance Amount Badge
console.log('\n[Test 4] Job Card Table Advance Badge Check...');
const tabHtmlWithAdv = Billing.renderJobCardsTab();
assert(tabHtmlWithAdv.includes('💳 Adv: ₹2,000.00'), 'Row must display "💳 Adv: ₹2,000.00" badge');
console.log('✓ Active advance amount badge displayed prominently in Job Card row.');

// Test 5: Action Toolbar Advance Button
console.log('\n[Test 5] Job Card Action Toolbar Button...');
const actionToolbarHtml = Billing.renderJobCardActionToolbar('JC-007');
assert(actionToolbarHtml.includes('💳 Adv: ₹2,000'), 'Action toolbar button must show "💳 Adv: ₹2,000"');
console.log('✓ Action toolbar button dynamically reflects active advance amount.');

// Test 6: Advance Collection Receipt Modal & Print
console.log('\n[Test 6] Advance Collection Receipt Modal...');
Billing.showAdvanceReceiptModal(testAdvance);

const lastModal = global.window.State._lastModal;
assert(lastModal, 'Modal must be opened');
assert(lastModal.title.includes('Advance Receipt: ADV/2026-27/00073'), 'Modal title must have receipt number');
assert(lastModal.contentHtml.includes('Sumit Patil'), 'Receipt must show customer name');
assert(lastModal.contentHtml.includes('7888885454'), 'Receipt must show mobile');
assert(lastModal.contentHtml.includes('MH19HY4876'), 'Receipt must show vehicle');
assert(lastModal.contentHtml.includes('JC/MSC1/2026/000007'), 'Receipt must show job card');
assert(lastModal.contentHtml.includes('2,000.00'), 'Receipt must show ₹2,000.00');
assert(lastModal.contentHtml.includes('Print Receipt'), 'Receipt must have Print button');
assert(lastModal.contentHtml.includes('Download HTML'), 'Receipt must have Download HTML button');
console.log('✓ Advance Collection Receipt modal rendered with all particulars and print actions.');

// Test 7: Direct Print Execution (No pop-up blockers)
console.log('\n[Test 7] Advance Receipt Print Execution...');
let printInvoked = false;
Billing.printDocumentA4 = function({ title, contentHtml }) {
  printInvoked = true;
  assert(title.includes('ADV/2026-27/00073'), 'Print title must include receipt no');
  assert(contentHtml.includes('2,000.00'), 'Print content must contain amount');
};

Billing.printAdvanceReceipt('ADV/2026-27/00073');
assert.strictEqual(printInvoked, true, 'printDocumentA4 must be invoked cleanly without window.open popup blockers');
console.log('✓ Advance Receipt printed cleanly through in-app A4 document pipeline.');

console.log('\n======================================================');
console.log('🎉 ALL JOBCARD LAYOUT & ADVANCE RECEIPT TESTS PASSED 100%!');
console.log('======================================================');
