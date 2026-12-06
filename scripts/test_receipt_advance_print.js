// scripts/test_receipt_advance_print.js
// Verification that payment receipts show advance details and calculations in print

const assert = require('assert');

// Mock browser DOM and global state
function makeEl(id = '') {
  return {
    id,
    value: '',
    disabled: false,
    checked: true,
    innerText: '',
    innerHTML: '',
    style: { display: '', setProperty: () => {} },
    classList: { add: () => {}, remove: () => {} },
    querySelector: () => makeEl(),
    querySelectorAll: () => []
  };
}

global.window = global;
global.document = {
  getElementById: (id) => makeEl(id),
  querySelector: () => makeEl(),
  querySelectorAll: () => []
};

global.formatDate = (d) => d || '05-11-2026';
global.AppIcons = { svgView: '👁️' };

let capturedModal = null;
global.State = {
  showToast: (msg, type) => console.log(`[Toast ${type}]: ${msg}`),
  showModal: (opts) => { capturedModal = opts; },
  closeModal: () => { capturedModal = null; },
  currentUser: { name: 'Pravin Patil', username: 'admin', status: 'ACTIVE', user_type: 'SUPER_ADMIN' },
  getCurrentUser: () => ({ name: 'Pravin Patil', username: 'admin', status: 'ACTIVE', user_type: 'SUPER_ADMIN' }),
  currentPlantId: 'PLANT-01'
};

// Mock customer advances
const advancesStore = [
  {
    id: 'ADV-001',
    receipt_no: 'ADV/2026-27/00031',
    customer_cin: 'CIN/ALL/2026/000005',
    customer_name: 'Paresh Rawal',
    customer_mobile: '9875374534',
    vehicle_reg_no: 'MH19HY4873',
    job_card_no: 'JC/MSC1/2026/000005',
    total_amount: 1000.00,
    available_balance: 0.00,
    adjusted_amount: 1000.00,
    status: 'FULLY_ADJUSTED'
  }
];

// Mock bill matching Paresh Rawal's bill from user screenshot
const finalBillsStore = [
  {
    id: 'FB-005',
    invoice_no: 'INV/MSC1/2026/000005',
    bill_no: 'INV/MSC1/2026/000005',
    job_card_no: 'JC/MSC1/2026/000005',
    customer_cin: 'CIN/ALL/2026/000005',
    customer_name: 'Paresh Rawal',
    customer_mobile: '9875374534',
    vehicle_reg_no: 'MH19HY4873',
    vehicle_model: 'Hero Splendor Plus',
    grand_total: 1159.00,
    net_payable: 1159.00,
    amount_paid: 1159.00,
    advance_adjusted: 1000.00,
    balance_due: 0.00,
    status: 'PAID'
  }
];

// Mock receipt matching the uploaded image RCP/MSC1/2026/000005
const receiptsStore = [
  {
    id: 'RCP-005',
    receipt_no: 'RCP/MSC1/2026/000005',
    bill_id: 'FB-005',
    invoice_no: 'INV/MSC1/2026/000005',
    job_card_no: 'JC/MSC1/2026/000005',
    customer_cin: 'CIN/ALL/2026/000005',
    customer_name: 'Paresh Rawal',
    customer_mobile: '9875374534',
    customer_address: 'Pune',
    vehicle_reg_no: 'MH19HY4873',
    vehicle_model: 'Hero Splendor Plus',
    payment_date: '05-11-2026',
    payment_time: '19:27:00',
    payment_mode: 'Cash + UPI',
    payment_ref: 'Split Payment: Cash ₹79.00 + UPI ₹80.00',
    amount_paid: 159.00,
    previous_outstanding: 1159.00,
    remaining_outstanding: 0.00,
    total_bill_amount: 1159.00,
    total_paid_so_far: 1159.00,
    advance_adjusted: 1000.00,
    advance_receipt_no: 'ADV/2026-27/00031',
    total_settled: 1159.00,
    collected_by: 'Pravin Patil',
    facility_id: 'PLANT-01',
    facility_name: 'Mauli Service Center - I',
    status: 'ACTIVE'
  }
];

