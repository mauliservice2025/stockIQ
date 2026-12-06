// scripts/test_multi_advance_history_and_print.js
// Automated verification for multi-advance receipt checking, printing, and WhatsApp PDF sharing

const assert = require('assert');

// Mock browser globals
global.window = global;
const elements = {};

global.document = {
  getElementById: (id) => {
    return elements[id] || null;
  },
  createElement: (tag) => {
    const el = {
      tagName: tag,
      setAttribute: () => {},
      style: {},
      appendChild: () => {},
      click: () => {},
      innerHTML: '',
      contentWindow: {
        document: {
          open: () => {},
          write: (html) => {
            printWindowContent += html;
          },
          close: () => {}
        },
        focus: () => {},
        print: () => {}
      }
    };
    return el;
  },
  body: {
    appendChild: (el) => {
      if (el && el.id) elements[el.id] = el;
    },
    removeChild: (el) => {
      if (el && el.id) delete elements[el.id];
    }
  }
};

global.window.formatDate = (d) => {
  if (!d) return '06-11-2026';
  return '06-11-2026';
};

let lastShownModal = null;
let lastToast = null;
let printWindowContent = '';

global.window.State = {
  currentUser: { name: 'Pravin Patil', username: 'pravin' },
  showModal: (opts) => {
    lastShownModal = opts;
    console.log(`[showModal]: ${opts.title}`);
  },
  closeModal: () => {
    console.log(`[closeModal]`);
  },
  showToast: (msg, type) => {
    lastToast = { msg, type };
    console.log(`[Toast ${type}]: ${msg}`);
  }
};

global.window.open = (url, target, features) => {
  console.log(`[window.open]: url=${url}, target=${target}`);
  return {
    document: {
      open: () => {},
      write: (html) => {
        printWindowContent = html;
      },
      close: () => {}
    },
    focus: () => {}
  };
};

// Mock DB
const dbData = {
  jobCards: [
    {
      id: 'JC-001',
      job_card_no: 'JC/MSC1/2026/000007',
      customer_name: 'Sumit Patil',
      customer_mobile: '7888885454',
      cin_number: 'CIN/ALL/2026/000007',
      vehicle_reg_no: 'MH19HY4876',
      vehicle_model: 'Yamaha Ray Z',
      status: 'ESTIMATE_PENDING'
    }
  ],
  customerAdvances: [],
  customerAdvanceAdjustments: [],
  customerAdvanceRefunds: []
};

global.window.DB = {
  data: dbData,
  getAll: (store) => dbData[store] || [],
  getById: (store, id) => (dbData[store] || []).find(x => x.id === id),
  create: (store, doc) => {
    const item = { ...doc, id: doc.id || `ID_${Date.now()}_${Math.random()}` };
    dbData[store] = dbData[store] || [];
    dbData[store].push(item);
    return item;
  },
  update: (store, id, updates) => {
    const list = dbData[store] || [];
    const idx = list.findIndex(x => x.id === id);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...updates };
      return list[idx];
    }
    return null;
  },
  saveData: () => {},
  emitChange: () => {}
};

// Load billing module
require('../js/modules/billing.js');

console.log('=== Test Multi-Advance Provision, Printout & WhatsApp PDF Sharing ===\n');

// 1. Initial State: No advances yet
console.log('--- Test 1: Open Collect Advance Modal with 0 Advances ---');
BillingModule.showCollectAdvanceModal({
  customer_cin: 'CIN/ALL/2026/000007',
  customer_name: 'Sumit Patil',
  customer_mobile: '7888885454',
  vehicle_reg_no: 'MH19HY4876',
  vehicle_model: 'Yamaha Ray Z',
  job_card_id: 'JC-001',
  job_card_no: 'JC/MSC1/2026/000007'
});

assert(lastShownModal !== null, 'Collect advance modal should be shown');
assert(lastShownModal.title.includes('Collect Customer Advance Payment'));
assert(lastShownModal.contentHtml.includes('No previous advance collected for this vehicle yet'), 'Should show informative note when 0 advances');
console.log('✓ 0-advance state verified.\n');

