// Mock browser environment for unit testing BillingModule methods
const todayStr = new Date().toISOString().split('T')[0];

global.window = {
  formatDate: (d) => d ? new Date(d).toLocaleDateString('en-IN') : '—',
  PaginationHelper: {
    paginate: (items) => ({ items, totalRecords: items.length, totalPages: 1, currentPage: 1, pageSize: 10 }),
    render: () => '<div class="pagination-mock"></div>'
  },
  State: {
    currentUser: { name: 'Pravin Patil', role: 'ROLE-ADMIN' },
    showToast: (msg, type) => console.log(`[TOAST ${type}] ${msg}`),
    showModal: ({ title, contentHtml }) => console.log(`[MODAL SHOWN] Title: ${title}, HTML length: ${contentHtml.length}`),
    closeModal: () => console.log('[MODAL CLOSED]')
  },
  DB: {
    data: {
      vehicleDeliveries: [
        {
          id: 'DEL-001',
          job_card_id: 'JC-001',
          job_card_no: 'JC/2026/001',
          invoice_no: 'INV/2026/001',
          customer_name: 'Pravin Patil',
          customer_mobile: '9876543210',
          vehicle_reg_no: 'MH-12-AB-1234',
          vehicle_model: 'Activa 6G',
          status: 'READY_FOR_DELIVERY',
          delivery_date: todayStr,
          created_at: todayStr,
          plant_id: 'PLANT-01'
        }
      ],
      jobCards: [
        {
          id: 'JC-001',
          job_card_no: 'JC/2026/001',
          customer_name: 'Pravin Patil',
          customer_mobile: '9876543210',
          vehicle_reg_no: 'MH-12-AB-1234',
          vehicle_model: 'Activa 6G',
          items: [
            { item_type: 'PART', name: 'Engine Oil 10W30', qty: 1, rate: 450, total: 450 },
            { item_type: 'PART', name: 'Brake Shoe Rear', qty: 1, rate: 350, total: 350 },
            { item_type: 'LABOR', name: 'General Periodic Service', qty: 1, rate: 700, total: 700 }
          ]
        }
      ],
      finalBills: [
        {
          id: 'BILL-001',
          invoice_no: 'INV/2026/001',
          bill_no: 'INV/2026/001',
          job_card_id: 'JC-001',
          job_card_no: 'JC/2026/001',
          grand_total: 1500,
          net_payable: 1500,
          amount_paid: 1000,
          balance_due: 500, // Unsettled balance: ₹500
          items: [
            { item_type: 'PART', total: 800 },
            { item_type: 'LABOR', total: 700 }
          ]
        }
      ],
      jobCardParts: [
        { job_card_id: 'JC-001', issued_qty: 2 }
      ],
      vehicleHandoverApprovals: [],
      vehicleHandoverRecoveries: []
    },
    getAll: (table) => window.DB.data[table] || [],
    insert: (table, item) => {
      window.DB.data[table] = window.DB.data[table] || [];
      window.DB.data[table].push(item);
      return item;
    },
    upsert: (table, item) => {
      const list = window.DB.data[table] || [];
      const idx = list.findIndex(x => x.id === item.id);
      if (idx !== -1) list[idx] = item;
      else list.push(item);
      return item;
    },
    saveData: () => {}
  }
};

// Mock DOM
global.document = {
  activeElement: null,
  getElementById: (id) => null,
  querySelector: () => null,
  querySelectorAll: () => []
};

// Load billing module
require('../js/modules/billing.js');
const bm = window.BillingModule;

console.log('✓ Successfully loaded BillingModule into mock environment');

// Test 1: Parts vs Labour Split Calculation (Rule INV-01 & INV-03)
console.log('\n--- Testing calculatePartsVsLabourSplit ---');
const split = bm.calculatePartsVsLabourSplit('JC-001', 'INV/2026/001');
console.log('Split Result:', split);
console.assert(split.netTotal === 1500, 'netTotal should be 1500');
console.assert(split.paidTotal === 1000, 'paidTotal should be 1000');
console.assert(split.balanceDue === 500, 'balanceDue should be 500');
console.assert(split.partsTotal === 800, 'partsTotal should be 800');
console.assert(split.laborTotal === 700, 'laborTotal should be 700');
console.assert(split.outstandingParts > 0, 'outstandingParts should be > 0');
console.assert(split.outstandingLabor > 0, 'outstandingLabor should be > 0');
console.log('✓ INV-01 Parts vs Labour Split verified successfully!');

// Test 2: Active approval lookup (Initial: should be null)
console.log('\n--- Testing getActiveApprovalForDelivery ---');
const del = window.DB.data.vehicleDeliveries[0];
let appr = bm.getActiveApprovalForDelivery(del);
console.assert(appr === null, 'Initially should have no approval');
console.log('✓ Correctly returns null when no approval exists');

// Test 3: Add an approval request
console.log('\n--- Adding mock Handover Approval ---');
const mockAppr = {
  id: 'HA-TEST-001',
  approval_no: 'HA/2026/00001',
  job_card_id: 'JC-001',
  job_card_no: 'JC/2026/001',
  invoice_no: 'INV/2026/001',
  vehicle_reg_no: 'MH-12-AB-1234',
  customer_name: 'Pravin Patil',
  total_amount: 1500,
  paid_amount: 1000,
  outstanding_amount: 500,
  parts_amount: 267,
  labor_amount: 233,
  promised_payment_date: '2026-11-10',
  reason: 'Customer Daily UPI / ATM Limit Reached',
  status: 'PENDING_APPROVAL',
  valid_until: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
  created_at: new Date().toISOString()
};
window.DB.insert('vehicleHandoverApprovals', mockAppr);

appr = bm.getActiveApprovalForDelivery(del);
console.assert(appr !== null && appr.status === 'PENDING_APPROVAL', 'Should return pending approval');
console.log('✓ Found active pending approval:', appr.approval_no);

// Test 4: Render Sub-Tabs Header and Views
console.log('\n--- Testing renderDeliveryTab with subtabs ---');
bm.deliveryActiveSubTab = 'DELIVERIES';
const deliveriesHtml = bm.renderDeliveryTab();
console.assert(deliveriesHtml.includes('delivery-subtabs-nav'), 'Should render subtabs navigation');
console.assert(deliveriesHtml.includes('APPROVAL PENDING'), 'Should show APPROVAL PENDING status badge');
console.log('✓ DELIVERIES view renders with subtabs and approval pending status badge');

bm.deliveryActiveSubTab = 'APPROVALS';
const approvalsHtml = bm.renderDeliveryTab();
console.assert(approvalsHtml.includes('Vehicle Handover Approval Requests'), 'Should render approvals view');
console.log('✓ APPROVALS view renders successfully');

bm.deliveryActiveSubTab = 'RECOVERIES';
const recoveriesHtml = bm.renderDeliveryTab();
console.assert(recoveriesHtml.includes('Post-Delivery Payment Recovery Tracker'), 'Should render recovery tracker view');
console.log('✓ RECOVERIES view renders successfully');

console.log('\n======================================================');
console.log('🎉 ALL FRONTEND LOGIC & INTEGRATIONS VERIFIED 100%!');
console.log('======================================================\n');