global.DB = {
  getAll: (coll) => {
    if (coll === 'finalBills') return finalBillsStore;
    if (coll === 'customerAdvances') return advancesStore;
    if (coll === 'paymentReceipts') return receiptsStore;
    return [];
  },
  getById: (coll, id) => {
    if (coll === 'finalBills') return finalBillsStore.find(b => b.id === id || b.invoice_no === id);
    if (coll === 'customerAdvances') return advancesStore.find(a => a.id === id || a.receipt_no === id);
    if (coll === 'paymentReceipts') return receiptsStore.find(r => r.id === id || r.receipt_no === id);
    return null;
  },
  upsert: () => {}
};

// Require modules
require('../js/modules/doc-print-config.js');
require('../js/modules/billing.js');

const DocPrintConfig = window.DocPrintConfigModule;
const Billing = window.BillingModule;

console.log('--- Testing Receipt Advance Details & Calculation in Print ---');

// Test 1: DocPrintConfigModule normalizeTransactionData for RCPT with advance
const normalized = DocPrintConfig.normalizeTransactionData('RCPT', 'PLANT-01', receiptsStore[0]);
assert.strictEqual(normalized.advance_adjusted, 1000.00, 'FAIL: normalized.advance_adjusted should be 1000.00');
assert.strictEqual(normalized.advance_receipt_no, 'ADV/2026-27/00031', 'FAIL: normalized.advance_receipt_no should be ADV/2026-27/00031');
assert.strictEqual(normalized.total_settled, 1159.00, 'FAIL: normalized.total_settled should be 1159.00');

// Verify line items table includes the Advance Adjusted row
const advItem = normalized.items.find(i => i.code === 'ADV-ADJUSTED');
assert.ok(advItem, 'FAIL: Items table must include ADV-ADJUSTED line item');
assert.ok(advItem.description.includes('ADV/2026-27/00031'), 'FAIL: Advance description must mention receipt ADV/2026-27/00031');
assert.strictEqual(advItem.total, 1000.00, 'FAIL: Advance row amount must be 1000.00');

// Verify Amount Paid line item
const pmtItem = normalized.items.find(i => i.code === 'RCPT-PMT');
assert.ok(pmtItem, 'FAIL: Items table must include RCPT-PMT line item');
assert.strictEqual(pmtItem.total, 159.00, 'FAIL: Amount Paid line item must be 159.00');
console.log('✓ Test 1: normalizeTransactionData correctly creates Advance line item and Amount Paid line item.');

// Test 2: generatePrintHtml renders advance deduction and calculations in print
const printHtml = DocPrintConfig.generatePrintHtml('RCPT', 'PLANT-01', receiptsStore[0]);
assert.ok(printHtml.includes('Customer Advance Adjusted / Consumed'), 'FAIL: Print HTML must show advance in table');
assert.ok(printHtml.includes('ADV/2026-27/00031'), 'FAIL: Print HTML must show advance receipt no in table');
assert.ok(printHtml.includes('Less Advance Adjusted (ADV/2026-27/00031):'), 'FAIL: Print HTML must show Less Advance Adjusted in summary calculation box');
assert.ok(printHtml.includes('- ₹1,000.00'), 'FAIL: Print HTML must show - ₹1,000.00 advance deduction');
assert.ok(printHtml.includes('Net Remaining Payable:'), 'FAIL: Print HTML must show Net Remaining Payable');
assert.ok(printHtml.includes('₹159.00'), 'FAIL: Print HTML must show Net Remaining Payable ₹159.00');
assert.ok(printHtml.includes('Amount Paid:'), 'FAIL: Print HTML must show Amount Paid');
assert.ok(printHtml.includes('Total Settled (Advance + Paid):'), 'FAIL: Print HTML must show Total Settled (Advance + Paid)');
assert.ok(printHtml.includes('Remaining Balance Due:'), 'FAIL: Print HTML must show Remaining Balance Due');
assert.ok(printHtml.includes('Fully Settled'), 'FAIL: Print HTML must show Fully Settled');
console.log('✓ Test 2: generatePrintHtml renders full advance details and calculations in print layout.');