// 2. Add First Advance of 1,000
console.log('--- Test 2: Record 1st Advance (₹1,000) ---');
const adv1 = {
  id: 'adv-001',
  receipt_no: 'ADV/2026-27/00081',
  customer_name: 'Sumit Patil',
  customer_mobile: '7888885454',
  customer_cin: 'CIN/ALL/2026/000007',
  vehicle_reg_no: 'MH19HY4876',
  vehicle_model: 'Yamaha Ray Z',
  job_card_id: 'JC-001',
  job_card_no: 'JC/MSC1/2026/000007',
  total_amount: 1000,
  available_balance: 1000,
  payment_mode: 'UPI',
  payment_ref: 'UPI/111111',
  purpose_tag: 'GENERAL_SERVICE',
  status: 'ACTIVE',
  collected_at: '2026-11-06T08:00:00Z',
  created_at: '2026-11-06T08:00:00Z'
};
dbData.customerAdvances.push(adv1);

BillingModule.showCollectAdvanceModal({
  customer_cin: 'CIN/ALL/2026/000007',
  customer_name: 'Sumit Patil',
  customer_mobile: '7888885454',
  vehicle_reg_no: 'MH19HY4876',
  vehicle_model: 'Yamaha Ray Z',
  job_card_id: 'JC-001',
  job_card_no: 'JC/MSC1/2026/000007'
});

assert(lastShownModal.contentHtml.includes('Existing Advance Receipts (1)'), 'Should show Existing Advance Receipts (1)');
assert(lastShownModal.contentHtml.includes('ADV/2026-27/00081'), 'Should list ADV/2026-27/00081');
assert(lastShownModal.contentHtml.includes('₹1,000.00'), 'Should show amount ₹1,000.00');
assert(lastShownModal.contentHtml.includes('shareAdvanceReceiptWhatsApp'), 'Should contain WhatsApp button');
assert(lastShownModal.contentHtml.includes('printAdvanceReceipt'), 'Should contain Print button');
console.log('✓ 1st advance appears in Existing Advance Receipts table with Print & WhatsApp actions.\n');

// 3. Add Second Advance of 2,000 (Multi-advance collection)
console.log('--- Test 3: Record 2nd Advance (₹2,000) -> Total Available ₹3,000 ---');
const adv2 = {
  id: 'adv-002',
  receipt_no: 'ADV/2026-27/00082',
  customer_name: 'Sumit Patil',
  customer_mobile: '7888885454',
  customer_cin: 'CIN/ALL/2026/000007',
  vehicle_reg_no: 'MH19HY4876',
  vehicle_model: 'Yamaha Ray Z',
  job_card_id: 'JC-001',
  job_card_no: 'JC/MSC1/2026/000007',
  total_amount: 2000,
  available_balance: 2000,
  payment_mode: 'Cash',
  payment_ref: 'CASH-REC',
  purpose_tag: 'GENERAL_SERVICE',
  status: 'ACTIVE',
  collected_at: '2026-11-06T09:30:00Z',
  created_at: '2026-11-06T09:30:00Z'
};
dbData.customerAdvances.push(adv2);

BillingModule.showCollectAdvanceModal({
  customer_cin: 'CIN/ALL/2026/000007',
  customer_name: 'Sumit Patil',
  customer_mobile: '7888885454',
  vehicle_reg_no: 'MH19HY4876',
  vehicle_model: 'Yamaha Ray Z',
  job_card_id: 'JC-001',
  job_card_no: 'JC/MSC1/2026/000007'
});

assert(lastShownModal.contentHtml.includes('Existing Advance Receipts (2)'), 'Should show Existing Advance Receipts (2)');
assert(lastShownModal.contentHtml.includes('Total Available: ₹3,000.00'), 'Should show total available ₹3,000.00');
assert(lastShownModal.contentHtml.includes('ADV/2026-27/00082'), 'Should list 2nd advance ADV/2026-27/00082');
assert(lastShownModal.contentHtml.includes('ADV/2026-27/00081'), 'Should list 1st advance ADV/2026-27/00081');

