const assert = require('assert');

// Mock window and browser environment
global.window = {
  DB: {
    data: {
      jobCards: [],
      billingEstimates: [],
      finalBills: [],
      draftBills: []
    },
    getAll(tbl) {
      return this.data[tbl] || [];
    },
    getById(tbl, id) {
      return (this.data[tbl] || []).find(x => x.id === id);
    },
    upsert(tbl, record) {
      const arr = this.data[tbl] || (this.data[tbl] = []);
      const idx = arr.findIndex(x => x.id === record.id);
      if (idx >= 0) arr[idx] = record;
      else arr.push(record);
      return record;
    },
    emitChange() {},
    isPlantActive() { return true; },
    getDefaultTax() { return { rate: 18, cgst_rate: 9, sgst_rate: 9 }; }
  },
  State: {
    currentPlantId: 'PLANT-01',
    modalConfig: null,
    toastMsg: null,
    showModal(cfg) { this.modalConfig = cfg; },
    closeModal() { this.modalConfig = null; },
    showToast(msg, type) { this.toastMsg = { msg, type }; }
  },
  formatDate(d) { return String(d); }
};
global.document = {
  getElementById() { return null; }
};

// Load billing module
require('../js/modules/billing.js');
const BM = window.BillingModule;

console.log('--- Testing Job Card Eligibility & Filter ---');

// 1. Setup mock data matching user screenshot
const jc1 = {
  id: 'JC-01',
  job_card_no: 'JC/MSC1/2026/0001',
  customer_name: 'Sagar Sabale',
  customer_mobile: '9874534533',
  customer_cin: 'CIN/ALL/2026/000002',
  vehicle_reg_no: 'MH12QW1232',
  vehicle_model: 'Hero Splendor Plus',
  status: 'READY_FOR_DELIVERY', // Billed & ready for handover
  invoice_no: 'INV/MSC1/2026/0001'
};

const jc2 = {
  id: 'JC-02',
  job_card_no: 'JC/MSC1/2026/0002',
  customer_name: 'Tejas Nikam',
  customer_mobile: '9874345324',
  customer_cin: 'CIN/ALL/2026/000001',
  vehicle_reg_no: 'MH12QW1231',
  vehicle_model: 'Bajaj Pulsar 150',
  status: 'BILLED', // Billed
  invoice_no: 'INV/MSC1/2026/0002'
};

const jc3 = {
  id: 'JC-03',
  job_card_no: 'JC/MSC1/2026/0003',
  customer_name: 'Amit Patil',
  customer_mobile: '9822001122',
  customer_cin: 'CIN/ALL/2026/000003',
  vehicle_reg_no: 'MH12AB1234',
  vehicle_model: 'Honda Activa 6G',
  status: 'JOB_CARD_CREATED', // Unbilled, pending
  invoice_no: null
};

window.DB.data.jobCards = [jc1, jc2, jc3];
window.DB.data.finalBills = [
  { id: 'INV-01', invoice_no: 'INV/MSC1/2026/0001', job_card_id: 'JC-01', job_card_no: 'JC/MSC1/2026/0001', status: 'PAID' },
  { id: 'INV-02', invoice_no: 'INV/MSC1/2026/0002', job_card_id: 'JC-02', job_card_no: 'JC/MSC1/2026/0002', status: 'FINAL' }
];

// Test 1: isJobCardFinalBilled
assert.strictEqual(BM.isJobCardFinalBilled(jc1), true, 'jc1 (READY_FOR_DELIVERY) must be final billed');
assert.strictEqual(BM.isJobCardFinalBilled(jc2), true, 'jc2 (BILLED) must be final billed');
assert.strictEqual(BM.isJobCardFinalBilled(jc3), false, 'jc3 (JOB_CARD_CREATED) must NOT be final billed');
console.log('✓ Test 1: isJobCardFinalBilled correctly identifies billed vs unbilled job cards');

// Test 2: getEligibleBillingSources
const { eligibleJobCards, eligibleEstimates } = BM.getEligibleBillingSources();
assert.strictEqual(eligibleJobCards.length, 1, 'Should only contain 1 unbilled eligible job card');
assert.strictEqual(eligibleJobCards[0].id, 'JC-03', 'Eligible job card must be JC-03');
console.log('✓ Test 2: getEligibleBillingSources filters out all final-billed job cards');

// Test 3: Modal HTML does NOT contain the removed introductory text
BM.showGenerateBillModal();
const modalHtml = window.State.modalConfig.contentHtml;
const forbiddenText = 'Select an eligible record to automatically fetch and populate all customer, vehicle, services, items, and tax details into a new bill:';
assert.strictEqual(modalHtml.includes(forbiddenText), false, 'Removed text must not appear in modal');
console.log('✓ Test 3: Mentioned introductory text successfully removed from modal UI');

// Test 4: Modal displays the unbilled Job Card and not the billed ones
assert.strictEqual(modalHtml.includes('Amit Patil'), true, 'Unbilled customer Amit Patil should be in modal');
assert.strictEqual(modalHtml.includes('Sagar Sabale'), false, 'Billed customer Sagar Sabale must NOT be in modal');
assert.strictEqual(modalHtml.includes('Tejas Nikam'), false, 'Billed customer Tejas Nikam must NOT be in modal');
console.log('✓ Test 4: Modal UI only renders unbilled Job Cards');

// Test 5: Guard against generating bill from billed job card
const res = BM.createOrUpdateBillFromJobCard('JC-01');
assert.strictEqual(res, null, 'createOrUpdateBillFromJobCard must block already final-billed job card');
assert.strictEqual(window.State.toastMsg.type, 'warning');
console.log('✓ Test 5: createOrUpdateBillFromJobCard blocks already billed Job Cards');

console.log('\n======================================================');
console.log('🎉 ALL TESTS PASSED! Job Cards & Modal verified 100%!');
console.log('======================================================');