// Test 3: Auto-resolution when receipt object did NOT explicitly carry advance_adjusted
const bareReceipt = {
  id: 'RCP-BARE-001',
  receipt_no: 'RCP/MSC1/2026/000099',
  bill_id: 'FB-005',
  invoice_no: 'INV/MSC1/2026/000005',
  customer_cin: 'CIN/ALL/2026/000005',
  amount_paid: 159.00,
  total_bill_amount: 1159.00,
  payment_mode: 'Cash + UPI',
  payment_ref: 'Split Payment'
};
const autoResolved = DocPrintConfig.normalizeTransactionData('RCPT', 'PLANT-01', bareReceipt);
assert.strictEqual(autoResolved.advance_adjusted, 1000.00, 'FAIL: Should auto-resolve advance from linked bill');
assert.strictEqual(autoResolved.advance_receipt_no, 'ADV/2026-27/00031', 'FAIL: Should auto-resolve advance receipt from customerAdvances');
console.log('✓ Test 3: Auto-resolution accurately recovers advance details from linked bill and customerAdvances.');

// Test 4: 100% Advance Settled Bill (Amount Paid = 0, Advance = 1000)
const fullyAdvanceReceipt = {
  id: 'RCP-ADV-ONLY',
  receipt_no: 'RCP/MSC1/2026/000100',
  bill_id: 'FB-005',
  invoice_no: 'INV/MSC1/2026/000005',
  customer_cin: 'CIN/ALL/2026/000005',
  amount_paid: 0.00,
  total_bill_amount: 1000.00,
  advance_adjusted: 1000.00,
  advance_receipt_no: 'ADV/2026-27/00031',
  remaining_outstanding: 0.00,
  payment_mode: 'Advance Adjusted'
};
const advOnlyNorm = DocPrintConfig.normalizeTransactionData('RCPT', 'PLANT-01', fullyAdvanceReceipt);
assert.strictEqual(advOnlyNorm.items.length, 2, 'FAIL: 100% advance should have bill total and advance adjusted');
assert.strictEqual(advOnlyNorm.items[1].code, 'ADV-ADJUSTED');
const advOnlyHtml = DocPrintConfig.generatePrintHtml('RCPT', 'PLANT-01', fullyAdvanceReceipt);
assert.ok(advOnlyHtml.includes('Less Advance Adjusted (ADV/2026-27/00031):'));
assert.ok(advOnlyHtml.includes('Total Settled (Advance + Paid):'));
console.log('✓ Test 4: 100% advance-settled receipt renders properly.');

// Test 5: Standard Receipt without Advance
const regularReceipt = {
  id: 'RCP-REG-001',
  receipt_no: 'RCP/MSC1/2026/000200',
  bill_id: 'FB-999',
  invoice_no: 'INV/MSC1/2026/000099',
  amount_paid: 500.00,
  total_bill_amount: 500.00,
  remaining_outstanding: 0.00,
  previous_outstanding: 500.00,
  payment_mode: 'UPI'
};
const regHtml = DocPrintConfig.generatePrintHtml('RCPT', 'PLANT-01', regularReceipt);
assert.ok(!regHtml.includes('Less Advance Adjusted'), 'FAIL: Regular receipt should NOT mention advance');
assert.ok(regHtml.includes('Previous Outstanding:'), 'FAIL: Regular receipt should show Previous Outstanding');
assert.ok(regHtml.includes('Amount Paid:'), 'FAIL: Regular receipt should show Amount Paid');
console.log('✓ Test 5: Standard receipt without advance prints normal layout without advance lines.');

console.log('--- ALL RECEIPT PRINT ADVANCE TESTS PASSED (100% SUCCESS) ---');

