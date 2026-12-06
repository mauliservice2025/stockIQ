const fs = require('fs');

// Mock browser environment
global.window = global;
global.document = {
  getElementById: (id) => {
    if (id === 'view-container' || id === 'main-content') {
      return global.mockViewContainer;
    }
    if (id === 'page-title-text') return { innerText: '' };
    if (id === 'breadcrumb-section') return { innerText: '' };
    if (id === 'breadcrumb-current') return { innerText: '' };
    if (id === 'pinned-submodules-bar') return { style: {} };
    if (id === 'vendor-master-count') return { innerText: '' };
    return null;
  },
  querySelectorAll: () => [],
  querySelector: () => null,
  body: { classList: { toggle: () => {}, add: () => {}, remove: () => {} } }
};

global.mockViewContainer = {
  innerHTML: ''
};

global.location = {
  hash: '#/suppliers'
};

// Mock DB
global.DB = {
  data: {
    suppliers: [
      { id: 'SUP-001', code: 'SUP-001', name: 'Uttam Supplier', category: 'GENERAL', city: 'Pune', phone: '9822011001', rating: 4.8 }
    ],
    auditLogs: []
  },
  getAll: (coll) => global.DB.data[coll] || [],
  getById: (coll, id) => (global.DB.data[coll] || []).find(x => x.id === id || x.code === id),
  insert: (coll, item) => {
    if (!global.DB.data[coll]) global.DB.data[coll] = [];
    global.DB.data[coll].unshift(item);
    return item;
  },
  upsert: (coll, item) => {
    const idx = (global.DB.data[coll] || []).findIndex(x => x.id === item.id || x.code === item.code);
    if (idx >= 0) global.DB.data[coll][idx] = item;
    else global.DB.data[coll].unshift(item);
    return item;
  },
  delete: (coll, id) => {
    global.DB.data[coll] = (global.DB.data[coll] || []).filter(x => x.id !== id && x.code !== id);
    return true;
  },
  emitChange: () => {},
  logAudit: (act, mod, rec, det) => {
    global.DB.data.auditLogs.push({ act, mod, rec, det });
  },
  saveData: () => {}
};

// Mock State
global.State = {
  closeModal: () => {},
  showToast: (msg, type) => {
    console.log(`[Toast ${type || 'info'}]: ${msg}`);
  }
};

// Mock OrgLocationModule to detect if it gets wrongly called
let orgLocationRenderCalled = false;
global.OrgLocationModule = {
  render: () => {
    orgLocationRenderCalled = true;
    console.log('[ERROR]: OrgLocationModule.render() was unexpectedly called!');
    global.mockViewContainer.innerHTML = '<div>ORGANIZATION MASTER SCREEN</div>';
  }
};

// Mock App
let appHandleRouteCalled = false;
global.App = {
  handleRoute: (scroll) => {
    appHandleRouteCalled = true;
    console.log(`[App.handleRoute called with scroll=${scroll}]`);
    // Router renders MastersModule for #/suppliers
    if (global.location.hash === '#/suppliers' || global.location.hash === '#/supplier-master') {
      window.MastersModule.render(global.mockViewContainer);
    }
  }
};

// Load masters.js
const mastersCode = fs.readFileSync('js/modules/masters.js', 'utf8');
eval(mastersCode);

console.log('=== Test 1: Calling refreshSupplierMasterView while on #/suppliers ===');
window.MastersModule.refreshSupplierMasterView();

if (orgLocationRenderCalled) {
  console.error('FAIL: OrgLocationModule.render was called!');
  process.exit(1);
} else {
  console.log('✓ PASS: OrgLocationModule.render was NOT called.');
}

if (!appHandleRouteCalled) {
  console.error('FAIL: App.handleRoute was not called!');
  process.exit(1);
} else {
  console.log('✓ PASS: App.handleRoute was called cleanly.');
}

if (!global.mockViewContainer.innerHTML.includes('Approved Supplier & Vendor Master (SRM)')) {
  console.error('FAIL: mockViewContainer does not contain Supplier & Vendor Master UI!');
  process.exit(1);
} else {
  console.log('✓ PASS: mockViewContainer contains Supplier & Vendor Master UI.');
}

console.log('\n=== Test 2: Onboard New Supplier Simulation ===');
// Simulate onboard new supplier
const newSup = {
  id: 'NEW-VENDOR-001',
  code: 'NEW-VENDOR-001',
  name: 'Apex Auto Spares Pvt Ltd',
  category: 'OEM_COMPONENTS',
  contact: 'Rajesh Sharma',
  phone: '9822334455',
  email: 'rajesh@apexautospares.com',
  city: 'Pune',
  rating: 4.9,
  payment_terms: 45,
  status: 'APPROVED'
};
global.DB.insert('suppliers', newSup);

// Reset flags and trigger refresh
orgLocationRenderCalled = false;
appHandleRouteCalled = false;
window.MastersModule.refreshSupplierMasterView();

if (orgLocationRenderCalled) {
  console.error('FAIL: OrgLocationModule.render was called on new supplier refresh!');
  process.exit(1);
}
if (!global.mockViewContainer.innerHTML.includes('NEW-VENDOR-001') || !global.mockViewContainer.innerHTML.includes('Apex Auto Spares Pvt Ltd')) {
  console.error('FAIL: Newly added vendor not found in Supplier Master UI!');
  process.exit(1);
} else {
  console.log('✓ PASS: Newly added vendor "Apex Auto Spares Pvt Ltd" is rendered in Supplier Master table.');
}

console.log('\n=== Test 3: Calling refreshSupplierMasterView from another route ===');
global.location.hash = '#/dashboard';
orgLocationRenderCalled = false;
appHandleRouteCalled = false;

window.MastersModule.refreshSupplierMasterView();

if (global.location.hash !== '#/suppliers') {
  console.error(`FAIL: Expected location.hash to be #/suppliers, got ${global.location.hash}`);
  process.exit(1);
} else {
  console.log('✓ PASS: Redirected location.hash to #/suppliers.');
}

if (orgLocationRenderCalled) {
  console.error('FAIL: OrgLocationModule.render was called!');
  process.exit(1);
} else {
  console.log('✓ PASS: OrgLocationModule was NOT invoked.');
}

console.log('\n======================================================');
console.log('🎉 ALL SUPPLIER MASTER REDIRECTION TESTS PASSED!');
console.log('======================================================');

