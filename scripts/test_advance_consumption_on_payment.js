// scripts/test_advance_consumption_on_payment.js
// Verification of advance display and consumption during payment collection

const assert = require('assert');

// Mock browser DOM environment
function makeEl(id = '') {
  return {
    id,
    value: '',
    max: 999999,
    disabled: false,
    checked: true,
    innerText: '',
    innerHTML: '',
    style: { display: '', setProperty: () => {}, opacity: '1', background: '', borderColor: '', color: '' },
    classList: { add: () => {}, remove: () => {} },
    setAttribute: () => {},
    getAttribute: () => '',
    remove: () => {},
    querySelector: () => makeEl(),
    querySelectorAll: () => []
  };
}

global.window = global;
global.document = {
  getElementById: (id) => makeEl(id),
  querySelector: () => makeEl(),
  querySelectorAll: () => [],
  body: { classList: { add: () => {}, remove: () => {} } }
};

global.formatDate = (d) => d || '05-11-2026';
global.AppIcons = { svgView: '👁️' };

let capturedModal = null;
let lastToast = null;
global.State = {
  showToast: (msg, type) => {
    lastToast = { msg, type };
    console.log(`[Toast ${type}]: ${msg}`);
  },
  showModal: (opts) => {
    capturedModal = opts;
  },
  closeModal: () => {
    capturedModal = null;
  },
  currentUser: { name: 'Pravin Patil', username: 'admin', status: 'ACTIVE', user_type: 'SUPER_ADMIN' },
  getCurrentUser: () => ({ name: 'Pravin Patil', username: 'admin', status: 'ACTIVE', user_type: 'SUPER_ADMIN' })
};

// Mock Final Bill for Paresh Rawal matching user's screenshot
const mockPareshBill = {
  id: 'FB-005',
  invoice_no: 'INV/MSC1/2026/000005',
  bill_no: 'INV/MSC1/2026/000005',
  job_card_no: 'JC/MSC1/2026/000005',
  job_card_id: 'JC-005',
  customer_cin: 'CIN/ALL/2026/000005',
  customer_name: 'Paresh Rawal',
  customer_mobile: '9875374534',
  vehicle_reg_no: 'MH19HY4873',
  vehicle_model: 'Hero Splendor Plus',
  grand_total: 1159.00,
  net_payable: 1159.00,
  amount_paid: 0.00,
  balance_due: 1159.00,
  balance_amount: 1159.00,
  status: 'PENDING'
};

const mockAdvances = [
  {
    id: 'ADV-001',
    receipt_no: 'ADV/2026-27/00031',
    customer_cin: 'CIN/ALL/2026/000005',
    customer_name: 'Paresh Rawal',
    customer_mobile: '9875374534',
    vehicle_reg_no: 'MH19HY4873',
    job_card_no: 'JC/MSC1/2026/000005',
    total_amount: 1000.00,
    available_balance: 1000.00,
    adjusted_amount: 0.00,
    status: 'ACTIVE',
    collected_at: '2026-11-05T12:04:12.168Z'
  }
];

let finalBillsStore = [mockPareshBill];
let advancesStore = [...mockAdvances];
let receiptsStore = [];

global.DB = {
  data: {
    finalBills: finalBillsStore,
    customerAdvances: advancesStore,
    paymentReceipts: receiptsStore,
    customerAdvanceAdjustments: []
  },
  getAll: (coll) => {
    if (coll === 'finalBills') return finalBillsStore;
    if (coll === 'customerAdvances') return advancesStore;
    if (coll === 'paymentReceipts') return receiptsStore;
    if (coll === 'customerAdvanceAdjustments') return global.DB.data.customerAdvanceAdjustments;
    return [];
  },
  getById: (coll, id) => {
    if (coll === 'finalBills') return finalBillsStore.find(b => b.id === id || b.invoice_no === id);
    if (coll === 'customerAdvances') return advancesStore.find(a => a.id === id || a.receipt_no === id);
    return null;
  },
  upsert: (coll, doc) => {
    if (coll === 'finalBills') {
      const idx = finalBillsStore.findIndex(b => b.id === doc.id);
      if (idx >= 0) finalBillsStore[idx] = doc; else finalBillsStore.push(doc);
    }
    if (coll === 'customerAdvances') {
      const idx = advancesStore.findIndex(a => a.id === doc.id);
      if (idx >= 0) advancesStore[idx] = doc; else advancesStore.push(doc);
    }
    if (coll === 'paymentReceipts') {
      receiptsStore.push(doc);
    }
    return doc;
  },
  emitChange: () => {},
  logAudit: () => {},
  saveData: () => {}
};

// Require billing module
require('../js/modules/billing.js');
const Billing = window.BillingModule;

// Set mock facility
Billing.getFacilityDetails = () => ({ id: 'PLANT-01', displayName: 'Mauli Service Center' });
Billing.generateReceiptNumber = () => 'RCP/MSC1/2026/000005';
Billing.refresh = () => {};
Billing.render = () => {};
Billing.canCollectPayment = () => true;