// Verify tag lines removal
assert(!lastShownModal.contentHtml.includes('Current Available Advance:'), 'Tag line 1 (Current Available Advance) must be removed');
assert(!lastShownModal.contentHtml.includes('Take printout or share receipt PDF on WhatsApp'), 'Tag line 2 (Take printout or share receipt) must be removed');

// Verify screen adjusted according to column details and no horizontal scrollbar
assert(lastShownModal.maxWidth === '820px', 'Modal maxWidth must be 820px to fit column details comfortably');
assert(lastShownModal.contentHtml.includes('overflow-x: hidden'), 'Table container must have overflow-x: hidden to prevent horizontal scroll bar');

console.log('✓ Both advances listed, tag lines removed, screen adjusted to 820px with no horizontal scrollbar.\n');

// 4. Test Printout Action for each advance receipt
console.log('--- Test 4: Print Advance Receipt ---');
printWindowContent = '';
BillingModule.printAdvanceReceipt('adv-001');
assert(printWindowContent.includes('ADV/2026-27/00081'), 'Print output must have receipt no ADV/2026-27/00081');
assert(printWindowContent.includes('Sumit Patil'), 'Print output must have customer name');
assert(printWindowContent.includes('1,000.00'), 'Print output must have amount');

printWindowContent = '';
BillingModule.printAdvanceReceipt('adv-002');
assert(printWindowContent.includes('ADV/2026-27/00082'), 'Print output must have receipt no ADV/2026-27/00082');
assert(printWindowContent.includes('2,000.00'), 'Print output must have amount');
console.log('✓ Both receipts can be cleanly printed via printAdvanceReceipt.\n');

// 5. Test WhatsApp Share Option for each advance receipt
console.log('--- Test 5: WhatsApp PDF Share for Multiple Advance Receipts ---');
BillingModule.shareAdvanceReceiptWhatsApp('adv-001', 'PDF');
assert(lastShownModal.title.includes('WhatsApp Share'));
assert(lastShownModal.contentHtml.includes('ADV/2026-27/00081'));
assert(lastShownModal.contentHtml.includes('dispatchAdvanceReceiptWhatsApp'));

BillingModule.shareAdvanceReceiptWhatsApp('adv-002', 'PDF');
assert(lastShownModal.title.includes('WhatsApp Share'));
assert(lastShownModal.contentHtml.includes('ADV/2026-27/00082'));
console.log('✓ WhatsApp PDF Share modal works for each historical advance receipt.\n');

// 6. Test Dedicated Multi-Receipts List Modal
console.log('--- Test 6: Dedicated Multi-Receipts Inspection Modal (showCustomerAdvanceReceiptsListModal) ---');
BillingModule.showCustomerAdvanceReceiptsListModal('JC-001');
assert(lastShownModal.title.includes('Advance Receipts: Sumit Patil (2 Receipts)'), 'Title should reflect customer and receipt count');
assert(lastShownModal.contentHtml.includes('ADV/2026-27/00081'));
assert(lastShownModal.contentHtml.includes('ADV/2026-27/00082'));
assert(lastShownModal.contentHtml.includes('3,000.00'), 'Should reflect ₹3,000 total');
assert(lastShownModal.contentHtml.includes('shareAdvanceReceiptWhatsApp'), 'Must have WhatsApp action button');
assert(lastShownModal.contentHtml.includes('printAdvanceReceipt'), 'Must have Print action button');
console.log('✓ showCustomerAdvanceReceiptsListModal works flawlessly with financial metrics and 1-click Print/WhatsApp actions.\n');

console.log('======================================================');
console.log('🎉 ALL MULTI-ADVANCE HISTORY & PRINT/WHATSAPP TESTS PASSED!');
console.log('======================================================');
