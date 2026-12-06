// scripts/test_advance_whatsapp_share_and_terms_removal.js
const assert = require('assert');
const fs = require('fs');

console.log('=== Test Customer Advance Terms Removal & WhatsApp Share Workflow ===');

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
  open: (url, target) => {
    console.log(`[window.open]: Opening ${url} in ${target}`);
    global.window._lastOpenedUrl = url;
  },
  State: {
    currentUser: { name: 'Pravin Patil', username: 'pravin' },
    currentPlantId: 'PLANT-01',
    showToast: (msg, type) => {
      console.log(`[Toast ${type || 'info'}]: ${msg}`);
      global.window.State._lastToast = { msg, type };
    },
    closeModal: () => {
      global.window.State._modalClosed = true;
    },
    showModal: ({ title, contentHtml, maxWidth }) => {
      console.log(`[showModal]: ${title}`);
      global.window.State._lastModal = { title, contentHtml, maxWidth };
    }
  },
  DB: {
    data: {
      customerAdvances: [
        {
          id: 'ADV-REC-001',
          receipt_no: 'ADV/2026-27/00082',
          customer_name: 'Sumit Patil',
          customer_mobile: '7888885454',
          customer_cin: 'CIN/ALL/2026/000007',
          vehicle_reg_no: 'MH19HY4876',
          vehicle_model: 'Yamaha Ray Z',
          job_card_no: 'JC/MSC1/2026/000007',
          total_amount: 1000,
          available_balance: 1000,
          adjusted_amount: 0,
          payment_mode: 'UPI',
          payment_ref: 'UPI/987654321',
          purpose_tag: 'General Service / Periodic Maintenance',
          status: 'ACTIVE',
          collected_at: '2026-11-06T09:47:00.000Z',
          collected_by: 'Pravin Patil',
          plant_id: 'PLANT-01'
        }
      ],
      jobCards: [],
      billingEstimates: [],
      finalBills: [],
      draftBills: []
    },
    getAll: function(col) {
      return this.data[col] || [];
    },
    getById: function(col, id) {
      return (this.data[col] || []).find(x => x.id === id || x.receipt_no === id);
    },
    insert: function(col, item) {
      if (!this.data[col]) this.data[col] = [];
      this.data[col].push(item);
      return item;
    },
    update: function(col, id, updates) {
      const item = this.getById(col, id);
      if (item) Object.assign(item, updates);
      return item;
    },
    isPlantActive: function() { return true; },
    emitChange: function() {},
    logAudit: function() {}
  }
};

