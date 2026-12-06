const assert = require('assert');
const fs = require('fs');

// Mock browser environment
global.window = {
  formatDate: (d) => {
    if (!d) return '—';
    const str = String(d).split('T')[0];
    const parts = str.split('-');
    if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
    return str;
  },
  formatDateTime: (d) => '06-11-2026 16:00',
  DB: {
    data: {
      plants: [
        { id: 'PLANT-01', name: 'Mauli Service Center - II', code: 'MSC2', address: 'Plot No. 12, Sector 3, Pune Main Road', city: 'Pune', pincode: '411001', mobile: '7888010210', email: 'service@mauliservice.com', gstin: '27AABCT2345M1Z9' }
      ],
      warehouses: [
        { id: 'WH-01', plant_id: 'PLANT-01', name: 'Mauli Store I' }
      ],
      suppliers: [
        { id: 'SUPP-001', name: 'Uttam Supplier', code: 'UTTAM' }
      ],
      items: [
        { id: 'ITEM-2W-003', code: 'ITEM-2W-003', name: 'Engine Oil 10W-30 1L (4T)', uom: 'NOS', tax_rate: 18 }
      ],
      document_print_configurations: []
    },
    getAll(tbl) {
      return this.data[tbl] || [];
    },
    getById(tbl, id) {
      return (this.data[tbl] || []).find(r => r.id === id);
    },
    upsert(tbl, record) {
      if (!this.data[tbl]) this.data[tbl] = [];
      const idx = this.data[tbl].findIndex(r => r.id === record.id);
      if (idx >= 0) this.data[tbl][idx] = record;
      else this.data[tbl].push(record);
      return record;
    }
  }
};

// Load INITIAL_DATA from mock-data.js
const { INITIAL_DATA } = require('../js/data/mock-data.js');
global.INITIAL_DATA = INITIAL_DATA;

// Load DocPrintConfigModule
eval(fs.readFileSync('js/modules/doc-print-config.js', 'utf8'));

console.log('Testing GRN Print Columns & Layout Configuration...');

const docPrintModule = window.DocPrintConfigModule;
assert(docPrintModule, 'DocPrintConfigModule should be defined');

// 1. Test getDefaultGRNColumns()
const cols = docPrintModule.getDefaultGRNColumns();
assert.strictEqual(cols.length, 15, `Expected 15 columns, got ${cols.length}`);
const expectedFields = [
  'sr_no', 'item_code', 'description', 'batch_number', 'qty',
  'uom', 'unit_price', 'gross_amount', 'discount_amount', 'tax_rate',
  'taxable_amount', 'tax_amount', 'net_amount', 'mfg_date', 'expiry_date'
];
expectedFields.forEach(f => {
  assert(cols.some(c => c.field === f), `Missing column field: ${f}`);
});

const totalWidth = cols.reduce((sum, c) => sum + (c.width || 0), 0);
assert.strictEqual(totalWidth, 100, `Total column width should be 100%, got ${totalWidth}%`);
console.log('✓ getDefaultGRNColumns() returns 15 valid columns with 100% total width');

// 2. Test getAllConfigs() and auto-seed / auto-upgrade
// Seed a legacy 5-column GRN config into DB
window.DB.data.document_print_configurations = [
  {
    id: 'DPC-GRN-LEGACY',
    document_type: 'GRN',
    status: 'Published',
    page_settings: { orientation: 'portrait' },
    columns_config: [
      { field: 'sr_no', label: 'Sr.', visible: true, width: 6 },
      { field: 'item_code', label: 'Item Code', visible: true, width: 16 },
      { field: 'description', label: 'Material Description', visible: true, width: 46 },
      { field: 'qty', label: 'Received Qty', visible: true, width: 16 },
      { field: 'uom', label: 'UOM', visible: true, width: 16 }
    ]
  }
];

const allConfigs = docPrintModule.getAllConfigs();
const grnConfig = allConfigs.find(c => c.document_type === 'GRN');
assert(grnConfig, 'Published GRN configuration must exist');
assert.strictEqual(grnConfig.page_settings.orientation, 'landscape', 'Orientation must be upgraded to landscape');
assert.strictEqual(grnConfig.columns_config.length, 15, `GRN columns must be upgraded to 15 columns, got ${grnConfig.columns_config.length}`);
console.log('✓ getAllConfigs() automatically upgrades legacy 5-column GRN template to 15 columns and landscape');

