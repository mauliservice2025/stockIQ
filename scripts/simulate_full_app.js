const fs = require('fs');
const vm = require('vm');

const scripts = [
  'js/data/mock-data.js',
  'js/data/db.js',
  'js/state.js',
  'js/pagination.js',
  'js/modules/dashboard.js',
  'js/modules/purchase-orders.js',
  'js/modules/goods-receipt.js',
  'js/modules/inventory.js',
  'js/modules/opening-balance.js',
  'js/modules/transfers.js',
  'js/modules/receive-transfers.js',
  'js/modules/returns.js',
  'js/modules/adjustments.js',
  'js/modules/reports.js',
  'js/modules/masters.js',
  'js/modules/common-master.js',
  'js/modules/common-lookup-master.js',
  'js/modules/tax-master.js',
  'js/modules/organizations.js',
  'js/modules/org-location.js',
  'js/modules/financial-calendar.js',
  'js/modules/doc-series-master.js',
  'js/modules/doc-print-config.js',
  'js/modules/holiday-master.js',
  'js/modules/registration-config.js',
  'js/modules/item-setup-master.js',
  'js/modules/service-master.js',
  'js/modules/item-dashboard.js',
  'js/modules/billing.js',
  'js/modules/customer-reminders.js',
  'js/modules/store-inventory.js',
  'js/modules/audit.js',
  'js/modules/user-management.js',
  'js/modules/auth.js',
  'js/modules/pinned-submodules.js',
  'js/modules/mis-reports.js',
  'js/app.js'
];

function createMockElement(tag = 'div', id = '') {
  return {
    tagName: tag.toUpperCase(),
    id,
    style: {
      display: '',
      setProperty() {},
      removeProperty() {}
    },
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; }
    },
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    hasAttribute() { return false; },
    appendChild() {},
    removeChild() {},
    remove() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    innerHTML: '',
    innerText: '',
    value: '',
    addEventListener() {},
    removeEventListener() {}
  };
}

const mockLocalStorage = {
  data: {},
  getItem(k) { return this.data[k] || null; },
  setItem(k, v) { this.data[k] = String(v); },
  removeItem(k) { delete this.data[k]; },
  clear() { this.data = {}; }
};

const domListeners = {};

const mockDocument = {
  readyState: 'complete',
  documentElement: createMockElement('html'),
  createElement(tag) { return createMockElement(tag); },
  getElementById(id) { return createMockElement('div', id); },
  querySelector(sel) { return createMockElement('div'); },
  querySelectorAll(sel) { return [createMockElement('div')]; },
  addEventListener(event, fn) {
    if (!domListeners[event]) domListeners[event] = [];
    domListeners[event].push(fn);
  },
  removeEventListener() {},
  body: createMockElement('body')
};

const mockWindow = {
  document: mockDocument,
  localStorage: mockLocalStorage,
  sessionStorage: mockLocalStorage,
  location: { hash: '#/returns', href: 'http://localhost:3000/#/returns', pathname: '/', search: '' },
  URLSearchParams: URLSearchParams,
  addEventListener(event, fn) {
    if (!domListeners[event]) domListeners[event] = [];
    domListeners[event].push(fn);
  },
  removeEventListener() {},
  dispatchEvent() { return true; },
  CustomEvent: class CustomEvent { constructor(name, opts) { this.name = name; this.opts = opts; } },
  scrollTo() {},
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  setInterval: setInterval,
  clearInterval: clearInterval,
  fetch: async () => ({ ok: true, json: async () => [] }),
  console: console
};
mockWindow.window = mockWindow;

const context = vm.createContext(mockWindow);

console.log('Loading scripts in order:');
for (const file of scripts) {
  try {
    const code = fs.readFileSync(file, 'utf8');
    vm.runInContext(code, context, { filename: file });
    console.log(`[OK] ${file}`);
  } catch (err) {
    console.error(`[RUNTIME ERROR] in ${file}:`, err);
    process.exit(1);
  }
}

console.log('All scripts loaded successfully!');
// Trigger DOMContentLoaded
if (domListeners['DOMContentLoaded']) {
  domListeners['DOMContentLoaded'].forEach(fn => fn());
}
console.log('DOMContentLoaded executed successfully!');