global.document = {
  elements: {},
  body: {
    appendChild: () => {},
    removeChild: () => {}
  },
  createElement: function(tag) {
    return {
      tagName: tag,
      style: {},
      href: '',
      download: '',
      click: () => {},
      querySelector: () => null
    };
  },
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

// Load billing module
require('../js/modules/billing.js');
const Billing = global.window.BillingModule;

console.log('\n--- Test 1: Verify Mentioned Terms & Conditions Line is Completely Removed ---');
const adv = global.window.DB.getById('customerAdvances', 'ADV/2026-27/00082');
const cleanHtml = Billing.getAdvanceReceiptCleanHtml(adv);

// Check that the liability & terms line is removed
assert(!cleanHtml.includes('Account 2100'), 'Account 2100 liability comment must NOT appear in cleanHtml');
assert(!cleanHtml.includes('Not recognized as revenue until bill adjustment'), 'Revenue comment must NOT appear in cleanHtml');
assert(!cleanHtml.includes('Terms & Conditions:'), 'Terms & Conditions line must NOT appear in cleanHtml');
console.log('✓ cleanHtml correctly omits the mentioned Terms & Conditions / Account 2100 line!');

Billing.showAdvanceReceiptModal('ADV/2026-27/00082');
const modal = global.window.State._lastModal;
assert(modal, 'Advance receipt modal must be rendered');
assert(!modal.contentHtml.includes('Account 2100'), 'Modal must NOT contain Account 2100 line');
assert(!modal.contentHtml.includes('Terms & Conditions:'), 'Modal must NOT contain Terms & Conditions line');
console.log('✓ showAdvanceReceiptModal correctly omits the mentioned Terms & Conditions line!');

let printHtmlCaptured = '';
Billing.printDocumentA4 = function({ title, contentHtml }) {
  printHtmlCaptured = contentHtml;
};
Billing.printAdvanceReceipt('ADV/2026-27/00082');
assert(!printHtmlCaptured.includes('Account 2100'), 'Print output must NOT contain Account 2100 line');
assert(!printHtmlCaptured.includes('Terms & Conditions:'), 'Print output must NOT contain Terms & Conditions line');
console.log('✓ printAdvanceReceipt correctly omits the mentioned Terms & Conditions line!');

console.log('\n--- Test 2: Verify WhatsApp Share Option in Modal Footer ---');
assert(modal.contentHtml.includes('WhatsApp Share'), 'Modal footer must include WhatsApp Share button');
assert(modal.contentHtml.includes('shareAdvanceReceiptWhatsApp'), 'Modal must call shareAdvanceReceiptWhatsApp');
assert(modal.contentHtml.includes('downloadAdvanceReceiptPdf'), 'Modal must include Download PDF button');
assert(modal.contentHtml.includes('Print Receipt'), 'Modal must include Print Receipt button');
console.log('✓ Modal footer renders WhatsApp Share, Download PDF, and Print actions seamlessly!');

console.log('\n--- Test 3: Verify shareAdvanceReceiptWhatsApp Modal Rendering ---');
Billing.shareAdvanceReceiptWhatsApp('ADV/2026-27/00082', 'PDF');
const shareModal = global.window.State._lastModal;
assert(shareModal, 'WhatsApp Share modal must open');
assert(shareModal.title.includes('WhatsApp Share: Advance Receipt ADV/2026-27/00082'), 'Title matches receipt number');
assert(shareModal.contentHtml.includes('Option 1: PDF Document Format Preview'), 'Has PDF preview tab');
assert(shareModal.contentHtml.includes('Option 2: Text Summary Format'), 'Has Text summary tab');
assert(shareModal.contentHtml.includes('Open WhatsApp & Send (PDF)'), 'Has Open WhatsApp & Send action button');
assert(shareModal.contentHtml.includes('Sumit Patil'), 'Contains customer name');
console.log('✓ WhatsApp Share modal rendered with PDF preview and customer particulars!');

console.log('\n--- Test 4: Verify dispatchAdvanceReceiptWhatsApp (TEXT format) ---');
global.window._lastOpenedUrl = null;
Billing.dispatchAdvanceReceiptWhatsApp('ADV/2026-27/00082', 'TEXT');
assert(global.window._lastOpenedUrl, 'WhatsApp URL must be opened');
assert(global.window._lastOpenedUrl.includes('7888885454'), 'WhatsApp URL must target customer phone number');
assert(global.window._lastOpenedUrl.includes('ADV%2F2026-27%2F00082'), 'WhatsApp URL includes receipt number in message');
assert(global.window._lastOpenedUrl.includes('1%2C000.00'), 'WhatsApp URL includes advance amount in message');
console.log('✓ WhatsApp dispatch in TEXT format correctly opens WhatsApp Web targeted to customer phone!');

console.log('\n--- Test 5: Verify dispatchAdvanceReceiptWhatsApp (PDF format) ---');
global.window._lastOpenedUrl = null;
Billing.dispatchAdvanceReceiptWhatsApp('ADV/2026-27/00082', 'PDF');
assert(global.window._lastOpenedUrl, 'WhatsApp URL must be opened for PDF format');
assert(global.window._lastOpenedUrl.includes('7888885454'), 'Targets customer phone');
const helpModal = global.window.State._lastModal;
assert(helpModal.title.includes('WhatsApp PDF Dispatch'), 'Help guidance modal must be displayed');
assert(helpModal.contentHtml.includes('Advance_Receipt_ADV_2026-27_00082.pdf'), 'Help modal instructs on downloaded PDF filename');
assert(helpModal.contentHtml.includes('Sumit Patil'), 'Help modal states customer name');
console.log('✓ WhatsApp dispatch in PDF format generates PDF, opens WhatsApp, and shows guidance modal!');

console.log('\n--- Test 6: Verify WhatsApp Button in Advance Management Console ---');
const consoleHtml = Billing.renderActiveAdvancesTableHtml([adv]);
assert(consoleHtml.includes('shareAdvanceReceiptWhatsApp'), 'Console table must include WhatsApp Share button');
assert(consoleHtml.includes('📲'), 'Console table renders 📲 icon');
console.log('✓ Advance Management Console table renders WhatsApp share button for historical receipts!');

console.log('\n======================================================');
console.log('🎉 ALL ADVANCE WHATSAPP SHARE & TERMS REMOVAL TESTS PASSED!');
console.log('======================================================');