async function runTests() {
  console.log('--- Running Advance Consumption on Payment Tests ---');

  // Test 1: getApplicableCustomerAdvances finds the ₹1,000 advance for Paresh Rawal
  const applicable = Billing.getApplicableCustomerAdvances(mockPareshBill);
  assert.strictEqual(applicable.length, 1, 'FAIL: Must find 1 applicable advance for Paresh Rawal');
  assert.strictEqual(applicable[0].receipt_no, 'ADV/2026-27/00031');
  assert.strictEqual(Number(applicable[0].available_balance), 1000.00);
  console.log('✓ Test 1: Correctly resolved customer advance receipt ADV/2026-27/00031 (₹1000.00).');

  // Test 2: showPaymentModal renders Collected Advance section and pre-fills remaining balance
  capturedModal = null;
  await Billing.showPaymentModal('FB-005');
  assert.ok(capturedModal, 'FAIL: showPaymentModal should open a modal');
  assert.ok(capturedModal.contentHtml.includes('Collected Advance Available for this Customer'), 'FAIL: Modal must show Collected Advance Available');
  assert.ok(capturedModal.contentHtml.includes('ADV/2026-27/00031'), 'FAIL: Modal must show advance receipt no');
  assert.ok(capturedModal.contentHtml.includes('Consume Advance to Settle Bill'), 'FAIL: Modal must offer checkbox to consume advance');
  assert.ok(capturedModal.contentHtml.includes('- ₹1000.00'), 'FAIL: Advance breakdown must show - ₹1000.00');
  assert.ok(capturedModal.contentHtml.includes('₹159.00'), 'FAIL: Remaining net to pay must be ₹159.00');
  assert.ok(capturedModal.contentHtml.includes('Confirm & Settle (₹1000.00 Advance + ₹159.00 via Payment)'), 'FAIL: Submit button must reflect advance + payment breakdown');
  console.log('✓ Test 2: showPaymentModal shows ₹1000.00 collected advance, auto-deducts, and sets remaining pay to ₹159.00.');

  // Test 3: toggleAdvanceAdjustment updates UI when unchecked and checked
  const mockElements = {
    'apply-advance-check': { checked: false },
    'pay-amount': { value: '159.00', disabled: false },
    'pay-mode': { value: 'UPI', disabled: false },
    'pay-mode-form-group': { style: { opacity: '1' } },
    'pay-submit-btn': { innerHTML: '', style: {} },
    'advance-adjustment-breakdown': { style: { display: 'block' } },
    'adv-consumed-text': { innerText: '' },
    'adv-remaining-text': { innerText: '', style: {} },
    'pay-amount-hint': { innerText: '' }
  };
  global.document.getElementById = (id) => mockElements[id] || makeEl(id);

  // When unchecked
  Billing.toggleAdvanceAdjustment('FB-005', 1000.00, 1159.00);
  assert.strictEqual(mockElements['pay-amount'].value, '1159.00', 'FAIL: unchecking must restore full bill balance');
  assert.strictEqual(mockElements['advance-adjustment-breakdown'].style.display, 'none', 'FAIL: breakdown should hide when unchecked');
  assert.ok(mockElements['pay-submit-btn'].innerHTML.includes('Confirm & Settle Payment (₹1159.00)'));
  console.log('✓ Test 3a: Unchecking advance restores full bill balance to ₹1159.00.');

  // When re-checked
  mockElements['apply-advance-check'].checked = true;
  Billing.toggleAdvanceAdjustment('FB-005', 1000.00, 1159.00);
  assert.strictEqual(mockElements['pay-amount'].value, '159.00', 'FAIL: checking must set remaining balance to ₹159.00');
  assert.strictEqual(mockElements['advance-adjustment-breakdown'].style.display, 'block', 'FAIL: breakdown should show when checked');
  assert.ok(mockElements['pay-submit-btn'].innerHTML.includes('₹1000.00 Advance + ₹159.00 via UPI'));
  console.log('✓ Test 3b: Checking advance calculates ₹1000.00 advance + ₹159.00 remaining.');

  // Test 4: Fully covered bill (e.g. Bill is ₹800, Advance is ₹1000)
  Billing.toggleAdvanceAdjustment('FB-005', 1000.00, 800.00);
  assert.strictEqual(mockElements['pay-amount'].value, '0.00');
  assert.strictEqual(mockElements['pay-amount'].disabled, true, 'FAIL: 100% advance covered should disable pay-amount');
  assert.ok(mockElements['pay-submit-btn'].innerHTML.includes('Settle Bill via Advance (₹800.00)'));
  console.log('✓ Test 4: Fully covered bill sets pay amount to ₹0.00 and enables 1-click advance settlement.');

  // Test 5: Execute submitPayment for Paresh Rawal (₹1000 advance + ₹159 UPI)
  mockElements['apply-advance-check'].checked = true;
  mockElements['pay-amount'].value = '159.00';
  mockElements['pay-mode'].value = 'UPI';

  await Billing.submitPayment('FB-005');

  const updatedBill = finalBillsStore.find(b => b.id === 'FB-005');
  assert.strictEqual(updatedBill.status, 'PAID', 'FAIL: Bill should be PAID');
  assert.strictEqual(updatedBill.amount_paid, 1159.00, 'FAIL: amount_paid should be ₹1159.00');
  assert.strictEqual(updatedBill.advance_adjusted, 1000.00, 'FAIL: advance_adjusted should be ₹1000.00');
  assert.strictEqual(updatedBill.balance_due, 0.00, 'FAIL: balance_due should be ₹0.00');

  // Verify advance receipt was consumed
  const updatedAdv = advancesStore.find(a => a.id === 'ADV-001');
  assert.strictEqual(Number(updatedAdv.available_balance), 0.00, 'FAIL: Advance receipt balance should be 0.00');
  assert.strictEqual(Number(updatedAdv.adjusted_amount), 1000.00, 'FAIL: Advance receipt adjusted_amount should be 1000.00');
  assert.strictEqual(updatedAdv.status, 'FULLY_ADJUSTED', 'FAIL: Advance receipt status should be FULLY_ADJUSTED');

  console.log('✓ Test 5: submitPayment consumed ₹1000.00 advance, collected ₹159.00, and marked bill PAID with balance ₹0.00.');

  console.log('--- ALL ADVANCE CONSUMPTION ON PAYMENT TESTS PASSED! ---');
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});