// 3. Test Direct GRN Print Normalization & Document Number
const directGRN = {
  id: 'grn_test_784',
  grn_number: 'GRN-DIR-2026-784',
  grn_type: 'DIRECT',
  po_number: 'Direct Inward',
  supplier_id: 'SUPP-001',
  warehouse_id: 'WH-01',
  challan_no: '4334',
  invoice_no: 'INV-44910',
  invoice_date: '2026-11-06',
  received_date: '2026-11-06',
  received_by: 'Pravin Patil',
  approved_by: 'Pravin Patil',
  approved_at: '2026-11-06T10:00:00Z',
  status: 'APPROVED',
  remarks: 'Direct Spot Purchase',
  items: [
    {
      item_id: 'ITEM-2W-003',
      item_code: 'ITEM-2W-003',
      item_name: 'Engine Oil 10W-30 1L (4T)',
      batch_number: 'LOT-2026-992',
      received_qty: 50,
      uom: 'NOS',
      unit_price: 100,
      gross_amount: 5000,
      discount_amount: 0,
      tax_rate: 18,
      taxable_amount: 5000,
      tax_amount: 900,
      net_amount: 5900,
      mfg_date: '2026-05-01',
      expiry_date: '2028-05-01'
    }
  ]
};

const normData = docPrintModule.normalizeTransactionData('GRN', 'PLANT-01', directGRN, grnConfig);
assert.strictEqual(normData.document_number, 'GRN-DIR-2026-784', `Expected document_number GRN-DIR-2026-784, got: ${normData.document_number}`);
assert.notStrictEqual(normData.document_number, 'Direct Inward', 'Document number must NOT be "Direct Inward"');
assert.strictEqual(normData.supplier_name, 'Uttam Supplier', 'Supplier name should be resolved');
assert.strictEqual(normData.store_name, 'Mauli Store I', 'Receiving store should be resolved');
assert.strictEqual(normData.total_received_qty, 50, 'Total received qty should be 50');
assert.strictEqual(normData.total_gross_amount, 5000, 'Total gross amount should be 5000');
assert.strictEqual(normData.total_tax_amount, 900, 'Total tax amount should be 900');
assert.strictEqual(normData.total_net_amount, 5900, 'Total net amount should be 5900');
console.log('✓ normalizeTransactionData() correctly resolves GRN document number (not PO ref string) and store/supplier');

// 4. Test renderDocumentHtml() for GRN
const renderedHtml = docPrintModule.renderDocumentHtml(grnConfig, normData);

// Check Document Number in header
assert(renderedHtml.includes('GRN-DIR-2026-784'), 'Rendered HTML must display GRN-DIR-2026-784');
assert(!renderedHtml.includes('<b>No:</b> <span style="font-family: monospace; font-weight: 700;">Direct Inward</span>'), 'Header No must NOT be Direct Inward');

// Check Header particulars
assert(renderedHtml.includes('Uttam Supplier'), 'Rendered HTML must include Supplier Uttam Supplier');
assert(renderedHtml.includes('Mauli Store I'), 'Rendered HTML must include Receiving Store Mauli Store I');
assert(renderedHtml.includes('4334'), 'Rendered HTML must include Delivery Challan 4334');
assert(renderedHtml.includes('INV-44910'), 'Rendered HTML must include Invoice No INV-44910');
assert(renderedHtml.includes('✓ APPROVED / IN STOCK'), 'Rendered HTML must indicate approval status');

// Check all 15 table column headers
cols.forEach(c => {
  assert(renderedHtml.includes(c.label), `Rendered table must include column header "${c.label}"`);
});

// Check table cell values
assert(renderedHtml.includes('ITEM-2W-003'), 'Table must include Item Code');
assert(renderedHtml.includes('Engine Oil 10W-30 1L (4T)'), 'Table must include Description');
assert(renderedHtml.includes('LOT-2026-992'), 'Table must include Batch / Lot #');
assert(renderedHtml.includes('>50<') || renderedHtml.includes('50'), 'Table must include Received Qty');
assert(renderedHtml.includes('NOS'), 'Table must include UOM');
assert(renderedHtml.includes('₹100.00'), 'Table must include Unit Price');
assert(renderedHtml.includes('₹5000.00'), 'Table must include Gross Amount');
assert(renderedHtml.includes('18%'), 'Table must include GST %');
assert(renderedHtml.includes('₹900.00'), 'Table must include Tax Amount');
assert(renderedHtml.includes('₹5900.00'), 'Table must include Net Amount');
assert(renderedHtml.includes('01-05-2026'), 'Table must include Mfg Date');
assert(renderedHtml.includes('01-05-2028'), 'Table must include Expiry Date');

// Check Table Footer (tfoot) totals row
assert(renderedHtml.includes('<tfoot'), 'Table must contain <tfoot> row');
assert(renderedHtml.includes('Totals:'), '<tfoot> must display Totals label');

// Check Totals summary card
assert(renderedHtml.includes('Total Received Qty:'), 'Totals card must display Total Received Qty');
assert(renderedHtml.includes('Gross Total Amount:'), 'Totals card must display Gross Total Amount');
assert(renderedHtml.includes('Total Taxable Value:'), 'Totals card must display Total Taxable Value');
assert(renderedHtml.includes('Total GST (CGST + SGST):'), 'Totals card must display Total GST');
assert(renderedHtml.includes('Total Net Inward Amount:'), 'Totals card must display Total Net Inward Amount');
assert(!renderedHtml.includes('Labour Subtotal'), 'Totals card must NOT contain "Labour Subtotal"');

// Check Signatures
assert(renderedHtml.includes('Storekeeper / Received By'), 'Footer must contain Storekeeper / Received By signature');
assert(renderedHtml.includes('Quality Inspection (QA/QC)'), 'Footer must contain Quality Inspection signature');
assert(renderedHtml.includes('Authorized Store Manager'), 'Footer must contain Authorized Store Manager signature');
assert(!renderedHtml.includes('Customer Signature'), 'Footer must NOT contain Customer Signature for GRN');

console.log('✓ renderDocumentHtml() renders all 15 columns, accurate totals, inward particulars, and storehouse signatures');

// 5. Test With PO GRN
const withPOGRN = {
  id: 'grn_test_po_101',
  grn_number: 'GRN-PO-2026-101',
  grn_type: 'WITH_PO',
  po_id: 'PO-001',
  po_number: 'PO-2026-001',
  supplier_name: 'Varun Auto Components',
  warehouse_id: 'WH-01',
  challan_no: 'CH-8899',
  invoice_no: 'INV-7722',
  invoice_date: '2026-11-06',
  received_date: '2026-11-06',
  received_by: 'Sanket Borole',
  approved_by: 'Pravin Patil',
  status: 'APPROVED',
  items: [
    {
      item_id: 'ITEM-2W-003',
      item_code: 'ITEM-2W-003',
      item_name: 'Engine Oil 10W-30 1L (4T)',
      batch_number: 'LOT-55',
      received_qty: 20,
      uom: 'NOS',
      unit_price: 150,
      gross_amount: 3000,
      discount_amount: 100,
      tax_rate: 18,
      taxable_amount: 2900,
      tax_amount: 522,
      net_amount: 3422
    }
  ]
};

const normPOData = docPrintModule.normalizeTransactionData('GRN', 'PLANT-01', withPOGRN, grnConfig);
assert.strictEqual(normPOData.document_number, 'GRN-PO-2026-101');
assert.strictEqual(normPOData.po_number, 'PO-2026-001');
const poHtml = docPrintModule.renderDocumentHtml(grnConfig, normPOData);
assert(poHtml.includes('GRN-PO-2026-101'));
assert(poHtml.includes('PO-2026-001'));
assert(poHtml.includes('With PO'));
assert(poHtml.includes('Varun Auto Components'));
assert(poHtml.includes('CH-8899'));
assert(poHtml.includes('INV-7722'));
assert(poHtml.includes('₹3422.00'));
console.log('✓ With PO GRN renders PO reference number, vendor name, and 15 columns accurately');

// 6. Test Designer Sample Data for GRN
const sampleData = docPrintModule.getSampleData('GRN');
assert(sampleData, 'getSampleData(GRN) should return sample data');
assert.strictEqual(sampleData.document_number, 'GRN-DIR-2026-784');
assert(Array.isArray(sampleData.items) && sampleData.items.length > 0);
const sampleHtml = docPrintModule.renderDocumentHtml(grnConfig, sampleData);
assert(sampleHtml.includes('GOODS RECEIPT NOTE (GRN)'));
assert(sampleHtml.includes('GRN-DIR-2026-784'));
assert(sampleHtml.includes('Uttam Supplier'));
console.log('✓ Designer preview sample data works cleanly for GRN');

console.log('\nAll tests PASSED successfully!');
