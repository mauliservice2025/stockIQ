/* ==========================================================================
   ENTERPRISE ISCM - DOCUMENT PRINT CONFIGURATION MASTER MODULE (BRD v1.0 COMPLIANT)
   Centralized Document Design, Layout Configuration, Preview & Publishing Engine
   Hierarchy: Organization → Company → Facility / Branch → Doc Type → Template Version
   Supported Documents: Job Card, Estimate Quotation, Draft Bill, Final Bill, Vehicle Delivery Receipt
   ========================================================================== */

window.DocPrintConfigModule = {
  searchTerm: '',
  facilityFilter: 'ALL',
  docTypeFilter: 'ALL',
  statusFilter: 'ALL',
  currentPage: 1,
  pageSize: 10,
  activeConfigId: null,
  activeDesignerTab: 'page', // page | header | body | columns | footer | preview
  previewSampleMode: 'sample', // sample | live
  selectedLiveTxId: null,

  // 1. Supported Document Types (BRD Section 7)
  DOC_TYPES: [
    { code: 'JC', name: 'Job Card', defaultTitle: 'WORKSHOP JOB CARD', color: '#0284c7', icon: '📋', description: 'Customer, vehicle, complaint, inspection and job details' },
    { code: 'EST', name: 'Estimate Quotation', defaultTitle: 'ESTIMATE QUOTATION', color: '#d97706', icon: '📊', description: 'Proposed work, parts, labour, taxes and estimated amount' },
    { code: 'DB', name: 'Draft Bill', defaultTitle: 'DRAFT BILL (PRE-INVOICE REVIEW)', color: '#6366f1', icon: '📑', description: 'Preliminary bill for review before final tax invoice' },
    { code: 'INV', name: 'Final Bill', defaultTitle: 'TAX INVOICE / FINAL BILL', color: '#059669', icon: '🧾', description: 'Finalized billing details, taxes, charges and payment info' },
    { code: 'RCPT', name: 'Payment Receipt', defaultTitle: 'PAYMENT RECEIPT', color: '#10b981', icon: '🧾', description: 'Payment acknowledgment, settlement details, mode and balance due' },
    { code: 'ADV_RCPT', name: 'Advance Receipt', defaultTitle: 'CUSTOMER ADVANCE RECEIPT', color: '#059669', icon: '💳', description: 'Customer advance collection acknowledgment, available balance, mode and adjustment terms' },
    { code: 'GP', name: 'Vehicle Delivery Receipt', defaultTitle: 'VEHICLE DELIVERY RECEIPT & GATE PASS', color: '#7c3aed', icon: '🚚', description: 'Vehicle handover and delivery gate pass acknowledgement' },
    { code: 'PO', name: 'Purchase Order', defaultTitle: 'PURCHASE ORDER', color: '#0284c7', icon: '📦', description: 'Official supplier purchase order and procurement contract' },
    { code: 'GRN', name: 'Goods Receipt Note', defaultTitle: 'GOODS RECEIPT NOTE (GRN)', color: '#16a34a', icon: '📥', description: 'Warehouse inward inspection and material receipt acknowledgement' },
    { code: 'STOCK_ADJUSTMENT', name: 'Stock Adjustment Voucher', defaultTitle: 'STOCK ADJUSTMENT VOUCHER', color: '#a855f7', icon: '⚖️', description: 'Inventory physical count variance, write-off and book adjustments' },
    { code: 'OPENING_STOCK', name: 'Opening Stock Voucher', defaultTitle: 'OPENING STOCK VOUCHER', color: '#0891b2', icon: '📦', description: 'Initial stock intake, facility balance migration and audit batches' },
    { code: 'TRANSFER', name: 'Stock Transfer Pass', defaultTitle: 'INTER-STORE TRANSFER PASS', color: '#d97706', icon: '🔄', description: 'Facility-to-facility stock transfer note and transit authorization' },
    { code: 'RECEIVE_TRANSFER', name: 'Receive Stock Transfer', defaultTitle: 'STOCK TRANSFER RECEIPT VOUCHER', color: '#059669', icon: '📥', description: 'Destination store stock inward inspection and transfer receipt verification' },
    { code: 'DISPATCH', name: 'Dispatch Gate Pass', defaultTitle: 'OUTWARD DISPATCH GATE PASS', color: '#9333ea', icon: '🚚', description: 'Outbound shipment delivery note and gate pass security clearance' }
  ],

  _canonicalDocType(docType) {
    if (!docType) return '';
    const upper = String(docType).trim().toUpperCase();
    if (upper === 'SA' || upper === 'ADJUSTMENT' || upper === 'STOCK_ADJUSTMENT' || upper === 'STOCKADJUSTMENT') return 'STOCK_ADJUSTMENT';
    if (upper === 'OB' || upper === 'OPENING_STOCK' || upper === 'OPENING_BALANCE' || upper === 'OPENINGSTOCK') return 'OPENING_STOCK';
    if (upper === 'TRANSFER' || upper === 'STOCK_TRANSFER' || upper === 'TRF') return 'TRANSFER';
    if (upper === 'RECEIVE_TRANSFER' || upper === 'RECEIVE_STOCK_TRANSFER' || upper === 'TRANSFER_RECEIPT' || upper === 'STR') return 'RECEIVE_TRANSFER';
    if (upper === 'ADV' || upper === 'ADVANCE' || upper === 'ADVANCE_RECEIPT' || upper === 'CUSTOMER_ADVANCE_RECEIPT' || upper === 'ADV_RCPT') return 'ADV_RCPT';
    return upper;
  },

  supportsNextServiceDate(docType) {
    const canon = this._canonicalDocType(docType);
    return !['STOCK_ADJUSTMENT', 'OPENING_STOCK', 'RECEIVE_TRANSFER', 'PO', 'GRN', 'RCPT', 'ADV_RCPT'].includes(canon);
  },

  // 2. Default Facility List Provider
  getFacilities() {
    const plants = (window.DB && typeof window.DB.getActivePlants === 'function')
      ? window.DB.getActivePlants()
      : ((window.DB && typeof window.DB.getAll === 'function') ? window.DB.getAll('plants') : []);
    const active = plants.filter(p => !window.DB || typeof window.DB.isPlantActive !== 'function' || window.DB.isPlantActive(p.id, true));
    const mapped = active.map(p => ({
      id: p.id,
      code: (p.code || p.branch_code || p.id).toUpperCase(),
      name: p.name || `Facility ${p.id}`
    }));
    if (!mapped.some(m => m.id === 'ALL')) {
      mapped.unshift({ id: 'ALL', code: 'ALL', name: 'All Facilities' });
    }
    return mapped.length > 0 ? mapped : [
      { id: 'ALL', code: 'ALL', name: 'All Facilities' },
      { id: 'PLANT-01', code: 'MSC-01', name: 'Mauli Service Center - I' }
    ];
  },

  // 3. Data Retrieval
  getAllConfigs() {
    let list = (window.DB && typeof window.DB.getAll === 'function')
      ? (window.DB.getAll('document_print_configurations') || [])
      : [];

    const deletedIds = (window.DB && typeof window.DB.getDeletedDocPrintConfigIds === 'function')
      ? window.DB.getDeletedDocPrintConfigIds()
      : new Set();
    const deletedTypes = (window.DB && typeof window.DB.getDeletedDocPrintDocTypes === 'function')
      ? window.DB.getDeletedDocPrintDocTypes()
      : new Set();

    if (list.length === 0 && deletedIds.size === 0 && deletedTypes.size === 0 && typeof INITIAL_DATA !== 'undefined' && Array.isArray(INITIAL_DATA.document_print_configurations)) {
      list = JSON.parse(JSON.stringify(INITIAL_DATA.document_print_configurations));
      if (window.DB && typeof window.DB.upsert === 'function') {
        list.forEach(c => window.DB.upsert('document_print_configurations', c));
      }
    }

    const defaultProviders = [
      ['RCPT', () => this.getDefaultRcptConfig()],
      ['ADV_RCPT', () => this.getDefaultAdvanceRcptConfig()],
      ['GRN', () => this.getDefaultGRNConfig()],
      ['STOCK_ADJUSTMENT', () => this.getDefaultStockAdjustmentConfig()],
      ['OPENING_STOCK', () => this.getDefaultOpeningStockConfig()],
      ['TRANSFER', () => this.getDefaultTransferConfig()],
      ['RECEIVE_TRANSFER', () => this.getDefaultReceiveTransferConfig()]
    ];
    defaultProviders.forEach(([docType, buildFn]) => {
      if (deletedTypes.has(docType)) return;
      if (!list.some(c => c.document_type === docType)) {
        const defCfg = buildFn();
        if (deletedIds.has(defCfg.id)) return;
        list.push(defCfg);
        if (window.DB && typeof window.DB.upsert === 'function') {
          window.DB.upsert('document_print_configurations', defCfg);
        }
      }
    });

    // Auto-migrate / upgrade existing GRN configurations if they don't have all columns
    list.forEach(c => {
      if (c && c.document_type === 'GRN') {
        const hasFullCols = Array.isArray(c.columns_config) && c.columns_config.length >= 12 && c.columns_config.some(col => col.field === 'tax_amount' || col.field === 'gross_amount');
        if (!hasFullCols) {
          c.columns_config = this.getDefaultGRNColumns();
          if (!c.page_settings) c.page_settings = {};
          c.page_settings.orientation = 'landscape';
          c.page_settings.primary_color = c.page_settings.primary_color || '#16a34a';
          if (!c.header_config) {
            c.header_config = {};
          }
          if (!c.header_config.doc_title || c.header_config.doc_title === 'DOCUMENT') {
            c.header_config.doc_title = 'GOODS RECEIPT NOTE (GRN)';
          }
          if (window.DB && typeof window.DB.upsert === 'function') {
            window.DB.upsert('document_print_configurations', c);
          }
        }
      }
      if (c && c.document_type === 'STOCK_ADJUSTMENT') {
        if (!Array.isArray(c.columns_config) || c.columns_config.length < 8) {
          c.columns_config = this.getDefaultStockAdjustmentColumns();
          if (window.DB && typeof window.DB.upsert === 'function') {
            window.DB.upsert('document_print_configurations', c);
          }
        }
      }
      if (c && c.document_type === 'OPENING_STOCK') {
        if (!Array.isArray(c.columns_config) || c.columns_config.length < 8) {
          c.columns_config = this.getDefaultOpeningStockColumns();
          if (window.DB && typeof window.DB.upsert === 'function') {
            window.DB.upsert('document_print_configurations', c);
          }
        }
      }
      if (c && c.document_type === 'TRANSFER') {
        if (!Array.isArray(c.columns_config) || c.columns_config.length < 5) {
          c.columns_config = this.getDefaultTransferColumns();
          if (window.DB && typeof window.DB.upsert === 'function') {
            window.DB.upsert('document_print_configurations', c);
          }
        }
      }
      if (c && c.document_type === 'RECEIVE_TRANSFER') {
        if (!Array.isArray(c.columns_config) || c.columns_config.length < 7) {
          c.columns_config = this.getDefaultReceiveTransferColumns();
          if (window.DB && typeof window.DB.upsert === 'function') {
            window.DB.upsert('document_print_configurations', c);
          }
        }
      }
      if (c && c.document_type === 'GP' && !c._gp_financial_v2_migrated) {
        if (!c.body_config) c.body_config = {};
        c.body_config.show_bill_totals = true;
        c.body_config.show_discount = true;
        c.body_config.show_tax_breakup = true;
        c.body_config.show_payment_history = true;
        c.body_config.show_outstanding_details = true;
        c.body_config.show_amount_in_words = true;
        c.body_config.show_payment_mode = true;
        if (!c.footer_config) c.footer_config = {};
        if (c.footer_config.show_customer_sign === undefined) c.footer_config.show_customer_sign = true;
        if (c.footer_config.show_advisor_sign === undefined) c.footer_config.show_advisor_sign = true;
        if (c.footer_config.show_auth_sign === undefined) c.footer_config.show_auth_sign = true;
        c._gp_financial_v2_migrated = true;
        if (window.DB && typeof window.DB.upsert === 'function') {
          window.DB.upsert('document_print_configurations', c);
        }
      }
    });

    return list;
  },

  getDefaultStockAdjustmentColumns() {
    return [
      { field: 'sr_no', label: 'Sr.', visible: true, width: 4, align: 'center' },
      { field: 'description', label: 'Item Code & Description', visible: true, width: 26, align: 'left' },
      { field: 'batch_number', label: 'Batch #', visible: true, width: 12, align: 'left' },
      { field: 'book_qty', label: 'Book Qty', visible: true, width: 9, align: 'right' },
      { field: 'physical_qty', label: 'Count Qty', visible: true, width: 9, align: 'right' },
      { field: 'direction', label: 'Direction', visible: true, width: 10, align: 'center' },
      { field: 'qty', label: 'Adjust Qty', visible: true, width: 10, align: 'right' },
      { field: 'rate', label: 'Rate (₹)', visible: true, width: 9, align: 'right' },
      { field: 'total', label: 'Net Value (₹)', visible: true, width: 11, align: 'right' }
    ];
  },

  getDefaultStockAdjustmentConfig() {
    return {
      id: 'DPC-SA-STD',
      code: 'DPC-SA-001',
      name: 'Standard Stock Adjustment Voucher',
      facility_id: 'ALL',
      document_type: 'STOCK_ADJUSTMENT',
      version: '1.0',
      status: 'Published',
      effective_from: '2026-04-01',
      remarks: 'Official audited stock adjustment and valuation discrepancy voucher',
      created_by: 'Administrator',
      created_at: '2026-04-01T09:00:00Z',
      updated_by: 'Administrator',
      updated_at: '2026-04-01T09:00:00Z',
      page_settings: {
        page_size: 'A4',
        orientation: 'portrait',
        margin_top: 8,
        margin_bottom: 8,
        margin_left: 10,
        margin_right: 10,
        font_family: 'Inter, sans-serif',
        font_size: '11px',
        line_spacing: '1.3',
        primary_color: '#111827'
      },
      header_config: {
        doc_title: 'STOCK ADJUSTMENT VOUCHER',
        show_company_name: true,
        show_facility_name: true,
        show_facility_address: true,
        show_contact_number: true,
        show_email: true,
        show_gstin: true,
        logo_position: 'none',
        alignment: 'left',
        show_separator_border: true
      },
      body_config: {
        show_customer_name: false,
        show_customer_mobile: false,
        show_customer_cin: false,
        show_customer_address: false,
        show_vehicle_reg: false,
        show_vehicle_model: false,
        show_odometer: false,
        show_chassis: false,
        show_complaints: true,
        show_technician: false,
        show_advisor: true,
        show_delivery_date: false,
        show_tax_breakup: false,
        show_discount: false,
        show_amount_in_words: false,
        show_payment_mode: false
      },
      columns_config: this.getDefaultStockAdjustmentColumns(),
      footer_config: {
        terms_conditions: '1. Official Stock Adjustment record. 2. Any physical inventory variance exceeding threshold requires dual verification. 3. Approved adjustments are immediately reflected in inventory valuation.',
        customer_declaration: 'Mandatory audit remarks and root cause investigation notes recorded in system.',
        show_customer_sign: true,
        show_advisor_sign: true,
        show_tech_sign: false,
        show_auth_sign: true,
        thank_you_msg: 'Audit & Inventory Valuation Verified.',
        show_timestamp: true,
        show_page_number: true
      },
      conditional_rules: []
    };
  },

  getDefaultOpeningStockColumns() {
    return [
      { field: 'sr_no', label: '#', visible: true, width: 4, align: 'center' },
      { field: 'item_code', label: 'Item Code', visible: true, width: 13, align: 'left' },
      { field: 'description', label: 'Item Description', visible: true, width: 22, align: 'left' },
      { field: 'category', label: 'Category', visible: true, width: 11, align: 'left' },
      { field: 'bin_id', label: 'Bin Location', visible: true, width: 10, align: 'left' },
      { field: 'batch_number', label: 'Batch / Lot', visible: true, width: 10, align: 'left' },
      { field: 'qty', label: 'Qty', visible: true, width: 9, align: 'right' },
      { field: 'rate', label: 'Rate (₹)', visible: true, width: 9, align: 'right' },
      { field: 'total', label: 'Net Value (₹)', visible: true, width: 12, align: 'right' }
    ];
  },

  getDefaultOpeningStockConfig() {
    return {
      id: 'DPC-OB-STD',
      code: 'DPC-OB-001',
      name: 'Standard Opening Stock Voucher',
      facility_id: 'ALL',
      document_type: 'OPENING_STOCK',
      version: '1.0',
      status: 'Published',
      effective_from: '2026-04-01',
      remarks: 'Standard opening balance intake, migration and warehouse stock voucher',
      created_by: 'Administrator',
      created_at: '2026-04-01T09:00:00Z',
      updated_by: 'Administrator',
      updated_at: '2026-04-01T09:00:00Z',
      page_settings: {
        page_size: 'A4',
        orientation: 'portrait',
        margin_top: 8,
        margin_bottom: 8,
        margin_left: 10,
        margin_right: 10,
        font_family: 'Inter, sans-serif',
        font_size: '11px',
        line_spacing: '1.3',
        primary_color: '#0891b2'
      },
      header_config: {
        doc_title: 'OPENING STOCK VOUCHER',
        show_company_name: true,
        show_facility_name: true,
        show_facility_address: true,
        show_contact_number: true,
        show_email: true,
        show_gstin: true,
        logo_position: 'none',
        alignment: 'left',
        show_separator_border: true
      },
      body_config: {
        show_customer_name: false,
        show_customer_mobile: false,
        show_customer_cin: false,
        show_customer_address: false,
        show_vehicle_reg: false,
        show_vehicle_model: false,
        show_odometer: false,
        show_chassis: false,
        show_complaints: false,
        show_technician: false,
        show_advisor: true,
        show_delivery_date: false,
        show_tax_breakup: false,
        show_discount: false,
        show_amount_in_words: false,
        show_payment_mode: false
      },
      columns_config: this.getDefaultOpeningStockColumns(),
      footer_config: {
        terms_conditions: '1. Initial opening stock balances recorded for enterprise inventory tracking. 2. Any variance detected post-posting must be rectified via official Stock Adjustment Voucher.',
        customer_declaration: 'All listed opening balances have been physically verified and taken into inventory.',
        show_customer_sign: true,
        show_advisor_sign: true,
        show_tech_sign: false,
        show_auth_sign: true,
        thank_you_msg: 'Generated via ISCM Intelligent Supply Chain Management • Computer Generated Opening Stock Document',
        show_timestamp: true,
        show_page_number: true
      },
      conditional_rules: []
    };
  },

  getDefaultTransferColumns() {
    return [
      { field: 'sr_no', label: 'Sr.', visible: true, width: 5, align: 'center' },
      { field: 'item_code', label: 'Material Item', visible: true, width: 15, align: 'left' },
      { field: 'description', label: 'Description', visible: true, width: 32, align: 'left' },
      { field: 'batch_number', label: 'Batch / Lot #', visible: true, width: 14, align: 'center' },
      { field: 'qty', label: 'Dispatched Qty', visible: true, width: 12, align: 'right' },
      { field: 'uom', label: 'UOM', visible: true, width: 8, align: 'center' },
      { field: 'rate', label: 'Transfer Value (₹)', visible: true, width: 14, align: 'right' }
    ];
  },

  getDefaultTransferConfig() {
    return {
      id: 'DPC-TRF-STD',
      code: 'DPC-TRF-001',
      name: 'Standard Inter-Store Transfer Gate Pass',
      facility_id: 'ALL',
      document_type: 'TRANSFER',
      version: '1.0',
      status: 'Published',
      effective_from: '2026-04-01',
      remarks: 'Standard company-wide print layout for Inter-Facility Stock Transfers',
      created_by: 'Administrator',
      created_at: '2026-04-01T09:00:00Z',
      updated_by: 'Administrator',
      updated_at: '2026-04-01T09:00:00Z',
      page_settings: {
        page_size: 'A4',
        orientation: 'portrait',
        margin_top: 8,
        margin_bottom: 8,
        margin_left: 10,
        margin_right: 10,
        font_family: 'Inter, sans-serif',
        font_size: '11px',
        line_spacing: '1.3',
        primary_color: '#d97706'
      },
      header_config: {
        doc_title: 'INTER-STORE TRANSFER PASS',
        show_company_name: true,
        show_facility_name: true,
        show_facility_address: true,
        show_contact_number: true,
        show_email: true,
        show_gstin: true,
        logo_position: 'left',
        alignment: 'center',
        show_separator_border: true
      },
      body_config: {
        show_customer_name: true,
        show_customer_mobile: false,
        show_customer_cin: false,
        show_customer_address: true,
        show_vehicle_reg: true,
        show_vehicle_model: false,
        show_odometer: false,
        show_chassis: false,
        show_complaints: true,
        show_technician: false,
        show_advisor: true,
        show_delivery_date: true,
        show_tax_breakup: false,
        show_discount: false,
        show_amount_in_words: false,
        show_payment_mode: false
      },
      columns_config: this.getDefaultTransferColumns(),
      footer_config: {
        terms_conditions: '1. Official internal stock movement authorization. 2. Vehicle driver must surrender this pass upon reaching destination warehouse.',
        customer_declaration: 'Authorized inter-store material transfer under security seal.',
        show_customer_sign: true,
        show_advisor_sign: false,
        show_tech_sign: false,
        show_auth_sign: true,
        thank_you_msg: 'Transit Safe & Secure.',
        show_timestamp: true,
        show_page_number: true
      },
      conditional_rules: []
    };
  },

  getDefaultReceiveTransferColumns() {
    return [
      { field: 'sr_no', label: '#', visible: true, width: 4, align: 'center' },
      { field: 'item_code', label: 'Item Code', visible: true, width: 13, align: 'left' },
      { field: 'description', label: 'Item Description', visible: true, width: 27, align: 'left' },
      { field: 'batch_number', label: 'Batch / Lot', visible: true, width: 12, align: 'center' },
      { field: 'dispatched_qty', label: 'Dispatched Qty', visible: true, width: 11, align: 'right' },
      { field: 'qty', label: 'Accepted Qty', visible: true, width: 11, align: 'right' },
      { field: 'short_qty', label: 'Short Qty', visible: true, width: 8, align: 'right' },
      { field: 'damaged_qty', label: 'Damaged Qty', visible: true, width: 8, align: 'right' },
      { field: 'uom', label: 'UOM', visible: true, width: 6, align: 'center' }
    ];
  },

  getDefaultReceiveTransferConfig() {
    return {
      id: 'DPC-STR-STD',
      code: 'DPC-STR-001',
      name: 'Standard Stock Transfer Receipt Voucher',
      facility_id: 'ALL',
      document_type: 'RECEIVE_TRANSFER',
      version: '1.0',
      status: 'Published',
      effective_from: '2026-04-01',
      remarks: 'Destination Store Stock Inward & Verification Receipt Note',
      created_by: 'Administrator',
      created_at: '2026-04-01T09:00:00Z',
      updated_by: 'Administrator',
      updated_at: '2026-04-01T09:00:00Z',
      page_settings: {
        page_size: 'A4',
        orientation: 'portrait',
        margin_top: 8,
        margin_bottom: 8,
        margin_left: 10,
        margin_right: 10,
        font_family: 'Inter, sans-serif',
        font_size: '11px',
        line_spacing: '1.3',
        primary_color: '#059669'
      },
      header_config: {
        doc_title: 'STOCK TRANSFER RECEIPT VOUCHER',
        show_company_name: true,
        show_facility_name: true,
        show_facility_address: true,
        show_contact_number: true,
        show_email: true,
        show_gstin: true,
        logo_position: 'none',
        alignment: 'left',
        show_separator_border: true
      },
      body_config: {
        show_customer_name: false,
        show_customer_mobile: false,
        show_customer_cin: false,
        show_customer_address: false,
        show_vehicle_reg: true,
        show_vehicle_model: false,
        show_odometer: false,
        show_chassis: false,
        show_complaints: true,
        show_technician: false,
        show_advisor: true,
        show_delivery_date: false,
        show_tax_breakup: false,
        show_discount: false,
        show_amount_in_words: false,
        show_payment_mode: false
      },
      columns_config: this.getDefaultReceiveTransferColumns(),
      footer_config: {
        terms_conditions: '1. Material received and physically verified against transfer dispatch advice. 2. Shortage or transit damage noted hereon for inventory discrepancy reconciliation.',
        customer_declaration: 'Authorized inward store verification and inventory acceptance.',
        show_customer_sign: true,
        show_advisor_sign: true,
        show_tech_sign: false,
        show_auth_sign: true,
        thank_you_msg: 'Stock Inward & Transfer Receipt Confirmed.',
        show_timestamp: true,
        show_page_number: true
      },
      conditional_rules: []
    };
  },

  getDefaultGRNColumns() {
    return [
      { field: 'sr_no', label: 'Sr.', visible: true, width: 3, align: 'center' },
      { field: 'item_code', label: 'Item Code', visible: true, width: 8, align: 'left' },
      { field: 'description', label: 'Description', visible: true, width: 14, align: 'left' },
      { field: 'batch_number', label: 'Batch / Lot #', visible: true, width: 8, align: 'center' },
      { field: 'qty', label: 'Received Qty', visible: true, width: 6, align: 'right' },
      { field: 'uom', label: 'UOM', visible: true, width: 4, align: 'center' },
      { field: 'unit_price', label: 'Unit Price (₹)', visible: true, width: 7, align: 'right' },
      { field: 'gross_amount', label: 'Gross Amount (₹)', visible: true, width: 7, align: 'right' },
      { field: 'discount_amount', label: 'Discount Amount (₹)', visible: true, width: 6, align: 'right' },
      { field: 'tax_rate', label: 'GST %', visible: true, width: 5, align: 'center' },
      { field: 'taxable_amount', label: 'Taxable Amount (₹)', visible: true, width: 7, align: 'right' },
      { field: 'tax_amount', label: 'Tax Amount (₹)', visible: true, width: 7, align: 'right' },
      { field: 'net_amount', label: 'Net Amount (₹)', visible: true, width: 8, align: 'right' },
      { field: 'mfg_date', label: 'Mfg Date', visible: true, width: 5, align: 'center' },
      { field: 'expiry_date', label: 'Expiry Date', visible: true, width: 5, align: 'center' }
    ];
  },

  getDefaultGRNConfig() {
    return {
      id: 'DPC-GRN-STD',
      code: 'DPC-GRN-001',
      name: 'Standard Goods Receipt Note (GRN)',
      facility_id: 'ALL',
      document_type: 'GRN',
      version: '1.0',
      status: 'Published',
      effective_from: '2026-04-01',
      remarks: 'Standard company-wide print layout for Warehouse Goods Receipt Notes',
      created_by: 'Administrator',
      created_at: '2026-04-01T09:00:00Z',
      updated_by: 'Administrator',
      updated_at: '2026-04-01T09:00:00Z',
      page_settings: {
        page_size: 'A4',
        orientation: 'landscape',
        margin_top: 8,
        margin_bottom: 8,
        margin_left: 8,
        margin_right: 8,
        font_family: 'Inter, sans-serif',
        font_size: '10.5px',
        line_spacing: '1.25',
        primary_color: '#16a34a'
      },
      header_config: {
        doc_title: 'GOODS RECEIPT NOTE (GRN)',
        show_company_name: true,
        show_facility_name: true,
        show_facility_address: true,
        show_contact_number: true,
        show_email: true,
        show_gstin: true,
        logo_position: 'left',
        alignment: 'center',
        show_separator_border: true
      },
      body_config: {
        show_customer_name: true,
        show_customer_mobile: true,
        show_customer_cin: false,
        show_customer_address: true,
        show_vehicle_reg: false,
        show_vehicle_model: false,
        show_odometer: false,
        show_chassis: false,
        show_complaints: false,
        show_technician: false,
        show_advisor: true,
        show_delivery_date: true,
        show_tax_breakup: true,
        show_discount: true,
        show_amount_in_words: true,
        show_payment_mode: false
      },
      columns_config: this.getDefaultGRNColumns(),
      footer_config: {
        terms_conditions: '1. Material received subject to QA visual inspection and physical count. 2. Stock recorded in receiving warehouse inventory. 3. Discrepancies if any must be notified within 24 hours.',
        customer_declaration: 'Material inward receipt verified, inspected, and posted by Authorized Warehouse Officer.',
        show_customer_sign: false,
        show_advisor_sign: false,
        show_tech_sign: false,
        show_auth_sign: true,
        thank_you_msg: 'Warehouse Material Inward & Stock Receipt Acknowledged.',
        show_timestamp: true,
        show_page_number: true
      },
      conditional_rules: []
    };
  },

  getDefaultRcptConfig() {
    return {
      id: 'DPC-RCPT-STD',
      code: 'DPC-RCPT-001',
      name: 'Official Payment Receipt',
      facility_id: 'ALL',
      document_type: 'RCPT',
      version: '1.0',
      status: 'Published',
      effective_from: '2026-04-01',
      remarks: 'Standard customer payment receipt, settlement voucher and balance breakdown',
      created_by: 'Administrator',
      created_at: '2026-04-01T09:00:00Z',
      updated_by: 'Administrator',
      updated_at: '2026-04-01T09:00:00Z',
      page_settings: {
        page_size: 'A4',
        orientation: 'portrait',
        margin_top: 8,
        margin_bottom: 8,
        margin_left: 10,
        margin_right: 10,
        font_family: 'Inter, sans-serif',
        font_size: '11px',
        line_spacing: '1.3',
        primary_color: '#059669'
      },
      header_config: {
        doc_title: 'PAYMENT RECEIPT',
        show_company_name: true,
        show_facility_name: true,
        show_facility_address: true,
        show_contact_number: true,
        show_email: true,
        show_gstin: true,
        logo_position: 'left',
        alignment: 'center',
        show_separator_border: true
      },
      body_config: {
        show_customer_name: true,
        show_customer_mobile: true,
        show_customer_cin: true,
        show_customer_address: true,
        show_vehicle_reg: true,
        show_vehicle_model: true,
        show_odometer: true,
        show_chassis: true,
        show_complaints: false,
        show_technician: false,
        show_advisor: true,
        show_delivery_date: false,
        show_tax_breakup: false,
        show_discount: false,
        show_amount_in_words: true,
        show_payment_mode: true
      },
      columns_config: [
        { field: 'sr_no', label: 'Sr.', visible: true, width: 8, align: 'center' },
        { field: 'description', label: 'Particulars / Reference Details', visible: true, width: 44, align: 'left' },
        { field: 'payment_mode', label: 'Payment Mode', visible: true, width: 20, align: 'center' },
        { field: 'total', label: 'Amount (₹)', visible: true, width: 28, align: 'right' }
      ],
      footer_config: {
        terms_conditions: '1. Payment received against stated invoice number. 2. Cheque / Digital payments are subject to bank realization. 3. Retain this receipt for vehicle handover and gate pass clearance.',
        customer_declaration: 'I acknowledge the payment towards service and spare components as indicated above.',
        show_customer_sign: true,
        show_advisor_sign: true,
        show_tech_sign: false,
        show_auth_sign: true,
        thank_you_msg: 'Thank you for your payment! Drive safe.',
        show_timestamp: true,
        show_page_number: true
      },
      conditional_rules: []
    };
  },

  getDefaultAdvanceRcptConfig() {
    return {
      id: 'DPC-ADV-STD',
      code: 'DPC-ADV-001',
      name: 'Official Customer Advance Receipt',
      facility_id: 'ALL',
      document_type: 'ADV_RCPT',
      version: '1.0',
      status: 'Published',
      effective_from: '2026-04-01',
      remarks: 'Standard customer advance collection receipt, available balance and adjustment terms',
      created_by: 'Administrator',
      created_at: '2026-04-01T09:00:00Z',
      updated_by: 'Administrator',
      updated_at: '2026-04-01T09:00:00Z',
      page_settings: {
        page_size: 'A4',
        orientation: 'portrait',
        margin_top: 8,
        margin_bottom: 8,
        margin_left: 10,
        margin_right: 10,
        font_family: 'Inter, sans-serif',
        font_size: '11px',
        line_spacing: '1.3',
        primary_color: '#10b981'
      },
      header_config: {
        doc_title: 'CUSTOMER ADVANCE RECEIPT',
        show_company_name: true,
        show_facility_name: true,
        show_facility_address: true,
        show_contact_number: true,
        show_email: true,
        show_gstin: false,
        logo_position: 'left',
        alignment: 'left',
        show_separator_border: true
      },
      body_config: {
        show_customer_name: true,
        show_customer_mobile: true,
        show_customer_cin: true,
        show_customer_address: false,
        show_vehicle_reg: true,
        show_vehicle_model: true,
        show_odometer: false,
        show_chassis: false,
        show_complaints: false,
        show_technician: false,
        show_advisor: true,
        show_delivery_date: false,
        show_tax_breakup: false,
        show_discount: false,
        show_amount_in_words: true,
        show_payment_mode: true
      },
      columns_config: [
        { field: 'sr_no', label: 'Sr.', visible: true, width: 8, align: 'center' },
        { field: 'description', label: 'Particulars / Reference Details', visible: true, width: 46, align: 'left' },
        { field: 'payment_mode', label: 'Payment Mode', visible: true, width: 22, align: 'center' },
        { field: 'total', label: 'Amount (₹)', visible: true, width: 24, align: 'right' }
      ],
      footer_config: {
        terms_conditions: '1. This advance receipt is adjustable against valid service or spare part invoices for the customer. 2. Excess unadjusted advance balance is refundable per workshop refund policy. 3. Please present this receipt number at the time of final billing.',
        customer_declaration: 'I acknowledge payment of the customer advance amount indicated above towards workshop services / spare parts.',
        show_customer_sign: true,
        show_advisor_sign: true,
        show_tech_sign: false,
        show_auth_sign: true,
        thank_you_msg: 'Thank you for your advance payment!',
        show_timestamp: true,
        show_page_number: true
      },
      conditional_rules: []
    };
  },

  getAllAuditLogs() {
    let list = (window.DB && typeof window.DB.getAll === 'function')
      ? (window.DB.getAll('document_print_audit_logs') || [])
      : [];
    if (list.length === 0 && typeof INITIAL_DATA !== 'undefined' && Array.isArray(INITIAL_DATA.document_print_audit_logs)) {
      list = JSON.parse(JSON.stringify(INITIAL_DATA.document_print_audit_logs));
      if (window.DB && typeof window.DB.upsert === 'function') {
        list.forEach(a => window.DB.upsert('document_print_audit_logs', a));
      }
    }
    return list;
  },

  getAllVersions() {
    let list = (window.DB && typeof window.DB.getAll === 'function')
      ? (window.DB.getAll('document_print_template_versions') || [])
      : [];
    return list;
  },

  // 4. Main Rendering Methods
  render(container) {
    if (!container) container = document.getElementById('view-container');
    if (!container) return;

    const pageTopBar = document.getElementById('page-top-bar') || (document.querySelector && document.querySelector('.page-top-bar'));
    if (pageTopBar) pageTopBar.style.display = 'none';

    container.innerHTML = this.renderContentCard();
  },

  renderTab(container) {
    if (!container) container = document.getElementById('org-location-tab-content');
    return this.renderContentCard();
  },

  renderContentCard() {
    return `
      <div class="content-card" id="doc-print-config-wrapper" style="font-family: var(--font-sans, 'Inter', sans-serif);">
        
        <!-- Header Banner: Title, Upper Filters & Action Buttons -->
        ${this.renderHeaderWithFilters()}

        <!-- Data Table Container -->
        <div id="doc-print-config-table-container">
          ${this.renderTableContent()}
        </div>
      </div>
    `;
  },

  renderHeaderWithFilters() {
    const facilities = this.getFacilities();

    return `
      <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; border-bottom: 1px solid var(--border-subtle); padding: 8px 12px; margin-bottom: 10px;">
        <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
          <span style="font-size: 16px;">🖨️</span>
          <h2 style="font-size: 15px; font-weight: 700; color: var(--text-primary); margin: 0; white-space: nowrap;">
            Document Print Configuration Master
          </h2>
        </div>

        <!-- Upper Side Filters -->
        <div id="doc-print-config-filters" style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
          <!-- Search input -->
          <div style="position: relative; width: 190px; flex-shrink: 0;">
            <input 
              type="text" 
              class="form-control form-control-sm"
              placeholder="Search name, remarks..."
              value="${this.escapeHtml(this.searchTerm)}"
              oninput="window.DocPrintConfigModule.setSearch(this.value)"
              style="padding-left: 30px !important; padding-right: 26px !important; width: 100%; height: 28px; font-size: 11px;"
            />
            <span style="position: absolute; left: 8px; top: 50%; transform: translateY(-50%); font-size: 11px; color: var(--text-muted); pointer-events: none;">🔍</span>
            ${this.searchTerm ? `
              <button type="button" onclick="window.DocPrintConfigModule.setSearch('')" style="position: absolute; right: 6px; top: 50%; transform: translateY(-50%); background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 12px;">&times;</button>
            ` : ''}
          </div>

          <!-- Facility Filter -->
          <select id="dpc-facility-filter" class="form-control form-control-sm" onchange="window.DocPrintConfigModule.setFacilityFilter(this.value)" style="width: 155px; height: 28px; font-size: 11px; flex-shrink: 0;">
            <option value="ALL" ${this.facilityFilter === 'ALL' ? 'selected' : ''}>🏢 All Facilities</option>
            ${facilities.filter(f => f.id !== 'ALL').map(f => `
              <option value="${f.id}" ${this.facilityFilter === f.id ? 'selected' : ''}>📍 ${this.escapeHtml(f.name)}</option>
            `).join('')}
          </select>

          <!-- Document Type Filter -->
          <select class="form-control form-control-sm" onchange="window.DocPrintConfigModule.setDocTypeFilter(this.value)" style="width: 150px; height: 28px; font-size: 11px; flex-shrink: 0;">
            <option value="ALL" ${this.docTypeFilter === 'ALL' ? 'selected' : ''}>📑 All Document Types</option>
            ${this.DOC_TYPES.map(d => `
              <option value="${d.code}" ${this.docTypeFilter === d.code ? 'selected' : ''}>${d.icon} ${d.name}</option>
            `).join('')}
          </select>

          <!-- Status Filter -->
          <select class="form-control form-control-sm" onchange="window.DocPrintConfigModule.setStatusFilter(this.value)" style="width: 110px; height: 28px; font-size: 11px; flex-shrink: 0;">
            <option value="ALL" ${this.statusFilter === 'ALL' ? 'selected' : ''}>All Statuses</option>
            <option value="Published" ${this.statusFilter === 'Published' ? 'selected' : ''}>Published</option>
            <option value="Draft" ${this.statusFilter === 'Draft' ? 'selected' : ''}>Draft</option>
            <option value="Pending Approval" ${this.statusFilter === 'Pending Approval' ? 'selected' : ''}>Pending Approval</option>
            <option value="Inactive" ${this.statusFilter === 'Inactive' ? 'selected' : ''}>Inactive</option>
          </select>

          ${(this.searchTerm || this.facilityFilter !== 'ALL' || this.docTypeFilter !== 'ALL' || this.statusFilter !== 'ALL') ? `
            <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.resetFilters()" title="Reset all search & filter controls" style="height: 28px; font-size: 11px; line-height: 1; padding: 0 8px;">
              Clear
            </button>
          ` : ''}
        </div>

        <!-- Action Buttons -->
        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; flex-shrink: 0;">
          <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.showCopyModal()" title="Clone an existing configuration" style="height: 28px; font-size: 11px; padding: 0 8px;">
            📋 Copy Template
          </button>
          <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.showAuditTrailModal()" title="View system audit trail" style="height: 28px; font-size: 11px; padding: 0 8px;">
            📜 Audit Trail
          </button>
          <button class="btn btn-primary btn-sm" onclick="window.DocPrintConfigModule.showCreateModal()" style="font-weight: 600; height: 28px; font-size: 11px; padding: 0 10px;">
            + Create Configuration
          </button>
        </div>
      </div>
    `;
  },

  renderToolbar() {
    return '';
  },

  renderTableContent() {
    const allConfigs = this.getAllConfigs();
    const facilities = this.getFacilities();

    // Filter configs
    let filtered = allConfigs.filter(c => {
      if (this.docTypeFilter !== 'ALL' && c.document_type !== this.docTypeFilter) return false;
      if (this.facilityFilter !== 'ALL') {
        const appFacs = this.getApplicableFacilities(c);
        const isGlobalAll = c.facility_id === 'ALL' || appFacs.includes('ALL');
        if (isGlobalAll || !appFacs.includes(this.facilityFilter)) return false;
      }
      if (this.statusFilter !== 'ALL' && c.status !== this.statusFilter) return false;
      if (this.searchTerm) {
        const q = this.searchTerm.toLowerCase();
        const facObj = facilities.find(f => f.id === c.facility_id);
        const facName = facObj ? facObj.name.toLowerCase() : '';
        const docObj = this.DOC_TYPES.find(d => d.code === c.document_type);
        const docName = docObj ? docObj.name.toLowerCase() : '';
        const match = (c.code && c.code.toLowerCase().includes(q)) ||
                      (c.name && c.name.toLowerCase().includes(q)) ||
                      (c.remarks && c.remarks.toLowerCase().includes(q)) ||
                      facName.includes(q) ||
                      docName.includes(q);
        if (!match) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      return `
        <div style="text-align: center; padding: 48px 16px; border: 1px dashed var(--border-subtle); border-radius: var(--radius-md, 8px); background: rgba(0,0,0,0.01);">
          <div style="font-size: 32px; margin-bottom: 8px;">🖨️</div>
          <h4 style="font-size: 15px; font-weight: 600; color: var(--text-primary); margin: 0 0 6px 0;">No Print Configurations Found</h4>
          <p style="font-size: 12.5px; color: var(--text-muted); max-width: 440px; margin: 0 auto 16px auto;">
            No templates match your selected filters. Create a new print configuration or reset filters to display existing templates.
          </p>
          <div style="display: flex; gap: 8px; justify-content: center;">
            <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.resetFilters()">Clear Filters</button>
            <button class="btn btn-primary btn-sm" onclick="window.DocPrintConfigModule.showCreateModal()">+ Create Configuration</button>
          </div>
        </div>
      `;
    }

    const pagedConfigs = (typeof window !== 'undefined' && window.PaginationHelper)
      ? window.PaginationHelper.paginate(filtered, 'docPrintConfig')
      : { items: filtered.slice((this.currentPage - 1) * this.pageSize, this.currentPage * this.pageSize), totalRecords: filtered.length, currentPage: this.currentPage, pageSize: this.pageSize };

    const paginated = pagedConfigs.items;
    const startIndex = (pagedConfigs.currentPage - 1) * pagedConfigs.pageSize;

    return `
      <div class="table-responsive" style="border: 1px solid var(--border-subtle); border-radius: var(--radius-md, 6px); overflow: hidden;">
        <table class="data-table" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
          <thead style="background: var(--bg-surface-secondary, #f8fafc); border-bottom: 1px solid var(--border-subtle);">
            <tr>
              <th style="padding: 6px 8px; width: 36px; text-align: center; font-size: 11px;">Sr.</th>
              <th style="padding: 6px 10px; text-align: left; font-size: 11px;">Name</th>
              <th style="padding: 6px 10px; text-align: left; font-size: 11px;">Facility Applicability</th>
              <th style="padding: 6px 10px; text-align: left; font-size: 11px;">Document Type</th>
              <th style="padding: 6px 8px; text-align: center; width: 65px; font-size: 11px;">Version</th>
              <th style="padding: 6px 8px; text-align: center; width: 90px; font-size: 11px;">Status</th>
              <th style="padding: 6px 8px; text-align: left; width: 95px; font-size: 11px;">Effective From</th>
              <th style="padding: 6px 8px; text-align: left; width: 110px; font-size: 11px;">Last Modified</th>
              <th style="padding: 6px 10px; text-align: right; width: 270px; font-size: 11px;">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${paginated.map((cfg, idx) => {
              const srNo = startIndex + idx + 1;
              const docTypeObj = this.DOC_TYPES.find(d => d.code === cfg.document_type) || { name: cfg.document_type, color: '#64748b', icon: '📄' };
              const appFacs = this.getApplicableFacilities(cfg);
              const isGlobal = appFacs.includes('ALL');
              let facilityLabel = '';
              if (isGlobal) {
                facilityLabel = '🏢 All Facilities';
              } else if (appFacs.length === 1) {
                const facObj = facilities.find(f => f.id === appFacs[0]);
                facilityLabel = facObj ? `📍 ${facObj.name}` : `📍 Facility ${appFacs[0]}`;
              } else {
                facilityLabel = `🏢 ${appFacs.length} Facilities (${appFacs.map(id => {
                  const f = facilities.find(x => x.id === id);
                  return f ? (f.code || f.name) : id;
                }).join(', ')})`;
              }

              let statusBadge = '';
              if (cfg.status === 'Published') {
                statusBadge = `<span style="background: rgba(5, 150, 105, 0.12); color: #059669; border: 1px solid rgba(5, 150, 105, 0.3); padding: 1px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 600;">Published</span>`;
              } else if (cfg.status === 'Draft') {
                statusBadge = `<span style="background: rgba(217, 119, 6, 0.12); color: #d97706; border: 1px solid rgba(217, 119, 6, 0.3); padding: 1px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 600;">Draft</span>`;
              } else if (cfg.status === 'Pending Approval') {
                statusBadge = `<span style="background: rgba(37, 99, 235, 0.12); color: #2563eb; border: 1px solid rgba(37, 99, 235, 0.3); padding: 1px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 600;">Pending</span>`;
              } else {
                statusBadge = `<span style="background: rgba(100, 116, 139, 0.12); color: #64748b; border: 1px solid rgba(100, 116, 139, 0.3); padding: 1px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 600;">Inactive</span>`;
              }

              const canDelete = this.canDeleteConfiguration(cfg);

              return `
                <tr style="border-bottom: 1px solid var(--border-subtle); transition: background 0.15s ease;">
                  <td style="padding: 6px 8px; text-align: center; color: var(--text-muted); font-size: 11px;">${srNo}</td>
                  <td style="padding: 6px 10px;">
                    <div style="font-weight: 600; color: var(--text-primary); font-size: 12px;">${this.escapeHtml(cfg.name)}</div>
                  </td>
                  <td style="padding: 6px 10px;">
                    <div style="font-weight: 500; color: var(--text-secondary); font-size: 11.5px;">${facilityLabel}</div>
                  </td>
                  <td style="padding: 6px 10px;">
                    <div style="display: inline-flex; align-items: center; gap: 4px; background: rgba(0,0,0,0.03); border: 1px solid var(--border-subtle); padding: 2px 6px; border-radius: 4px; font-size: 11px;">
                      <span>${docTypeObj.icon}</span>
                      <span style="font-weight: 600; color: ${docTypeObj.color};">${docTypeObj.name}</span>
                    </div>
                  </td>
                  <td style="padding: 6px 8px; text-align: center;">
                    <span style="font-family: monospace; font-weight: 600; font-size: 11px; color: var(--text-secondary);">v${cfg.version || '1.0'}</span>
                  </td>
                  <td style="padding: 6px 8px; text-align: center;">
                    ${statusBadge}
                  </td>
                  <td style="padding: 6px 8px; font-size: 11px; color: var(--text-secondary);">
                    ${cfg.effective_from || 'Immediate'}
                  </td>
                  <td style="padding: 6px 8px; font-size: 10.5px; color: var(--text-muted); line-height: 1.2;">
                    <div>${this.escapeHtml(cfg.updated_by || 'System Admin')}</div>
                    <div>${cfg.updated_at ? (window.formatDate ? window.formatDate(cfg.updated_at) : String(cfg.updated_at).split('T')[0]) : '28-10-2026'}</div>
                  </td>
                  <td style="padding: 6px 10px; text-align: right;">
                    <div style="display: inline-flex; gap: 4px; align-items: center; justify-content: flex-end;">
                      <button 
                        class="btn btn-outline btn-sm" 
                        onclick="window.DocPrintConfigModule.showDesignerModal('${cfg.id}')"
                        title="Configure layout & field designer"
                      >
                        Configure
                      </button>

                      <button 
                        class="btn btn-icon btn-sm" 
                        onclick="window.DocPrintConfigModule.showPreviewModal('${cfg.id}')"
                        title="Preview & test print"
                      >
                        ${window.AppIcons ? window.AppIcons.svgView : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>'}
                      </button>

                      <button 
                        class="btn btn-icon btn-sm" 
                        onclick="window.DocPrintConfigModule.showVersionHistoryModal('${cfg.id}')"
                        title="Version history & restore"
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                      </button>

                      ${cfg.status !== 'Published' ? `
                        <button 
                          class="btn btn-primary btn-sm" 
                          style="padding: 2px 6px; font-size: 10.5px; height: 26px; font-weight: 600; background: #059669; border-color: #059669;"
                          onclick="window.DocPrintConfigModule.publishConfiguration('${cfg.id}')"
                          title="Publish this template for live printing"
                        >
                          🚀 Publish
                        </button>
                      ` : ''}
                      ${cfg.status !== 'Inactive' ? `
                        <button 
                          class="btn btn-icon btn-sm" 
                          style="color: #f59e0b;"
                          onclick="window.DocPrintConfigModule.toggleStatus('${cfg.id}')"
                          title="Deactivate template"
                        >
                          ${window.AppIcons ? window.AppIcons.svgLock(true) : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>'}
                        </button>
                      ` : `
                        <button 
                          class="btn btn-icon btn-sm" 
                          style="color: #059669;"
                          onclick="window.DocPrintConfigModule.toggleStatus('${cfg.id}')"
                          title="Reactivate template"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path></svg>
                        </button>
                      `}

                      <button 
                        class="btn btn-icon btn-sm" 
                        style="color: ${canDelete ? '#ef4444' : 'var(--text-muted)'}; ${canDelete ? '' : 'opacity: 0.45; cursor: not-allowed;'}"
                        ${canDelete ? `onclick="window.DocPrintConfigModule.confirmDelete('${cfg.id}')"` : `disabled title="Access Denied: Delete permission required"`}
                        title="${canDelete ? 'Delete configuration' : 'Access Denied: Delete permission required'}"
                      >
                        ${window.AppIcons ? window.AppIcons.svgDelete : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>'}
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>

      <!-- Pagination Footer -->
      ${(typeof window !== 'undefined' && window.PaginationHelper) ? window.PaginationHelper.render({
        totalRecords: filtered.length,
        currentPage: pagedConfigs.currentPage,
        pageSize: pagedConfigs.pageSize,
        onPageChange: 'window.DocPrintConfigModule.setPage(%p%)',
        onPageSizeChange: 'window.DocPrintConfigModule.setPageSize(%s%)'
      }) : ''}
    `;
  },

  // 5. State Setters
  setSearch(val) {
    this.searchTerm = val || '';
    this.currentPage = 1;
    if (typeof window !== 'undefined' && window.PaginationHelper) {
      window.PaginationHelper.reset('docPrintConfig');
    }
    this.refreshTable();
  },

  setFacilityFilter(val) {
    this.facilityFilter = val || 'ALL';
    this.currentPage = 1;
    if (typeof window !== 'undefined' && window.PaginationHelper) {
      window.PaginationHelper.reset('docPrintConfig');
    }
    const sel = (typeof document !== 'undefined') ? document.getElementById('dpc-facility-filter') : null;
    if (sel) sel.value = this.facilityFilter;
    this.refreshTable();
  },

  setDocTypeFilter(val) {
    this.docTypeFilter = val || 'ALL';
    this.currentPage = 1;
    if (typeof window !== 'undefined' && window.PaginationHelper) {
      window.PaginationHelper.reset('docPrintConfig');
    }
    this.refreshTable();
  },

  setStatusFilter(val) {
    this.statusFilter = val || 'ALL';
    this.currentPage = 1;
    if (typeof window !== 'undefined' && window.PaginationHelper) {
      window.PaginationHelper.reset('docPrintConfig');
    }
    this.refreshTable();
  },

  resetFilters() {
    this.searchTerm = '';
    this.facilityFilter = 'ALL';
    this.docTypeFilter = 'ALL';
    this.statusFilter = 'ALL';
    this.currentPage = 1;
    if (typeof window !== 'undefined' && window.PaginationHelper) {
      window.PaginationHelper.reset('docPrintConfig');
    }
    this.render();
  },

  setPage(page) {
    if (typeof window !== 'undefined' && window.PaginationHelper) {
      window.PaginationHelper.setPage('docPrintConfig', page);
      this.currentPage = window.PaginationHelper.getState('docPrintConfig').currentPage;
    } else {
      this.currentPage = page;
    }
    this.refreshTable();
  },

  setPageSize(size) {
    if (typeof window !== 'undefined' && window.PaginationHelper) {
      window.PaginationHelper.setPageSize('docPrintConfig', size);
      this.pageSize = window.PaginationHelper.getState('docPrintConfig').pageSize;
      this.currentPage = window.PaginationHelper.getState('docPrintConfig').currentPage;
    } else {
      this.pageSize = size;
      this.currentPage = 1;
    }
    this.refreshTable();
  },

  refreshTable() {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('doc-print-config-table-container');
    if (container) {
      container.innerHTML = this.renderTableContent();
    } else {
      this.render();
    }
  },

  // 6. Create Configuration Modal (BRD 8.2)
  showCreateModal(copyFromId = null, isCopyMode = false) {
    const facilities = this.getFacilities();
    const allConfigs = this.getAllConfigs();
    const sourceConfig = copyFromId ? allConfigs.find(c => c.id === copyFromId) : null;
    const activeDocFilter = (this.docTypeFilter && this.docTypeFilter !== 'ALL') ? this.docTypeFilter : 'JC';
    const defaultDocType = sourceConfig ? sourceConfig.document_type : activeDocFilter;
    const defaultFacilityId = sourceConfig
      ? (sourceConfig.facility_id || 'ALL')
      : ((this.facilityFilter && this.facilityFilter !== 'ALL') ? this.facilityFilter : 'ALL');
    const autoCode = this.generateNextConfigCode(defaultDocType);

    const modalHtml = `
      <div class="modal-backdrop" id="doc-print-create-modal" onclick="if(event.target===this) window.DocPrintConfigModule.closeModal('doc-print-create-modal')" style="display: flex; position: fixed; inset: 0; background: rgba(0,0,0,0.65); z-index: 1050; align-items: center; justify-content: center; padding: 16px;">
        <div class="modal-dialog" style="background: var(--bg-surface, #ffffff); border: 1px solid var(--border-medium); border-radius: var(--radius-lg, 10px); width: 100%; max-width: 600px; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.4); max-height: 90vh; overflow-y: auto;">
          <div style="padding: 16px 20px; border-bottom: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 18px;">${sourceConfig ? '📋' : '➕'}</span>
              <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: var(--text-primary);">
                ${sourceConfig ? 'Copy Print Configuration' : 'Create New Document Print Configuration'}
              </h3>
            </div>
            <button type="button" onclick="window.DocPrintConfigModule.closeModal('doc-print-create-modal')" style="background: none; border: none; font-size: 18px; color: var(--text-muted); cursor: pointer;">&times;</button>
          </div>

          <form id="doc-print-create-form" onsubmit="window.DocPrintConfigModule.handleCreateSubmit(event)" style="padding: 20px;">
            <input type="hidden" id="doc-print-copy-from-id" name="copy_from_id" value="${sourceConfig ? sourceConfig.id : ''}" />

            ${isCopyMode && allConfigs.length > 0 ? `
              <div style="margin-bottom: 14px;">
                <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                  Source Configuration to Copy From <span style="color: var(--color-danger);">*</span>
                </label>
                <select id="doc-print-copy-source" class="form-control" onchange="window.DocPrintConfigModule.handleCopySourceChange(this.value)">
                  ${allConfigs.map(c => {
                    const dt = this.DOC_TYPES.find(d => d.code === this._canonicalDocType(c.document_type));
                    return `<option value="${c.id}" ${sourceConfig && sourceConfig.id === c.id ? 'selected' : ''}>${this.escapeHtml(c.name)} (${this.escapeHtml(c.code)} — ${dt ? dt.name : c.document_type})</option>`;
                  }).join('')}
                </select>
              </div>
            ` : ''}

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px;">
              <div>
                <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                  Document Type <span style="color: var(--color-danger);">*</span>
                </label>
                <select 
                  id="doc-print-create-doctype-select"
                  name="document_type" 
                  class="form-control" 
                  required
                  onchange="window.DocPrintConfigModule.handleDocTypeChangeInCreate(this.value)"
                  ${sourceConfig ? 'disabled' : ''}
                >
                  ${this.DOC_TYPES.map(d => `
                    <option value="${d.code}" ${d.code === defaultDocType ? 'selected' : ''}>${d.icon} ${d.name} (${d.code})</option>
                  `).join('')}
                </select>
                ${sourceConfig ? `<input type="hidden" id="doc-print-create-doctype-hidden" name="document_type" value="${sourceConfig.document_type}" />` : ''}
              </div>

              <div>
                <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                  Target Facility <span style="color: var(--color-danger);">*</span>
                </label>
                <select id="doc-print-create-facility" name="facility_id" class="form-control" onchange="window.DocPrintConfigModule.updateCreateConflictState()" required>
                  ${facilities.map(f => `
                    <option value="${f.id}" ${defaultFacilityId === f.id ? 'selected' : ''}>
                      ${f.id === 'ALL' ? '🏢 All Facilities (Company-wide Default)' : `📍 ${f.name}`}
                    </option>
                  `).join('')}
                </select>
              </div>
            </div>

            <div id="doc-print-create-conflict-alert" style="display: none; margin-bottom: 14px; padding: 9px 12px; border-radius: 6px; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.35); color: #ef4444; font-size: 11.5px; font-weight: 600; line-height: 1.4;"></div>

            <div style="margin-bottom: 14px;">
              <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                Configuration Code <span style="color: var(--color-danger);">*</span>
              </label>
              <input 
                type="text" 
                id="doc-print-create-code"
                name="code" 
                class="form-control cell-mono" 
                required 
                value="${autoCode}" 
                placeholder="e.g. DPC-JC-002"
              />
              <span style="font-size: 11px; color: var(--text-muted);">Unique identifier scoped per document type and organization</span>
            </div>

            <div style="margin-bottom: 14px;">
              <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                Configuration Name <span style="color: var(--color-danger);">*</span>
              </label>
              <input 
                type="text" 
                id="doc-print-create-name"
                name="name" 
                class="form-control" 
                required 
                value="${sourceConfig ? `Copy of ${this.escapeHtml(sourceConfig.name)}` : 'Custom Print Template'}" 
                placeholder="e.g. Standard Two-Wheeler Workshop Job Card"
              />
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px;">
              <div>
                <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                  Page Size
                </label>
                <select name="page_size" class="form-control">
                  <option value="A4" selected>A4 (210 × 297 mm)</option>
                  <option value="A5">A5 (148 × 210 mm)</option>
                  <option value="Letter">Letter (8.5 × 11 in)</option>
                </select>
              </div>

              <div>
                <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                  Orientation
                </label>
                <select name="orientation" class="form-control">
                  <option value="portrait" selected>Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px;">
              <div>
                <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                  Effective From
                </label>
                <input type="date" name="effective_from" class="form-control" value="${(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()}" />
              </div>

              <div>
                <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                  Template Source
                </label>
                <select name="template_source" class="form-control">
                  <option value="STANDARD" selected>Standard Two-Wheeler Service Preset</option>
                  <option value="BLANK">Minimal Blank Layout</option>
                  ${sourceConfig ? `<option value="COPY" selected>Copy from ${this.escapeHtml(sourceConfig.code)}</option>` : ''}
                </select>
              </div>
            </div>

            <div style="margin-bottom: 18px;">
              <label style="display: block; font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">
                Configuration Remarks / Notes
              </label>
              <textarea name="remarks" class="form-control" rows="2" placeholder="Brief note on applicability or design changes..."></textarea>
            </div>

            <div style="display: flex; justify-content: flex-end; gap: 10px; border-top: 1px solid var(--border-subtle); padding-top: 14px;">
              <button type="button" class="btn btn-secondary" onclick="window.DocPrintConfigModule.closeModal('doc-print-create-modal')">
                Cancel
              </button>
              <button type="submit" id="doc-print-create-submit-btn" class="btn btn-primary" style="font-weight: 600;">
                Create & Open Designer
              </button>
            </div>
          </form>
        </div>
      </div>
    `;

    this.mountModal(modalHtml);
    setTimeout(() => this.updateCreateConflictState(), 0);
  },

  _normalizeFacilityToken(token) {
    const raw = String(token || 'ALL').trim();
    if (!raw || raw.toUpperCase() === 'ALL') return 'ALL';
    const upper = raw.toUpperCase();
    const plants = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('plants') || []) : [];
    const match = plants.find(p =>
      (p.id && String(p.id).trim().toUpperCase() === upper) ||
      (p.code && String(p.code).trim().toUpperCase() === upper) ||
      (p.branch_code && String(p.branch_code).trim().toUpperCase() === upper) ||
      (p.name && String(p.name).trim().toLowerCase() === raw.toLowerCase())
    );
    return match ? String(match.id).trim().toUpperCase() : upper;
  },

  _formatFacilityScopeLabel(facilityList) {
    const list = Array.isArray(facilityList) ? facilityList : [facilityList];
    if (list.some(f => String(f).toUpperCase() === 'ALL')) return 'All Facilities';
    const facilities = this.getFacilities();
    return list.map(fId => {
      const norm = this._normalizeFacilityToken(fId);
      const found = facilities.find(f => this._normalizeFacilityToken(f.id) === norm);
      return found ? found.name : fId;
    }).join(', ');
  },

  findFacilityDocTypeConflict(docType, targetFacilityOrList, excludeConfigId = null) {
    const canonicalDoc = this._canonicalDocType(docType);
    const rawList = Array.isArray(targetFacilityOrList)
      ? targetFacilityOrList
      : String(targetFacilityOrList || 'ALL').split(',').map(s => s.trim()).filter(Boolean);
    const targetFacs = (rawList.length > 0 ? rawList : ['ALL']).map(f => this._normalizeFacilityToken(f));
    const targetHasAll = targetFacs.includes('ALL');

    const docTypeObj = this.DOC_TYPES.find(d => d.code === canonicalDoc);
    const docLabel = docTypeObj ? docTypeObj.name : docType;

    const allConfigs = this.getAllConfigs();
    for (const c of allConfigs) {
      if (!c || (excludeConfigId && c.id === excludeConfigId)) continue;
      if (this._canonicalDocType(c.document_type) !== canonicalDoc) continue;
      if (String(c.status || '') === 'Inactive') continue;

      const existingFacs = this.getApplicableFacilities(c).map(f => this._normalizeFacilityToken(f));
      const existingHasAll = existingFacs.includes('ALL');
      const overlapFac = existingHasAll
        ? 'ALL'
        : (targetHasAll ? existingFacs[0] : targetFacs.find(tf => existingFacs.includes(tf)));

      if (!overlapFac) continue;

      const existingScope = this._formatFacilityScopeLabel(existingFacs);
      let reason = '';
      if (existingHasAll) {
        reason = `Active ${docLabel} configuration "${c.name}" (${c.code}, All Facilities, ${c.status}) already exists. Please make it Inactive first before creating a configuration for ${this._formatFacilityScopeLabel(targetFacs)}.`;
      } else if (targetHasAll) {
        reason = `Active ${docLabel} configuration "${c.name}" (${c.code}, ${existingScope}, ${c.status}) already exists. Please make it Inactive first before configuring All Facilities.`;
      } else {
        reason = `Active ${docLabel} configuration "${c.name}" (${c.code}, ${existingScope}, ${c.status}) already exists for the selected facility. Please make it Inactive first.`;
      }
      return { conflictConfig: c, reason };
    }
    return null;
  },

  updateCreateConflictState() {
    const docSel = document.getElementById('doc-print-create-doctype-select');
    const docHid = document.getElementById('doc-print-create-doctype-hidden');
    const facSel = document.getElementById('doc-print-create-facility');
    const alertEl = document.getElementById('doc-print-create-conflict-alert');
    const submitBtn = document.getElementById('doc-print-create-submit-btn');
    if (!facSel || !alertEl) return;

    const docType = (docHid && docHid.value) || (docSel && docSel.value) || 'JC';
    const facilityId = facSel.value || 'ALL';
    const conflict = this.findFacilityDocTypeConflict(docType, [facilityId]);
    if (conflict) {
      alertEl.textContent = conflict.reason;
      alertEl.style.display = 'block';
      if (submitBtn) submitBtn.disabled = true;
    } else {
      alertEl.textContent = '';
      alertEl.style.display = 'none';
      if (submitBtn) submitBtn.disabled = false;
    }
  },

  handleCopySourceChange(sourceId) {
    const src = this.getAllConfigs().find(c => c.id === sourceId);
    if (!src) return;
    const copyIdEl = document.getElementById('doc-print-copy-from-id');
    const docSel = document.getElementById('doc-print-create-doctype-select');
    const docHid = document.getElementById('doc-print-create-doctype-hidden');
    const facSel = document.getElementById('doc-print-create-facility');
    const codeEl = document.getElementById('doc-print-create-code');
    const nameEl = document.getElementById('doc-print-create-name');
    const srcSelect = document.querySelector('#doc-print-create-form select[name="template_source"]');

    if (copyIdEl) copyIdEl.value = src.id;
    if (docSel) docSel.value = src.document_type;
    if (docHid) docHid.value = src.document_type;
    if (facSel) facSel.value = src.facility_id || 'ALL';
    if (codeEl) codeEl.value = this.generateNextConfigCode(src.document_type);
    if (nameEl) nameEl.value = `Copy of ${src.name || src.code}`;
    if (srcSelect) {
      const copyOpt = srcSelect.querySelector('option[value="COPY"]');
      if (copyOpt) {
        copyOpt.textContent = `Copy from ${src.code}`;
        copyOpt.selected = true;
      }
    }
    this.updateCreateConflictState();
  },

  handleDocTypeChangeInCreate(docType) {
    const codeInput = document.getElementById('doc-print-create-code');
    if (codeInput) {
      codeInput.value = this.generateNextConfigCode(docType);
    }
    this.updateCreateConflictState();
  },

  generateNextConfigCode(docType) {
    const all = this.getAllConfigs().filter(c => c.document_type === docType);
    const existingCodes = new Set(this.getAllConfigs().map(c => String(c.code || '').toUpperCase()));
    let num = all.length + 1;
    let candidate = `DPC-${docType}-${String(num).padStart(3, '0')}`;
    while (existingCodes.has(candidate.toUpperCase())) {
      num += 1;
      candidate = `DPC-${docType}-${String(num).padStart(3, '0')}`;
    }
    return candidate;
  },

  handleCreateSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);

    const docType = fd.get('document_type');
    const code = (fd.get('code') || '').trim().toUpperCase();
    const name = (fd.get('name') || '').trim();
    const facilityId = fd.get('facility_id') || 'ALL';
    const pageSize = fd.get('page_size') || 'A4';
    const orientation = fd.get('orientation') || 'portrait';
    const effectiveFrom = fd.get('effective_from') || new Date().toISOString().split('T')[0];
    const remarks = (fd.get('remarks') || '').trim();
    const copyFromId = fd.get('copy_from_id');
    const templateSource = fd.get('template_source');

    // Validation (BRD Section 11: BR-001, BR-002, BR-003)
    if (!code || !name) {
      window.State.showToast('Please provide Configuration Code and Name.', 'error');
      return;
    }

    const allConfigs = this.getAllConfigs();
    if (allConfigs.some(c => c.code.toUpperCase() === code)) {
      window.State.showToast(`Configuration Code "${code}" is already in use. Please enter a unique code.`, 'error');
      return;
    }

    const conflict = this.findFacilityDocTypeConflict(docType, [facilityId]);
    if (conflict) {
      window.State.showToast(conflict.reason, 'error');
      this.updateCreateConflictState();
      return;
    }

    let baseConfig = null;
    if (copyFromId) {
      baseConfig = allConfigs.find(c => c.id === copyFromId);
    }
    if (!baseConfig) {
      baseConfig = this.getDefaultTemplateConfig(docType, templateSource === 'BLANK');
    }

    const newId = `DPC-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random()*1000)}`;
    const newConfig = {
      id: newId,
      code: code,
      name: name,
      facility_id: facilityId,
      facility_ids: [facilityId],
      applicable_facilities: [facilityId],
      document_type: docType,
      version: '1.0',
      status: 'Draft',
      effective_from: effectiveFrom,
      remarks: remarks,
      created_by: window.State ? (window.State.getCurrentUser()?.name || 'Administrator') : 'Administrator',
      created_at: new Date().toISOString(),
      updated_by: window.State ? (window.State.getCurrentUser()?.name || 'Administrator') : 'Administrator',
      updated_at: new Date().toISOString(),
      page_settings: {
        page_size: pageSize,
        orientation: orientation,
        margin_top: 8,
        margin_bottom: 8,
        margin_left: 10,
        margin_right: 10,
        font_family: 'Inter, sans-serif',
        font_size: '11px',
        line_spacing: '1.3',
        primary_color: '#1e3a8a'
      },
      header_config: JSON.parse(JSON.stringify(baseConfig.header_config || {})),
      body_config: JSON.parse(JSON.stringify(baseConfig.body_config || {})),
      columns_config: JSON.parse(JSON.stringify(baseConfig.columns_config || [])),
      footer_config: JSON.parse(JSON.stringify(baseConfig.footer_config || {})),
      conditional_rules: JSON.parse(JSON.stringify(baseConfig.conditional_rules || []))
    };

    if (window.DB) {
      if (typeof window.DB.removeDeletedDocPrintConfigId === 'function') {
        window.DB.removeDeletedDocPrintConfigId(newId);
      }
      if (typeof window.DB.removeDeletedDocPrintDocType === 'function') {
        window.DB.removeDeletedDocPrintDocType(docType);
        window.DB.removeDeletedDocPrintDocType(this._canonicalDocType(docType));
      }
      if (typeof window.DB.upsert === 'function') {
        window.DB.upsert('document_print_configurations', newConfig);
      }
    }

    // Add Audit Log
    this.addAuditLog(newId, 'CREATE', `Created new print configuration ${code} (${name}) as Draft.`);

    this.closeModal('doc-print-create-modal');
    this.refreshTable();
    window.State.showToast(`Configuration ${code} created successfully! Opening designer...`, 'success');

    // Immediately open full visual designer
    this.showDesignerModal(newId);
  },

  // 7. Template Designer Modal & Facility Selection Helpers
  getApplicableFacilities(config) {
    if (!config) return ['ALL'];
    if (Array.isArray(config.applicable_facilities) && config.applicable_facilities.length > 0) {
      return config.applicable_facilities;
    }
    if (typeof config.facility_id === 'string' && config.facility_id.includes(',')) {
      return config.facility_id.split(',').map(s => s.trim()).filter(Boolean);
    }
    return [config.facility_id || 'ALL'];
  },

  getFacilityButtonLabel(selectedFacilities, facilities) {
    const plants = facilities.filter(f => f.id !== 'ALL');
    if (selectedFacilities.includes('ALL') || (plants.length > 0 && selectedFacilities.length >= plants.length)) {
      return 'All Facilities (Default)';
    }
    if (selectedFacilities.length === 0) {
      return 'Select Facilities';
    }
    if (selectedFacilities.length === 1) {
      const f = facilities.find(x => x.id === selectedFacilities[0]);
      return f ? (f.code ? `${f.code} (1 Fac)` : f.name) : selectedFacilities[0];
    }
    return `${selectedFacilities.length} Facilities Selected`;
  },

  getFacilitySubtitle(selectedFacilities, facilities) {
    const plants = facilities.filter(f => f.id !== 'ALL');
    if (selectedFacilities.includes('ALL') || (plants.length > 0 && selectedFacilities.length >= plants.length)) {
      return 'Company Default (All Facilities)';
    }
    return selectedFacilities.map(id => {
      const f = facilities.find(x => x.id === id);
      return f ? (f.code || f.name) : id;
    }).join(', ');
  },

  toggleFacilityDropdown(event) {
    if (event) event.stopPropagation();
    const menu = document.getElementById('designer-facility-dropdown-menu');
    if (menu) {
      const isVisible = menu.style.display === 'block';
      menu.style.display = isVisible ? 'none' : 'block';
      if (!isVisible) {
        const closeHandler = (e) => {
          if (!menu.contains(e.target) && !e.target.closest('#designer-facility-dropdown-btn')) {
            menu.style.display = 'none';
            document.removeEventListener('click', closeHandler);
          }
        };
        setTimeout(() => document.addEventListener('click', closeHandler), 0);
      }
    }
  },

  handleFacilityCheckboxChange(facilityId, isChecked) {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config) return;

    const facilities = this.getFacilities();
    const plantFacilities = facilities.filter(f => f.id !== 'ALL');
    let selected = this.getApplicableFacilities(config).slice();

    if (facilityId === 'ALL') {
      if (isChecked) {
        selected = ['ALL', ...plantFacilities.map(f => f.id)];
      } else {
        selected = [];
      }
    } else {
      if (isChecked) {
        if (!selected.includes(facilityId)) selected.push(facilityId);
        const allPlantsSelected = plantFacilities.length > 0 && plantFacilities.every(f => selected.includes(f.id));
        if (allPlantsSelected && !selected.includes('ALL')) {
          selected.push('ALL');
        }
      } else {
        selected = selected.filter(id => id !== facilityId && id !== 'ALL');
      }
    }

    if (selected.length === 0) {
      selected = ['ALL'];
    }

    const conflict = this.findFacilityDocTypeConflict(config.document_type, selected, config.id);
    if (conflict && config.status !== 'Inactive') {
      const prevSelected = this.getApplicableFacilities(config);
      document.querySelectorAll('.designer-fac-checkbox').forEach(cb => {
        cb.checked = cb.value === 'ALL'
          ? prevSelected.includes('ALL')
          : (prevSelected.includes(cb.value) || prevSelected.includes('ALL'));
      });
      if (window.State && typeof window.State.showToast === 'function') {
        window.State.showToast(conflict.reason, 'error');
      }
      return;
    }

    config.applicable_facilities = selected;
    if (selected.includes('ALL')) {
      config.facility_id = 'ALL';
    } else {
      config.facility_id = selected.join(',');
    }
    config.updated_at = new Date().toISOString();

    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_configurations', config);
    }

    const labelEl = document.getElementById('designer-facility-btn-label');
    if (labelEl) {
      labelEl.textContent = this.getFacilityButtonLabel(selected, facilities);
    }

    const subTitleFacEl = document.getElementById('designer-header-facility-subtitle');
    if (subTitleFacEl) {
      subTitleFacEl.textContent = this.getFacilitySubtitle(selected, facilities);
    }

    const checkboxes = document.querySelectorAll('.designer-fac-checkbox');
    checkboxes.forEach(cb => {
      if (cb.value === 'ALL') {
        cb.checked = selected.includes('ALL');
      } else {
        cb.checked = selected.includes(cb.value) || selected.includes('ALL');
      }
    });

    this.refreshLivePreview();
    this.refreshTable();
  },

  handleDocNameChange(val) {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config) return;
    config.name = val.trim() || 'Untitled Document';
    if (!config.header_config) config.header_config = {};
    config.header_config.doc_title = config.name;
    config.updated_at = new Date().toISOString();

    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_configurations', config);
    }

    const pageTabInput = document.getElementById('designer-metadata-template-name');
    if (pageTabInput && pageTabInput.value !== config.name) {
      pageTabInput.value = config.name;
    }
    const headerInput = document.getElementById('designer-header-doc-name');
    if (headerInput && headerInput.value !== config.name) {
      headerInput.value = config.name;
    }

    this.refreshLivePreview();
    this.refreshTable();
  },

  getDesignerSnapshot(config) {
    if (!config) return '';
    return JSON.stringify({
      name: config.name || '',
      effective_from: config.effective_from || '',
      facility_id: config.facility_id || 'ALL',
      applicable_facilities: Array.isArray(config.applicable_facilities)
        ? [...config.applicable_facilities].sort()
        : [config.facility_id || 'ALL'],
      page_settings: config.page_settings || {},
      header_config: config.header_config || {},
      body_config: config.body_config || {},
      columns_config: config.columns_config || [],
      footer_config: config.footer_config || {}
    });
  },

  hasDesignerUnsavedChanges() {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config || !this._designerInitialSnapshot) return false;
    return this.getDesignerSnapshot(config) !== this._designerInitialSnapshot;
  },

  updateDesignerActionButtons() {
    if (typeof document === 'undefined') return;
    const dirty = this.hasDesignerUnsavedChanges();
    ['dpc-btn-save-draft', 'dpc-btn-submit-approval', 'dpc-btn-publish', 'dpc-btn-republish'].forEach(id => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.disabled = !dirty;
      btn.style.opacity = dirty ? '1' : '0.45';
      btn.style.cursor = dirty ? 'pointer' : 'not-allowed';
      btn.title = dirty ? '' : 'Make a change in configuration to enable';
    });
  },

  showDesignerModal(configId) {
    this.activeConfigId = configId;
    this.activeDesignerTab = 'page';
    const config = this.getAllConfigs().find(c => c.id === configId);
    this._designerInitialSnapshot = config ? this.getDesignerSnapshot(config) : '';
    this.renderDesignerModal();
  },

  renderDesignerModal() {
    if (typeof document === 'undefined') return;
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config) {
      if (window.State && typeof window.State.showToast === 'function') {
        window.State.showToast('Configuration record not found.', 'error');
      }
      return;
    }

    const facilities = this.getFacilities();
    const docTypeObj = this.DOC_TYPES.find(d => d.code === config.document_type) || { name: config.document_type, icon: '📄', color: '#2563eb' };
    const selectedFacilities = this.getApplicableFacilities(config);
    const facilityButtonLabel = this.getFacilityButtonLabel(selectedFacilities, facilities);
    const selectedFacilitySubtitle = this.getFacilitySubtitle(selectedFacilities, facilities);

    const modalTitle = `
      <div style="display: flex; align-items: center; gap: 8px;">
        <span style="font-size: 16px;">🖨️</span>
        <span style="font-weight: 700; font-size: 14.5px; color: var(--text-primary);">Document Print Configuration Designer</span>
        <span class="cell-mono" style="font-size: 11px; background: rgba(0,0,0,0.06); padding: 2px 7px; border-radius: 4px; color: var(--primary-300); font-weight: 600; margin-left: 4px;">
          ${this.escapeHtml(config.code)}
        </span>
        <span style="font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: ${config.status === 'Published' ? 'rgba(5, 150, 105, 0.12)' : 'rgba(217, 119, 6, 0.12)'}; color: ${config.status === 'Published' ? '#059669' : '#d97706'}; border: 1px solid ${config.status === 'Published' ? 'rgba(5, 150, 105, 0.3)' : 'rgba(217, 119, 6, 0.3)'};">
          ${config.status} (v${config.version || '1.0'})
        </span>
      </div>
    `;

    const contentHtml = `
      <div id="doc-print-designer-modal" style="display: flex; flex-direction: column; height: 100%; flex: 1; min-height: 0; background: var(--bg-surface, #ffffff);">
        
        <!-- Designer Top Control Subheader -->
        <div style="padding: 8px 16px; border-bottom: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center; background: var(--bg-surface-secondary, #f8fafc); flex-wrap: wrap; gap: 10px; flex-shrink: 0;">
          <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
            <div style="display: flex; align-items: center; position: relative;">
              <input 
                type="text" 
                id="designer-header-doc-name" 
                class="form-control form-control-sm" 
                value="${this.escapeHtml(config.name)}" 
                title="Click to edit document name"
                placeholder="Enter Document Name..." 
                style="font-size: 13.5px; font-weight: 700; width: 320px; height: 30px; background: rgba(255,255,255,0.08); border: 1px solid var(--border-subtle); border-radius: 4px; padding: 2px 26px 2px 8px; color: var(--text-primary);"
                oninput="window.DocPrintConfigModule.handleDocNameChange(this.value)"
              />
              <span style="position: absolute; right: 8px; font-size: 11px; color: var(--text-muted); pointer-events: none;" title="Editable Document Name">✏️</span>
            </div>
            <div style="font-size: 11.5px; color: var(--text-muted);">
              Document Type: <b style="color: ${docTypeObj.color || 'var(--text-primary)'};">${docTypeObj.name}</b> &nbsp;|&nbsp; Applicable: <b id="designer-header-facility-subtitle" style="color: var(--text-secondary);">${selectedFacilitySubtitle}</b>
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <!-- Facility Multi-Select Dropdown with Checkbox -->
            <div class="dropdown" style="position: relative; display: inline-block;">
              <button 
                type="button" 
                id="designer-facility-dropdown-btn" 
                class="btn btn-secondary btn-sm" 
                onclick="window.DocPrintConfigModule.toggleFacilityDropdown(event)" 
                style="height: 30px; font-size: 11.5px; font-weight: 600; display: flex; align-items: center; gap: 6px; padding: 2px 10px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-subtle); color: var(--text-primary);"
                title="Select applicable facilities for this document template"
              >
                <span style="font-size: 13px;">🏢</span>
                <span id="designer-facility-btn-label">${facilityButtonLabel}</span>
                <span style="font-size: 9px; opacity: 0.7;">▼</span>
              </button>
              
              <div 
                id="designer-facility-dropdown-menu" 
                style="display: none; position: absolute; top: calc(100% + 4px); right: 0; min-width: 300px; max-height: 290px; overflow-y: auto; background: var(--bg-surface, #ffffff); border: 1px solid var(--border-medium); border-radius: var(--radius-md, 6px); box-shadow: 0 10px 25px rgba(0,0,0,0.25); z-index: 1080; padding: 8px;"
              >
                <div style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; padding: 4px 8px; margin-bottom: 4px; border-bottom: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center;">
                  <span>Applicable Facilities</span>
                  <span style="font-size: 10px; font-weight: 500; color: var(--primary-300);">Select with checkbox</span>
                </div>

                ${facilities.map(f => {
                  const isChecked = selectedFacilities.includes(f.id) || (f.id !== 'ALL' && selectedFacilities.includes('ALL'));
                  return `
                    <label style="display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 4px; cursor: pointer; font-size: 12px; font-weight: 500; margin-bottom: 2px;" onmouseover="this.style.background='var(--bg-hover, rgba(0,0,0,0.04))'" onmouseout="this.style.background='transparent'">
                      <input 
                        type="checkbox" 
                        class="designer-fac-checkbox" 
                        value="${f.id}" 
                        ${isChecked ? 'checked' : ''} 
                        onchange="window.DocPrintConfigModule.handleFacilityCheckboxChange('${f.id}', this.checked)"
                        style="accent-color: var(--primary-500, #3b82f6); cursor: pointer;"
                      />
                      <span style="flex: 1; color: var(--text-primary);">
                        ${f.id === 'ALL' ? '<strong>🏢 All Facilities</strong>' : `📍 ${f.name} <span class="cell-mono" style="font-size: 10px; color: var(--text-muted);">(${f.code})</span>`}
                      </span>
                    </label>
                  `;
                }).join('')}
              </div>
            </div>

            <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.triggerDesignerPrintTest()" title="Send test page to printer" style="height: 30px; font-size: 11.5px; padding: 0 10px;">
              🖨️ Test Print
            </button>
            <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.triggerDesignerPdfDownload()" title="Export PDF using html2pdf" style="height: 30px; font-size: 11.5px; padding: 0 10px;">
              📥 Export PDF
            </button>
          </div>
        </div>

        <!-- Designer Tabs Navigation -->
        <div style="display: flex; border-bottom: 1px solid var(--border-subtle); background: var(--bg-surface, #ffffff); padding: 0 14px; overflow-x: auto; gap: 4px; flex-shrink: 0;">
          <button class="tab-btn ${this.activeDesignerTab === 'page' ? 'active' : ''}" onclick="window.DocPrintConfigModule.switchDesignerTab('page')">
            ⚙️ Page & Typography
          </button>
          <button class="tab-btn ${this.activeDesignerTab === 'header' ? 'active' : ''}" onclick="window.DocPrintConfigModule.switchDesignerTab('header')">
            🏢 Header & Logo
          </button>
          <button class="tab-btn ${this.activeDesignerTab === 'body' ? 'active' : ''}" onclick="window.DocPrintConfigModule.switchDesignerTab('body')">
            📄 Body & Data Fields
          </button>
          <button class="tab-btn ${this.activeDesignerTab === 'columns' ? 'active' : ''}" onclick="window.DocPrintConfigModule.switchDesignerTab('columns')">
            📊 Table Columns
          </button>
          <button class="tab-btn ${this.activeDesignerTab === 'footer' ? 'active' : ''}" onclick="window.DocPrintConfigModule.switchDesignerTab('footer')">
            📝 Footer & Signatures
          </button>
          <button class="tab-btn ${this.activeDesignerTab === 'preview' ? 'active' : ''}" onclick="window.DocPrintConfigModule.switchDesignerTab('preview')">
            👁️ Full Live Preview
          </button>
        </div>

        <!-- Designer Main Work Area (Split: Left Config Controls, Right Real-Time Render Preview) -->
        <div style="display: flex; flex: 1; min-height: 0; overflow: hidden;">
          <!-- Left Controls Panel -->
          <div id="designer-controls-panel" style="width: 48%; min-width: 380px; border-right: 1px solid var(--border-subtle); overflow-y: auto; padding: 14px 18px;">
            ${this.renderDesignerTabContent(config)}
          </div>

          <!-- Right Live Preview Panel -->
          <div style="width: 52%; flex: 1; overflow-y: auto; background: #e2e8f0; padding: 16px; display: flex; flex-direction: column; align-items: center;">
            <div style="width: 100%; max-width: 800px; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center;">
              <span style="font-size: 11px; font-weight: 600; text-transform: uppercase; color: #475569; letter-spacing: 0.5px;">
                Real-Time Print Preview (${config.page_settings?.page_size || 'A4'} ${config.page_settings?.orientation || 'Portrait'})
              </span>
              <div style="display: flex; gap: 6px; align-items: center;">
                <button 
                  class="btn btn-sm ${this.previewSampleMode === 'sample' ? 'btn-primary' : 'btn-secondary'}" 
                  style="padding: 2px 8px; font-size: 11px; height: 26px;"
                  onclick="window.DocPrintConfigModule.setPreviewSampleMode('sample')"
                >
                  Sample 2W Data
                </button>
                <button 
                  class="btn btn-sm ${this.previewSampleMode === 'live' ? 'btn-primary' : 'btn-secondary'}" 
                  style="padding: 2px 8px; font-size: 11px; height: 26px;"
                  onclick="window.DocPrintConfigModule.setPreviewSampleMode('live')"
                >
                  Live Database Record
                </button>
              </div>
            </div>

            <!-- Paper Sheet Simulator -->
            <div id="designer-preview-target" style="width: 100%; max-width: 794px; background: #ffffff; color: #0f172a; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -1px rgba(0,0,0,0.06); border-radius: 2px; padding: ${(config.page_settings?.margin_top || 8)}mm ${(config.page_settings?.margin_right || 10)}mm ${(config.page_settings?.margin_bottom || 8)}mm ${(config.page_settings?.margin_left || 10)}mm; font-family: ${config.page_settings?.font_family || 'Inter, sans-serif'}; font-size: ${config.page_settings?.font_size || '11px'}; line-height: ${config.page_settings?.line_spacing || '1.3'};">
              ${this.renderDocumentHtml(config, this.getPreviewData(config), { isPreview: true })}
            </div>
          </div>
        </div>
      </div>
    `;

    const isDirty = this.hasDesignerUnsavedChanges();
    const disabledStyle = isDirty ? '' : 'opacity: 0.45; cursor: not-allowed;';
    const disabledAttr = isDirty ? '' : 'disabled title="Make a change in configuration to enable"';

    const footerHtml = `
      <div style="width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
        <div style="font-size: 11.5px; color: var(--text-muted);">
          Changes saved in local browser state and PostgreSQL backend.
        </div>
        <div style="display: flex; gap: 8px; align-items: center;">
          <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.closeModal('doc-print-designer-modal')" style="height: 30px; font-size: 11.5px; padding: 0 14px;">
            Close
          </button>
          <button id="dpc-btn-save-draft" class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.saveDraft()" style="height: 30px; font-size: 11.5px; padding: 0 14px; ${disabledStyle}" ${disabledAttr}>
            💾 Save as Draft
          </button>
          ${config.status === 'Draft' ? `
            <button id="dpc-btn-submit-approval" class="btn btn-secondary btn-sm" style="color: #2563eb; border-color: rgba(37, 99, 235, 0.4); height: 30px; font-size: 11.5px; padding: 0 14px; ${disabledStyle}" onclick="window.DocPrintConfigModule.submitForApproval()" ${disabledAttr}>
              📤 Submit for Approval
            </button>
          ` : ''}
          ${(config.status === 'Pending Approval' || config.status === 'Draft') ? `
            <button id="dpc-btn-publish" class="btn btn-primary btn-sm" style="background: #059669; border-color: #059669; height: 30px; font-size: 11.5px; padding: 0 16px; font-weight: 600; ${disabledStyle}" onclick="window.DocPrintConfigModule.publishFromDesigner()" ${disabledAttr}>
              🚀 Publish Live Template
            </button>
          ` : `
            <button id="dpc-btn-republish" class="btn btn-primary btn-sm" style="height: 30px; font-size: 11.5px; padding: 0 16px; font-weight: 600; ${disabledStyle}" onclick="window.DocPrintConfigModule.republishFromDesigner()" ${disabledAttr}>
              🔄 Republish New Version
            </button>
          `}
        </div>
      </div>
    `;

    if (window.State && typeof window.State.showModal === 'function') {
      window.State.showModal({
        title: modalTitle,
        isFullScreen: true,
        maxWidth: '100vw',
        compactHeader: true,
        bodyPadding: '0',
        bodyFlex: true,
        noScroll: true,
        contentHtml,
        footerHtml
      });
    } else {
      this.mountModal(contentHtml);
    }
  },

  switchDesignerTab(tabKey) {
    this.activeDesignerTab = tabKey;
    const controlsPanel = document.getElementById('designer-controls-panel');
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (controlsPanel && config) {
      controlsPanel.innerHTML = this.renderDesignerTabContent(config);
    }
    const tabBtns = document.querySelectorAll('#doc-print-designer-modal .tab-btn');
    tabBtns.forEach(btn => {
      const isMatch = btn.getAttribute('onclick')?.includes(`'${tabKey}'`);
      if (isMatch) btn.classList.add('active');
      else btn.classList.remove('active');
    });
  },

  getSignatureFieldDefs(docType, fc = {}, bc = {}, data = {}, companyName = '') {
    const dt = this._canonicalDocType(docType);
    const fmtDate = (d) => d ? (window.formatDate ? window.formatDate(d) : d) : '';
    const map = {
      STOCK_ADJUSTMENT: [
        { key: 'show_storekeeper_sign', configLabel: 'Storekeeper / Auditor', title: 'Storekeeper / Auditor', borderStyle: 'solid', borderColor: '#111827', sub: () => data.created_by || 'Storekeeper' },
        { key: 'show_inventory_mgr_sign', configLabel: 'Inventory Manager', title: 'Inventory Manager', borderStyle: 'solid', borderColor: '#111827', sub: () => data.approved_by || (data.status === 'APPROVED' ? 'Approved & Posted' : 'Pending Authorization') },
        { key: 'show_auth_sign', configLabel: 'Authorized Signatory & Stamp', title: 'Authorized Signatory', borderStyle: 'solid', borderColor: '#111827', sub: () => companyName || 'Authorized Signatory' }
      ],
      OPENING_STOCK: [
        { key: 'show_prepared_by_sign', configLabel: 'Prepared By', title: 'Prepared By', sub: () => data.created_by || 'Store Executive', extra: () => fmtDate(data.document_date) },
        { key: 'show_verified_by_sign', configLabel: 'Verified / Store In-charge', title: 'Verified / Store In-charge', sub: () => 'Store Supervisor', extra: () => 'Physical Count Verified' },
        { key: 'show_auth_sign', configLabel: 'Authorized Signatory & Stamp', title: 'Authorized Signatory', sub: () => data.approved_by || 'Facility Head / Accounts', extra: () => 'Official Seal' }
      ],
      TRANSFER: [
        { key: 'show_dispatch_storekeeper_sign', configLabel: 'Dispatch Storekeeper', title: 'Dispatch Storekeeper', sub: () => data.storekeeper_name || data.created_by || 'Dispatch Officer' },
        { key: 'show_transporter_sign', configLabel: 'Transporter / Driver Handover', title: 'Transporter / Driver Handover', sub: () => data.transporter || 'Driver Ack' },
        { key: 'show_dest_storekeeper_sign', configLabel: 'Destination Receiving Storekeeper', title: 'Destination Receiving Storekeeper', sub: () => 'Inward Verification & Stamp' }
      ],
      RECEIVE_TRANSFER: [
        { key: 'show_receiving_storekeeper_sign', configLabel: 'Receiving Storekeeper', title: 'Receiving Storekeeper', sub: () => data.received_by || data.created_by || 'Storekeeper' },
        { key: 'show_store_mgr_sign', configLabel: 'Store Manager / Auditor', title: 'Store Manager / Auditor', sub: () => data.approved_by || 'Store Manager' },
        { key: 'show_auth_sign', configLabel: 'Authorized Signatory & Stamp', title: 'Authorized Signatory', sub: () => companyName || 'Authorized Signatory' }
      ],
      GRN: [
        { key: 'show_storekeeper_sign', configLabel: 'Storekeeper / Received By', title: 'Storekeeper / Received By', sub: () => data.storekeeper_name || data.received_by || data.created_by || 'Storekeeper' },
        { key: 'show_qa_sign', configLabel: 'Quality Inspection (QA/QC)', title: 'Quality Inspection (QA/QC)', sub: () => 'Inspected & Verified OK' },
        { key: 'show_auth_sign', configLabel: 'Authorized Store Manager', title: 'Authorized Store Manager', sub: () => data.approved_by || 'Store Incharge' }
      ],
      GP: [
        { key: 'show_customer_sign', configLabel: 'Customer / Receiver Signature', title: 'Customer / Receiver Signature', sub: () => `${data.receiver_name || data.customer_name || 'Receiver'} (${data.customer_signature_type || 'Digital / Physical'})` },
        { key: 'show_advisor_sign', configLabel: 'Delivered By (Workshop Staff)', title: 'Delivered By (Workshop Staff)', sub: () => data.delivered_by || 'Delivered By' },
        { key: 'show_auth_sign', configLabel: 'Security Gate Clearance', title: 'Security Gate Clearance', sub: () => data.security_verified_by || 'Gate Security Guard' }
      ],
      ADV_RCPT: [
        { key: 'show_advisor_sign', configLabel: 'Collected By', title: 'Collected By', sub: () => `${data.collected_by || data.advisor_name || 'Service Executive'}${data.document_id ? ` • Ref: ${data.document_id}` : ''}` },
        { key: 'show_customer_sign', configLabel: 'Customer Signature', title: 'Customer Signature', sub: () => data.customer_name || 'Customer' },
        { key: 'show_auth_sign', configLabel: 'Authorized Signatory & Stamp', title: 'Authorized Signatory', sub: () => companyName || 'Authorized Signatory' }
      ]
    };

    if (map[dt]) {
      return map[dt].map(def => ({ ...def, enabled: fc[def.key] !== false }));
    }

    const std = [
      { key: 'show_customer_sign', configLabel: 'Customer Signature', title: 'Customer Signature', enabled: fc.show_customer_sign !== false },
      { key: 'show_advisor_sign', configLabel: 'Service Advisor Signature', title: 'Service Advisor', enabled: fc.show_advisor_sign !== false && bc.show_advisor !== false }
    ];
    if (dt === 'JC') {
      std.push({ key: 'show_tech_sign', configLabel: 'Technician Signature', title: 'Technician Signature', enabled: Boolean(fc.show_tech_sign) });
    }
    std.push({ key: 'show_auth_sign', configLabel: 'Authorized Signatory & Stamp', title: 'Authorized Signatory', enabled: fc.show_auth_sign !== false });
    return std;
  },

  renderDesignerTabContent(config) {
    const ps = config.page_settings || {};
    const hc = config.header_config || {};
    const bc = config.body_config || {};
    const cc = config.columns_config || [];
    const fc = config.footer_config || {};
    const resolvedHdrPreview = this.getHeaderFieldsForFacility(config.facility_id && config.facility_id !== 'ALL' ? config.facility_id : null);

    if (this.activeDesignerTab === 'page') {
      return `
        <div>
          <h4 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 700; color: var(--text-primary);">
            Page Setup, Layout & Typography
          </h4>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Page Size</label>
              <select class="form-control form-control-sm" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'page_size', this.value)">
                <option value="A4" ${ps.page_size === 'A4' ? 'selected' : ''}>A4 (210 × 297 mm)</option>
                <option value="A5" ${ps.page_size === 'A5' ? 'selected' : ''}>A5 (148 × 210 mm)</option>
                <option value="Letter" ${ps.page_size === 'Letter' ? 'selected' : ''}>Letter (8.5 × 11 in)</option>
              </select>
            </div>

            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Orientation</label>
              <select class="form-control form-control-sm" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'orientation', this.value)">
                <option value="portrait" ${ps.orientation === 'portrait' ? 'selected' : ''}>Portrait</option>
                <option value="landscape" ${ps.orientation === 'landscape' ? 'selected' : ''}>Landscape</option>
              </select>
            </div>
          </div>

          <div style="margin-bottom: 14px;">
            <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Page Margins (mm)</label>
            <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;">
              <div>
                <span style="font-size: 10px; color: var(--text-muted);">Top</span>
                <input type="number" class="form-control form-control-sm" value="${ps.margin_top || 8}" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'margin_top', parseInt(this.value, 10))" />
              </div>
              <div>
                <span style="font-size: 10px; color: var(--text-muted);">Bottom</span>
                <input type="number" class="form-control form-control-sm" value="${ps.margin_bottom || 8}" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'margin_bottom', parseInt(this.value, 10))" />
              </div>
              <div>
                <span style="font-size: 10px; color: var(--text-muted);">Left</span>
                <input type="number" class="form-control form-control-sm" value="${ps.margin_left || 10}" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'margin_left', parseInt(this.value, 10))" />
              </div>
              <div>
                <span style="font-size: 10px; color: var(--text-muted);">Right</span>
                <input type="number" class="form-control form-control-sm" value="${ps.margin_right || 10}" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'margin_right', parseInt(this.value, 10))" />
              </div>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Font Family</label>
              <select class="form-control form-control-sm" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'font_family', this.value)">
                <option value="Inter, sans-serif" ${ps.font_family === 'Inter, sans-serif' ? 'selected' : ''}>Inter (Modern Sans)</option>
                <option value="Roboto, sans-serif" ${ps.font_family === 'Roboto, sans-serif' ? 'selected' : ''}>Roboto</option>
                <option value="Arial, sans-serif" ${ps.font_family === 'Arial, sans-serif' ? 'selected' : ''}>Arial</option>
                <option value="'Courier New', monospace" ${ps.font_family === "'Courier New', monospace" ? 'selected' : ''}>Courier New (Draft)</option>
              </select>
            </div>

            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Base Font Size</label>
              <select class="form-control form-control-sm" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'font_size', this.value)">
                <option value="10px" ${ps.font_size === '10px' ? 'selected' : ''}>10px (Compact)</option>
                <option value="11px" ${ps.font_size === '11px' ? 'selected' : ''}>11px (Standard)</option>
                <option value="12px" ${ps.font_size === '12px' ? 'selected' : ''}>12px (Readable)</option>
                <option value="13px" ${ps.font_size === '13px' ? 'selected' : ''}>13px (Large)</option>
              </select>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Primary Branding Color</label>
              <input type="color" class="form-control form-control-sm" value="${ps.primary_color || '#1e3a8a'}" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'primary_color', this.value)" style="height: 34px; padding: 2px;" />
            </div>

            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Line Spacing</label>
              <select class="form-control form-control-sm" onchange="window.DocPrintConfigModule.updateSetting('page_settings', 'line_spacing', this.value)">
                <option value="1.2" ${ps.line_spacing === '1.2' ? 'selected' : ''}>1.2 (Tight)</option>
                <option value="1.3" ${ps.line_spacing === '1.3' ? 'selected' : ''}>1.3 (Normal)</option>
                <option value="1.5" ${ps.line_spacing === '1.5' ? 'selected' : ''}>1.5 (Relaxed)</option>
              </select>
            </div>
          </div>

          <div style="margin-top: 18px; padding: 12px; background: rgba(0,0,0,0.02); border: 1px solid var(--border-subtle); border-radius: var(--radius-md, 6px);">
            <div style="font-weight: 600; font-size: 12px; color: var(--text-primary); margin-bottom: 6px;">Configuration Metadata</div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div>
                <span style="font-size: 11px; color: var(--text-muted);">Template Name</span>
                <input type="text" id="designer-metadata-template-name" class="form-control form-control-sm" value="${this.escapeHtml(config.name)}" oninput="window.DocPrintConfigModule.handleDocNameChange(this.value)" />
              </div>
              <div>
                <span style="font-size: 11px; color: var(--text-muted);">Effective Date</span>
                <input type="date" class="form-control form-control-sm" value="${config.effective_from || ''}" onchange="window.DocPrintConfigModule.updateRootField('effective_from', this.value)" />
              </div>
            </div>
          </div>
        </div>
      `;
    }

    if (this.activeDesignerTab === 'header') {
      return `
        <div>
          <h4 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 700; color: var(--text-primary);">
            Header & Branding Configuration
          </h4>

          <div style="margin-bottom: 14px;">
            <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Document Main Title</label>
            <input type="text" class="form-control form-control-sm" value="${this.escapeHtml(hc.doc_title || '')}" onchange="window.DocPrintConfigModule.updateSetting('header_config', 'doc_title', this.value)" placeholder="e.g. WORKSHOP JOB CARD" />
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Logo Placement</label>
              <select class="form-control form-control-sm" onchange="window.DocPrintConfigModule.updateSetting('header_config', 'logo_position', this.value)">
                <option value="left" ${hc.logo_position === 'left' ? 'selected' : ''}>Left (Beside Details)</option>
                <option value="center" ${hc.logo_position === 'center' ? 'selected' : ''}>Center (Above Details)</option>
                <option value="right" ${hc.logo_position === 'right' ? 'selected' : ''}>Right</option>
                <option value="none" ${hc.logo_position === 'none' ? 'selected' : ''}>Do Not Print Logo</option>
              </select>
            </div>

            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Header Alignment</label>
              <select class="form-control form-control-sm" onchange="window.DocPrintConfigModule.updateSetting('header_config', 'alignment', this.value)">
                <option value="left" ${hc.alignment === 'left' ? 'selected' : ''}>Left Aligned</option>
                <option value="center" ${hc.alignment === 'center' ? 'selected' : ''}>Center Aligned</option>
                <option value="right" ${hc.alignment === 'right' ? 'selected' : ''}>Right Aligned</option>
              </select>
            </div>
          </div>

          <div style="margin-bottom: 16px;">
            <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 8px;">Facility & Organization Details Visibility</label>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
              <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
                <input type="checkbox" ${hc.show_company_name !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('header_config', 'show_company_name', this.checked)" />
                Show Company Name
              </label>

              <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
                <input type="checkbox" ${hc.show_facility_name !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('header_config', 'show_facility_name', this.checked)" />
                Show Facility Name
              </label>

              <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
                <input type="checkbox" ${hc.show_facility_address !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('header_config', 'show_facility_address', this.checked)" />
                Show Facility Address
              </label>

              <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
                <input type="checkbox" ${hc.show_contact_number !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('header_config', 'show_contact_number', this.checked)" />
                Show Contact Phone
              </label>

              <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
                <input type="checkbox" ${hc.show_email !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('header_config', 'show_email', this.checked)" />
                Show Email Address
              </label>

              <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
                <input type="checkbox" ${hc.show_gstin !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('header_config', 'show_gstin', this.checked)" />
                Show GSTIN & State Code
              </label>
            </div>

            ${this.supportsNextServiceDate(config.document_type) ? `
              <div style="margin-top: 10px; padding-top: 8px; border-top: 1px dashed var(--border-subtle);">
                <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; font-weight: 600; color: var(--text-primary);">
                  <input type="checkbox" id="chk-show-next-service-date" ${hc.show_next_service_date ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('header_config', 'show_next_service_date', this.checked)" />
                  Show Next Service Date
                </label>
              </div>
            ` : ''}
          </div>

          <div style="border-top: 1px solid var(--border-subtle); padding-top: 12px;">
            <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
              <input type="checkbox" ${hc.show_separator_border !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('header_config', 'show_separator_border', this.checked)" />
              Print Header Separator Border Line
            </label>
          </div>
        </div>
      `;
    }

    if (this.activeDesignerTab === 'body') {
      return `
        <div>
          <h4 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 700; color: var(--text-primary);">
            Body Sections & Dynamic Field Mapping
          </h4>

          <div style="margin-bottom: 14px; padding: 10px; background: rgba(0,0,0,0.02); border-radius: 6px; border: 1px solid var(--border-subtle);">
            <div style="font-weight: 600; font-size: 12px; color: var(--text-primary); margin-bottom: 6px;">Customer Information Section</div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_customer_name !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_customer_name', this.checked)" /> Customer Name
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_customer_mobile !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_customer_mobile', this.checked)" /> Mobile Number
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_customer_cin !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_customer_cin', this.checked)" /> CIN / Customer ID
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_customer_address !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_customer_address', this.checked)" /> Address & City
              </label>
            </div>
          </div>

          <div style="margin-bottom: 14px; padding: 10px; background: rgba(0,0,0,0.02); border-radius: 6px; border: 1px solid var(--border-subtle);">
            <div style="font-weight: 600; font-size: 12px; color: var(--text-primary); margin-bottom: 6px;">Vehicle Information Section</div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_vehicle_reg !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_vehicle_reg', this.checked)" /> Registration No
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_vehicle_model !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_vehicle_model', this.checked)" /> Make & Model
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_odometer !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_odometer', this.checked)" /> Odometer Reading (km)
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_chassis !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_chassis', this.checked)" /> Chassis / VIN Number
              </label>
            </div>
          </div>

          <div style="margin-bottom: 14px; padding: 10px; background: rgba(0,0,0,0.02); border-radius: 6px; border: 1px solid var(--border-subtle);">
            <div style="font-weight: 600; font-size: 12px; color: var(--text-primary); margin-bottom: 6px;">Workshop & Operational Fields</div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_complaints !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_complaints', this.checked)" /> Customer Complaints
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_technician !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_technician', this.checked)" /> Assigned Technician
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_advisor !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_advisor', this.checked)" /> Service Advisor
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_delivery_date !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_delivery_date', this.checked)" /> Promised Delivery Date
              </label>
            </div>
          </div>

          <div style="padding: 10px; background: rgba(0,0,0,0.02); border-radius: 6px; border: 1px solid var(--border-subtle);">
            <div style="font-weight: 600; font-size: 12px; color: var(--text-primary); margin-bottom: 6px;">Financial & Tax Summary Display</div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
              ${config.document_type === 'GP' ? `
                <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                  <input type="checkbox" ${bc.show_bill_totals !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_bill_totals', this.checked)" /> Bill Total Details
                </label>
              ` : ''}
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_tax_breakup !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_tax_breakup', this.checked)" /> CGST & SGST Breakup
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_discount !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_discount', this.checked)" /> Conditional Discount Row
              </label>
              ${config.document_type === 'GP' ? `
                <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                  <input type="checkbox" ${bc.show_payment_history !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_payment_history', this.checked)" /> Customer Paid History
                </label>
                <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                  <input type="checkbox" ${bc.show_outstanding_details !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_outstanding_details', this.checked)" /> Outstanding Details (If Due)
                </label>
              ` : ''}
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_amount_in_words !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_amount_in_words', this.checked)" /> Amount in Words
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                <input type="checkbox" ${bc.show_payment_mode !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('body_config', 'show_payment_mode', this.checked)" /> Payment Mode & Settlement
              </label>
            </div>
          </div>

          ${config.document_type === 'GP' ? `
            <div style="margin-top: 14px; padding: 10px; background: rgba(0,0,0,0.02); border-radius: 6px; border: 1px solid var(--border-subtle);">
              <div style="font-weight: 600; font-size: 12px; color: var(--text-primary); margin-bottom: 6px;">Gate Pass Signatory & Clearance Blocks</div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
                <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                  <input type="checkbox" ${fc.show_customer_sign !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('footer_config', 'show_customer_sign', this.checked)" /> Customer / Receiver Signature
                </label>
                <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                  <input type="checkbox" ${fc.show_advisor_sign !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('footer_config', 'show_advisor_sign', this.checked)" /> Delivered By (Workshop Staff)
                </label>
                <label style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer;">
                  <input type="checkbox" ${fc.show_auth_sign !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('footer_config', 'show_auth_sign', this.checked)" /> Security Gate Clearance
                </label>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }

    if (this.activeDesignerTab === 'columns') {
      const totalWidth = cc.filter(c => c.visible !== false).reduce((s, c) => s + Math.max(1, Number(c.width) || 10), 0);
      return `
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 8px; flex-wrap: wrap;">
            <div>
              <h4 style="margin: 0; font-size: 14px; font-weight: 700; color: var(--text-primary);">
                Table / Column Configuration
              </h4>
              <span style="font-size: 11px; color: var(--text-muted);">Enable, rename, align, and proportionally size columns</span>
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
              <span id="dpc-cols-total-width" style="font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: rgba(59,130,246,0.1); color: var(--primary-300, #2563eb);">Total: ${totalWidth}%</span>
              <button type="button" class="btn btn-secondary btn-xs" style="height: 24px; font-size: 10.5px; padding: 0 8px;" onclick="window.DocPrintConfigModule.normalizeColumnWidths()" title="Scale visible column widths to sum to 100%">Balance 100%</button>
            </div>
          </div>

          <div style="border: 1px solid var(--border-subtle); border-radius: 6px; overflow: hidden;">
            <table class="data-table" style="width: 100%; font-size: 11.5px;">
              <thead style="background: var(--bg-table-th, var(--bg-toolbar));">
                <tr>
                  <th style="width: 32px; text-align: center;">Show</th>
                  <th>Source Field</th>
                  <th>Display Label</th>
                  <th style="width: 90px;">Align</th>
                  <th style="width: 76px;">Width %</th>
                </tr>
              </thead>
              <tbody>
                ${cc.map((col, idx) => `
                  <tr>
                    <td style="text-align: center;">
                      <input 
                        type="checkbox" 
                        ${col.visible !== false ? 'checked' : ''} 
                        onchange="window.DocPrintConfigModule.updateColumn(${idx}, 'visible', this.checked)" 
                      />
                    </td>
                    <td style="font-family: monospace; color: var(--text-muted); font-size: 11px;">
                      ${col.field}
                    </td>
                    <td>
                      <input 
                        type="text" 
                        class="form-control form-control-sm" 
                        value="${this.escapeHtml(col.label || col.field)}" 
                        onchange="window.DocPrintConfigModule.updateColumn(${idx}, 'label', this.value)" 
                        style="padding: 2px 6px;"
                      />
                    </td>
                    <td>
                      <select class="form-control form-control-sm" style="padding: 2px 4px;" onchange="window.DocPrintConfigModule.updateColumn(${idx}, 'align', this.value)">
                        <option value="left" ${col.align === 'left' ? 'selected' : ''}>Left</option>
                        <option value="center" ${col.align === 'center' ? 'selected' : ''}>Center</option>
                        <option value="right" ${col.align === 'right' ? 'selected' : ''}>Right</option>
                      </select>
                    </td>
                    <td>
                      <input 
                        type="number" 
                        min="1"
                        max="80"
                        class="form-control form-control-sm dpc-col-width-input" 
                        data-col-idx="${idx}"
                        value="${col.width || 10}" 
                        oninput="window.DocPrintConfigModule.updateColumnWidthLive(${idx}, this.value)"
                        onchange="window.DocPrintConfigModule.updateColumnWidthLive(${idx}, this.value, true); this.value = (window.DocPrintConfigModule.getAllConfigs().find(c=>c.id===window.DocPrintConfigModule.activeConfigId)?.columns_config?.[${idx}]?.width || 1);" 
                        style="padding: 2px 4px; text-align: center;"
                      />
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (this.activeDesignerTab === 'footer') {
      const sigFields = this.getSignatureFieldDefs(config.document_type, fc, bc);
      return `
        <div>
          <h4 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 700; color: var(--text-primary);">
            Footer, Signatures & Legal Terms
          </h4>

          <div style="margin-bottom: 14px;">
            <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Terms & Conditions Text</label>
            <textarea class="form-control form-control-sm" rows="3" onchange="window.DocPrintConfigModule.updateSetting('footer_config', 'terms_conditions', this.value)">${this.escapeHtml(fc.terms_conditions || '')}</textarea>
          </div>

          <div style="margin-bottom: 14px;">
            <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Customer Declaration & Handover Statement</label>
            <textarea class="form-control form-control-sm" rows="2" onchange="window.DocPrintConfigModule.updateSetting('footer_config', 'customer_declaration', this.value)">${this.escapeHtml(fc.customer_declaration || '')}</textarea>
          </div>

          <div style="margin-bottom: 14px;">
            <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 6px;">Signatory & Authorization Blocks</label>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
              ${sigFields.map(sf => `
                <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
                  <input type="checkbox" ${sf.enabled ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('footer_config', '${sf.key}', this.checked)" /> ${this.escapeHtml(sf.configLabel)}
                </label>
              `).join('')}
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 4px;">Thank You Greeting</label>
              <input type="text" class="form-control form-control-sm" value="${this.escapeHtml(fc.thank_you_msg || 'Thank you for choosing us! Ride safe.')}" onchange="window.DocPrintConfigModule.updateSetting('footer_config', 'thank_you_msg', this.value)" />
            </div>

            <div style="padding-top: 18px;">
              <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
                <input type="checkbox" ${fc.show_timestamp !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('footer_config', 'show_timestamp', this.checked)" />
                Print Generation Timestamp
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; margin-top: 4px;">
                <input type="checkbox" ${fc.show_page_number !== false ? 'checked' : ''} onchange="window.DocPrintConfigModule.updateSetting('footer_config', 'show_page_number', this.checked)" />
                Print Page Number (e.g. Page 1 of 1)
              </label>
            </div>
          </div>
        </div>
      `;
    }

    if (this.activeDesignerTab === 'preview') {
      return `
        <div>
          <h4 style="margin: 0 0 10px 0; font-size: 14px; font-weight: 700; color: var(--text-primary);">
            Document Print Preview & Inspection
          </h4>
          <p style="font-size: 12px; color: var(--text-muted); margin-bottom: 14px;">
            Inspect dynamic formatting and line wrapping. The panel on the right renders exact paper layout with applied fonts and borders.
          </p>

          <div style="padding: 12px; background: rgba(0,0,0,0.02); border: 1px solid var(--border-subtle); border-radius: 6px; margin-bottom: 14px;">
            <div style="font-weight: 600; font-size: 12px; color: var(--text-primary); margin-bottom: 4px;">Quick Actions</div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
              <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.triggerDesignerPrintTest()">🖨️ Send to Printer</button>
              <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.triggerDesignerPdfDownload()">📥 Download PDF</button>
            </div>
          </div>
        </div>
      `;
    }

    return '';
  },

  // 8. Updating In-Memory Designer Settings
  updateSetting(section, key, value) {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config) return;
    if (!config[section]) config[section] = {};
    config[section][key] = value;
    if (config.document_type !== 'GP' && section === 'body_config' && key === 'show_advisor') {
      if (!config.footer_config) config.footer_config = {};
      config.footer_config.show_advisor_sign = Boolean(value);
    } else if (config.document_type !== 'GP' && section === 'footer_config' && key === 'show_advisor_sign' && value) {
      if (!config.body_config) config.body_config = {};
      if (config.body_config.show_advisor === false) {
        config.body_config.show_advisor = true;
      }
    }
    config.updated_at = new Date().toISOString();
    this.refreshLivePreview();
  },

  updateRootField(key, value) {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config) return;
    config[key] = value;
    config.updated_at = new Date().toISOString();
    this.refreshLivePreview();
  },

  updateColumn(index, prop, value) {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config || !Array.isArray(config.columns_config) || !config.columns_config[index]) return;
    config.columns_config[index][prop] = value;
    config.updated_at = new Date().toISOString();
    if (prop === 'visible') this._updateTotalWidthBadge(config);
    this.refreshLivePreview();
  },

  updateColumnWidthLive(index, rawValue, finalize = false) {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config || !Array.isArray(config.columns_config) || !config.columns_config[index]) return;
    const num = parseInt(rawValue, 10);
    if (isNaN(num) || num < 1) {
      if (!finalize) return;
      config.columns_config[index].width = 1;
    } else {
      config.columns_config[index].width = Math.min(80, num);
    }
    config.updated_at = new Date().toISOString();
    this._updateTotalWidthBadge(config);
    this.refreshLivePreview();
  },

  _updateTotalWidthBadge(config) {
    const badge = document.getElementById('dpc-cols-total-width');
    if (!badge || !config) return;
    const total = (config.columns_config || []).filter(c => c.visible !== false).reduce((s, c) => s + Math.max(1, Number(c.width) || 10), 0);
    badge.textContent = `Total: ${total}%`;
  },

  normalizeColumnWidths() {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config || !Array.isArray(config.columns_config)) return;
    const visIndices = config.columns_config.map((c, i) => c.visible !== false ? i : -1).filter(i => i !== -1);
    if (visIndices.length === 0) return;
    const totalRaw = visIndices.reduce((s, i) => s + Math.max(1, Number(config.columns_config[i].width) || 10), 0);
    let allocated = 0;
    visIndices.forEach((colIdx, pos) => {
      if (pos === visIndices.length - 1) {
        config.columns_config[colIdx].width = Math.max(1, 100 - allocated);
      } else {
        const scaled = Math.max(1, Math.round((Math.max(1, Number(config.columns_config[colIdx].width) || 10) / totalRaw) * 100));
        config.columns_config[colIdx].width = scaled;
        allocated += scaled;
      }
    });
    config.updated_at = new Date().toISOString();
    const controlsPanel = document.getElementById('designer-controls-panel');
    if (controlsPanel) controlsPanel.innerHTML = this.renderDesignerTabContent(config);
    this.refreshLivePreview();
  },

  setPreviewSampleMode(mode) {
    this.previewSampleMode = mode;
    this.refreshLivePreview();
  },

  refreshLivePreview() {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    const target = document.getElementById('designer-preview-target');
    if (config && target) {
      target.style.padding = `${(config.page_settings?.margin_top || 8)}mm ${(config.page_settings?.margin_right || 10)}mm ${(config.page_settings?.margin_bottom || 8)}mm ${(config.page_settings?.margin_left || 10)}mm`;
      target.style.fontFamily = config.page_settings?.font_family || 'Inter, sans-serif';
      target.style.fontSize = config.page_settings?.font_size || '11px';
      target.style.lineHeight = config.page_settings?.line_spacing || '1.3';
      target.innerHTML = this.renderDocumentHtml(config, this.getPreviewData(config), { isPreview: true });
    }
    this.updateDesignerActionButtons();
  },

  // 9. Document HTML Rendering Engine (BRD Section 8.4 - 8.10, 8.17)
  renderDocumentHtml(config, data, renderOpts = {}) {
    if (!config) return '<div>No template configuration found.</div>';
    if (!data) data = this.getSampleData(config.document_type);

    const ps = config.page_settings || {};
    const hc = config.header_config || {};
    const bc = config.body_config || {};
    const cc = (config.columns_config || []).filter(c => c.visible !== false);
    const fc = config.footer_config || {};
    const primaryColor = ps.primary_color || '#1e3a8a';

    // 1. Header Section (Resolved live from Organization Master & Facility Master)
    const liveMaster = (window.DB && typeof window.DB.resolveOrgAndFacilityDetails === 'function')
      ? window.DB.resolveOrgAndFacilityDetails(data.plant_id || data.facility_id || (config.facility_id && config.facility_id !== 'ALL' ? config.facility_id : null))
      : null;
    const companyName = data.company_name || (liveMaster && liveMaster.company_name) || '';
    const facilityName = data.facility_name || (liveMaster && liveMaster.facility_name) || '';
    const facilityAddress = (data.facility_address !== undefined && data.facility_address !== null && data.facility_address !== '')
      ? data.facility_address
      : ((liveMaster && liveMaster.facility_address) || '');
    const facilityContact = (data.facility_mobile !== undefined && data.facility_mobile !== null && data.facility_mobile !== '')
      ? data.facility_mobile
      : ((liveMaster && liveMaster.facility_mobile) || '');
    const facilityEmail = (data.facility_email !== undefined && data.facility_email !== null && data.facility_email !== '')
      ? data.facility_email
      : ((liveMaster && liveMaster.facility_email) || '');
    const facilityGstin = (data.facility_gstin !== undefined && data.facility_gstin !== null && data.facility_gstin !== '')
      ? data.facility_gstin
      : ((liveMaster && liveMaster.facility_gstin) || '');
    const logoUrl = (data.logo || (liveMaster && liveMaster.logo) || '');

    const headerHtml = `
      <div style="border-bottom: ${hc.show_separator_border !== false ? `2px solid ${primaryColor}` : 'none'}; padding-bottom: 8px; margin-bottom: 12px;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 14px;">
          ${hc.logo_position === 'left' ? `
            <div style="display: flex; align-items: center; justify-content: center; width: 70px; height: 70px; border-radius: 6px; background: rgba(30, 58, 138, 0.08); border: 1px solid rgba(30, 58, 138, 0.2); flex-shrink: 0; overflow: hidden;">
              ${logoUrl ? `<img src="${this.escapeHtml(logoUrl)}" alt="Logo" style="width: 100%; height: 100%; object-fit: contain;" />` : `<span style="font-size: 32px;">🏍️</span>`}
            </div>
          ` : ''}

          <div style="flex: 1; text-align: ${hc.alignment || 'left'};">
            ${(hc.show_company_name !== false && companyName) ? `
              <div style="font-size: 16px; font-weight: 800; color: ${primaryColor}; text-transform: uppercase; letter-spacing: 0.5px;">
                ${this.escapeHtml(companyName)}
              </div>
            ` : ''}

            ${(hc.show_facility_name !== false && facilityName) ? `
              <div style="font-size: 13px; font-weight: 700; color: #111827; margin-top: 1px;">
                ${this.escapeHtml(facilityName)}
              </div>
            ` : ''}

            ${(hc.show_facility_address !== false && facilityAddress) ? `
              <div style="font-size: 10.5px; color: #4b5563; margin-top: 1px;">
                ${this.escapeHtml(facilityAddress)}
              </div>
            ` : ''}

            <div style="font-size: 10.5px; color: #4b5563; margin-top: 1px; display: flex; gap: 10px; flex-wrap: wrap; justify-content: ${hc.alignment === 'center' ? 'center' : (hc.alignment === 'right' ? 'flex-end' : 'flex-start')};">
              ${(hc.show_contact_number !== false && facilityContact) ? `<span><b>Tel:</b> ${this.escapeHtml(facilityContact)}</span>` : ''}
              ${(hc.show_email !== false && facilityEmail) ? `<span><b>Email:</b> ${this.escapeHtml(facilityEmail)}</span>` : ''}
              ${(hc.show_gstin !== false && facilityGstin) ? `<span><b>GSTIN:</b> ${this.escapeHtml(facilityGstin)}</span>` : ''}
            </div>
          </div>

          <div style="text-align: right; flex-shrink: 0; min-width: 170px;">
            <div style="font-size: 13px; font-weight: 800; color: ${primaryColor}; border: ${config.document_type === 'STOCK_ADJUSTMENT' || config.document_type === 'OPENING_STOCK' ? '2px solid #111827' : `1.5px solid ${primaryColor}`}; padding: 3px 8px; border-radius: 4px; display: inline-block; background: ${config.document_type === 'OPENING_STOCK' ? '#f3f4f6' : (config.document_type === 'STOCK_ADJUSTMENT' ? '#ffffff' : 'rgba(30,58,138,0.04)')};">
              ${this.escapeHtml(hc.doc_title || 'DOCUMENT')}
            </div>
            <div style="font-size: 11px; margin-top: 4px;">
              <b>${config.document_type === 'RECEIVE_TRANSFER' ? 'Receipt No:' : (config.document_type === 'TRANSFER' ? 'Transfer No:' : (config.document_type === 'OPENING_STOCK' ? 'Batch / Voucher:' : 'No:'))}</b> <span style="font-family: monospace; font-weight: 700;">${data.document_number || 'DOC/2026/001'}</span>
            </div>
            <div style="font-size: 11px; color: #4b5563;">
              <b>${config.document_type === 'OPENING_STOCK' ? 'Opening Date:' : (config.document_type === 'RECEIVE_TRANSFER' ? 'Receipt Date:' : 'Date:')}</b> ${data.document_date ? (window.formatDate ? window.formatDate(data.document_date) : data.document_date) : '28-10-2026'}
            </div>
            ${config.document_type === 'ADV_RCPT' && data.receipt_time ? `
              <div style="font-size: 10.5px; color: #4b5563;">
                <b>Time:</b> ${this.escapeHtml(data.receipt_time)}
              </div>
            ` : ''}
            ${(!['STOCK_ADJUSTMENT', 'OPENING_STOCK', 'TRANSFER', 'RECEIVE_TRANSFER', 'PO', 'GRN', 'RCPT', 'ADV_RCPT', 'GP'].includes(this._canonicalDocType(config.document_type)) && bc.show_delivery_date !== false) ? `
              <div style="font-size: 11px; color: #0f172a; font-weight: 600; margin-top: 2px;">
                <b>Promised Delivery Date:</b> ${this.escapeHtml((() => {
                  if (!data.delivery_date) return '—';
                  const raw = String(data.delivery_date).trim();
                  if (window.formatDate && (/^\d{4}-\d{2}-\d{2}/.test(raw) || /^\d{1,2}-[A-Za-z]{3}-\d{4}$/.test(raw))) {
                    const formatted = window.formatDate(raw);
                    if (formatted && !String(formatted).includes('Invalid') && !String(formatted).includes('NaN')) return formatted;
                  }
                  return raw;
                })())}
              </div>
            ` : ''}
            ${config.document_type === 'OPENING_STOCK' && data.financial_year ? `
              <div style="font-size: 11px; color: #4b5563;">
                <b>Financial Year:</b> <strong>${this.escapeHtml(data.financial_year)}</strong>
              </div>
            ` : ''}
            ${(this.supportsNextServiceDate(config.document_type) && hc.show_next_service_date) ? `
              <div style="font-size: 11px; color: #1e40af; font-weight: 700; margin-top: 2px;">
                <b>Next Service Date:</b> ${data.next_service_date || data.next_service_due_date ? (window.formatDate ? window.formatDate(data.next_service_date || data.next_service_due_date) : (data.next_service_date || data.next_service_due_date)) : '19-01-2027'}
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;

    // 2. Body Details (Context-aware: Customer & Vehicle for Workshop/Billing, Vendor & Order for PO/GRN, Transit for Transfer/Dispatch)
    let bodyDetailsHtml = '';
    const isProcurement = config.document_type === 'PO' || config.document_type === 'GRN';
    const isLogistics = config.document_type === 'TRANSFER' || config.document_type === 'DISPATCH';

    if (config.document_type === 'STOCK_ADJUSTMENT') {
      bodyDetailsHtml = `
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11.5px; border: 1px solid #d1d5db;">
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; width: 25%; font-weight: 600;">Store / Warehouse:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; width: 25%; font-weight: 700;">${this.escapeHtml(data.store_name || data.warehouse_name || 'Mauli Store I')}</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; width: 25%; font-weight: 600;">Adjustment Mode:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; width: 25%; font-weight: 700;">${this.escapeHtml(data.adjustment_mode || (data.mode === 'COUNT' ? 'Physical Count Variance' : 'Quantity Write-Off / Inward'))}</td>
          </tr>
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; font-weight: 600;">Reason Category:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-weight: 600;">${this.escapeHtml(data.reason_category || data.reason || 'Handling Damage & Breakage')}</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; font-weight: 600;">Voucher Status:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-weight: 700;">
              <span style="display: inline-block; padding: 2px 7px; border-radius: 3px; font-size: 10.5px; ${data.status === 'APPROVED' ? 'background: #dcfce7; color: #15803d;' : 'background: #fef3c7; color: #b45309;'}">${data.status === 'APPROVED' ? 'APPROVED & POSTED' : (data.status || 'PENDING_APPROVAL')}</span>
            </td>
          </tr>
        </table>
      `;
    } else if (config.document_type === 'OPENING_STOCK') {
      bodyDetailsHtml = `
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11.5px; border: 1px solid #d1d5db;">
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; width: 22%; font-weight: 600;">Store / Warehouse:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; width: 28%; font-weight: 700;">${this.escapeHtml(data.store_name || 'Mauli Store I')}</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; width: 22%; font-weight: 600;">Facility:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; width: 28%; font-weight: 700;">${this.escapeHtml(data.facility_name || 'Mauli Service Center - I')}</td>
          </tr>
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; font-weight: 600;">Source / Reference:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db;">${this.escapeHtml(data.source_reference || data.ref_no || 'Manual Entry')}</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; background: #f9fafb; font-weight: 600;">Batch Status:</td>
            <td style="padding: 6px 8px; border: 1px solid #d1d5db; font-weight: 700;">
              <span style="display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; ${data.status === 'POSTED' ? 'background: #dcfce7; color: #166534;' : data.status === 'APPROVED' ? 'background: #dbeafe; color: #1e40af;' : data.status === 'SUBMITTED' ? 'background: #fef3c7; color: #92400e;' : 'background: #f3f4f6; color: #374151;'}">${data.status || 'SUBMITTED'}</span>
            </td>
          </tr>
        </table>
      `;
    } else if (config.document_type === 'RECEIVE_TRANSFER') {
      bodyDetailsHtml = `
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11.5px; border: 1px solid #cbd5e1; background: #f8fafc;">
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; width: 25%; font-weight: 600; color: #475569;">Receiving Store:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; width: 25%; font-weight: 700; color: #0f172a;">${this.escapeHtml(data.store_name || data.facility_name || 'Mauli Store II')}</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; width: 25%; font-weight: 600; color: #475569;">Origin / Dispatch Store:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; width: 25%; font-weight: 700; color: #0f172a;">${this.escapeHtml(data.source_store || 'Mauli Store I')}</td>
          </tr>
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600; color: #475569;">Transfer Number Ref:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-family: monospace; font-weight: 700;">${this.escapeHtml(data.transfer_number || 'TRF/2026/0001')}</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600; color: #475569;">Receiving Officer:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600;">${this.escapeHtml(data.received_by || data.storekeeper_name || 'Storekeeper')}</td>
          </tr>
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600; color: #475569;">Vehicle Ref:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-family: monospace;">${this.escapeHtml(data.vehicle_reg || '—')}</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600; color: #475569;">Receipt Status:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 700; color: #059669;">✓ ${this.escapeHtml(data.status || 'COMPLETED / IN STOCK')}</td>
          </tr>
        </table>
      `;
    } else if (config.document_type === 'TRANSFER') {
      bodyDetailsHtml = `
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11.5px; border: 1px solid #cbd5e1; background: #f8fafc;">
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; width: 25%; font-weight: 600; color: #475569;">Source Store / Facility:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; width: 25%; font-weight: 700; color: #0f172a;">${this.escapeHtml(data.source_store || data.facility_name || 'Mauli Store I')}</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; width: 25%; font-weight: 600; color: #475569;">Destination Store:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; width: 25%; font-weight: 700; color: #0f172a;">${this.escapeHtml(data.dest_store || data.customer_name || 'Mauli Store II')}</td>
          </tr>
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600; color: #475569;">Vehicle Reg No:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-family: monospace; font-weight: 700;">${this.escapeHtml(data.vehicle_reg || 'MH-12-TR-9988')}</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600; color: #475569;">Transporter / Carrier:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600;">${this.escapeHtml(data.transporter || 'Internal Transit')}</td>
          </tr>
          <tr>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600; color: #475569;">Transfer Purpose / Reason:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1;">${this.escapeHtml(data.complaints || data.remarks || 'Stock replenishment')}</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600; color: #475569;">Transit Status:</td>
            <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 700; color: #d97706;">${this.escapeHtml(data.status || 'DISPATCHED')}</td>
          </tr>
        </table>
      `;
    } else if (config.document_type === 'ADV_RCPT') {
      const custSub = [
        bc.show_customer_cin !== false && data.customer_cin ? (/^\s*CIN\b/i.test(data.customer_cin) ? data.customer_cin : `CIN: ${data.customer_cin}`) : '',
        bc.show_customer_mobile !== false && data.customer_mobile ? data.customer_mobile : ''
      ].filter(Boolean).join(' • ');
      const vehLine = [
        bc.show_vehicle_reg !== false ? data.vehicle_reg : '',
        bc.show_vehicle_model !== false && data.vehicle_model ? `(${data.vehicle_model})` : ''
      ].filter(Boolean).join(' ');
      bodyDetailsHtml = `
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; background: #f8fafc; padding: 8px 10px; border-radius: 6px; border: 1px solid #cbd5e1; margin-bottom: 12px; font-size: 11px;">
          <div>
            <div style="color: #64748b; font-size: 9.5px; text-transform: uppercase; font-weight: 600;">Receipt No</div>
            <div style="font-family: monospace; font-weight: 700; color: ${primaryColor};">${this.escapeHtml(data.document_number || 'ADV/2026-27/00001')}</div>
          </div>
          ${bc.show_customer_name !== false ? `
            <div>
              <div style="color: #64748b; font-size: 9.5px; text-transform: uppercase; font-weight: 600;">Customer</div>
              <div style="font-weight: 700; color: #0f172a;">${this.escapeHtml(data.customer_name || 'Walk-in Customer')}</div>
              ${bc.show_customer_address && data.customer_address ? `<div style="font-size: 9.5px; color: #64748b;">${this.escapeHtml(data.customer_address)}</div>` : ''}
            </div>
          ` : ''}
          ${(bc.show_customer_cin !== false || bc.show_customer_mobile !== false) ? `
            <div>
              <div style="color: #64748b; font-size: 9.5px; text-transform: uppercase; font-weight: 600;">CIN / Mobile</div>
              <div style="font-family: monospace; color: #6d28d9; font-weight: 600;">${this.escapeHtml(custSub || '—')}</div>
            </div>
          ` : ''}
          ${(bc.show_vehicle_reg !== false || bc.show_vehicle_model !== false) ? `
            <div>
              <div style="color: #64748b; font-size: 9.5px; text-transform: uppercase; font-weight: 600;">Vehicle & Job Card</div>
              <div style="font-family: monospace; font-weight: 700; color: #0f172a;">${this.escapeHtml(vehLine || '—')}${data.job_card_no ? ` (${this.escapeHtml(data.job_card_no)})` : ''}</div>
            </div>
          ` : ''}
        </div>
      `;
    } else if (config.document_type === 'GRN') {
      const inwardType = data.grn_type_display || (data.po_number && data.po_number !== 'Direct Inward' ? 'With PO' : 'Direct Inward (Without PO)');
      const poDisplay = (data.po_number && data.po_number !== 'Direct Inward') ? data.po_number : 'Direct Inward';
      const isApproved = data.status === 'APPROVED' || data.status === 'COMPLETED' || data.inspection_status === 'APPROVED';
      const storekeeperName = data.storekeeper_name || data.received_by || data.created_by || 'Storekeeper';
      const approverName = data.approved_by || 'Store Manager';

      bodyDetailsHtml = `
        <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 10px; margin-bottom: 12px; font-size: 11px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 12px;">
          <div>
            <div style="font-weight: 700; color: #166534; text-transform: uppercase; font-size: 10px; margin-bottom: 4px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px; display: flex; justify-content: space-between;">
              <span>Vendor & Receiving Store Particulars</span>
              <span style="font-family: monospace; background: #e2e8f0; padding: 1px 6px; border-radius: 3px; color: #334155;">${inwardType}</span>
            </div>
            <div style="display: grid; grid-template-columns: 110px 1fr; gap: 2px 8px; margin-top: 4px;">
              <span style="color: #64748b;">Supplier / Vendor:</span>
              <strong style="color: #0f172a;">${this.escapeHtml(data.supplier_name || data.customer_name || 'Vendor')}</strong>
              <span style="color: #64748b;">Receiving Store:</span>
              <strong>${this.escapeHtml(data.store_name || data.warehouse_name || data.facility_name || 'Main Store')}</strong>
              <span style="color: #64748b;">PO Reference:</span>
              <span style="font-family: monospace; font-weight: 600;">${this.escapeHtml(poDisplay)}</span>
              ${data.inward_purpose ? `
                <span style="color: #64748b;">Inward Purpose:</span>
                <span>${this.escapeHtml(data.inward_purpose)}</span>
              ` : ''}
            </div>
          </div>

          <div>
            <div style="font-weight: 700; color: #166534; text-transform: uppercase; font-size: 10px; margin-bottom: 4px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px; display: flex; justify-content: space-between;">
              <span>Document & Verification References</span>
              <span style="color: ${isApproved ? '#15803d' : '#d97706'}; font-weight: 700;">${isApproved ? '✓ APPROVED / IN STOCK' : '⏳ PENDING APPROVAL'}</span>
            </div>
            <div style="display: grid; grid-template-columns: 110px 1fr; gap: 2px 8px; margin-top: 4px;">
              <span style="color: #64748b;">Delivery Challan #:</span>
              <strong style="font-family: monospace;">${this.escapeHtml(data.challan_no || '—')}</strong>
              <span style="color: #64748b;">Invoice No / Date:</span>
              <span>${this.escapeHtml(data.invoice_no || '—')}${data.invoice_date ? ` (${window.formatDate ? window.formatDate(data.invoice_date) : data.invoice_date})` : ''}</span>
              <span style="color: #64748b;">Received Date:</span>
              <span>${data.document_date ? (window.formatDate ? window.formatDate(data.document_date) : data.document_date) : '—'}</span>
              <span style="color: #64748b;">Storekeeper:</span>
              <span>${this.escapeHtml(storekeeperName)}</span>
              ${isApproved ? `
                <span style="color: #64748b;">Approved By:</span>
                <span style="color: #15803d; font-weight: 600;">${this.escapeHtml(approverName)}</span>
              ` : ''}
            </div>
          </div>
        </div>
      `;
    } else if (isProcurement) {
      bodyDetailsHtml = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; font-size: 11px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 10px;">
          <div>
            <div style="font-weight: 700; color: #1e293b; text-transform: uppercase; font-size: 10.5px; margin-bottom: 3px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px;">
              Vendor / Supplier Particulars
            </div>
            <div><b>Supplier:</b> ${this.escapeHtml(data.customer_name || 'Vendor')}</div>
            ${data.customer_mobile ? `<div><b>Contact:</b> ${this.escapeHtml(data.customer_mobile)}</div>` : ''}
            ${data.customer_address ? `<div><b>Address:</b> ${this.escapeHtml(data.customer_address)}</div>` : ''}
          </div>
          <div>
            <div style="font-weight: 700; color: #1e293b; text-transform: uppercase; font-size: 10.5px; margin-bottom: 3px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px;">
              Order & Commercial Terms
            </div>
            <div><b>Expected Date:</b> ${data.delivery_date || data.document_date ? (window.formatDate ? window.formatDate(data.delivery_date || data.document_date) : this.escapeHtml(data.delivery_date || data.document_date)) : '—'}</div>
            <div><b>Payment Terms:</b> ${this.escapeHtml(data.payment_mode || 'Net 30 Days')}</div>
            <div><b>Authorized By:</b> ${this.escapeHtml(data.advisor_name || 'Procurement Head')}</div>
          </div>
        </div>
      `;
    } else if (isLogistics) {
      bodyDetailsHtml = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; font-size: 11px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 10px;">
          <div>
            <div style="font-weight: 700; color: #1e293b; text-transform: uppercase; font-size: 10.5px; margin-bottom: 3px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px;">
              Movement & Destination Info
            </div>
            <div><b>Consignee / Dest:</b> ${this.escapeHtml(data.customer_name || data.facility_name || 'Destination Store')}</div>
            ${data.customer_address ? `<div><b>Route / Address:</b> ${this.escapeHtml(data.customer_address)}</div>` : ''}
          </div>
          <div>
            <div style="font-weight: 700; color: #1e293b; text-transform: uppercase; font-size: 10.5px; margin-bottom: 3px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px;">
              Security & Transit Authorization
            </div>
            <div><b>Gate Pass Date:</b> ${data.document_date ? (window.formatDate ? window.formatDate(data.document_date) : this.escapeHtml(data.document_date)) : '—'}</div>
            ${data.vehicle_reg ? `<div><b>Vehicle Reg:</b> <span style="font-family: monospace; font-weight: 700;">${this.escapeHtml(data.vehicle_reg)}</span></div>` : ''}
            <div><b>Status:</b> <span style="color: #059669; font-weight: 700;">AUTHORIZED EXIT</span></div>
          </div>
        </div>
      `;
    } else {
      bodyDetailsHtml = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; font-size: 11px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 10px;">
          <!-- Left: Customer info -->
          <div>
            <div style="font-weight: 700; color: #1e293b; text-transform: uppercase; font-size: 10.5px; margin-bottom: 3px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px;">
              Customer Particulars
            </div>
            ${bc.show_customer_name !== false ? `<div><b>Name:</b> ${this.escapeHtml(data.customer_name || 'Suresh Patil')}</div>` : ''}
            ${bc.show_customer_mobile !== false ? `<div><b>Mobile:</b> ${this.escapeHtml(data.customer_mobile || '9890123456')}</div>` : ''}
            ${bc.show_customer_cin !== false ? `<div><b>CIN:</b> ${this.escapeHtml(data.customer_cin || 'CIN-MH-1234')}</div>` : ''}
            ${bc.show_customer_address !== false ? `<div><b>Address:</b> ${this.escapeHtml(data.customer_address || 'Kothrud, Pune - 411038')}</div>` : ''}
          </div>

          <!-- Right: Vehicle Info -->
          <div>
            <div style="font-weight: 700; color: #1e293b; text-transform: uppercase; font-size: 10.5px; margin-bottom: 3px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px;">
              Vehicle Details
            </div>
            ${bc.show_vehicle_reg !== false ? `<div><b>Reg No:</b> <span style="font-family: monospace; font-weight: 700;">${this.escapeHtml(data.vehicle_reg || 'MH-12-AB-1234')}</span></div>` : ''}
            ${bc.show_vehicle_model !== false ? `<div><b>Model:</b> ${this.escapeHtml(data.vehicle_model || 'Honda Activa 6G (Matte Black)')}</div>` : ''}
            ${bc.show_odometer !== false ? `<div><b>Odometer:</b> ${this.escapeHtml(data.odometer || '0 km')}</div>` : ''}
            ${bc.show_chassis !== false ? `<div><b>Chassis:</b> ${this.escapeHtml(data.chassis_no || 'ME4JF50XXXXX987')}</div>` : ''}
          </div>
        </div>

        ${bc.show_complaints !== false && data.complaints ? `
          <div style="margin-bottom: 10px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px; padding: 6px 10px; background: #ffffff;">
            <div style="font-weight: 700; color: #1e293b; font-size: 10.5px; margin-bottom: 2px;">Customer Reported Complaints / Scope of Work:</div>
            <div style="color: #334155;">${this.escapeHtml(data.complaints)}</div>
          </div>
        ` : ''}
        ${bc.show_technician !== false ? `
          <div style="margin-bottom: 10px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px; padding: 6px 10px; background: #f8fafc;">
            <b style="color: #475569;">Assigned Technician:</b> <span style="color: #0f172a; font-weight: 600;">${this.escapeHtml(data.technician_name || '—')}</span>
          </div>
        ` : ''}
      `;
    }

    // Specialized Vehicle Handover Details for Delivery Gate Pass (GP)
    if (config.document_type === 'GP') {
      const isReprint = Number(data.reprint_count || 0) > 0;
      const lastReprint = isReprint && Array.isArray(data.reprint_history) && data.reprint_history.length > 0
        ? data.reprint_history[data.reprint_history.length - 1]
        : null;

      bodyDetailsHtml += `
        ${isReprint ? `
          <div style="background: #fef3c7; border: 1.5px solid #f59e0b; border-radius: 4px; padding: 5px 10px; margin-bottom: 10px; font-size: 10.5px; color: #92400e; font-weight: 700; display: flex; justify-content: space-between; align-items: center;">
            <span>⚠️ REPRINT / DUPLICATE COPY #${data.reprint_count} (Original Gate Pass: ${this.escapeHtml(data.document_number)})</span>
            <span>Reprinted: ${lastReprint ? (lastReprint.date_display || lastReprint.date_time) : ''} by ${lastReprint ? (lastReprint.reprinted_by || '') : ''}</span>
          </div>
        ` : ''}

        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 4px; padding: 8px 12px; margin-bottom: 12px; font-size: 11px;">
          <div style="font-weight: 700; color: #166534; text-transform: uppercase; font-size: 10.5px; margin-bottom: 6px; border-bottom: 1px dashed #bbf7d0; padding-bottom: 3px; display: flex; justify-content: space-between;">
            <span>Vehicle Handover Details</span>
            <span style="color: #15803d; font-weight: 800;">✓ STATUS: VEHICLE DELIVERED</span>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px;">
            <div><b>Delivered To:</b> ${this.escapeHtml(data.delivered_to || 'Customer')}</div>
            <div><b>Receiver Name:</b> <strong>${this.escapeHtml(data.receiver_name || data.customer_name || 'Customer')}</strong></div>
            <div><b>Receiver Mobile:</b> ${this.escapeHtml(data.receiver_mobile || data.customer_mobile || '—')}</div>
            <div><b>Relationship:</b> ${this.escapeHtml(data.relationship || 'Self')}</div>
            ${data.id_proof_type && data.id_proof_type !== 'None / Not Required' ? `
              <div><b>ID Proof:</b> ${this.escapeHtml(data.id_proof_type)}${data.id_proof_number ? ` (${this.escapeHtml(data.id_proof_number)})` : ''}</div>
            ` : '<div><b>ID Proof:</b> Verified at Handover</div>'}
            <div><b>Handover Date & Time:</b> ${this.escapeHtml(data.handover_datetime || data.delivery_date || data.document_date || '—')}</div>
            <div><b>Delivered By (Officer):</b> ${this.escapeHtml(data.delivered_by || data.advisor_name || 'Service Staff')}</div>
            <div><b>Security Verified By:</b> ${this.escapeHtml(data.security_verified_by || 'Gate Security Guard')}</div>
            <div><b>Linked Job Card:</b> <span style="font-family: monospace; font-weight: 700;">${this.escapeHtml(data.job_card_no || '—')}</span></div>
            <div><b>Latest Bill Revision Ref:</b> <span style="font-family: monospace; font-weight: 700; color: #2563eb;">${this.escapeHtml(data.invoice_no || '—')}${data.bill_revision_no ? ` (Rev R${data.bill_revision_no})` : ''}</span></div>
          </div>
          ${data.delivery_remarks ? `
            <div style="margin-top: 6px; padding-top: 4px; border-top: 1px dashed #bbf7d0; color: #374151; font-size: 10.5px;">
              <b>Delivery Remarks:</b> ${this.escapeHtml(data.delivery_remarks)}
            </div>
          ` : ''}
          ${data.credit_authorized_by ? `
            <div style="margin-top: 6px; padding: 4px 8px; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 4px; font-size: 10px; color: #b45309;">
              ⚠️ <b>Credit Release Authorized by:</b> ${this.escapeHtml(data.credit_authorized_by)} &bull; <b>Reason:</b> ${this.escapeHtml(data.credit_authorization_reason || 'Approved credit handover')}
            </div>
          ` : ''}
        </div>
      `;
    }

    // 3. Line Items Table
    const items = data.items || [];
    const totalColWeight = cc.reduce((s, c) => s + Math.max(1, Number(c.width) || 10), 0);
    const getColWidthCss = (c) => `${((Math.max(1, Number(c.width) || 10) / (totalColWeight || 1)) * 100).toFixed(2)}%`;
    const isDenseTable = cc.length >= 9;
    const cellPad = isDenseTable ? '5px 4px' : '6px 8px';
    const tableFontSize = cc.length >= 11 ? '9px' : (isDenseTable ? '9.5px' : '10.5px');
    const tableHtml = `
      <div style="margin-bottom: 12px; border: 1px solid #cbd5e1; border-radius: 4px; overflow: hidden;">
        <table style="width: 100%; table-layout: fixed; border-collapse: collapse; font-size: ${tableFontSize};">
          <colgroup>
            ${cc.map(c => `<col style="width: ${getColWidthCss(c)};" />`).join('')}
          </colgroup>
          <thead style="background: #f1f5f9; border-bottom: 1px solid #cbd5e1;">
            <tr>
              ${cc.map(c => `
                <th style="padding: ${cellPad}; text-align: ${c.align || 'left'}; font-weight: 700; color: #1e293b; width: ${getColWidthCss(c)}; border-right: 1px solid #e2e8f0; overflow-wrap: break-word; word-break: normal;">
                  ${this.escapeHtml(c.label || c.field)}
                </th>
              `).join('')}
            </tr>
          </thead>
          <tbody>
            ${items.length === 0 ? `
              <tr><td colspan="${cc.length}" style="text-align: center; padding: 12px; color: #64748b;">No line items recorded.</td></tr>
            ` : items.map((it, idx) => `
              <tr style="border-bottom: 1px solid #e2e8f0;">
                ${cc.map(c => {
                  let val = '';
                  if (c.field === 'sr_no') val = idx + 1;
                  else if (c.field === 'item_code') val = `<span style="font-family: monospace; font-weight: 700; color: #1d4ed8;">${this.escapeHtml(it.item_code || it.code || '-')}</span>`;
                  else if (c.field === 'description') {
                    if (config.document_type === 'STOCK_ADJUSTMENT') {
                      val = `<div><div style="font-weight: 700; color: #111827;">${this.escapeHtml(it.item_code || it.code || '')}</div><div style="font-size: 10.5px; color: #4b5563;">${this.escapeHtml(it.description || it.name || it.item_name || '')}</div></div>`;
                    } else if (config.document_type === 'ADV_RCPT' && it.sub_note) {
                      val = `<div><b>${this.escapeHtml(it.description || '-')}</b><div style="font-size: 10px; color: #64748b; margin-top: 2px;">${this.escapeHtml(it.sub_note)}</div></div>`;
                    } else {
                      val = `<b>${this.escapeHtml(it.description || it.name || it.item_name || '-')}</b>`;
                    }
                  }
                  else if (c.field === 'category') val = `<span style="font-size: 10px;">${this.escapeHtml(it.category || 'SPARE PARTS')}</span>`;
                  else if (c.field === 'bin_id' || c.field === 'bin_location') {
                    const bDisplay = it.bin_code || (window.DB && typeof window.DB.resolveItemMappedBin === 'function' ? window.DB.resolveItemMappedBin(it.item_code || it.code || it.item_id, it.bin_id || it.bin_location || it.bin).bin_code : (it.bin_id || it.bin_location || it.bin)) || '—';
                    val = `<span style="font-family: monospace;">${this.escapeHtml(bDisplay)}</span>`;
                  }
                  else if (c.field === 'batch_number' || c.field === 'batch_no') val = `<span style="font-family: monospace; color: #1e40af; font-weight: 600;">${this.escapeHtml(it.batch_number || it.batch_no || '—')}</span>`;
                  else if (c.field === 'book_qty') val = it.book_qty !== undefined ? it.book_qty : '—';
                  else if (c.field === 'physical_qty' || c.field === 'count_qty') val = `<b>${it.physical_qty !== undefined ? it.physical_qty : (it.count_qty !== undefined ? it.count_qty : '—')}</b>`;
                  else if (c.field === 'direction') {
                    const isInc = (it.direction || it.adjustment_type) === 'INCREASE';
                    val = `<span style="font-weight: 700; color: ${isInc ? '#059669' : '#dc2626'};">${isInc ? '▲ Increase' : '▼ Decrease'}</span>`;
                  }
                  else if (c.field === 'type') val = it.type || 'Part';
                  else if (c.field === 'hsn_sac') val = it.hsn || '8714';
                  else if (c.field === 'qty' || c.field === 'adjust_qty') {
                    if (config.document_type === 'STOCK_ADJUSTMENT') {
                      const isInc = (it.direction || it.adjustment_type) === 'INCREASE';
                      val = `<span style="font-weight: 700; color: ${isInc ? '#059669' : '#dc2626'};">${isInc ? '+' : '-'}${Math.abs(Number(it.quantity !== undefined ? it.quantity : (it.qty || 0)))} ${this.escapeHtml(it.uom || it.base_uom || 'NOS')}</span>`;
                    } else {
                      val = `${Math.round(Number(it.qty !== undefined ? it.qty : (it.received_qty !== undefined ? it.received_qty : (it.accepted_qty !== undefined ? it.accepted_qty : (it.opening_qty !== undefined ? it.opening_qty : 0)))))} ${it.uom || ''}`.trim();
                    }
                  }
                  else if (c.field === 'dispatched_qty') val = Number(it.dispatched_qty !== undefined ? it.dispatched_qty : (it.dispatched !== undefined ? it.dispatched : (it.requested || 0)));
                  else if (c.field === 'accepted_qty') val = `<b style="color: #059669;">${Number(it.accepted_qty !== undefined ? it.accepted_qty : (it.qty || 0))}</b>`;
                  else if (c.field === 'short_qty') val = `<span style="color: ${Number(it.short_qty || 0) > 0 ? '#d97706' : '#64748b'};">${it.short_qty || 0}</span>`;
                  else if (c.field === 'damaged_qty') val = `<span style="color: ${Number(it.damaged_qty || 0) > 0 ? '#dc2626' : '#64748b'};">${it.damaged_qty || 0}</span>`;
                  else if (c.field === 'uom') val = this.escapeHtml(it.uom || it.base_uom || 'NOS');
                  else if (c.field === 'unit_price' || c.field === 'rate' || c.field === 'unit_cost') val = '₹' + (parseFloat(it.unit_price !== undefined ? it.unit_price : (it.rate !== undefined ? it.rate : (it.unit_cost || 0)))).toFixed(2);
                  else if (c.field === 'gross_amount') val = '₹' + (parseFloat(it.gross_amount !== undefined ? it.gross_amount : ((Number(it.qty || it.received_qty || 0)) * (Number(it.unit_price || it.rate || 0))))).toFixed(2);
                  else if (c.field === 'discount_amount' || c.field === 'discount') val = '₹' + (parseFloat(it.discount_amount !== undefined ? it.discount_amount : (it.discount || 0))).toFixed(2);
                  else if (c.field === 'taxable_amount' || c.field === 'taxable') val = '₹' + (parseFloat(it.taxable_amount !== undefined ? it.taxable_amount : (it.taxable || 0))).toFixed(2);
                  else if (c.field === 'tax_rate' || c.field === 'tax_pct') {
                    const itemTax = it.tax_rate !== undefined ? it.tax_rate : (it.tax_pct !== undefined ? it.tax_pct : (data.tax_rate !== undefined ? data.tax_rate : 0));
                    val = `${itemTax}%`;
                  }
                  else if (c.field === 'tax_amount') val = '₹' + (parseFloat(it.tax_amount !== undefined ? it.tax_amount : 0)).toFixed(2);
                  else if (c.field === 'net_amount' || c.field === 'total' || c.field === 'net_value') {
                    if (config.document_type === 'STOCK_ADJUSTMENT') {
                      const isInc = (it.direction || it.adjustment_type) === 'INCREASE';
                      const v = Math.abs(Number(it.total_value !== undefined ? it.total_value : (it.total !== undefined ? it.total : (it.net_value !== undefined ? it.net_value : ((Number(it.quantity || it.qty || 0)) * (Number(it.unit_cost || it.rate || 0)))))));
                      val = `<b style="color: ${isInc ? '#059669' : '#dc2626'};">${isInc ? '+' : '-'}₹${v.toFixed(2)}</b>`;
                    } else {
                      val = `<b>₹${(parseFloat(it.net_amount !== undefined ? it.net_amount : (it.total !== undefined ? it.total : (it.net_value !== undefined ? it.net_value : 0)))).toFixed(2)}</b>`;
                    }
                  }
                  else if (c.field === 'mfg_date') val = this.escapeHtml(it.mfg_date ? (window.formatDate ? window.formatDate(it.mfg_date) : it.mfg_date) : '—');
                  else if (c.field === 'expiry_date') val = this.escapeHtml(it.expiry_date ? (window.formatDate ? window.formatDate(it.expiry_date) : it.expiry_date) : '—');
                  else if (c.field === 'payment_mode') {
                    if (config.document_type === 'ADV_RCPT') {
                      const modeTxt = it.payment_mode || data.payment_mode || 'Cash';
                      const isStatusPill = /^(Active|Adjusted|Partially Adjusted|Refunded|Cancelled)$/i.test(modeTxt);
                      val = `<span style="display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; background: ${isStatusPill ? 'rgba(16,185,129,0.12)' : 'rgba(5,150,105,0.16)'}; color: #047857;">${this.escapeHtml(modeTxt)}</span>${it.payment_ref ? `<div style="font-size: 9.5px; color: #64748b; margin-top: 2px; font-family: monospace;">${this.escapeHtml(it.payment_ref)}</div>` : ''}`;
                    } else {
                      val = it.payment_mode || it.type || data.payment_mode || 'Cash';
                    }
                  }
                  else val = it[c.field] !== undefined ? this.escapeHtml(String(it[c.field])) : '-';

                  return `
                    <td style="padding: ${cellPad}; text-align: ${c.align || 'left'}; border-right: 1px solid #e2e8f0; color: #334155; overflow-wrap: break-word; word-break: normal;">
                      ${val}
                    </td>
                  `;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
          ${config.document_type === 'GRN' ? `
            <tfoot style="background: #f8fafc; font-weight: 700; border-top: 2px solid #cbd5e1;">
              <tr>
                ${cc.map(c => {
                  let totalCell = '';
                  if (c.field === 'description') {
                    totalCell = '<span style="color: #64748b;">Totals:</span>';
                  } else if (c.field === 'qty') {
                    const totalQty = items.reduce((s, it) => s + Math.round(Number(it.qty !== undefined ? it.qty : (it.received_qty || 0))), 0);
                    totalCell = `${totalQty}`;
                  } else if (c.field === 'gross_amount') {
                    const totalGross = Number(data.total_gross_amount !== undefined ? data.total_gross_amount : items.reduce((s, it) => s + Number(it.gross_amount !== undefined ? it.gross_amount : ((it.qty || 0) * (it.unit_price || 0))), 0));
                    totalCell = `₹${totalGross.toFixed(2)}`;
                  } else if (c.field === 'discount_amount' || c.field === 'discount') {
                    const totalDisc = Number(data.total_discount_amount !== undefined ? data.total_discount_amount : (data.discount_total || items.reduce((s, it) => s + Number(it.discount_amount || it.discount || 0), 0)));
                    totalCell = `₹${totalDisc.toFixed(2)}`;
                  } else if (c.field === 'taxable_amount' || c.field === 'taxable') {
                    const totalTaxable = Number(data.total_taxable_amount !== undefined ? data.total_taxable_amount : (data.taxable_amount || items.reduce((s, it) => s + Number(it.taxable_amount || it.taxable || 0), 0)));
                    totalCell = `₹${totalTaxable.toFixed(2)}`;
                  } else if (c.field === 'tax_amount') {
                    const totalTax = Number(data.total_tax_amount !== undefined ? data.total_tax_amount : (data.tax_amount || items.reduce((s, it) => s + Number(it.tax_amount || 0), 0)));
                    totalCell = `₹${totalTax.toFixed(2)}`;
                  } else if (c.field === 'net_amount' || c.field === 'total') {
                    const totalNet = Number(data.total_net_amount !== undefined ? data.total_net_amount : (data.grand_total || items.reduce((s, it) => s + Number(it.net_amount || it.total || 0), 0)));
                    totalCell = `<span style="color: ${primaryColor};">₹${totalNet.toFixed(2)}</span>`;
                  }
                  return `
                    <td style="padding: ${cellPad}; text-align: ${c.align || 'left'}; border-right: 1px solid #e2e8f0; color: #1e293b; overflow-wrap: anywhere; word-break: break-word;">
                      ${totalCell}
                    </td>
                  `;
                }).join('')}
              </tr>
            </tfoot>
          ` : ''}
        </table>
      </div>
    `;

    // 4. Totals and Tax Summary
    let totalsHtml = '';
    if (config.document_type === 'RCPT') {
      const isSettled = Number(data.remaining_outstanding || 0) <= 0;
      const advAdjusted = Number(data.advance_adjusted || 0);
      const advReceiptNo = data.advance_receipt_no || '';
      const totalBill = Number(data.total_bill_amount || 0);
      const netAfterAdv = Math.max(0, totalBill - advAdjusted);
      const amtPaid = Number(data.amount_paid !== undefined ? data.amount_paid : (data.grand_total || 0));
      const totalSettledNow = Number(data.total_settled || (amtPaid + advAdjusted));

      totalsHtml = `
        <div style="display: flex; justify-content: flex-end; margin-bottom: 12px;">
          <div style="width: 350px; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 12px; font-size: 11px; background: #ffffff;">
            ${data.total_bill_amount !== undefined ? `
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                <span style="color: #64748b;">Total Bill Net Amount:</span>
                <span class="cell-mono font-bold">₹${Number(data.total_bill_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            ` : ''}
            ${advAdjusted > 0 ? `
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: #0891b2; font-weight: 600;">
                <span>Less Advance Adjusted ${advReceiptNo ? '(' + this.escapeHtml(advReceiptNo) + ')' : ''}:</span>
                <span class="cell-mono font-bold">- ₹${advAdjusted.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px; padding-bottom: 3px; border-bottom: 1px dashed #cbd5e1;">
                <span style="color: #64748b;">Net Remaining Payable:</span>
                <span class="cell-mono">₹${netAfterAdv.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            ` : (data.previous_outstanding !== undefined ? `
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                <span style="color: #64748b;">Previous Outstanding:</span>
                <span class="cell-mono">₹${Number(data.previous_outstanding || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            ` : '')}
            <div style="display: flex; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 5px; margin-top: 4px; font-weight: 800; font-size: 13px; color: ${primaryColor};">
              <span>Amount Paid:</span>
              <span class="cell-mono font-bold">₹${amtPaid.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
            ${advAdjusted > 0 ? `
              <div style="display: flex; justify-content: space-between; margin-top: 3px; font-size: 11px; font-weight: 700; color: #059669;">
                <span>Total Settled (Advance + Paid):</span>
                <span class="cell-mono">₹${totalSettledNow.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            ` : ''}
            ${data.remaining_outstanding !== undefined ? `
              <div style="display: flex; justify-content: space-between; margin-top: 4px; font-size: 11px; font-weight: 600; color: ${isSettled ? '#059669' : '#dc2626'};">
                <span>Remaining Balance Due:</span>
                <span class="cell-mono">₹${Number(data.remaining_outstanding || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${isSettled ? 'Fully Settled' : 'Outstanding'})</span>
              </div>
            ` : ''}
            ${bc.show_amount_in_words !== false ? `
              <div style="font-size: 9.5px; color: #64748b; font-style: italic; margin-top: 4px; text-align: right; border-top: 1px dashed #e2e8f0; padding-top: 3px;">
                ${this.numberToWords(amtPaid > 0 ? amtPaid : totalSettledNow)}
              </div>
            ` : ''}
          </div>
        </div>
      `;
    } else if (config.document_type === 'ADV_RCPT') {
      const totalAdv = Number(data.total_amount !== undefined ? data.total_amount : (data.grand_total || 0));
      const adjustedAmt = Number(data.adjusted_amount || 0);
      const refundedAmt = Number(data.refunded_amount || 0);
      const availBal = Number(data.available_balance !== undefined ? data.available_balance : Math.max(0, totalAdv - adjustedAmt - refundedAmt));
      totalsHtml = `
        <div style="margin-bottom: 12px;">
          ${bc.show_amount_in_words !== false ? `
            <div style="background: rgba(16,185,129,0.06); border-left: 3px solid ${primaryColor}; padding: 6px 10px; border-radius: 4px; font-size: 11px; margin-bottom: 8px;">
              <span style="color: #64748b; font-size: 10px; text-transform: uppercase; font-weight: 600;">Amount in Words:</span>
              <strong style="color: #0f172a; margin-left: 4px;">${this.numberToWords(totalAdv)}</strong>
            </div>
          ` : ''}
          <div style="display: flex; justify-content: flex-end;">
            <div style="width: 320px; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 12px; font-size: 11px; background: #ffffff;">
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                <span style="color: #64748b;">Total Advance Received:</span>
                <span style="font-family: monospace; font-weight: 700;">₹${totalAdv.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              ${adjustedAmt > 0 ? `
                <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: #0891b2;">
                  <span>Adjusted Against Bills:</span>
                  <span style="font-family: monospace; font-weight: 600;">- ₹${adjustedAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              ` : ''}
              ${refundedAmt > 0 ? `
                <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: #dc2626;">
                  <span>Refunded Amount:</span>
                  <span style="font-family: monospace; font-weight: 600;">- ₹${refundedAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              ` : ''}
              <div style="display: flex; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 5px; margin-top: 4px; font-weight: 800; font-size: 12.5px; color: ${primaryColor};">
                <span>Available Balance for Adjustment:</span>
                <span style="font-family: monospace;">₹${availBal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
          </div>
        </div>
      `;
    } else if (config.document_type === 'GP') {
      const partsVal = Number(data.parts_total || 0);
      const labourVal = Number(data.labour_total || 0);
      const consumablesVal = Number(data.consumables_total || 0);
      const grossVal = Number(data.gross_amount !== undefined ? data.gross_amount : (partsVal + labourVal + consumablesVal));
      const discountVal = Number(data.discount_total !== undefined ? data.discount_total : (data.discount_amount || 0));
      const taxableVal = Number(data.taxable_amount !== undefined ? data.taxable_amount : Math.max(0, grossVal - discountVal));
      const taxRate = Number(data.tax_rate !== undefined ? data.tax_rate : 0);
      const cgstRate = Number(data.cgst_rate !== undefined ? data.cgst_rate : (taxRate / 2));
      const sgstRate = Number(data.sgst_rate !== undefined ? data.sgst_rate : (taxRate / 2));
      const cgstAmt = Number(data.cgst_amount !== undefined ? data.cgst_amount : 0);
      const sgstAmt = Number(data.sgst_amount !== undefined ? data.sgst_amount : 0);
      const totalTax = Number(data.tax_amount !== undefined ? data.tax_amount : (cgstAmt + sgstAmt));
      const roundOffVal = Number(data.round_off || 0);
      const grandTotalVal = Number(data.grand_total !== undefined ? data.grand_total : (taxableVal + totalTax + roundOffVal));
      const amountPaidVal = Number(data.amount_paid !== undefined ? data.amount_paid : 0);
      const balanceDueVal = Number(data.balance_due !== undefined ? data.balance_due : Math.max(0, grandTotalVal - amountPaidVal));
      const isSettled = balanceDueVal <= 0.01;
      const paymentHistory = Array.isArray(data.payment_history) ? data.payment_history : [];

      const showPaidHistory = bc.show_payment_history !== false;
      const showOutstandingBox = bc.show_outstanding_details !== false && !isSettled;
      const showBillTotals = bc.show_bill_totals !== false;
      const showClearanceBox = bc.show_payment_mode !== false;
      const hasLeftCol = showPaidHistory || showOutstandingBox;
      const hasRightCol = showBillTotals || showClearanceBox;

      const paidHistoryHtml = showPaidHistory ? `
        <div style="border: 1px solid #cbd5e1; border-radius: 4px; padding: 7px 10px; font-size: 10.5px; background: #ffffff; margin-bottom: ${showOutstandingBox ? '8px' : '0'};">
          <div style="font-weight: 700; color: #1e293b; text-transform: uppercase; font-size: 10px; margin-bottom: 5px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px; display: flex; justify-content: space-between;">
            <span>Customer Paid History</span>
            <span style="color: #059669;">Total Paid: ₹${amountPaidVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          ${paymentHistory.length > 0 ? `
            <table style="width: 100%; border-collapse: collapse; font-size: 9.5px;">
              <thead>
                <tr style="background: #f8fafc; border-bottom: 1px solid #e2e8f0; color: #475569;">
                  <th style="padding: 3px 5px; text-align: left; white-space: nowrap;">Receipt / Ref #</th>
                  <th style="padding: 3px 5px; text-align: left; white-space: nowrap;">Date</th>
                  <th style="padding: 3px 5px; text-align: left;">Mode</th>
                  <th style="padding: 3px 5px; text-align: right; white-space: nowrap;">Paid (₹)</th>
                </tr>
              </thead>
              <tbody>
                ${paymentHistory.map(ph => {
                  const phAmt = Number(ph.total_settled !== undefined ? ph.total_settled : (ph.amount_paid !== undefined ? ph.amount_paid : (ph.amount || 0)));
                  const phDate = ph.date ? (window.formatDate ? window.formatDate(ph.date) : ph.date) : '—';
                  return `
                    <tr style="border-bottom: 1px dashed #e2e8f0;">
                      <td style="padding: 3px 5px; font-family: monospace; font-weight: 600; white-space: nowrap;">${this.escapeHtml(ph.receipt_no || '—')}</td>
                      <td style="padding: 3px 5px; color: #475569; white-space: nowrap;">${this.escapeHtml(phDate)}</td>
                      <td style="padding: 3px 5px;">${this.escapeHtml(ph.mode || ph.payment_mode || 'Cash')}${ph.reference ? ` <span style="color:#64748b; font-size:8.5px;">(${this.escapeHtml(ph.reference)})</span>` : ''}</td>
                      <td style="padding: 3px 5px; text-align: right; font-weight: 700; color: #059669; white-space: nowrap;">₹${phAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          ` : (amountPaidVal > 0 ? `
            <div style="display: flex; justify-content: space-between; font-size: 10px; padding: 3px 0; color: #334155;">
              <span>Settled via ${this.escapeHtml(data.payment_mode || 'Cash / UPI')} (${this.escapeHtml(data.document_date || '—')})</span>
              <strong style="color: #059669;">₹${amountPaidVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
            </div>
          ` : `
            <div style="font-size: 10px; color: #64748b; font-style: italic; padding: 3px 0;">
              No prior payments recorded against this invoice (Credit Handover Release).
            </div>
          `)}
        </div>
      ` : '';

      const outstandingBoxHtml = showOutstandingBox ? `
        <div style="border: 1.5px solid #fca5a5; border-radius: 4px; padding: 7px 10px; font-size: 10.5px; background: #fef2f2;">
          <div style="font-weight: 800; color: #b91c1c; text-transform: uppercase; font-size: 10px; margin-bottom: 4px; border-bottom: 1px dashed #fca5a5; padding-bottom: 2px; display: flex; justify-content: space-between;">
            <span>⚠️ Outstanding Balance Details</span>
            <span>DUE: ₹${balanceDueVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 2px; color: #7f1d1d;">
            <span>Pending Balance Due:</span>
            <strong style="font-family: monospace;">₹${balanceDueVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </div>
          ${(Number(data.outstanding_parts || 0) > 0 || Number(data.outstanding_labor || 0) > 0) ? `
            <div style="display: flex; justify-content: space-between; font-size: 9.5px; color: #991b1b; margin-bottom: 2px;">
              <span>Exposure Split:</span>
              <span>Parts: ₹${Number(data.outstanding_parts || 0).toFixed(2)} | Labour: ₹${Number(data.outstanding_labor || 0).toFixed(2)}</span>
            </div>
          ` : ''}
          ${(data.credit_authorized_by || data.approval_no || data.promised_payment_date) ? `
            <div style="font-size: 9.5px; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; border-radius: 3px; padding: 3px 6px; margin-top: 3px;">
              ${data.approval_no ? `<b>Approval:</b> ${this.escapeHtml(data.approval_no)} &bull; ` : ''}
              ${data.credit_authorized_by ? `<b>Auth By:</b> ${this.escapeHtml(data.credit_authorized_by)}` : ''}
              ${data.promised_payment_date ? ` &bull; <b>Promised Date:</b> ${this.escapeHtml(window.formatDate ? window.formatDate(data.promised_payment_date) : data.promised_payment_date)}` : ''}
            </div>
          ` : ''}
        </div>
      ` : '';

      const billTotalsBoxHtml = showBillTotals ? `
        <div style="border: 1px solid #cbd5e1; border-radius: 4px; padding: 7px 10px; font-size: 10.5px; background: #ffffff; margin-bottom: ${showClearanceBox ? '8px' : '0'};">
          <div style="font-weight: 700; color: #1e293b; text-transform: uppercase; font-size: 10px; margin-bottom: 4px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px;">
            Bill Total Details
          </div>
          ${partsVal > 0 ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 2px;">
              <span style="color: #64748b;">Parts Subtotal:</span>
              <span style="font-family: monospace;">₹${partsVal.toFixed(2)}</span>
            </div>
          ` : ''}
          ${labourVal > 0 ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 2px;">
              <span style="color: #64748b;">Labour Subtotal:</span>
              <span style="font-family: monospace;">₹${labourVal.toFixed(2)}</span>
            </div>
          ` : ''}
          ${consumablesVal > 0 ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 2px;">
              <span style="color: #64748b;">Consumables:</span>
              <span style="font-family: monospace;">₹${consumablesVal.toFixed(2)}</span>
            </div>
          ` : ''}
          ${(grossVal > 0 && (discountVal > 0 || bc.show_discount !== false || bc.show_tax_breakup !== false)) ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 2px;">
              <span style="color: #64748b;">Gross Amount:</span>
              <span style="font-family: monospace;">₹${grossVal.toFixed(2)}</span>
            </div>
          ` : ''}
          ${bc.show_discount !== false ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 2px; color: ${discountVal > 0 ? '#d97706' : '#64748b'};">
              <span>Discount Allowed:</span>
              <span style="font-family: monospace;">${discountVal > 0 ? `-₹${discountVal.toFixed(2)}` : '₹0.00'}</span>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 2px; color: #334155; font-weight: 600;">
              <span>Taxable Value:</span>
              <span style="font-family: monospace;">₹${taxableVal.toFixed(2)}</span>
            </div>
          ` : ''}
          ${bc.show_tax_breakup !== false ? `
            ${(cgstAmt > 0 || sgstAmt > 0) ? `
              <div style="display: flex; justify-content: space-between; margin-bottom: 2px; font-size: 9.5px; color: #64748b;">
                <span>CGST (${cgstRate}%):</span>
                <span style="font-family: monospace;">₹${cgstAmt.toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 2px; font-size: 9.5px; color: #64748b;">
                <span>SGST (${sgstRate}%):</span>
                <span style="font-family: monospace;">₹${sgstAmt.toFixed(2)}</span>
              </div>
            ` : `
              <div style="display: flex; justify-content: space-between; margin-bottom: 2px; font-size: 9.5px; color: #64748b;">
                <span>GST (${taxRate}%):</span>
                <span style="font-family: monospace;">₹${totalTax.toFixed(2)}</span>
              </div>
            `}
          ` : ''}
          ${Math.abs(roundOffVal) > 0.001 ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 2px; font-size: 9.5px; color: #64748b;">
              <span>Round Off:</span>
              <span style="font-family: monospace;">${roundOffVal >= 0 ? '+' : ''}₹${roundOffVal.toFixed(2)}</span>
            </div>
          ` : ''}
          <div style="display: flex; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 4px; margin-top: 3px; font-weight: 800; font-size: 11.5px; color: ${primaryColor};">
            <span>Net Bill Total:</span>
            <span style="font-family: monospace;">₹${grandTotalVal.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-top: 2px; font-size: 10px; color: #059669; font-weight: 600;">
            <span>Less: Total Paid:</span>
            <span style="font-family: monospace;">₹${amountPaidVal.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-top: 2px; font-size: 10px; font-weight: 700; color: ${isSettled ? '#059669' : '#dc2626'};">
            <span>Balance Due:</span>
            <span style="font-family: monospace;">₹${balanceDueVal.toFixed(2)}</span>
          </div>
          ${bc.show_amount_in_words !== false ? `
            <div style="font-size: 9px; color: #64748b; font-style: italic; margin-top: 3px; text-align: right; border-top: 1px dashed #e2e8f0; padding-top: 2px;">
              ${this.numberToWords(grandTotalVal)}
            </div>
          ` : ''}
        </div>
      ` : '';

      const clearanceBoxHtml = showClearanceBox ? `
        <div style="border: 1px solid #cbd5e1; border-radius: 4px; padding: 7px 10px; font-size: 10.5px; background: #ffffff;">
          <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 4px;">
            <span style="color: #64748b; white-space: nowrap; flex-shrink: 0;">Job Card Status:</span>
            <span style="color: #059669; font-weight: 700; text-align: right;">✓ Repairs Completed &amp; QC Passed</span>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 4px;">
            <span style="color: #64748b; white-space: nowrap; flex-shrink: 0;">Commercial Settlement:</span>
            <span style="font-weight: 700; text-align: right; color: ${isSettled ? '#059669' : '#d97706'};">
              ${isSettled ? '✓ Fully Settled (₹0.00 Due)' : `⚠️ Credit Delivery (Due: ₹${balanceDueVal.toFixed(2)})`}
            </span>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 10px; border-top: 1px solid #cbd5e1; padding-top: 5px; margin-top: 4px; font-weight: 800; font-size: 11px; color: ${primaryColor};">
            <span style="white-space: nowrap; flex-shrink: 0;">Exit Clearance:</span>
            <span style="color: #059669; font-weight: 800; text-align: right;">AUTHORIZED FOR EXIT</span>
          </div>
        </div>
      ` : '';

      if (hasLeftCol || hasRightCol) {
        totalsHtml = `
          <div style="display: grid; grid-template-columns: ${hasLeftCol && hasRightCol ? '1.14fr 0.86fr' : '1fr'}; gap: 10px; margin-bottom: 12px; align-items: start;">
            ${hasLeftCol ? `<div>${paidHistoryHtml}${outstandingBoxHtml}</div>` : ''}
            ${hasRightCol ? `<div>${billTotalsBoxHtml}${clearanceBoxHtml}</div>` : ''}
          </div>
        `;
      } else {
        totalsHtml = '';
      }
    } else if (config.document_type === 'STOCK_ADJUSTMENT') {
      let totalNetVal = 0;
      let totalAdjustUnits = 0;
      items.forEach(i => {
        const q = Math.abs(Number(i.quantity !== undefined ? i.quantity : (i.qty || 0)));
        const v = Math.abs(Number(i.total_value !== undefined ? i.total_value : (i.total !== undefined ? i.total : (i.net_value !== undefined ? i.net_value : (q * (Number(i.unit_cost || i.rate || 0)))))));
        totalAdjustUnits += q;
        if ((i.direction || i.adjustment_type) === 'INCREASE') totalNetVal += v;
        else totalNetVal -= v;
      });
      const isNetIncrease = totalNetVal >= 0;

      totalsHtml = `
        <div style="border-top: 1.5px solid #111827; background: #f9fafb; padding: 8px 10px; font-weight: 800; font-size: 11.5px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; border: 1px solid #d1d5db; border-radius: 4px;">
          <span>Total Net Valuation Impact (${items.length} SKUs, ${totalAdjustUnits} Units):</span>
          <span style="font-size: 12.5px; color: ${isNetIncrease ? '#059669' : '#dc2626'}; font-weight: 800;">
            ${isNetIncrease ? '+' : '-'}₹${Math.abs(totalNetVal).toFixed(2)}
          </span>
        </div>
        <div style="border: 1px solid #d1d5db; padding: 8px 12px; margin-bottom: 18px; font-size: 11.5px; background: #f9fafb; border-radius: 4px;">
          <div style="font-weight: 700; text-transform: uppercase; color: #4b5563; font-size: 10px; margin-bottom: 3px;">Mandatory Audit Remarks &amp; Investigation Notes:</div>
          <div style="color: #111827; line-height: 1.4;">${this.escapeHtml(data.notes || data.remarks || 'Standard discrepancy verified against floor inventory count sheets.')}</div>
        </div>
      `;
    } else if (config.document_type === 'OPENING_STOCK') {
      const totalQty = items.reduce((s, it) => s + Math.abs(Number(it.opening_qty !== undefined ? it.opening_qty : (it.qty || 0))), 0);
      const totalVal = items.reduce((s, it) => s + Math.abs(Number(it.net_value !== undefined ? it.net_value : (it.total !== undefined ? it.total : ((Number(it.opening_qty || it.qty || 0)) * (Number(it.unit_cost || it.rate || 0)))))), 0);

      totalsHtml = `
        <div style="background: #e5e7eb; font-weight: 800; border: 1.5px solid #111827; border-radius: 4px; padding: 8px 12px; font-size: 11.5px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px;">
          <span>Total Opening Inventory:</span>
          <div style="display: flex; gap: 24px; align-items: center;">
            <span style="font-family: monospace;">${totalQty.toLocaleString('en-IN')} Units</span>
            <span style="font-family: monospace; color: #047857; font-size: 12.5px;">₹${totalVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        </div>
      `;
    } else if (config.document_type === 'TRANSFER') {
      const totalQty = items.reduce((s, it) => s + Number(it.qty !== undefined ? it.qty : (it.dispatched !== undefined ? it.dispatched : (it.requested || 0))), 0);
      const totalVal = items.reduce((s, it) => s + Number(it.total !== undefined ? it.total : ((Number(it.qty || 1)) * (Number(it.rate || it.unit_cost || 0)))), 0);

      totalsHtml = `
        <div style="background: #fffbeb; font-weight: 700; border: 1px solid #fef3c7; border-radius: 4px; padding: 8px 12px; font-size: 11.5px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
          <span>Total Units Dispatched: <strong>${totalQty} Units</strong></span>
          <span>Total Transfer Valuation: <strong style="color: #d97706; font-size: 12px;">₹${totalVal.toFixed(2)}</strong></span>
        </div>
      `;
    } else if (config.document_type === 'RECEIVE_TRANSFER') {
      const totalDispatched = items.reduce((s, it) => s + Number(it.dispatched_qty !== undefined ? it.dispatched_qty : (it.qty || 0)), 0);
      const totalAccepted = items.reduce((s, it) => s + Number(it.accepted_qty !== undefined ? it.accepted_qty : (it.qty || 0)), 0);
      const totalShort = items.reduce((s, it) => s + Number(it.short_qty || 0), 0);
      const totalDamaged = items.reduce((s, it) => s + Number(it.damaged_qty || 0), 0);

      totalsHtml = `
        <div style="background: #f0fdf4; font-weight: 700; border: 1px solid #bbf7d0; border-radius: 4px; padding: 8px 12px; font-size: 11.5px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
          <span>Total Accepted Qty: <strong style="color: #15803d; font-size: 12px;">${totalAccepted} Units</strong></span>
          <span>Dispatched: <b>${totalDispatched}</b> | Short: <b style="color: #d97706;">${totalShort}</b> | Damaged: <b style="color: #dc2626;">${totalDamaged}</b></span>
        </div>
      `;
    } else if (config.document_type === 'GRN') {
      const totalRecvQty = Math.round(Number(data.total_received_qty !== undefined ? data.total_received_qty : items.reduce((s, it) => s + Number(it.qty || it.received_qty || 0), 0)));
      const grossVal = Number(data.total_gross_amount !== undefined ? data.total_gross_amount : items.reduce((s, it) => s + Number(it.gross_amount !== undefined ? it.gross_amount : ((it.qty || 0) * (it.unit_price || 0))), 0));
      const discountVal = Number(data.total_discount_amount !== undefined ? data.total_discount_amount : (data.discount_total || items.reduce((s, it) => s + Number(it.discount_amount || it.discount || 0), 0)));
      const taxableVal = Number(data.total_taxable_amount !== undefined ? data.total_taxable_amount : (data.taxable_amount || Math.max(0, grossVal - discountVal)));
      const taxVal = Number(data.total_tax_amount !== undefined ? data.total_tax_amount : (data.tax_amount || 0));
      const netVal = Number(data.total_net_amount !== undefined ? data.total_net_amount : (data.grand_total || (taxableVal + taxVal)));

      totalsHtml = `
        <div style="display: flex; justify-content: flex-end; margin-bottom: 12px;">
          <div style="width: 340px; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 12px; font-size: 11px; background: #ffffff;">
            <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
              <span style="color: #64748b;">Total Received Qty:</span>
              <span style="font-weight: 600;">${totalRecvQty} Items</span>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
              <span style="color: #64748b;">Gross Total Amount:</span>
              <span>₹${grossVal.toFixed(2)}</span>
            </div>
            ${discountVal > 0 ? `
              <div style="display: flex; justify-content: space-between; margin-bottom: 3px; color: #d97706;">
                <span>Total Discount Allowed:</span>
                <span>-₹${discountVal.toFixed(2)}</span>
              </div>
            ` : ''}
            <div style="display: flex; justify-content: space-between; margin-bottom: 3px; color: #334155; font-weight: 600;">
              <span>Total Taxable Value:</span>
              <span>₹${taxableVal.toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 3px; color: #64748b;">
              <span>Total GST (CGST + SGST):</span>
              <span>₹${taxVal.toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 4px; margin-top: 4px; font-weight: 800; font-size: 12.5px; color: ${primaryColor};">
              <span>Total Net Inward Amount:</span>
              <span>₹${netVal.toFixed(2)}</span>
            </div>
            ${bc.show_amount_in_words !== false ? `
              <div style="font-size: 9.5px; color: #64748b; font-style: italic; margin-top: 3px; text-align: right;">
                ${this.numberToWords(netVal)}
              </div>
            ` : ''}
          </div>
        </div>
      `;
    } else {
      const partsVal = parseFloat(data.parts_total !== undefined && data.parts_total !== null ? data.parts_total : 0);
      const labourVal = parseFloat(data.labour_total !== undefined && data.labour_total !== null ? data.labour_total : 0);
      const discountVal = parseFloat(data.discount_total !== undefined && data.discount_total !== null ? data.discount_total : 0);
      const taxableVal = parseFloat(data.taxable_amount !== undefined && data.taxable_amount !== null ? data.taxable_amount : Math.max(0, partsVal + labourVal - discountVal));
      
      const taxRate = parseFloat(data.tax_rate !== undefined && data.tax_rate !== null ? data.tax_rate : 0);
      const cgstRate = parseFloat(data.cgst_rate !== undefined && data.cgst_rate !== null ? data.cgst_rate : (taxRate / 2));
      const sgstRate = parseFloat(data.sgst_rate !== undefined && data.sgst_rate !== null ? data.sgst_rate : (taxRate / 2));
      const cgstAmt = parseFloat(data.cgst_amount !== undefined && data.cgst_amount !== null ? data.cgst_amount : (taxableVal * (cgstRate / 100)));
      const sgstAmt = parseFloat(data.sgst_amount !== undefined && data.sgst_amount !== null ? data.sgst_amount : (taxableVal * (sgstRate / 100)));
      const totalTax = parseFloat(data.tax_amount !== undefined && data.tax_amount !== null ? data.tax_amount : (cgstAmt + sgstAmt));
      const grandTotalVal = parseFloat(data.grand_total !== undefined && data.grand_total !== null ? data.grand_total : (taxableVal + totalTax));

      const docTotalLabel = config.document_type === 'EST' ? 'Estimated Total:' : (
        config.document_type === 'INV' ? 'Net Invoice Total:' : (
        config.document_type === 'DB' ? 'Draft Bill Total:' : 'Grand Total:'
      ));

      const docAdvSummary = (typeof window !== 'undefined' && window.BillingModule && typeof window.BillingModule.getAdvanceSummaryForEntity === 'function')
        ? window.BillingModule.getAdvanceSummaryForEntity(data)
        : { totalAdvance: Number(data.total_advance || data.advance_adjusted || 0), receiptNos: data.advance_receipt_no || '' };

      totalsHtml = `
      <div style="display: flex; justify-content: flex-end; margin-bottom: 12px;">
        <div style="width: 290px; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 12px; font-size: 11px; background: #ffffff;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
            <span style="color: #64748b;">Parts Subtotal:</span>
            <span>₹${partsVal.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
            <span style="color: #64748b;">Labour Subtotal:</span>
            <span>₹${labourVal.toFixed(2)}</span>
          </div>
          ${bc.show_discount !== false && discountVal > 0 ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 3px; color: #d97706;">
              <span>Discount Allowed:</span>
              <span>-₹${discountVal.toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 3px; color: #334155; font-weight: 600;">
              <span>Taxable Value:</span>
              <span>₹${taxableVal.toFixed(2)}</span>
            </div>
          ` : ''}
          ${bc.show_tax_breakup !== false ? `
            ${(taxRate > 0 || totalTax > 0) ? `
              <div style="display: flex; justify-content: space-between; margin-bottom: 2px; font-size: 10px; color: #64748b;">
                <span>CGST (${cgstRate}%):</span>
                <span>₹${cgstAmt.toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 10px; color: #64748b;">
                <span>SGST (${sgstRate}%):</span>
                <span>₹${sgstAmt.toFixed(2)}</span>
              </div>
            ` : `
              <div style="display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 10px; color: #64748b;">
                <span>Tax Rate (0% GST):</span>
                <span>₹0.00</span>
              </div>
            `}
          ` : ''}
          ${(docAdvSummary && docAdvSummary.totalAdvance > 0) ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 10.5px; color: #10b981; font-weight: 600;">
              <span>Total Advance Amount${docAdvSummary.receiptNos ? ` (${docAdvSummary.receiptNos})` : ''}:</span>
              <span>₹${docAdvSummary.totalAdvance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
          ` : ''}
          <div style="display: flex; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 4px; margin-top: 4px; font-weight: 800; font-size: 12.5px; color: ${primaryColor};">
            <span>${docTotalLabel}</span>
            <span>₹${grandTotalVal.toFixed(2)}</span>
          </div>
          ${(config.document_type === 'EST' && docAdvSummary && docAdvSummary.totalAdvance > 0) ? `
            <div style="display: flex; justify-content: space-between; margin-top: 3px; color: #10b981; font-weight: 700; font-size: 11px;">
              <span>Estimated Balance Due:</span>
              <span>₹${Math.max(0, grandTotalVal - docAdvSummary.totalAdvance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
          ` : ''}
          ${bc.show_payment_mode !== false && (config.document_type === 'INV' || config.document_type === 'DB' || data.payment_mode || Number(data.amount_paid || 0) > 0) ? `
            ${data.payment_mode ? `
              <div style="display: flex; justify-content: space-between; margin-top: 3px; color: #475569; font-size: 10.5px;">
                <span>Payment Mode:</span>
                <span style="font-weight: 600;">${this.escapeHtml(data.payment_mode)}</span>
              </div>
            ` : ''}
            ${(data.amount_paid !== undefined && Number(data.amount_paid) > 0) ? `
              <div style="display: flex; justify-content: space-between; margin-top: 3px; color: #10b981; font-weight: 600; font-size: 10.5px;">
                <span>Amount Paid:</span>
                <span>₹${parseFloat(data.amount_paid).toFixed(2)}</span>
              </div>
            ` : ''}
            ${(data.balance_due !== undefined && Number(data.balance_due) > 0) ? `
              <div style="display: flex; justify-content: space-between; margin-top: 2px; color: #ef4444; font-weight: 700; font-size: 10.5px;">
                <span>Balance Due:</span>
                <span>₹${parseFloat(data.balance_due).toFixed(2)}</span>
              </div>
            ` : ''}
          ` : ''}
          ${bc.show_amount_in_words !== false ? `
            <div style="font-size: 9.5px; color: #64748b; font-style: italic; margin-top: 3px; text-align: right;">
              ${this.numberToWords(grandTotalVal)}
            </div>
          ` : ''}
        </div>
      </div>
      `;
    }

    // 5. Footer & Signatures Section
    const footerHtml = `
      <div style="border-top: 1px solid #cbd5e1; padding-top: 8px; margin-top: auto; font-size: 10px;">
        ${fc.terms_conditions ? `
          <div style="margin-bottom: 8px; color: #64748b;">
            <b>Terms & Conditions:</b> ${this.escapeHtml(fc.terms_conditions)}
          </div>
        ` : ''}

        ${fc.customer_declaration ? `
          <div style="margin-bottom: 8px; color: #64748b;">
            <b>Declaration:</b> ${this.escapeHtml(fc.customer_declaration)}
          </div>
        ` : ''}

        ${(() => {
          const activeSigns = this.getSignatureFieldDefs(config.document_type, fc, bc, data, companyName).filter(s => s.enabled);
          if (activeSigns.length === 0) return '';
          return `
            <div style="display: grid; grid-template-columns: repeat(${activeSigns.length}, 1fr); gap: 16px; margin-top: 24px; text-align: center; font-size: ${config.document_type === 'STOCK_ADJUSTMENT' ? '11.5px' : '10.5px'};">
              ${activeSigns.map(sig => {
                const subText = typeof sig.sub === 'function' ? sig.sub(data, companyName) : '';
                const extraText = typeof sig.extra === 'function' ? sig.extra(data, companyName) : '';
                const topBorder = sig.borderStyle === 'solid'
                  ? `1px solid ${sig.borderColor || '#111827'}`
                  : '1px dashed #94a3b8';
                return `
                  <div style="border-top: ${topBorder}; padding-top: 5px;">
                    <div style="font-weight: 700; color: #111827;">${this.escapeHtml(sig.title)}</div>
                    ${subText ? `<div style="font-size: 9.5px; color: #64748b; margin-top: 2px;">${this.escapeHtml(subText)}</div>` : ''}
                    ${extraText ? `<div style="font-size: 9px; color: #9ca3af;">${this.escapeHtml(extraText)}</div>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          `;
        })()}

        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 14px; color: #94a3b8; font-size: 9.5px; border-top: 1px solid #e2e8f0; padding-top: 4px;">
          <div>${fc.thank_you_msg || 'Thank you for choosing us! Ride safe.'}</div>
          ${fc.show_timestamp !== false ? `<div>Generated: ${window.formatDateTime ? window.formatDateTime(new Date()) : new Date().toLocaleString()}</div>` : ''}
          ${fc.show_page_number !== false ? `<div>Page 1 of 1</div>` : ''}
        </div>
      </div>
    `;

    return `
      <div class="print-document-root" style="color: #0f172a; width: 100%;">
        ${headerHtml}
        ${bodyDetailsHtml}
        ${tableHtml}
        ${totalsHtml}
        ${footerHtml}
      </div>
    `;
  },

  getHeaderFieldsForFacility(facilityOrTxOrId = null) {
    if (window.DB && typeof window.DB.resolveOrgAndFacilityDetails === 'function') {
      const m = window.DB.resolveOrgAndFacilityDetails(facilityOrTxOrId);
      return {
        company_name: m.company_name || '',
        facility_id: m.facility_id || '',
        facility_name: m.facility_name || '',
        facility_address: m.facility_address || '',
        facility_mobile: m.facility_mobile || '',
        facility_email: m.facility_email || '',
        facility_gstin: m.facility_gstin || '',
        logo: m.logo || ''
      };
    }
    return {
      company_name: '',
      facility_id: '',
      facility_name: '',
      facility_address: '',
      facility_mobile: '',
      facility_email: '',
      facility_gstin: '',
      logo: ''
    };
  },

  // 10. Preview Data Generator
  getPreviewData(config) {
    let data;
    if (this.previewSampleMode === 'live') {
      data = this.getLiveDbTransactionData(config.document_type);
    }
    const isFallbackSample = !data;
    if (!data) {
      data = JSON.parse(JSON.stringify(this.getSampleData(config.document_type)));
    }
    const appFacs = this.getApplicableFacilities(config);
    const specificFacId = appFacs.find(id => id !== 'ALL') || (config.facility_id && config.facility_id !== 'ALL' ? config.facility_id : null);
    const resolvedHeader = (this.previewSampleMode === 'live' && !isFallbackSample && !specificFacId)
      ? this.getHeaderFieldsForFacility(data.plant_id || data.facility_id || null)
      : this.getHeaderFieldsForFacility(specificFacId || (window.State && window.State.currentPlantId) || (config.document_type === 'RECEIVE_TRANSFER' ? 'PLANT-02' : null));
    Object.assign(data, resolvedHeader);
    return data;
  },

  getSampleData(docType) {
    docType = this._canonicalDocType(docType);
    const baseHeader = this.getHeaderFieldsForFacility(docType === 'RECEIVE_TRANSFER' ? 'PLANT-02' : null);

    if (docType === 'STOCK_ADJUSTMENT') {
      return {
        ...baseHeader,
        document_number: 'SA/2026-27/00005',
        document_date: '09-11-2026',
        store_name: 'Mauli Store I',
        warehouse_name: 'Mauli Store I',
        adjustment_mode: 'Quantity Write-Off / Inward',
        reason_category: 'Handling Damage & Breakage',
        status: 'PENDING_APPROVAL',
        notes: 'test',
        created_by: 'Pravin Patil',
        approved_by: 'Pending Authorization',
        total_adjusted_units: 2,
        total_net_valuation: -200.00,
        items: [
          {
            sr_no: 1,
            item_code: 'ITEM-2W-001',
            code: 'ITEM-2W-001',
            description: 'Front Brake Pad Set (Disc)',
            batch_number: 'LOT-GEN',
            book_qty: 3,
            physical_qty: 1,
            count_qty: 1,
            direction: 'DECREASE',
            qty: 2,
            quantity: 2,
            uom: 'NOS',
            rate: 100.00,
            unit_cost: 100.00,
            unit_price: 100.00,
            total: -200.00,
            net_value: -200.00,
            total_value: -200.00
          }
        ]
      };
    }

    if (docType === 'OPENING_STOCK') {
      return {
        ...baseHeader,
        document_number: 'OB/INV/2026/0003',
        document_date: '01-04-2026',
        financial_year: '2026-2027',
        store_name: 'Mauli Store I',
        source_reference: 'Manual Entry',
        ref_no: 'Manual Entry',
        status: 'SUBMITTED',
        created_by: 'Pravin Patil',
        created_at: '2026-11-08T10:00:00Z',
        approved_by: 'Plant Head / Accounts',
        approved_at: 'Official Seal',
        total_units: 10,
        total_valuation: 3800.00,
        items: [
          {
            sr_no: 1,
            item_code: 'ITEM-2W-001',
            code: 'ITEM-2W-001',
            description: 'Front Brake Pad Set (Disc)',
            category: 'SPARE PARTS',
            bin_id: 'BIN-PUN-A01',
            batch_number: 'xyz',
            qty: 10,
            opening_qty: 10,
            uom: 'NOS',
            rate: 380.00,
            unit_cost: 380.00,
            unit_price: 380.00,
            total: 3800.00,
            net_value: 3800.00
          }
        ]
      };
    }

    if (docType === 'TRANSFER') {
      return {
        ...baseHeader,
        document_number: 'TRF/2026/0001',
        document_date: '09-11-2026',
        source_store: 'Mauli Store I (MSC-01)',
        dest_store: 'Mauli Store II (MSC-02)',
        vehicle_reg: 'MH-12-TR-9988',
        transporter: 'FastTrack Logistics',
        status: 'DISPATCHED',
        remarks: 'Stock replenishment for urgent workshop customer orders',
        storekeeper_name: 'Pravin Patil',
        created_by: 'Pravin Patil',
        items: [
          {
            sr_no: 1,
            item_code: 'ITEM-2W-001',
            code: 'ITEM-2W-001',
            description: 'Front Brake Pad Set (Disc)',
            batch_number: 'LOT-2026-BRK-01',
            qty: 20,
            uom: 'NOS',
            rate: 100.00,
            total: 2000.00
          }
        ]
      };
    }

    if (docType === 'RECEIVE_TRANSFER') {
      return {
        ...baseHeader,
        document_number: 'STR/2026/0001',
        document_date: '09-11-2026',
        transfer_number: 'TRF/2026/0001',
        source_store: 'Mauli Store I',
        store_name: 'Mauli Store II',
        received_by: 'Pravin Patil',
        created_by: 'Pravin Patil',
        vehicle_reg: 'MH-12-TR-9988',
        status: 'COMPLETED / IN STOCK',
        items: [
          {
            sr_no: 1,
            item_code: 'ITEM-2W-001',
            code: 'ITEM-2W-001',
            description: 'Front Brake Pad Set (Disc)',
            batch_number: 'LOT-2026-BRK-01',
            dispatched_qty: 20,
            qty: 20,
            accepted_qty: 20,
            short_qty: 0,
            damaged_qty: 0,
            uom: 'NOS'
          }
        ]
      };
    }

    if (docType === 'GRN') {
      return {
        ...baseHeader,
        document_number: 'GRN-DIR-2026-784',
        document_date: '06-11-2026',
        customer_name: 'Uttam Supplier (001)',
        customer_mobile: '9822001122',
        customer_address: 'MIDC Industrial Area, Pune',
        supplier_name: 'Uttam Supplier',
        store_name: 'Mauli Store I',
        warehouse_name: 'Mauli Store I',
        grn_type: 'DIRECT',
        grn_type_display: 'Direct Inward (Without PO)',
        po_number: 'Direct Inward',
        challan_no: '4334',
        invoice_no: '—',
        invoice_date: '',
        received_date: '06-11-2026',
        storekeeper_name: 'Pravin Patil',
        approved_by: 'Pravin Patil',
        approved_at: '2026-11-06T10:00:00Z',
        status: 'APPROVED',
        inspection_status: 'APPROVED',
        inward_purpose: 'Direct Spot Purchase',
        total_received_qty: 50,
        total_gross_amount: 5000.00,
        total_discount_amount: 0.00,
        total_taxable_amount: 5000.00,
        total_tax_amount: 900.00,
        total_net_amount: 5900.00,
        grand_total: 5900.00,
        items: [
          {
            sr_no: 1,
            item_code: 'ITEM-2W-003',
            code: 'ITEM-2W-003',
            description: 'Engine Oil 10W-30 1L (4T)',
            batch_number: 'LOT-2026-992',
            qty: 50,
            received_qty: 50,
            uom: 'NOS',
            unit_price: 100.00,
            rate: 100.00,
            gross_amount: 5000.00,
            discount: 0,
            discount_amount: 0.00,
            tax_rate: 18,
            tax_pct: 18,
            taxable: 5000.00,
            taxable_amount: 5000.00,
            tax_amount: 900.00,
            total: 5900.00,
            net_amount: 5900.00,
            mfg_date: '2026-05-01',
            expiry_date: '2028-05-01'
          }
        ]
      };
    }

    if (docType === 'JC') {
      return {
        ...baseHeader,
        document_number: 'JC/PUN/2026/000108',
        document_date: '19-Oct-2026',
        customer_name: 'Suresh M. Patil',
        customer_mobile: '9890123456',
        customer_cin: 'CIN-PUN-0982',
        customer_address: 'Flat 402, Shivajinagar, Pune - 411005',
        vehicle_reg: 'MH-12-AB-1234',
        vehicle_model: 'Honda Activa 6G (Matte Steel Black)',
        odometer: '12,480 km',
        chassis_no: 'ME4JF5048NXXXX876',
        complaints: '1. Periodic 12,000 km general service. 2. Front disc brake squeaking noise. 3. Engine oil replacement and throttle body cleaning.',
        advisor_name: 'Santosh Shinde',
        technician_name: 'Rohan Kulkarni',
        delivery_date: '20-Oct-2026',
        parts_total: 680.00,
        labour_total: 450.00,
        discount_total: 0.00,
        taxable_amount: 1130.00,
        tax_rate: 0,
        cgst_rate: 0,
        sgst_rate: 0,
        cgst_amount: 0.00,
        sgst_amount: 0.00,
        grand_total: 1130.00,
        items: [
          { code: 'OIL-4T-10W30', description: 'Engine Oil 4T 10W-30 (800ml)', type: 'Part', hsn: '2710', qty: 1, uom: 'BTL', rate: 420.00, tax_pct: 0, total: 420.00 },
          { code: 'PAD-BRK-FRT', description: 'Front Disc Brake Pad Set', type: 'Part', hsn: '8714', qty: 1, uom: 'SET', rate: 260.00, tax_pct: 0, total: 260.00 },
          { code: 'LBR-GEN-SRV', description: 'General Periodic Maintenance Labour', type: 'Labour', hsn: '9987', qty: 1, uom: 'JOB', rate: 350.00, tax_pct: 0, total: 350.00 },
          { code: 'LBR-BRK-CLN', description: 'Brake Caliper Servicing & Cleaning', type: 'Labour', hsn: '9987', qty: 1, uom: 'JOB', rate: 100.00, tax_pct: 0, total: 100.00 }
        ]
      };
    } else if (docType === 'EST') {
      return {
        ...baseHeader,
        document_number: 'EST/PUN/2026/000045',
        document_date: '19-Oct-2026',
        customer_name: 'Amit Sharma',
        customer_mobile: '9822998877',
        customer_cin: 'CIN-PUN-0412',
        customer_address: 'Kalyani Nagar, Pune - 411006',
        vehicle_reg: 'MH-14-GH-5566',
        vehicle_model: 'Bajaj Pulsar 150 Dtsi',
        odometer: '28,140 km',
        chassis_no: 'MD2DS150BXXXX990',
        complaints: 'Clutch slip and chain sprocket worn out. Request estimate before starting work.',
        advisor_name: 'Santosh Shinde',
        technician_name: 'Rohan Kulkarni',
        delivery_date: '21-Oct-2026',
        parts_total: 1850.00,
        labour_total: 600.00,
        discount_total: 100.00,
        taxable_amount: 2350.00,
        tax_rate: 0,
        cgst_rate: 0,
        sgst_rate: 0,
        cgst_amount: 0.00,
        sgst_amount: 0.00,
        grand_total: 2350.00,
        items: [
          { code: 'PLT-CLT-SET', description: 'Clutch Plate & Friction Disc Set', type: 'Part', hsn: '8714', qty: 1, uom: 'SET', rate: 950.00, tax_pct: 0, total: 950.00 },
          { code: 'SPK-KIT-CH', description: 'Chain & Sprocket Complete Kit', type: 'Part', hsn: '8714', qty: 1, uom: 'KIT', rate: 900.00, tax_pct: 0, total: 900.00 },
          { code: 'LBR-CLT-OVR', description: 'Clutch Overhaul & Adjustment Labour', type: 'Labour', hsn: '9987', qty: 1, uom: 'JOB', rate: 350.00, tax_pct: 0, total: 350.00 },
          { code: 'LBR-SPK-REP', description: 'Chain Sprocket Replacement Labour', type: 'Labour', hsn: '9987', qty: 1, uom: 'JOB', rate: 250.00, tax_pct: 0, total: 250.00 }
        ]
      };
    } else if (docType === 'DB' || docType === 'INV') {
      return {
        ...baseHeader,
        document_number: docType === 'INV' ? 'INV/PUN/2026/000215' : 'DB/PUN/2026/000215',
        document_date: '19-Oct-2026',
        customer_name: 'Ganesh Shinde',
        customer_mobile: '9822001122',
        customer_cin: 'CIN-PUN-0119',
        customer_address: 'Hadapsar, Pune - 411028',
        vehicle_reg: 'MH-12-PQ-9080',
        vehicle_model: 'TVS Jupiter 125cc',
        odometer: '18,500 km',
        chassis_no: 'MD625EJ1XXXX123',
        complaints: 'Paid full service completed with spark plug change and drive belt check.',
        advisor_name: 'Santosh Shinde',
        technician_name: 'Rohan Kulkarni',
        delivery_date: '19-Oct-2026',
        payment_mode: 'UPI / Cash',
        parts_total: 1120.00,
        labour_total: 550.00,
        discount_total: 50.00,
        taxable_amount: 1620.00,
        tax_rate: 0,
        cgst_rate: 0,
        sgst_rate: 0,
        cgst_amount: 0.00,
        sgst_amount: 0.00,
        grand_total: 1620.00,
        amount_paid: 1620.00,
        balance_due: 0.00,
        items: [
          { code: 'OIL-SYN-10W30', description: 'Synthetic Engine Oil 10W-30', type: 'Part', hsn: '2710', qty: 1, uom: 'BTL', rate: 580.00, tax_pct: 0, total: 580.00 },
          { code: 'PLG-SPK-NGK', description: 'NGK Spark Plug CPR8EA-9', type: 'Part', hsn: '8511', qty: 1, uom: 'NOS', rate: 190.00, tax_pct: 0, total: 190.00 },
          { code: 'FLT-AIR-JUP', description: 'Air Filter Element', type: 'Part', hsn: '8421', qty: 1, uom: 'NOS', rate: 350.00, tax_pct: 0, total: 350.00 },
          { code: 'LBR-MAJ-SRV', description: 'Major Periodic Service Labour', type: 'Labour', hsn: '9987', qty: 1, uom: 'JOB', rate: 550.00, tax_pct: 0, total: 550.00 }
        ]
      };
    } else if (docType === 'RCPT') {
      // RCPT - Official Payment Receipt & Settlement
      return {
        ...baseHeader,
        document_number: 'RCPT/PUN/2026/000108',
        document_date: '19-Oct-2026',
        customer_name: 'Suresh M. Patil',
        customer_mobile: '9890123456',
        customer_cin: 'CIN-PUN-0982',
        customer_address: 'Flat 402, Shivajinagar, Pune - 411005',
        vehicle_reg: 'MH-12-AB-1234',
        vehicle_model: 'Honda Activa 6G',
        odometer: '12,482 km',
        chassis_no: 'ME4JF5048NXXXX876',
        complaints: 'Payment received against Tax Invoice INV/PUN/2026/000215.',
        payment_mode: 'UPI',
        payment_ref: 'UPI/6293810293/GPay',
        total_bill_amount: 1911.60,
        previous_outstanding: 1911.60,
        amount_paid: 1911.60,
        remaining_outstanding: 0.00,
        parts_total: 0.00,
        labour_total: 0.00,
        discount_total: 0.00,
        cgst_amount: 0.00,
        sgst_amount: 0.00,
        grand_total: 1911.60,
        items: [
          { sr_no: 1, code: 'BILL-TOTAL', description: 'Total Bill Net Amount (Tax Invoice: INV/PUN/2026/000215)', type: 'Bill Net', payment_mode: '—', hsn: 'NA', qty: 1, uom: 'DOC', rate: 1911.60, total: 1911.60 },
          { sr_no: 2, code: 'RCPT-PMT', description: 'Current Installment / Settlement via UPI (Ref: UPI/6293810293/GPay)', type: 'Paid', payment_mode: 'UPI', hsn: 'NA', qty: 1, uom: 'TXN', rate: 1911.60, total: 1911.60 }
        ]
      };
    } else if (docType === 'ADV_RCPT') {
      // ADV_RCPT - Customer Advance Receipt
      return {
        ...baseHeader,
        document_number: 'ADV/2026-27/00001',
        document_date: '11-11-2026',
        receipt_time: '10:30 am',
        document_id: 'ADV-SAMPLE-001',
        customer_name: 'Snehal Patil',
        customer_mobile: '9874345324',
        customer_cin: 'CIN/ALL/2026/000014',
        customer_address: 'Pune, Maharashtra',
        vehicle_reg: 'MH19HY4873',
        vehicle_model: 'Honda Activa 6G',
        job_card_no: 'JC/MSC1/2026/000014',
        payment_mode: 'UPI',
        payment_ref: '',
        purpose_tag: 'GENERAL_SERVICE',
        collected_by: 'Pravin Patil',
        advisor_name: 'Pravin Patil',
        total_amount: 500.00,
        adjusted_amount: 0.00,
        refunded_amount: 0.00,
        available_balance: 500.00,
        grand_total: 500.00,
        items: [
          { sr_no: 1, code: 'ADV-COLL', description: 'Customer Advance Received', sub_note: 'Purpose: GENERAL_SERVICE', payment_mode: 'UPI', rate: 500.00, total: 500.00 },
          { sr_no: 2, code: 'ADV-BAL', description: 'Available Balance for Adjustment', payment_mode: 'Active', rate: 500.00, total: 500.00 }
        ]
      };
    } else {
      // GP - Delivery Gate Pass
      return {
        ...baseHeader,
        document_number: 'GP/PUN/2026/000108',
        document_date: '19-Oct-2026',
        next_service_date: '19-Jan-2027',
        next_service_due_date: '19-Jan-2027',
        customer_name: 'Suresh M. Patil',
        customer_mobile: '9890123456',
        customer_cin: 'CIN-PUN-0982',
        customer_address: 'Flat 402, Shivajinagar, Pune - 411005',
        vehicle_reg: 'MH-12-AB-1234',
        vehicle_model: 'Honda Activa 6G',
        odometer: '12,482 km',
        chassis_no: 'ME4JF5048NXXXX876',
        complaints: 'Service completed satisfactorily. Vehicle road tested and washed. Replaced parts handed over.',
        job_card_no: 'JC/PUN/2026/000108',
        invoice_no: 'INV/PUN/2026/000108',
        bill_revision_no: '0',
        delivered_to: 'Customer',
        receiver_name: 'Suresh M. Patil',
        receiver_mobile: '9890123456',
        relationship: 'Self',
        id_proof_type: 'Driving Licence',
        id_proof_number: 'MH-12-2015-0012345',
        handover_datetime: '19-Oct-2026 16:30',
        delivered_by: 'Santosh Shinde (Service Advisor)',
        security_verified_by: 'Ramesh Patil (Gate Security)',
        customer_signature_type: 'Physical Signature on Gate Pass Copy',
        delivery_remarks: 'Vehicle inspected, washed, and delivered in good running order. Old replaced parts handed over in customer bag.',
        reprint_count: 0,
        reprint_history: [],
        parts_total: 730.00,
        labour_total: 450.00,
        gross_amount: 1180.00,
        discount_total: 50.00,
        taxable_amount: 1130.00,
        tax_rate: 18,
        cgst_rate: 9,
        sgst_rate: 9,
        cgst_amount: 101.70,
        sgst_amount: 101.70,
        tax_amount: 203.40,
        grand_total: 1333.40,
        amount_paid: 1000.00,
        balance_due: 333.40,
        outstanding_parts: 206.00,
        outstanding_labor: 127.40,
        approval_no: 'HDA/MSC1/2026/000012',
        credit_authorized_by: 'Pravin Patil (Workshop Manager)',
        promised_payment_date: '25-Oct-2026',
        recovery_status: 'PENDING',
        payment_history: [
          { receipt_no: 'ADV/PUN/2026/000042', date: '18-Oct-2026', mode: 'Advance Adjusted (UPI)', reference: 'Pre-service advance', amount_paid: 500.00 },
          { receipt_no: 'RCPT/PUN/2026/000108', date: '19-Oct-2026', mode: 'Cash', reference: 'Counter settlement', amount_paid: 500.00 }
        ],
        items: [
          { code: 'JC-REF', description: 'Associated Job Card: JC/PUN/2026/000108', type: 'Reference', hsn: 'NA', qty: 1, uom: 'JOB', rate: 0, total: 0 },
          { code: 'INV-REF', description: 'Tax Invoice: INV/PUN/2026/000108 (Net Bill Amount)', type: 'Settlement', hsn: 'NA', qty: 1, uom: 'DOC', rate: 1333.40, total: 1333.40 }
        ]
      };
    }
  },

  getLiveDbTransactionData(docType) {
    if (!window.DB) return null;
    docType = this._canonicalDocType(docType);

    if (docType === 'GP') {
      const allDel = (typeof window.DB.getAll === 'function') ? (window.DB.getAll('vehicleDeliveries') || []) : [];
      if (allDel.length > 0) {
        const d = allDel.find(x => x.status === 'DELIVERED') || allDel[0];
        const enriched = (window.BillingModule && typeof window.BillingModule.enrichDeliveryForGatePass === 'function')
          ? window.BillingModule.enrichDeliveryForGatePass(d)
          : d;
        return this.normalizeTransactionData('GP', d.plant_id || d.facility_id || 'ALL', enriched);
      }
    }

    if (docType === 'STOCK_ADJUSTMENT') {
      const all = (typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockAdjustments') || []) : [];
      if (all.length > 0) {
        const a = all[0];
        return this.normalizeTransactionData('STOCK_ADJUSTMENT', a.warehouse_id || 'ALL', a);
      }
    }

    if (docType === 'OPENING_STOCK') {
      const all = (typeof window.DB.getAll === 'function') ? (window.DB.getAll('openingInventoryBatches') || []) : [];
      if (all.length > 0) {
        const b = all[0];
        return this.normalizeTransactionData('OPENING_STOCK', b.plant_id || 'ALL', b);
      }
    }

    if (docType === 'TRANSFER') {
      const all = (typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockTransfers') || []) : [];
      if (all.length > 0) {
        const t = all[0];
        return this.normalizeTransactionData('TRANSFER', t.source_plant_id || 'ALL', t);
      }
    }

    if (docType === 'RECEIVE_TRANSFER') {
      const all = (typeof window.DB.getAll === 'function') ? (window.DB.getAll('stockTransferReceipts') || []) : [];
      if (all.length > 0) {
        const r = all[0];
        return this.normalizeTransactionData('RECEIVE_TRANSFER', r.plant_id || 'ALL', r);
      }
    }

    if (docType === 'RCPT') {
      const receipts = (typeof window.DB.getAll === 'function') 
        ? (window.DB.getAll('payment_receipts') || window.DB.getAll('billing_payment_receipts') || []) 
        : [];
      if (receipts.length > 0) {
        const r = receipts[0];
        return this.normalizeTransactionData('RCPT', r.facility_id || 'ALL', r);
      }
    }

    if (docType === 'ADV_RCPT') {
      const advances = (typeof window.DB.getAll === 'function')
        ? (window.DB.getAll('customerAdvances') || [])
        : [];
      if (advances.length > 0) {
        const a = advances[0];
        return this.normalizeTransactionData('ADV_RCPT', a.plant_id || a.facility_id || 'ALL', a);
      }
    }
    const jcList = window.DB.getAll('jobCards') || [];
    if (jcList.length === 0) return null;
    const jc = jcList[0];
    const jcHeader = this.getHeaderFieldsForFacility(jc.plant_id || jc.facility_id || null);

    return {
      ...jcHeader,
      plant_id: jcHeader.facility_id || jc.plant_id || '',
      document_number: jc.job_card_no || jc.id,
      document_date: jc.job_card_date || '19-Oct-2026',
      customer_name: jc.customer_name || 'Walk-in Customer',
      customer_mobile: jc.customer_mobile || jc.customer_phone || '-',
      customer_cin: jc.cin || 'CIN-MH-001',
      customer_address: jc.customer_address || 'Pune, Maharashtra',
      vehicle_reg: jc.vehicle_reg_no || jc.reg_no || 'MH-12-XX-0000',
      vehicle_model: jc.vehicle_model || jc.model_name || 'Two Wheeler',
      odometer: (jc.odometer_km || jc.odometer_reading) ? (String(jc.odometer_km || jc.odometer_reading).includes('km') ? String(jc.odometer_km || jc.odometer_reading) : `${jc.odometer_km || jc.odometer_reading} km`) : '0 km',
      chassis_no: jc.chassis_no || 'CHAS998877',
      complaints: Array.isArray(jc.complaints) ? jc.complaints.join(', ') : (jc.complaints || 'Routine service'),
      advisor_name: jc.advisor_name || jc.service_advisor || '—',
      technician_name: jc.technician_name || jc.technician || jc.assigned_technician || '—',
      delivery_date: jc.promised_delivery || jc.promised_delivery_date || jc.expected_delivery || jc.delivery_date || '',
      parts_total: jc.parts_total || 500,
      labour_total: jc.labour_total || 400,
      grand_total: jc.grand_total || 900,
      items: Array.isArray(jc.parts_required) && jc.parts_required.length > 0 ? jc.parts_required.map(p => ({
        code: p.part_number || p.item_id || 'PART',
        description: p.part_name || p.name || 'Spare Part',
        type: 'Part',
        hsn: '8714',
        qty: p.qty || 1,
        uom: 'NOS',
        rate: p.unit_price || 200,
        total: (p.qty || 1) * (p.unit_price || 200)
      })) : [
        { code: 'PART-01', description: 'Engine Oil', type: 'Part', hsn: '2710', qty: 1, uom: 'BTL', rate: 450, total: 450 },
        { code: 'LBR-01', description: 'General Service', type: 'Labour', hsn: '9987', qty: 1, uom: 'JOB', rate: 350, total: 350 }
      ]
    };
  },

  // 11. Designer Print & Export Triggers
  triggerDesignerPrintTest() {
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config) return;

    const data = this.getPreviewData(config);
    const contentHtml = this.renderDocumentHtml(config, data);

    let iframe = document.getElementById('iscm-doc-print-iframe');
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'iscm-doc-print-iframe';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
    }

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${config.name} - Test Print</title>
  <style>
    @page {
      size: ${config.page_settings?.page_size || 'A4'} ${config.page_settings?.orientation || 'portrait'};
      margin: ${(config.page_settings?.margin_top || 8)}mm ${(config.page_settings?.margin_right || 10)}mm ${(config.page_settings?.margin_bottom || 8)}mm ${(config.page_settings?.margin_left || 10)}mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: ${config.page_settings?.font_family || 'Inter, sans-serif'};
      font-size: ${config.page_settings?.font_size || '11px'};
      line-height: ${config.page_settings?.line_spacing || '1.3'};
      color: #0f172a;
      background: #ffffff;
    }
    .print-document-root table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
    }
    .print-document-root th,
    .print-document-root td {
      overflow-wrap: break-word;
      word-break: normal;
    }
  </style>
</head>
<body>
  ${contentHtml}
</body>
</html>`);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (err) {
        console.error('Print iframe failed:', err);
      }
    }, 250);
  },

  triggerDesignerPdfDownload() {
    const target = document.getElementById('designer-preview-target');
    if (!target) return;
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId) || { code: 'DPC' };

    if (typeof html2pdf === 'function') {
      const opt = {
        margin: [8, 10, 8, 10],
        filename: `${config.code}_Preview.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'mm', format: config.page_settings?.page_size?.toLowerCase() || 'a4', orientation: config.page_settings?.orientation || 'portrait' }
      };
      html2pdf().set(opt).from(target).save();
      window.State.showToast('Generating PDF download...', 'info');
    } else {
      window.State.showToast('html2pdf library loading... Triggering standard print dialog instead.', 'warning');
      this.triggerDesignerPrintTest();
    }
  },

  // 12. Save Draft, Submit, Approve & Publish Workflow (BRD 8.14)
  saveDraft() {
    if (!this.hasDesignerUnsavedChanges()) return;
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config) return;

    config.updated_at = new Date().toISOString();
    config.updated_by = window.State ? (window.State.getCurrentUser()?.name || 'Administrator') : 'Administrator';

    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_configurations', config);
    }
    this.addAuditLog(config.id, 'UPDATE', `Saved changes for ${config.code} (${config.name}) as ${config.status}.`);
    window.State.showToast(`Draft for ${config.code} saved successfully.`, 'success');
    this._designerInitialSnapshot = this.getDesignerSnapshot(config);
    this.updateDesignerActionButtons();
  },

  submitForApproval() {
    if (!this.hasDesignerUnsavedChanges()) return;
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config) return;

    const conflict = this.findFacilityDocTypeConflict(config.document_type, this.getApplicableFacilities(config), config.id);
    if (conflict) {
      window.State.showToast(conflict.reason, 'error');
      return;
    }

    config.status = 'Pending Approval';
    config.updated_at = new Date().toISOString();
    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_configurations', config);
    }
    this.addAuditLog(config.id, 'SUBMIT', `Submitted template ${config.code} for Facility Head approval.`);
    window.State.showToast(`Template ${config.code} submitted for approval.`, 'info');
    this._designerInitialSnapshot = this.getDesignerSnapshot(config);
    this.renderDesignerModal();
    this.refreshTable();
  },

  publishFromDesigner() {
    if (!this.hasDesignerUnsavedChanges()) return;
    this.publishConfiguration(this.activeConfigId);
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    this._designerInitialSnapshot = config ? this.getDesignerSnapshot(config) : '';
    this.renderDesignerModal();
  },

  republishFromDesigner() {
    if (!this.hasDesignerUnsavedChanges()) return;
    const config = this.getAllConfigs().find(c => c.id === this.activeConfigId);
    if (!config) return;

    const conflict = this.findFacilityDocTypeConflict(config.document_type, this.getApplicableFacilities(config), config.id);
    if (conflict) {
      window.State.showToast(conflict.reason, 'error');
      return;
    }

    // Increment version (e.g. 1.0 -> 1.1)
    const curVer = parseFloat(config.version || '1.0');
    const nextVer = (curVer + 0.1).toFixed(1);

    // Save snapshot of previous version to version history
    this.createVersionSnapshot(config, `Republished as v${nextVer}`);

    config.version = nextVer;
    config.status = 'Published';
    config.updated_at = new Date().toISOString();

    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_configurations', config);
    }
    this.addAuditLog(config.id, 'PUBLISH', `Republished template ${config.code} as version v${nextVer}.`);
    window.State.showToast(`Template ${config.code} successfully published as v${nextVer}!`, 'success');
    this._designerInitialSnapshot = this.getDesignerSnapshot(config);
    this.renderDesignerModal();
    this.refreshTable();
  },

  publishConfiguration(configId) {
    const config = this.getAllConfigs().find(c => c.id === configId);
    if (!config) return;

    const conflict = this.findFacilityDocTypeConflict(
      config.document_type,
      this.getApplicableFacilities(config),
      config.id
    );
    if (conflict) {
      window.State.showToast(conflict.reason, 'error');
      return;
    }

    config.status = 'Published';
    config.updated_at = new Date().toISOString();
    config.updated_by = window.State ? (window.State.getCurrentUser()?.name || 'Administrator') : 'Administrator';

    // Store version snapshot
    this.createVersionSnapshot(config, 'Initial Publication');

    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_configurations', config);
    }

    this.addAuditLog(config.id, 'PUBLISH', `Published template ${config.code} for live printing.`);
    window.State.showToast(`Template ${config.code} is now PUBLISHED and active in live printing.`, 'success');
    this.refreshTable();
  },

  toggleStatus(configId) {
    const config = this.getAllConfigs().find(c => c.id === configId);
    if (!config) return;

    const nextStatus = config.status === 'Inactive' ? 'Published' : 'Inactive';
    if (nextStatus !== 'Inactive') {
      const conflict = this.findFacilityDocTypeConflict(
        config.document_type,
        this.getApplicableFacilities(config),
        config.id
      );
      if (conflict) {
        window.State.showToast(conflict.reason, 'error');
        return;
      }
    }
    config.status = nextStatus;
    config.updated_at = new Date().toISOString();

    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_configurations', config);
    }
    this.addAuditLog(config.id, nextStatus === 'Published' ? 'ACTIVATE' : 'DEACTIVATE', `Status changed to ${nextStatus}.`);
    window.State.showToast(`Configuration status set to ${nextStatus}.`, 'info');
    this.refreshTable();
  },

  // Delete Configuration (RBAC Access-Controlled)
  canDeleteConfiguration(cfg) {
    if (!window.State || typeof window.State.hasPermission !== 'function') return true;
    return window.State.hasPermission('DOC_PRINT_CONFIG_MASTER', 'DELETE') ||
           window.State.hasPermission('DOC_PRINT_CONFIG', 'DELETE') ||
           window.State.hasPermission('PRINT_CONFIG', 'DELETE');
  },

  confirmDelete(configId) {
    const config = this.getAllConfigs().find(c => c.id === configId);
    if (!config) return;
    if (!this.canDeleteConfiguration(config)) {
      if (window.State && typeof window.State.showToast === 'function') {
        window.State.showToast('Access Denied: You do not have permission to delete document print configurations.', 'error');
      }
      return;
    }
    const canonicalDocType = this._canonicalDocType(config.document_type);
    const docTypeObj = this.DOC_TYPES.find(d => d.code === canonicalDocType) || { name: config.document_type || 'Document' };
    const cfgName = (config.name || '').trim();
    const docTypeName = (docTypeObj.name || '').trim();
    const isIncludedInName = !cfgName || cfgName.toLowerCase().includes(docTypeName.toLowerCase());
    const targetLabelHtml = isIncludedInName
      ? `<b>${this.escapeHtml(cfgName || docTypeName)}</b>`
      : `<b>${this.escapeHtml(cfgName)}</b> (${this.escapeHtml(docTypeName)})`;

    const isPublished = config.status === 'Published';
    const warningText = isPublished 
      ? '<div style="color: #ef4444; font-weight: 600; font-size: 11px; margin-top: 8px; padding: 6px 10px; background: rgba(239,68,68,0.08); border-radius: 4px; border: 1px solid rgba(239,68,68,0.2);">⚠️ Warning: This template is currently Published. Deleting it will remove the active print template for this document type.</div>'
      : '';

    const modalHtml = `
      <div class="modal-backdrop" id="doc-print-delete-modal" onclick="if(event.target===this) window.DocPrintConfigModule.closeModal('doc-print-delete-modal')" style="display: flex; position: fixed; inset: 0; background: rgba(0,0,0,0.65); z-index: 1060; align-items: center; justify-content: center; padding: 16px;">
        <div class="modal-dialog" style="background: var(--bg-surface, #ffffff); border: 1px solid var(--border-medium, #cbd5e1); border-radius: 8px; width: 100%; max-width: 460px; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.3); overflow: hidden;">
          <div style="padding: 10px 14px; border-bottom: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center; background: rgba(239,68,68,0.05);">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 15px;">🗑️</span>
              <h3 style="margin: 0; font-size: 13.5px; font-weight: 700; color: #ef4444;">Confirm Delete Configuration</h3>
            </div>
            <button type="button" onclick="window.DocPrintConfigModule.closeModal('doc-print-delete-modal')" style="background: none; border: none; font-size: 18px; color: var(--text-muted); cursor: pointer;">&times;</button>
          </div>
          <div style="padding: 14px 16px; font-size: 12.5px; color: var(--text-primary);">
            Do you want to delete ${targetLabelHtml} print configuration?
            ${warningText}
            <p style="margin: 8px 0 0 0; font-size: 11px; color: var(--text-muted);">This action is irreversible and will remove template <b>${this.escapeHtml(config.code)}</b> from the system.</p>
          </div>
          <div style="padding: 10px 16px; background: var(--bg-modal-footer, var(--bg-toolbar)); border-top: 1px solid var(--border-subtle); display: flex; justify-content: flex-end; gap: 8px;">
            <button type="button" class="btn btn-secondary btn-sm" style="height: 28px; font-size: 11.5px; padding: 0 12px;" onclick="window.DocPrintConfigModule.closeModal('doc-print-delete-modal')">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" style="height: 28px; font-size: 11.5px; padding: 0 14px; background: #ef4444; border-color: #ef4444; font-weight: 600;" onclick="window.DocPrintConfigModule.deleteConfiguration('${config.id}')">Delete Configuration</button>
          </div>
        </div>
      </div>
    `;
    this.mountModal(modalHtml);
  },

  async deleteConfiguration(configId) {
    const allConfigs = this.getAllConfigs();
    const config = allConfigs.find(c => c.id === configId);
    if (!config) return;
    if (!this.canDeleteConfiguration(config)) {
      if (window.State && typeof window.State.showToast === 'function') {
        window.State.showToast('Access Denied: You do not have permission to delete document print configurations.', 'error');
      }
      return;
    }
    this.closeModal('doc-print-delete-modal');
    this.addAuditLog(config.id, 'DELETE', `Deleted configuration: ${config.name} (${config.code})`);
    if (window.DB) {
      if (typeof window.DB.addDeletedDocPrintConfigId === 'function') {
        window.DB.addDeletedDocPrintConfigId(configId);
      }
      const remainingSameType = allConfigs.some(
        c => c.id !== configId && this._canonicalDocType(c.document_type) === this._canonicalDocType(config.document_type)
      );
      if (!remainingSameType && typeof window.DB.addDeletedDocPrintDocType === 'function') {
        window.DB.addDeletedDocPrintDocType(config.document_type);
        window.DB.addDeletedDocPrintDocType(this._canonicalDocType(config.document_type));
      }
      if (typeof window.DB.delete === 'function') {
        window.DB.delete('document_print_configurations', configId);
      }
    }
    if (typeof fetch === 'function') {
      try {
        await fetch(`/api/document-print-configurations/${encodeURIComponent(configId)}`, { method: 'DELETE' });
      } catch (err) {
        console.warn('[DocPrintConfig] Backend delete deferred:', err.message);
      }
    }
    if (window.State && typeof window.State.showToast === 'function') {
      window.State.showToast(`Configuration "${config.name}" deleted successfully.`, 'success');
    }
    this.refreshTable();
  },

  // 13. Version Management Engine (BRD 8.15)
  createVersionSnapshot(config, remarks) {
    const newVersionRecord = {
      id: `VER-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random()*1000)}`,
      configuration_id: config.id,
      version_number: config.version || '1.0',
      configuration_name: config.name,
      facility_id: config.facility_id,
      document_type: config.document_type,
      template_snapshot: JSON.parse(JSON.stringify(config)),
      status: config.status,
      publication_date: new Date().toISOString(),
      change_remarks: remarks || 'Version snapshot recorded',
      created_by: window.State ? (window.State.getCurrentUser()?.name || 'Administrator') : 'Administrator',
      created_at: new Date().toISOString()
    };

    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_template_versions', newVersionRecord);
    }
  },

  showVersionHistoryModal(configId) {
    const config = this.getAllConfigs().find(c => c.id === configId);
    if (!config) return;

    const allVersions = this.getAllVersions()
      .filter(v => v.configuration_id === configId)
      .sort((a, b) => String(b.created_at || b.publication_date || '').localeCompare(String(a.created_at || a.publication_date || '')));

    const modalHtml = `
      <div class="modal-backdrop" id="doc-print-versions-modal" onclick="if(event.target===this) window.DocPrintConfigModule.closeModal('doc-print-versions-modal')" style="display: flex; position: fixed; inset: 0; background: rgba(0,0,0,0.65); z-index: 1060; align-items: center; justify-content: center; padding: 16px;">
        <div class="modal-dialog" style="background: var(--bg-surface, #ffffff); border: 1px solid var(--border-medium); border-radius: var(--radius-lg, 10px); width: 100%; max-width: 800px; max-height: 85vh; display: flex; flex-direction: column; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5);">
          
          <div style="padding: 16px 20px; border-bottom: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center; background: var(--bg-toolbar);">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 20px;">📜</span>
              <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: var(--text-primary);">
                Version History: ${this.escapeHtml(config.name)} (${this.escapeHtml(config.code)})
              </h3>
            </div>
            <button type="button" onclick="window.DocPrintConfigModule.closeModal('doc-print-versions-modal')" style="background: none; border: none; font-size: 20px; color: var(--text-muted); cursor: pointer;">&times;</button>
          </div>

          <div style="padding: 18px 20px; overflow-y: auto; flex: 1;">
            <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 12px;">
              Restoring an earlier version creates an audit-logged new active version without altering past immutable records.
            </div>

            <div style="border: 1px solid var(--border-subtle); border-radius: 6px; overflow: hidden;">
              <table class="data-table" style="width: 100%; font-size: 12px;">
                <thead style="background: var(--bg-table-th, var(--bg-toolbar));">
                  <tr>
                    <th>Version</th>
                    <th>Status</th>
                    <th>Published At</th>
                    <th>Published By</th>
                    <th>Remarks</th>
                    <th style="text-align: right;">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${allVersions.length === 0 ? `
                    <tr>
                      <td colspan="6" style="text-align: center; padding: 24px; color: var(--text-muted);">
                        No historical versions archived yet. Active version is v${config.version || '1.0'}.
                      </td>
                    </tr>
                  ` : allVersions.map(v => `
                    <tr>
                      <td style="font-weight: 700; font-family: monospace;">v${v.version_number}</td>
                      <td>
                        <span style="font-size: 11px; padding: 2px 6px; border-radius: 4px; background: rgba(5,150,105,0.1); color: #059669;">
                          ${v.status}
                        </span>
                      </td>
                      <td>${v.publication_date ? (window.formatDateTime ? window.formatDateTime(v.publication_date) : String(v.publication_date).replace('T', ' ').slice(0, 16)) : '-'}</td>
                      <td>${this.escapeHtml(v.created_by || 'Admin')}</td>
                      <td>${this.escapeHtml(v.change_remarks || '-')}</td>
                      <td style="text-align: right;">
                        <button 
                          class="btn btn-secondary btn-sm" 
                          style="padding: 2px 8px; font-size: 11px;"
                          onclick="window.DocPrintConfigModule.restoreVersion('${v.id}')"
                        >
                          🔄 Restore
                        </button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <div style="padding: 12px 20px; border-top: 1px solid var(--border-subtle); display: flex; justify-content: flex-end; background: var(--bg-modal-footer, var(--bg-toolbar));">
            <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.closeModal('doc-print-versions-modal')">
              Close
            </button>
          </div>
        </div>
      </div>
    `;

    this.mountModal(modalHtml);
  },

  restoreVersion(versionRecordId) {
    const versionRecord = this.getAllVersions().find(v => v.id === versionRecordId);
    if (!versionRecord || !versionRecord.template_snapshot) {
      window.State.showToast('Version snapshot data missing.', 'error');
      return;
    }

    const config = this.getAllConfigs().find(c => c.id === versionRecord.configuration_id);
    if (!config) return;

    // Increment version
    const curVer = parseFloat(config.version || '1.0');
    const restoredVer = (curVer + 0.1).toFixed(1);

    // Apply snapshot settings
    const snap = versionRecord.template_snapshot;
    config.page_settings = JSON.parse(JSON.stringify(snap.page_settings || {}));
    config.header_config = JSON.parse(JSON.stringify(snap.header_config || {}));
    config.body_config = JSON.parse(JSON.stringify(snap.body_config || {}));
    config.columns_config = JSON.parse(JSON.stringify(snap.columns_config || []));
    config.footer_config = JSON.parse(JSON.stringify(snap.footer_config || {}));
    config.version = restoredVer;
    config.status = 'Draft';
    config.updated_at = new Date().toISOString();

    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_configurations', config);
    }

    this.addAuditLog(config.id, 'RESTORE', `Restored layout from historical version v${versionRecord.version_number} as new version v${restoredVer}.`);
    this.closeModal('doc-print-versions-modal');
    window.State.showToast(`Restored layout from v${versionRecord.version_number} into active draft v${restoredVer}.`, 'success');
    this.showDesignerModal(config.id);
  },

  // 14. Copy Configuration Modal (BRD 8.16)
  showCopyModal(copyFromId = null) {
    const allConfigs = this.getAllConfigs();
    if (allConfigs.length === 0) {
      window.State.showToast('No configurations available to copy.', 'warning');
      return;
    }

    const filteredMatch = allConfigs.find(c =>
      (this.docTypeFilter === 'ALL' || this._canonicalDocType(c.document_type) === this.docTypeFilter) &&
      (this.facilityFilter === 'ALL' || this.isFacilityMatch(c, this.facilityFilter))
    );
    const targetId = copyFromId || (filteredMatch ? filteredMatch.id : allConfigs[0].id);
    this.showCreateModal(targetId, true);
  },

  // 15. Preview Modal (Standalone)
  showPreviewModal(configId) {
    const config = this.getAllConfigs().find(c => c.id === configId);
    if (!config) return;

    const data = this.getPreviewData(config);
    const contentHtml = this.renderDocumentHtml(config, data, { isPreview: true });

    const modalHtml = `
      <div class="modal-backdrop" id="doc-print-preview-modal" onclick="if(event.target===this) window.DocPrintConfigModule.closeModal('doc-print-preview-modal')" style="display: flex; position: fixed; inset: 0; background: rgba(0,0,0,0.7); z-index: 1060; align-items: center; justify-content: center; padding: 16px;">
        <div class="modal-dialog" style="background: var(--bg-surface, #ffffff); border: 1px solid var(--border-medium); border-radius: var(--radius-lg, 10px); width: 100%; max-width: 880px; max-height: 94vh; display: flex; flex-direction: column; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5);">
          
          <div style="padding: 12px 18px; border-bottom: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center; background: var(--bg-toolbar);">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 18px;">👁️</span>
              <h3 style="margin: 0; font-size: 15px; font-weight: 700; color: var(--text-primary);">
                Print Preview: ${this.escapeHtml(config.name)} (${config.code})
              </h3>
            </div>
            <div style="display: flex; gap: 8px; align-items: center;">
              <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.triggerPreviewModalPrint('${config.id}')">
                🖨️ Print
              </button>
              <button type="button" onclick="window.DocPrintConfigModule.closeModal('doc-print-preview-modal')" style="background: none; border: none; font-size: 20px; color: var(--text-muted); cursor: pointer;">&times;</button>
            </div>
          </div>

          <div style="padding: 24px; overflow-y: auto; flex: 1; background: #cbd5e1; display: flex; justify-content: center;">
            <div id="preview-modal-paper" style="background: #ffffff; color: #0f172a; --text-primary: #0f172a; --text-secondary: #334155; --text-muted: #64748b; width: 100%; max-width: 794px; padding: ${(config.page_settings?.margin_top || 8)}mm ${(config.page_settings?.margin_right || 10)}mm ${(config.page_settings?.margin_bottom || 8)}mm ${(config.page_settings?.margin_left || 10)}mm; box-shadow: 0 4px 12px rgba(0,0,0,0.18); font-family: ${config.page_settings?.font_family || 'Inter, sans-serif'}; font-size: ${config.page_settings?.font_size || '11px'}; line-height: ${config.page_settings?.line_spacing || '1.3'};">
              ${contentHtml}
            </div>
          </div>

          <div style="padding: 10px 18px; border-top: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center; background: var(--bg-modal-footer, var(--bg-toolbar)); font-size: 12px;">
            <span style="color: var(--text-muted);">Paper Size: ${config.page_settings?.page_size || 'A4'} | Orientation: ${config.page_settings?.orientation || 'Portrait'}</span>
            <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.closeModal('doc-print-preview-modal')">
              Close
            </button>
          </div>
        </div>
      </div>
    `;

    this.mountModal(modalHtml);
  },

  triggerPreviewModalPrint(configId) {
    this.activeConfigId = configId;
    this.triggerDesignerPrintTest();
  },

  // 16. Audit Trail Modal (BRD Section 15)
  showAuditTrailModal() {
    const logs = [...this.getAllAuditLogs()]
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

    const modalHtml = `
      <div class="modal-backdrop" id="doc-print-audit-modal" onclick="if(event.target===this) window.DocPrintConfigModule.closeModal('doc-print-audit-modal')" style="display: flex; position: fixed; inset: 0; background: rgba(0,0,0,0.65); z-index: 1060; align-items: center; justify-content: center; padding: 16px;">
        <div class="modal-dialog" style="background: var(--bg-surface, #ffffff); border: 1px solid var(--border-medium); border-radius: var(--radius-lg, 10px); width: 100%; max-width: 850px; max-height: 85vh; display: flex; flex-direction: column; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5);">
          
          <div style="padding: 16px 20px; border-bottom: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center; background: var(--bg-toolbar);">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 20px;">📜</span>
              <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: var(--text-primary);">
                Document Print Configuration Audit Log
              </h3>
            </div>
            <button type="button" onclick="window.DocPrintConfigModule.closeModal('doc-print-audit-modal')" style="background: none; border: none; font-size: 20px; color: var(--text-muted); cursor: pointer;">&times;</button>
          </div>

          <div style="padding: 16px 20px; overflow-y: auto; flex: 1;">
            <table class="data-table" style="width: 100%; font-size: 12px;">
              <thead style="background: var(--bg-table-th, var(--bg-toolbar));">
                <tr>
                  <th style="width: 130px;">Timestamp</th>
                  <th style="width: 90px;">Action</th>
                  <th>User</th>
                  <th>Configuration & Details</th>
                </tr>
              </thead>
              <tbody>
                ${logs.length === 0 ? `
                  <tr><td colspan="4" style="text-align: center; padding: 24px; color: var(--text-muted);">No audit events recorded yet.</td></tr>
                ` : logs.map(l => `
                  <tr>
                    <td style="font-size: 11px; color: var(--text-muted);">${l.created_at ? (window.formatDateTime ? window.formatDateTime(l.created_at) : String(l.created_at).replace('T', ' ').slice(0, 16)) : '-'}</td>
                    <td>
                      <span class="cell-mono" style="font-size: 10.5px; font-weight: 700; background: rgba(0,0,0,0.06); padding: 1px 6px; border-radius: 4px;">
                        ${l.action}
                      </span>
                    </td>
                    <td><b>${this.escapeHtml(l.user_name || 'Admin')}</b></td>
                    <td style="color: var(--text-secondary);">${this.escapeHtml(l.remarks || '-')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div style="padding: 12px 20px; border-top: 1px solid var(--border-subtle); display: flex; justify-content: flex-end; background: var(--bg-modal-footer, var(--bg-toolbar));">
            <button class="btn btn-secondary btn-sm" onclick="window.DocPrintConfigModule.closeModal('doc-print-audit-modal')">Close</button>
          </div>
        </div>
      </div>
    `;

    this.mountModal(modalHtml);
  },

  addAuditLog(configId, action, remarks) {
    const config = this.getAllConfigs().find(c => c.id === configId);
    const newLog = {
      id: `AUD-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random()*1000)}`,
      configuration_id: configId,
      action: action,
      facility_id: config ? config.facility_id : 'ALL',
      document_type: config ? config.document_type : '',
      version_number: config ? config.version : '1.0',
      user_id: window.State ? (window.State.getCurrentUser()?.id || 'USR-001') : 'USR-001',
      user_name: window.State ? (window.State.getCurrentUser()?.name || 'Administrator') : 'Administrator',
      remarks: remarks,
      created_at: new Date().toISOString()
    };

    if (window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('document_print_audit_logs', newLog);
    }
  },

  // Helper to match a document configuration with a target facility ID, code, or name
  isFacilityMatch(config, facilityId) {
    if (!config) return false;
    const appFacs = this.getApplicableFacilities(config);
    if (appFacs.includes('ALL') || config.facility_id === 'ALL' || !config.facility_id) return true;
    if (!facilityId || facilityId === 'ALL') return true;

    // Direct check
    if (appFacs.includes(facilityId) || config.facility_id === facilityId) return true;

    // Match case-insensitively
    const facUpper = String(facilityId).trim().toUpperCase();
    if (appFacs.some(f => String(f).trim().toUpperCase() === facUpper)) return true;

    // Check against Plant / Facility Master resolution
    const plants = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('plants') || []) : [];
    const matchedPlant = plants.find(p => 
      (p.id && p.id.toUpperCase() === facUpper) || 
      (p.code && p.code.toUpperCase() === facUpper) || 
      (p.branch_code && p.branch_code.toUpperCase() === facUpper) || 
      (p.name && p.name.trim().toLowerCase() === String(facilityId).trim().toLowerCase())
    );

    if (matchedPlant) {
      const identifiers = [matchedPlant.id, matchedPlant.code, matchedPlant.branch_code, matchedPlant.name]
        .filter(Boolean)
        .map(x => String(x).trim().toUpperCase());
      for (const id of identifiers) {
        if (appFacs.some(f => String(f).trim().toUpperCase() === id) || (config.facility_id && config.facility_id.toUpperCase() === id)) {
          return true;
        }
      }
    }

    return false;
  },

  // 17. Public API: Retrieve Applicable Published Template for Transactions (BRD 8.17)
  getPublishedTemplate(docType, facilityId) {
    docType = this._canonicalDocType(docType);
    const allConfigs = this.getAllConfigs().filter(c => this._canonicalDocType(c.document_type) === docType);
    if (allConfigs.length === 0) return null;

    // 1. Check facility-specific published template first
    if (facilityId && facilityId !== 'ALL') {
      const facPublished = allConfigs.find(c => {
        if (c.status !== 'Published') return false;
        const appFacs = this.getApplicableFacilities(c);
        if (appFacs.includes('ALL') || c.facility_id === 'ALL') return false;
        return this.isFacilityMatch(c, facilityId);
      });
      if (facPublished) return facPublished;

      // 1b. Check facility-specific active or draft template
      const facConfigured = allConfigs.find(c => {
        const appFacs = this.getApplicableFacilities(c);
        if (appFacs.includes('ALL') || c.facility_id === 'ALL') return false;
        return this.isFacilityMatch(c, facilityId);
      });
      if (facConfigured) return facConfigured;
    }

    // 2. Fall back to organization / company default template (configured for ALL facilities, Published first)
    const globalPublished = allConfigs.find(c => {
      if (c.status !== 'Published') return false;
      const appFacs = this.getApplicableFacilities(c);
      return appFacs.includes('ALL') || !c.facility_id || c.facility_id === 'ALL';
    });
    if (globalPublished) return globalPublished;

    const globalAny = allConfigs.find(c => {
      const appFacs = this.getApplicableFacilities(c);
      return appFacs.includes('ALL') || !c.facility_id || c.facility_id === 'ALL';
    });
    if (globalAny) return globalAny;

    // 3. Fall back to any template matching the facility
    const anyFacTemplate = allConfigs.find(c => this.isFacilityMatch(c, facilityId));
    if (anyFacTemplate) return anyFacTemplate;

    // 4. Default to first template only if facility is ALL or not specified
    if (!facilityId || facilityId === 'ALL') {
      return allConfigs.find(c => c.status === 'Published') || allConfigs[0] || null;
    }

    return null;
  },

  // 17b. Universal Facility Print Generator & Dispatcher (BRD Section 8.17)
  generatePrintHtml(docType, facilityId, transactionObj) {
    if (!docType) return null;
    const template = this.getPublishedTemplate(docType, facilityId);
    if (!template) return null;

    const data = this.normalizeTransactionData(docType, facilityId, transactionObj, template);
    const docHtml = this.renderDocumentHtml(template, data);

    const ps = template.page_settings || {};
    const marginTop = ps.margin_top !== undefined ? ps.margin_top : 8;
    const marginRight = ps.margin_right !== undefined ? ps.margin_right : 10;
    const marginBottom = ps.margin_bottom !== undefined ? ps.margin_bottom : 8;
    const marginLeft = ps.margin_left !== undefined ? ps.margin_left : 10;
    const fontFamily = ps.font_family || 'Inter, sans-serif';
    const fontSize = ps.font_size || '11px';
    const lineSpacing = ps.line_spacing || '1.3';

    return `
      <div class="a4-container configured-print-doc" style="background: #ffffff; color: #0f172a; width: 100%; max-width: 794px; margin: 0 auto; padding: ${marginTop}mm ${marginRight}mm ${marginBottom}mm ${marginLeft}mm; font-family: ${fontFamily}; font-size: ${fontSize}; line-height: ${lineSpacing}; box-sizing: border-box; border: 1px solid var(--border-medium); border-radius: var(--radius-md);">
        ${docHtml}
      </div>
    `;
  },

  getConfiguredPrintHtml(docType, facilityId, transactionObj) {
    if (!docType) return null;
    const template = this.getPublishedTemplate(docType, facilityId);
    if (!template) return null;
    const data = this.normalizeTransactionData(docType, facilityId, transactionObj, template);
    const contentHtml = this.renderDocumentHtml(template, data);
    return { template, data, html: contentHtml };
  },

  printConfiguredDocument(docType, facilityId, transactionObj, fallbackFn) {
    const rendered = this.getConfiguredPrintHtml(docType, facilityId, transactionObj);
    if (!rendered) {
      if (typeof fallbackFn === 'function') fallbackFn();
      return false;
    }
    const { template, data, html } = rendered;
    const docTitle = `${(template.header_config && template.header_config.doc_title) || template.name} - ${data.document_number}`;
    this.printHtmlDocument(html, template, docTitle);
    return true;
  },

  printHtmlDocument(contentHtml, config, title) {
    if (typeof document === 'undefined') return;
    const ps = (config && config.page_settings) || {};
    const pageSize = ps.page_size || 'A4';
    const orientation = ps.orientation || 'portrait';
    const marginTop = ps.margin_top !== undefined ? ps.margin_top : 8;
    const marginRight = ps.margin_right !== undefined ? ps.margin_right : 10;
    const marginBottom = ps.margin_bottom !== undefined ? ps.margin_bottom : 8;
    const marginLeft = ps.margin_left !== undefined ? ps.margin_left : 10;
    const fontFamily = ps.font_family || 'Inter, sans-serif';
    const fontSize = ps.font_size || '11px';
    const lineSpacing = ps.line_spacing || '1.3';

    let iframe = document.getElementById('iscm-doc-print-iframe');
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'iscm-doc-print-iframe';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
    }

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title || (config ? config.name : 'Print Document')}</title>
  <style>
    @page {
      size: ${pageSize} ${orientation};
      margin: ${marginTop}mm ${marginRight}mm ${marginBottom}mm ${marginLeft}mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: ${fontFamily};
      font-size: ${fontSize};
      line-height: ${lineSpacing};
      color: #0f172a;
      background: #ffffff;
    }
    .print-document-root table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
    }
    .print-document-root th,
    .print-document-root td {
      overflow-wrap: break-word;
      word-break: normal;
    }
  </style>
</head>
<body>
  ${contentHtml}
</body>
</html>`);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (err) {
        console.error('Print iframe failed:', err);
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
          window.print();
        }
      }
    }, 250);
  },

  normalizeTransactionData(docType, facilityId, transactionObj, template) {
    if (!transactionObj) transactionObj = {};
    docType = this._canonicalDocType(docType);

    if (typeof transactionObj === 'string' && window.DB && typeof window.DB.getAll === 'function') {
      const idStr = transactionObj;
      if (docType === 'STOCK_ADJUSTMENT') {
        const all = window.DB.getAll('stockAdjustments') || [];
        transactionObj = all.find(x => x.id === idStr || x.adjustment_number === idStr || x.voucher_number === idStr) || {};
      } else if (docType === 'OPENING_STOCK') {
        const all = window.DB.getAll('openingInventoryBatches') || [];
        transactionObj = all.find(x => x.id === idStr || x.batch_no === idStr) || {};
      } else if (docType === 'TRANSFER') {
        const all = window.DB.getAll('stockTransfers') || [];
        transactionObj = all.find(x => x.id === idStr || x.transfer_number === idStr || x.transfer_no === idStr) || {};
      } else if (docType === 'RECEIVE_TRANSFER') {
        const all = window.DB.getAll('stockTransferReceipts') || [];
        transactionObj = all.find(x => x.id === idStr || x.receipt_number === idStr) || {};
      } else if (docType === 'GP') {
        const all = window.DB.getAll('vehicleDeliveries') || [];
        transactionObj = all.find(x => x.id === idStr || x.gate_pass_no === idStr) || {};
      }
    }

    if (docType === 'GP' && transactionObj && !transactionObj._gp_enriched && typeof window !== 'undefined' && window.BillingModule && typeof window.BillingModule.enrichDeliveryForGatePass === 'function') {
      transactionObj = window.BillingModule.enrichDeliveryForGatePass(transactionObj);
    }

    // 1. Resolve Organization & Facility Master details
    const resolvedFacId = facilityId || transactionObj.plant_id || transactionObj.facility_id || transactionObj.branch_id || (transactionObj.facility && transactionObj.facility.id);
    const resolvedMaster = (window.DB && typeof window.DB.resolveOrgAndFacilityDetails === 'function')
      ? window.DB.resolveOrgAndFacilityDetails(resolvedFacId && resolvedFacId !== 'ALL' ? resolvedFacId : transactionObj)
      : null;

    const companyName = (resolvedMaster && resolvedMaster.company_name) || (transactionObj && transactionObj.company_name) || '';
    const facilityName = (resolvedMaster && resolvedMaster.facility_name) || (transactionObj && transactionObj.facility_name) || '';
    const fullAddress = (resolvedMaster && resolvedMaster.facility_address) || '';
    const facilityPhone = (resolvedMaster && resolvedMaster.facility_mobile) || '';
    const facilityEmail = (resolvedMaster && resolvedMaster.facility_email) || '';
    const facilityGstin = (resolvedMaster && resolvedMaster.facility_gstin) || '';

    // 2. Resolve Document Number & Date according to Document Type
    let docNo = '';
    if (docType === 'GP') {
      docNo = transactionObj.gate_pass_no || transactionObj.document_number || transactionObj.id || 'GP-001';
    } else if (docType === 'RCPT') {
      docNo = transactionObj.receipt_no || transactionObj.document_number || transactionObj.id || 'RCP-001';
    } else if (docType === 'ADV_RCPT') {
      docNo = transactionObj.receipt_no || transactionObj.document_number || transactionObj.id || 'ADV/2026-27/00001';
    } else if (docType === 'EST') {
      docNo = transactionObj.estimate_no || transactionObj.quotation_no || transactionObj.document_number || transactionObj.id || 'EST-001';
    } else if (docType === 'JC') {
      docNo = transactionObj.job_card_no || transactionObj.document_number || transactionObj.id || 'JC-001';
    } else if (docType === 'GRN') {
      docNo = transactionObj.grn_number || transactionObj.grn_no || transactionObj.document_number || transactionObj.id || 'GRN-001';
    } else if (docType === 'PO') {
      docNo = transactionObj.po_number || transactionObj.document_number || transactionObj.id || 'PO-001';
    } else if (docType === 'STOCK_ADJUSTMENT') {
      docNo = transactionObj.voucher_number || transactionObj.adjustment_number || transactionObj.document_number || transactionObj.id || 'SA/2026-27/00001';
    } else if (docType === 'OPENING_STOCK') {
      docNo = transactionObj.batch_no || transactionObj.document_number || transactionObj.id || 'OB/INV/2026/0001';
    } else if (docType === 'TRANSFER') {
      docNo = transactionObj.transfer_number || transactionObj.transfer_no || transactionObj.document_number || transactionObj.id || 'TRF/2026/0001';
    } else if (docType === 'RECEIVE_TRANSFER') {
      docNo = transactionObj.receipt_number || transactionObj.document_number || transactionObj.id || 'STR/2026/0001';
    } else {
      docNo = transactionObj.invoice_no || transactionObj.bill_no || transactionObj.receipt_no || transactionObj.document_number || 
              transactionObj.estimate_no || transactionObj.job_card_no || transactionObj.draft_bill_no || transactionObj.gate_pass_no || 
              transactionObj.po_number || transactionObj.grn_no || transactionObj.transfer_number || transactionObj.transfer_no || 
              transactionObj.dispatch_no || transactionObj.id || 'DOC-001';
    }

    const rawDate = (docType === 'GP' ? (transactionObj.handover_datetime || transactionObj.delivery_date) : null) ||
                    (docType === 'ADV_RCPT' ? (transactionObj.collected_at || transactionObj.created_at) : null) ||
                    (docType === 'GRN' ? (transactionObj.received_date || transactionObj.created_at || transactionObj.grn_date) : null) ||
                    (docType === 'OPENING_STOCK' ? (transactionObj.opening_date || transactionObj.created_at) : null) ||
                    (docType === 'STOCK_ADJUSTMENT' ? (transactionObj.date || transactionObj.created_at) : null) ||
                    (docType === 'RECEIVE_TRANSFER' ? (transactionObj.receipt_date || transactionObj.created_at) : null) ||
                    (docType === 'TRANSFER' ? (transactionObj.dispatched_at || transactionObj.created_at) : null) ||
                    transactionObj.payment_date || transactionObj.document_date || transactionObj.invoice_date || transactionObj.estimate_date || 
                    transactionObj.job_card_date || transactionObj.delivery_date || transactionObj.po_date || 
                    transactionObj.grn_date || transactionObj.dispatched_at || transactionObj.created_at;
    let docDate = '28-10-2026';
    if (rawDate) {
      docDate = (window.formatDate ? window.formatDate(rawDate) : String(rawDate));
    }

    let receiptTime = transactionObj.receipt_time || '';
    if (!receiptTime && docType === 'ADV_RCPT' && rawDate) {
      const parsedTime = new Date(rawDate);
      if (!isNaN(parsedTime.getTime())) {
        receiptTime = parsedTime.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      }
    }

    let nextServiceDate = transactionObj.next_service_date || transactionObj.next_service_due_date || transactionObj.next_servicing_date || '';
    if (nextServiceDate) {
      nextServiceDate = (window.formatDate ? window.formatDate(nextServiceDate) : String(nextServiceDate));
    }

    // 3. Customer Info / Supplier Info
    let resolvedSupplier = null;
    if (transactionObj.supplier_id && window.DB && typeof window.DB.getById === 'function') {
      resolvedSupplier = window.DB.getById('suppliers', transactionObj.supplier_id);
    }
    const resolvedSupplierName = (resolvedSupplier && (resolvedSupplier.name || resolvedSupplier.supplier_name)) || '';
    const custName = transactionObj.customer_name || transactionObj.supplier_name || resolvedSupplierName || transactionObj.vendor_name || ((docType === 'GRN' || docType === 'PO') ? (resolvedSupplierName || 'Vendor') : 'Walk-in Customer');
    const custMobile = transactionObj.customer_mobile || transactionObj.customer_phone || transactionObj.phone || transactionObj.mobile || '';
    const custCin = transactionObj.customer_cin || transactionObj.cin || transactionObj.cin_number || '';
    const custAddress = transactionObj.customer_address || [transactionObj.customer_address, transactionObj.customer_city, transactionObj.customer_state].filter(Boolean).join(', ') || transactionObj.supplier_address || '';

    // 4. Vehicle Info
    const vehicleReg = transactionObj.vehicle_reg_no_display || transactionObj.vehicle_reg_no || transactionObj.vehicle_no || transactionObj.vehicle_reg || transactionObj.reg_no || '';
    const vehicleModel = transactionObj.vehicle_model || transactionObj.model_name || '';
    let odometer = '';
    const rawOdo = transactionObj.odometer_km !== undefined ? transactionObj.odometer_km : 
                   (transactionObj.odometer !== undefined ? transactionObj.odometer : transactionObj.odometer_reading);
    if (rawOdo !== undefined && rawOdo !== null && rawOdo !== '' && rawOdo !== '—' && rawOdo !== '-') {
      const cleanOdo = String(rawOdo).replace(/km/gi, '').replace(/,/g, '').trim();
      const oNum = Number(cleanOdo);
      odometer = (isNaN(oNum) || oNum <= 0) ? '0 km' : `${oNum.toLocaleString('en-IN')} km`;
    } else {
      let linkedOdo = null;
      if (typeof window !== 'undefined' && window.DB && typeof window.DB.getAll === 'function') {
        const jcs = window.DB.getAll('jobCards') || [];
        const linkedJc = jcs.find(j => (transactionObj.job_card_id && j.id === transactionObj.job_card_id) || (transactionObj.job_card_no && j.job_card_no === transactionObj.job_card_no));
        if (linkedJc && (linkedJc.odometer_km !== undefined || linkedJc.odometer_reading !== undefined)) {
          linkedOdo = linkedJc.odometer_km !== undefined ? linkedJc.odometer_km : linkedJc.odometer_reading;
        }
      }
      if (linkedOdo !== null && linkedOdo !== undefined && linkedOdo !== '' && linkedOdo !== '—') {
        const cleanOdo = String(linkedOdo).replace(/km/gi, '').replace(/,/g, '').trim();
        const oNum = Number(cleanOdo);
        odometer = (isNaN(oNum) || oNum <= 0) ? '0 km' : `${oNum.toLocaleString('en-IN')} km`;
      } else {
        odometer = '0 km';
      }
    }
    const chassis = transactionObj.chassis_no || transactionObj.chassis || '';

    // 5. Complaints / Scope
    let complaints = '';
    if (Array.isArray(transactionObj.complaints)) {
      complaints = transactionObj.complaints.join('; ');
    } else {
      complaints = transactionObj.complaints || transactionObj.customer_voice || transactionObj.complaint || 
                   transactionObj.scope_of_work || transactionObj.delivery_remarks || transactionObj.remarks || transactionObj.reason || '';
    }

    // 6. Normalized Line Items
    const txTaxRate = transactionObj.tax_rate !== undefined && transactionObj.tax_rate !== null ? Number(transactionObj.tax_rate) : (
      (transactionObj.tax_pct !== undefined && transactionObj.tax_pct !== null ? Number(transactionObj.tax_pct) : 0)
    );
    // Store Name resolution for GRN
    let storeName = transactionObj.warehouse_name || transactionObj.store_name || '';
    if (!storeName && transactionObj.warehouse_id && window.DB && typeof window.DB.getById === 'function') {
      const wh = window.DB.getById('warehouses', transactionObj.warehouse_id);
      if (wh) storeName = wh.name || '';
    }
    if (!storeName && facilityName) {
      storeName = facilityName;
    }
    if (!storeName) storeName = 'Mauli Store I';

    // Supplier Name resolution
    let supplierName = transactionObj.supplier_name || transactionObj.vendor_name || '';
    if (!supplierName && transactionObj.supplier_id && window.DB && typeof window.DB.getById === 'function') {
      const supp = window.DB.getById('suppliers', transactionObj.supplier_id);
      if (supp) supplierName = supp.name || supp.supplier_name || '';
    }
    if (!supplierName) supplierName = custName;

    // PO Reference
    const poRef = (transactionObj.po_number && transactionObj.po_number !== 'Direct Inward') 
      ? transactionObj.po_number 
      : (transactionObj.grn_type === 'DIRECT' ? 'Direct Inward' : (transactionObj.po_number || 'Direct Inward'));

    const rawItems = transactionObj.items || transactionObj.parts_required || transactionObj.parts || transactionObj.services || transactionObj.line_items || [];
    const items = rawItems.map((it, idx) => {
      let dbItem = null;
      if (it.item_id && window.DB && typeof window.DB.getById === 'function') {
        dbItem = window.DB.getById('items', it.item_id);
      }
      const itemCode = it.item_code || it.code || it.part_number || dbItem?.code || it.item_id || `ITEM-${idx + 1}`;
      const itemDesc = it.description || it.item_name || it.part_name || it.name || dbItem?.name || 'Material Item';
      const uom = it.uom || it.unit || dbItem?.uom || 'NOS';
      const qty = Math.round(Number(it.qty !== undefined ? it.qty : (it.received_qty !== undefined ? it.received_qty : (it.quantity !== undefined ? it.quantity : (it.dispatched !== undefined ? it.dispatched : (it.requested !== undefined ? it.requested : 1))))));
      const rate = Number(it.unit_price !== undefined ? it.unit_price : (it.rate || it.unit_cost || it.price || 0));
      const discount = Number(it.discount_amount !== undefined ? it.discount_amount : (it.discount || 0));
      const gross = Number(it.gross_amount !== undefined ? it.gross_amount : (qty * rate));
      const itemTaxRate = it.tax_rate !== undefined && it.tax_rate !== null ? Number(it.tax_rate) : (
        it.tax_pct !== undefined && it.tax_pct !== null ? Number(it.tax_pct) : (
          dbItem ? Number(dbItem.tax_rate || 18) : txTaxRate
        )
      );
      const taxable = Number(it.taxable_amount !== undefined ? it.taxable_amount : (it.taxable || it.taxable_value || Math.max(0, gross - discount)));
      const taxAmount = Number(it.tax_amount !== undefined ? it.tax_amount : Math.round((taxable * (itemTaxRate / 100)) * 100) / 100);
      const net = Number(it.net_amount !== undefined ? it.net_amount : (it.total !== undefined ? it.total : (taxable + taxAmount)));
      const batchNo = it.batch_number || it.batch_no || it.batch || '—';
      const mfgDate = it.mfg_date || it.manufacture_date || '';
      const expDate = it.expiry_date || it.exp_date || '';

      const category = it.category || it.item_category || dbItem?.category || 'SPARE PARTS';
      const resolvedPrintBin = (window.DB && typeof window.DB.resolveItemMappedBin === 'function')
        ? window.DB.resolveItemMappedBin(dbItem || itemCode, it.bin_id || it.bin_location || it.bin)
        : { bin_code: it.bin_id || it.bin_location || it.bin || dbItem?.bin_location || '' };
      const binId = resolvedPrintBin.bin_code || '—';
      const bookQty = it.book_qty !== undefined ? Number(it.book_qty) : (it.system_book !== undefined ? Number(it.system_book) : (it.current_stock !== undefined ? Number(it.current_stock) : 0));
      const physicalQty = it.physical_qty !== undefined ? Number(it.physical_qty) : (it.count_qty !== undefined ? Number(it.count_qty) : 0);
      const countQty = it.count_qty !== undefined ? Number(it.count_qty) : (it.physical_qty !== undefined ? Number(it.physical_qty) : 0);
      const direction = it.direction || (Number(it.adjust_qty) < 0 ? 'Decrease' : (Number(it.adjust_qty) > 0 ? 'Increase' : (it.adjustment_type || '—')));
      const adjustQty = it.adjust_qty !== undefined ? Number(it.adjust_qty) : (it.quantity !== undefined ? (String(direction).toLowerCase().includes('dec') ? -Math.abs(Number(it.quantity)) : Math.abs(Number(it.quantity))) : (it.qty !== undefined ? Number(it.qty) : 0));
      const acceptedQty = it.accepted_qty !== undefined ? Number(it.accepted_qty) : (it.received_qty !== undefined ? Number(it.received_qty) : (it.qty || 0));
      const dispatchedQty = it.dispatched_qty !== undefined ? Number(it.dispatched_qty) : (it.dispatched !== undefined ? Number(it.dispatched) : (it.qty || 0));
      const shortQty = Number(it.short_qty || 0);
      const damagedQty = Number(it.damaged_qty || 0);
      const netVal = it.net_value !== undefined ? Number(it.net_value) : (it.total_value !== undefined ? Number(it.total_value) : (it.total !== undefined ? Number(it.total) : (rate * Math.abs(adjustQty || qty))));

      return {
        sr_no: idx + 1,
        code: itemCode,
        item_code: itemCode,
        description: itemDesc,
        type: it.type || (it.is_labour ? 'Labour' : 'Part'),
        payment_mode: it.payment_mode || transactionObj.payment_mode || 'Cash',
        hsn: it.hsn_sac || it.hsn || it.sac || '8714',
        qty: qty,
        received_qty: qty,
        opening_qty: it.opening_qty !== undefined ? Number(it.opening_qty) : qty,
        category: category,
        bin_id: binId,
        bin_location: binId,
        book_qty: bookQty,
        physical_qty: physicalQty,
        count_qty: countQty,
        direction: direction,
        adjust_qty: adjustQty,
        accepted_qty: acceptedQty,
        dispatched_qty: dispatchedQty,
        short_qty: shortQty,
        damaged_qty: damagedQty,
        uom: uom,
        rate: rate,
        unit_price: rate,
        gross_amount: gross,
        discount: discount,
        discount_amount: discount,
        taxable: taxable,
        taxable_amount: taxable,
        tax_pct: itemTaxRate,
        tax_rate: itemTaxRate,
        tax_amount: taxAmount,
        total: net,
        net_amount: net,
        net_value: netVal,
        total_value: netVal,
        batch_number: batchNo,
        batch_no: batchNo,
        mfg_date: mfgDate,
        expiry_date: expDate
      };
    });

    // Resolve Advance details for Receipt
    let advanceAdjusted = Number(transactionObj.advance_adjusted || transactionObj.advance_consumed || 0);
    let advanceReceiptNo = transactionObj.advance_receipt_no || transactionObj.advance_ref || '';
    let totalSettled = Number(transactionObj.total_settled || 0);

    // Look up linked bill if advance details are not directly on receipt record
    if (docType === 'RCPT' && typeof window !== 'undefined' && window.DB && typeof window.DB.getAll === 'function') {
      const invNo = transactionObj.invoice_no || transactionObj.bill_no || transactionObj.bill_id;
      const allBills = [...(window.DB.getAll('finalBills') || []), ...(window.DB.getAll('draftBills') || [])];
      const linkedBill = allBills.find(b => b && (b.id === invNo || b.invoice_no === invNo || b.bill_no === invNo || b.id === transactionObj.bill_id));
      if (linkedBill) {
        if (!advanceAdjusted && Number(linkedBill.advance_adjusted || 0) > 0) {
          advanceAdjusted = Number(linkedBill.advance_adjusted || 0);
        }
      }

      // Look up advance receipts if not explicitly present
      if (advanceAdjusted > 0 && !advanceReceiptNo) {
        const custCin = transactionObj.customer_cin || (linkedBill && linkedBill.customer_cin) || '';
        const jcNo = transactionObj.job_card_no || (linkedBill && linkedBill.job_card_no) || '';
        const allAdvances = window.DB.getAll('customerAdvances') || [];
        const matchedAdv = allAdvances.filter(a => 
          (custCin && a.customer_cin === custCin) || (jcNo && a.job_card_no === jcNo)
        );
        const adjustedReceipts = matchedAdv.filter(a => Number(a.adjusted_amount || 0) > 0 || a.status === 'FULLY_ADJUSTED' || a.status === 'PARTIALLY_ADJUSTED');
        if (adjustedReceipts.length > 0) {
          advanceReceiptNo = adjustedReceipts.map(a => a.receipt_no).filter(Boolean).join(', ');
        }
      }
    }

    if (docType === 'RCPT' && items.length === 0) {
      if (transactionObj.total_bill_amount || transactionObj.bill_total) {
        items.push({
          sr_no: items.length + 1,
          code: 'BILL-TOTAL',
          description: `Total Bill Net Amount (${transactionObj.invoice_no || transactionObj.bill_no || 'Tax Invoice'})`,
          type: 'Bill Net',
          payment_mode: '—',
          hsn: 'NA',
          qty: 1,
          uom: 'DOC',
          rate: Number(transactionObj.total_bill_amount || transactionObj.bill_total || 0),
          discount: 0,
          taxable: 0,
          tax_pct: 0,
          total: Number(transactionObj.total_bill_amount || transactionObj.bill_total || 0)
        });
      }

      if (advanceAdjusted > 0) {
        items.push({
          sr_no: items.length + 1,
          code: 'ADV-ADJUSTED',
          description: `Customer Advance Adjusted / Consumed${advanceReceiptNo ? ` (Receipt: ${advanceReceiptNo})` : ''}`,
          type: 'Advance Adjustment',
          payment_mode: 'Advance Adjusted',
          hsn: 'NA',
          qty: 1,
          uom: 'ADJ',
          rate: advanceAdjusted,
          discount: 0,
          taxable: 0,
          tax_pct: 0,
          total: advanceAdjusted
        });
      }

      const pmtAmount = Number(transactionObj.amount_paid !== undefined ? transactionObj.amount_paid : (transactionObj.grand_total || 0));
      if (pmtAmount > 0 || advanceAdjusted === 0) {
        items.push({
          sr_no: items.length + 1,
          code: 'RCPT-PMT',
          description: `Amount Paid via ${transactionObj.payment_mode || 'Cash/UPI'}${transactionObj.payment_ref ? ` (Ref: ${transactionObj.payment_ref})` : ''}`,
          type: 'Paid',
          payment_mode: transactionObj.payment_mode || 'Cash/UPI',
          hsn: 'NA',
          qty: 1,
          uom: 'TXN',
          rate: pmtAmount,
          discount: 0,
          taxable: 0,
          tax_pct: 0,
          total: pmtAmount
        });
      }

      if (Number(transactionObj.remaining_outstanding || 0) > 0) {
        items.push({
          sr_no: items.length + 1,
          code: 'OUTSTANDING',
          description: 'Remaining Balance Due',
          type: 'Balance Due',
          payment_mode: 'Pending',
          hsn: 'NA',
          qty: 1,
          uom: 'DUE',
          rate: Number(transactionObj.remaining_outstanding || 0),
          discount: 0,
          taxable: 0,
          tax_pct: 0,
          total: Number(transactionObj.remaining_outstanding || 0)
        });
      }
    }

    if (docType === 'ADV_RCPT' && items.length === 0) {
      const totalAdvAmt = Number(transactionObj.total_amount !== undefined ? transactionObj.total_amount : (transactionObj.grand_total || 0));
      const adjAdvAmt = Number(transactionObj.adjusted_amount || 0);
      const refAdvAmt = Number(transactionObj.refunded_amount || 0);
      const availAdvBal = Number(transactionObj.available_balance !== undefined ? transactionObj.available_balance : Math.max(0, totalAdvAmt - adjAdvAmt - refAdvAmt));
      const advStatusLabel = transactionObj.status === 'ACTIVE'
        ? 'Active'
        : (transactionObj.status === 'PARTIALLY_ADJUSTED'
          ? 'Partially Adjusted'
          : (transactionObj.status === 'FULLY_ADJUSTED'
            ? 'Adjusted'
            : (transactionObj.status === 'REFUNDED'
              ? 'Refunded'
              : (transactionObj.status === 'CANCELLED' ? 'Cancelled' : (transactionObj.status || 'Active')))));

      items.push({
        sr_no: items.length + 1,
        code: 'ADV-COLL',
        description: 'Customer Advance Received',
        sub_note: transactionObj.purpose_tag ? `Purpose: ${transactionObj.purpose_tag}` : '',
        type: 'Advance Receipt',
        payment_mode: transactionObj.payment_mode || 'Cash',
        payment_ref: transactionObj.payment_ref || transactionObj.reference_no || '',
        hsn: 'NA',
        qty: 1,
        uom: 'RCPT',
        rate: totalAdvAmt,
        discount: 0,
        taxable: 0,
        tax_pct: 0,
        total: totalAdvAmt
      });

      if (adjAdvAmt > 0) {
        items.push({
          sr_no: items.length + 1,
          code: 'ADV-ADJ',
          description: 'Adjusted Against Invoices',
          type: 'Adjustment',
          payment_mode: 'Adjusted',
          hsn: 'NA',
          qty: 1,
          uom: 'ADJ',
          rate: adjAdvAmt,
          discount: 0,
          taxable: 0,
          tax_pct: 0,
          total: adjAdvAmt
        });
      }

      if (refAdvAmt > 0) {
        items.push({
          sr_no: items.length + 1,
          code: 'ADV-REF',
          description: 'Refunded / Cancelled',
          type: 'Refund',
          payment_mode: 'Refunded',
          hsn: 'NA',
          qty: 1,
          uom: 'REF',
          rate: refAdvAmt,
          discount: 0,
          taxable: 0,
          tax_pct: 0,
          total: refAdvAmt
        });
      }

      items.push({
        sr_no: items.length + 1,
        code: 'ADV-BAL',
        description: 'Available Balance for Adjustment',
        type: 'Available Balance',
        payment_mode: advStatusLabel,
        hsn: 'NA',
        qty: 1,
        uom: 'BAL',
        rate: availAdvBal,
        discount: 0,
        taxable: 0,
        tax_pct: 0,
        total: availAdvBal
      });
    }

    if (docType === 'GP' && items.length === 0) {
      const totalVal = Number(transactionObj.grand_total !== undefined ? transactionObj.grand_total : (transactionObj.net_payable !== undefined ? transactionObj.net_payable : (transactionObj.total_amount || 0)));
      const balVal = Number(transactionObj.balance_due !== undefined ? transactionObj.balance_due : (transactionObj.balance_amount || 0));
      const revTxt = transactionObj.bill_revision_no && transactionObj.bill_revision_no !== '0' ? ` (Rev R${transactionObj.bill_revision_no})` : '';
      const settTxt = balVal <= 0.01 ? 'Settled in Full' : `Due: ₹${balVal.toFixed(2)}`;
      items.push({
        sr_no: 1,
        code: transactionObj.job_card_no || 'JC-REF',
        description: `Associated Job Card: ${transactionObj.job_card_no || '—'} (${vehicleModel || 'Vehicle'} - ${vehicleReg || '—'})`,
        type: 'Reference',
        payment_mode: '—',
        hsn: 'NA',
        qty: 1,
        uom: 'JOB',
        rate: 0,
        discount: 0,
        taxable: 0,
        tax_pct: 0,
        total: 0,
        net_amount: 0
      });
      items.push({
        sr_no: 2,
        code: transactionObj.invoice_no || 'INV-REF',
        description: `Tax Invoice: ${transactionObj.invoice_no || '—'}${revTxt} (${settTxt})`,
        type: 'Settlement',
        payment_mode: transactionObj.payment_mode || (balVal <= 0.01 ? 'Settled' : 'Credit Delivery'),
        hsn: '998729',
        qty: 1,
        uom: 'DOC',
        rate: totalVal,
        discount: Number(transactionObj.discount_total || transactionObj.discount_amount || 0),
        taxable: Number(transactionObj.taxable_amount || totalVal),
        tax_pct: Number(transactionObj.tax_rate || 0),
        total: totalVal,
        net_amount: totalVal
      });
    }

    if (docType === 'STOCK_ADJUSTMENT' && items.length === 0 && (transactionObj.item_code || transactionObj.item_id || transactionObj.name || transactionObj.item_name)) {
      const code = transactionObj.item_code || transactionObj.item_id || 'ITEM-001';
      const desc = transactionObj.item_name || transactionObj.description || 'Material Item';
      const bNo = transactionObj.batch_number || 'LOT-GEN';
      const bQty = transactionObj.book_qty !== undefined ? Number(transactionObj.book_qty) : (transactionObj.system_book !== undefined ? Number(transactionObj.system_book) : 0);
      const pQty = transactionObj.physical_qty !== undefined ? Number(transactionObj.physical_qty) : 0;
      const cQty = transactionObj.count_qty !== undefined ? Number(transactionObj.count_qty) : pQty;
      const dir = transactionObj.direction || transactionObj.adjustment_type || 'Decrease';
      const q = Number(transactionObj.adjust_qty !== undefined ? transactionObj.adjust_qty : (transactionObj.quantity || 1));
      const r = Number(transactionObj.unit_cost !== undefined ? transactionObj.unit_cost : (transactionObj.rate || 100));
      const val = Number(transactionObj.total_value !== undefined ? transactionObj.total_value : (transactionObj.net_value !== undefined ? transactionObj.net_value : (q * r)));
      const singleBinCode = (window.DB && typeof window.DB.resolveItemMappedBin === 'function' ? window.DB.resolveItemMappedBin(code, transactionObj.bin_id || transactionObj.bin_location).bin_code : (transactionObj.bin_id || transactionObj.bin_location)) || '—';
      items.push({
        sr_no: 1,
        code: code,
        item_code: code,
        description: desc,
        category: transactionObj.category || 'SPARE PARTS',
        bin_id: singleBinCode,
        bin_location: singleBinCode,
        batch_number: bNo,
        batch_no: bNo,
        book_qty: bQty,
        physical_qty: pQty,
        count_qty: cQty,
        direction: dir,
        adjust_qty: String(dir).toLowerCase().includes('dec') ? -Math.abs(q) : Math.abs(q),
        qty: q,
        uom: transactionObj.base_uom || 'NOS',
        rate: r,
        unit_price: r,
        net_value: val,
        total_value: val,
        total: val,
        gross_amount: val,
        net_amount: val
      });
    }

    // 7. Totals
    const partsTotal = Number(transactionObj.parts_total !== undefined ? transactionObj.parts_total : 
                       (transactionObj.parts_subtotal !== undefined ? transactionObj.parts_subtotal : 
                       items.filter(i => i.type !== 'Labour').reduce((sum, i) => sum + i.total, 0)));
    const labourTotal = Number(transactionObj.labour_total !== undefined ? transactionObj.labour_total : 
                        (transactionObj.labour_subtotal !== undefined ? transactionObj.labour_subtotal : 
                        items.filter(i => i.type === 'Labour').reduce((sum, i) => sum + i.total, 0)));
    const consumablesTotal = Number(transactionObj.consumables_total || 0);
    const grossAmount = Number(transactionObj.gross_amount !== undefined ? transactionObj.gross_amount : (partsTotal + labourTotal + consumablesTotal));
    const discountTotal = Number(transactionObj.discount_total !== undefined ? transactionObj.discount_total : 
                          (transactionObj.discount_amount !== undefined ? transactionObj.discount_amount : 
                          (transactionObj.discount || 0)));
    const taxableAmount = Number(transactionObj.taxable_amount !== undefined ? transactionObj.taxable_amount : 
                          Math.max(0, grossAmount - discountTotal));

    const taxRate = transactionObj.tax_rate !== undefined && transactionObj.tax_rate !== null ? Number(transactionObj.tax_rate) : txTaxRate;
    const cgstRate = transactionObj.cgst_rate !== undefined && transactionObj.cgst_rate !== null ? Number(transactionObj.cgst_rate) : (taxRate / 2);
    const sgstRate = transactionObj.sgst_rate !== undefined && transactionObj.sgst_rate !== null ? Number(transactionObj.sgst_rate) : (taxRate / 2);

    const cgst = Number(transactionObj.cgst_amount !== undefined && transactionObj.cgst_amount !== null ? transactionObj.cgst_amount : 
                 (transactionObj.cgst !== undefined && transactionObj.cgst !== null ? transactionObj.cgst : (taxableAmount * (cgstRate / 100))));
    const sgst = Number(transactionObj.sgst_amount !== undefined && transactionObj.sgst_amount !== null ? transactionObj.sgst_amount : 
                 (transactionObj.sgst !== undefined && transactionObj.sgst !== null ? transactionObj.sgst : (taxableAmount * (sgstRate / 100))));
    const taxAmount = Number(transactionObj.tax_amount !== undefined && transactionObj.tax_amount !== null ? transactionObj.tax_amount : 
                      (transactionObj.total_tax !== undefined && transactionObj.total_tax !== null ? transactionObj.total_tax : (cgst + sgst)));
    const roundOff = Number(transactionObj.round_off || 0);

    const grandTotal = Number(transactionObj.grand_total !== undefined ? transactionObj.grand_total : 
                       (transactionObj.estimated_total !== undefined ? transactionObj.estimated_total : 
                       (transactionObj.net_payable !== undefined ? transactionObj.net_payable :
                       (transactionObj.total_amount !== undefined ? transactionObj.total_amount : 
                       (taxableAmount + taxAmount + roundOff)))));

    const amountPaid = Number(transactionObj.amount_paid !== undefined ? transactionObj.amount_paid : 
                       (transactionObj.amount_received !== undefined ? transactionObj.amount_received : (docType === 'GP' ? 0 : grandTotal)));
    const balanceDue = Number(transactionObj.balance_due !== undefined ? transactionObj.balance_due : 
                       (transactionObj.balance_amount !== undefined ? transactionObj.balance_amount : Math.max(0, grandTotal - amountPaid)));

    return {
      company_name: companyName,
      facility_name: facilityName,
      facility_address: fullAddress,
      facility_mobile: facilityPhone,
      facility_email: facilityEmail,
      facility_gstin: facilityGstin,
      document_id: transactionObj.id || transactionObj.document_id || '',
      document_number: docNo,
      document_date: docDate,
      receipt_time: receiptTime,
      collected_by: transactionObj.collected_by || transactionObj.created_by || transactionObj.advisor_name || 'Staff',
      purpose_tag: transactionObj.purpose_tag || '',
      next_service_date: nextServiceDate || '19-Jan-2027',
      next_service_due_date: nextServiceDate || '19-Jan-2027',
      customer_name: custName,
      customer_mobile: custMobile,
      customer_cin: custCin,
      customer_address: custAddress,
      vehicle_reg: vehicleReg,
      vehicle_model: vehicleModel,
      odometer: odometer,
      chassis_no: chassis,
      complaints: complaints,
      technician_name: transactionObj.technician_name || transactionObj.technician || transactionObj.assigned_technician || 'Santosh Shinde',
      advisor_name: transactionObj.advisor_name || transactionObj.service_advisor || 'Supervisor',
      delivery_date: transactionObj.promised_delivery || transactionObj.promised_delivery_date || transactionObj.expected_delivery || transactionObj.delivery_date || '',
      items: items,
      parts_total: partsTotal,
      labour_total: labourTotal,
      consumables_total: consumablesTotal,
      gross_amount: grossAmount,
      discount_total: discountTotal,
      taxable_amount: taxableAmount,
      tax_rate: taxRate,
      cgst_rate: cgstRate,
      sgst_rate: sgstRate,
      tax_amount: taxAmount,
      cgst_amount: cgst,
      sgst_amount: sgst,
      round_off: roundOff,
      grand_total: grandTotal,
      amount_paid: amountPaid,
      balance_due: balanceDue,
      payment_history: Array.isArray(transactionObj.payment_history) ? transactionObj.payment_history : [],
      outstanding_parts: Number(transactionObj.outstanding_parts || 0),
      outstanding_labor: Number(transactionObj.outstanding_labor || 0),
      approval_no: transactionObj.approval_no || '',
      promised_payment_date: transactionObj.promised_payment_date || '',
      recovery_status: transactionObj.recovery_status || (balanceDue > 0.01 ? 'PENDING' : 'SETTLED'),
      previous_outstanding: transactionObj.previous_outstanding,
      remaining_outstanding: transactionObj.remaining_outstanding,
      total_bill_amount: transactionObj.total_bill_amount || transactionObj.bill_total,
      advance_adjusted: advanceAdjusted,
      advance_receipt_no: advanceReceiptNo,
      total_settled: totalSettled || (Number(amountPaid) + advanceAdjusted),
      total_amount: transactionObj.total_amount,
      adjusted_amount: transactionObj.adjusted_amount,
      refunded_amount: transactionObj.refunded_amount,
      available_balance: transactionObj.available_balance,
      payment_ref: transactionObj.payment_ref || transactionObj.reference_no || '',
      invoice_no: transactionObj.invoice_no || transactionObj.bill_no || '',
      payment_mode: transactionObj.payment_mode || (transactionObj.payment_receipts && transactionObj.payment_receipts[0]?.payment_mode) || 'Cash / UPI',
      job_card_no: transactionObj.job_card_no || transactionObj.jobCardNo || '',
      bill_revision_no: transactionObj.bill_revision_no !== undefined ? transactionObj.bill_revision_no : (transactionObj.revision || ''),
      delivered_to: transactionObj.delivered_to || 'Customer',
      receiver_name: transactionObj.receiver_name || custName,
      receiver_mobile: transactionObj.receiver_mobile || custMobile,
      relationship: transactionObj.relationship || 'Self',
      id_proof_type: transactionObj.id_proof_type || 'None / Verified Customer',
      id_proof_number: transactionObj.id_proof_number || '',
      handover_datetime: transactionObj.handover_datetime || transactionObj.delivery_date || '',
      delivered_by: transactionObj.delivered_by || transactionObj.advisor_name || 'Santosh Shinde',
      security_verified_by: transactionObj.security_verified_by || 'Ramesh Patil (Gate Security)',
      customer_signature_type: transactionObj.customer_signature_type || 'Physical Signature on Gate Pass Copy',
      delivery_remarks: transactionObj.delivery_remarks || transactionObj.remarks || '',
      reprint_count: Number(transactionObj.reprint_count || 0),
      reprint_history: Array.isArray(transactionObj.reprint_history) ? transactionObj.reprint_history : [],
      is_locked: transactionObj.is_locked || false,
      credit_authorized_by: transactionObj.credit_authorized_by || '',
      credit_authorization_reason: transactionObj.credit_authorization_reason || '',
      store_name: storeName,
      warehouse_name: storeName,
      supplier_name: supplierName,
      grn_type: transactionObj.grn_type || 'DIRECT',
      grn_type_display: transactionObj.grn_type === 'WITH_PO' ? 'With PO' : 'Direct Inward (Without PO)',
      po_number: poRef,
      challan_no: transactionObj.challan_no || '',
      invoice_date: transactionObj.invoice_date || '',
      received_date: transactionObj.received_date || docDate,
      storekeeper_name: transactionObj.received_by || transactionObj.created_by || 'Storekeeper',
      approved_by: transactionObj.approved_by || '',
      approved_at: transactionObj.approved_at || '',
      status: transactionObj.status || 'APPROVED',
      inspection_status: transactionObj.inspection_status || '',
      inward_purpose: transactionObj.inward_purpose || transactionObj.remarks || '',
      total_received_qty: items.reduce((s, it) => s + (it.qty || 0), 0),
      total_gross_amount: Number(transactionObj.total_gross_amount !== undefined ? transactionObj.total_gross_amount : items.reduce((s, it) => s + (it.gross_amount || 0), 0)),
      total_discount_amount: Number(transactionObj.total_discount_amount !== undefined ? transactionObj.total_discount_amount : items.reduce((s, it) => s + (it.discount_amount || 0), 0)),
      total_taxable_amount: Number(transactionObj.total_taxable_amount !== undefined ? transactionObj.total_taxable_amount : items.reduce((s, it) => s + (it.taxable_amount || 0), 0)),
      total_tax_amount: Number(transactionObj.total_tax_amount !== undefined ? transactionObj.total_tax_amount : items.reduce((s, it) => s + (it.tax_amount || 0), 0)),
      total_net_amount: Number(transactionObj.total_net_amount !== undefined ? transactionObj.total_net_amount : (transactionObj.total_amount || items.reduce((s, it) => s + (it.net_amount || 0), 0))),
      adjustment_mode: transactionObj.mode === 'COUNT' ? 'Physical Count Variance' : (transactionObj.adjustment_mode || 'Quantity Write-Off / Inward'),
      reason_category: transactionObj.reason_category || transactionObj.reason_code || transactionObj.reason || 'Handling Damage & Breakage',
      notes: transactionObj.notes || transactionObj.remarks || 'Standard discrepancy verified against floor inventory count sheets.',
      financial_year: transactionObj.financial_year || '2026-2027',
      source_reference: transactionObj.source_reference || transactionObj.source || transactionObj.ref_no || 'Manual Entry',
      batch_status: transactionObj.status || 'SUBMITTED',
      source_store: transactionObj.source_store_name || transactionObj.source_store || 'Mauli Store I (Main Store)',
      dest_store: transactionObj.dest_store_name || transactionObj.dest_store || transactionObj.destination_store || 'Mauli Store II (Chinchwad Sub-Store)',
      transit_status: transactionObj.transit_status || transactionObj.status || 'DISPATCHED',
      transporter: transactionObj.transporter || transactionObj.transporter_name || 'Internal Transit Van',
      purpose: transactionObj.purpose || transactionObj.remarks || 'Stock Replenishment',
      transfer_ref: transactionObj.transfer_number || transactionObj.transfer_no || transactionObj.transfer_ref || 'TRF/2026/0001',
      receiving_store: transactionObj.dest_store_name || transactionObj.receiving_store || 'Mauli Store II (Chinchwad Sub-Store)',
      origin_store: transactionObj.source_store_name || transactionObj.origin_store || 'Mauli Store I (Main Store)',
      receiving_officer: transactionObj.received_by || transactionObj.receiving_officer || 'Storekeeper',
      total_accepted: transactionObj.total_accepted !== undefined ? transactionObj.total_accepted : items.reduce((s, it) => s + (it.accepted_qty || 0), 0),
      total_adjust_units: items.reduce((s, it) => s + Math.abs(Number(it.adjust_qty || it.quantity || 0)), 0),
      total_adjust_val: items.reduce((s, it) => s + (Number(it.net_value) || (Number(it.rate || 0) * Number(it.adjust_qty || 0))), 0),
      total_opening_units: items.reduce((s, it) => s + (Number(it.opening_qty) || Number(it.qty) || 0), 0),
      total_opening_val: items.reduce((s, it) => s + (Number(it.net_value) || (Number(it.rate || 0) * Number(it.qty || 0))), 0)
    };
  },

  // 18. Default Preset Generators
  getDefaultTemplateConfig(docType, isBlank = false) {
    const canonical = this._canonicalDocType(docType);
    if (canonical === 'GRN') {
      return this.getDefaultGRNConfig();
    }
    if (canonical === 'STOCK_ADJUSTMENT') {
      return this.getDefaultStockAdjustmentConfig();
    }
    if (canonical === 'OPENING_STOCK') {
      return this.getDefaultOpeningStockConfig();
    }
    if (canonical === 'TRANSFER') {
      return this.getDefaultTransferConfig();
    }
    if (canonical === 'RECEIVE_TRANSFER') {
      return this.getDefaultReceiveTransferConfig();
    }
    if (canonical === 'ADV_RCPT' && !isBlank) {
      return this.getDefaultAdvanceRcptConfig();
    }

    const docObj = this.DOC_TYPES.find(d => d.code === docType) || { defaultTitle: 'DOCUMENT' };

    let baseCols = [
      { field: 'sr_no', label: 'Sr.', visible: true, width: 6, align: 'center' },
      { field: 'description', label: 'Item / Labour Description', visible: true, width: 44, align: 'left' },
      { field: 'hsn_sac', label: 'HSN/SAC', visible: !isBlank, width: 10, align: 'center' },
      { field: 'qty', label: 'Qty', visible: true, width: 8, align: 'center' },
      { field: 'uom', label: 'UOM', visible: !isBlank, width: 8, align: 'center' },
      { field: 'rate', label: 'Rate (₹)', visible: true, width: 12, align: 'right' },
      { field: 'total', label: 'Amount (₹)', visible: true, width: 12, align: 'right' }
    ];

    if (docType === 'RCPT') {
      baseCols = [
        { field: 'sr_no', label: 'Sr.', visible: true, width: 8, align: 'center' },
        { field: 'description', label: 'Particulars / Reference Details', visible: true, width: 44, align: 'left' },
        { field: 'payment_mode', label: 'Payment Mode', visible: true, width: 20, align: 'center' },
        { field: 'total', label: 'Amount (₹)', visible: true, width: 28, align: 'right' }
      ];
    } else if (canonical === 'ADV_RCPT') {
      baseCols = [
        { field: 'sr_no', label: 'Sr.', visible: true, width: 8, align: 'center' },
        { field: 'description', label: 'Particulars / Reference Details', visible: true, width: 46, align: 'left' },
        { field: 'payment_mode', label: 'Payment Mode', visible: true, width: 22, align: 'center' },
        { field: 'total', label: 'Amount (₹)', visible: true, width: 24, align: 'right' }
      ];
    } else if (docType === 'GP') {
      baseCols = [
        { field: 'sr_no', label: 'Sr.', visible: true, width: 8, align: 'center' },
        { field: 'description', label: 'Reference & Service Particulars', visible: true, width: 62, align: 'left' },
        { field: 'total', label: 'Settlement Amt (₹)', visible: true, width: 30, align: 'right' }
      ];
    }

    const isReceiptLike = docType === 'RCPT' || canonical === 'ADV_RCPT';

    return {
      header_config: {
        doc_title: docObj.defaultTitle,
        show_company_name: true,
        show_facility_name: true,
        show_facility_address: true,
        show_contact_number: true,
        show_email: true,
        show_gstin: !isReceiptLike && !isBlank,
        logo_position: isBlank ? 'none' : 'left',
        alignment: canonical === 'ADV_RCPT' ? 'left' : 'center',
        show_separator_border: true
      },
      body_config: {
        show_customer_name: true,
        show_customer_mobile: true,
        show_customer_cin: true,
        show_customer_address: canonical !== 'ADV_RCPT',
        show_vehicle_reg: true,
        show_vehicle_model: true,
        show_odometer: canonical !== 'ADV_RCPT',
        show_chassis: !isBlank && canonical !== 'ADV_RCPT',
        show_complaints: !isReceiptLike,
        show_technician: !isReceiptLike,
        show_advisor: true,
        show_delivery_date: !isReceiptLike,
        show_bill_totals: !isReceiptLike,
        show_tax_breakup: !isReceiptLike,
        show_discount: !isReceiptLike,
        show_payment_history: docType === 'GP' || docType === 'RCPT',
        show_outstanding_details: docType === 'GP' || docType === 'INV' || docType === 'RCPT',
        show_amount_in_words: true,
        show_payment_mode: true
      },
      columns_config: baseCols,
      footer_config: {
        terms_conditions: canonical === 'ADV_RCPT'
          ? '1. This advance receipt is adjustable against valid service or spare part invoices for the customer. 2. Excess unadjusted advance balance is refundable per workshop refund policy. 3. Please present this receipt number at the time of final billing.'
          : (docType === 'RCPT'
            ? '1. Payment received against stated invoice number. 2. Cheque / Digital payments are subject to bank realization. 3. Retain this receipt for vehicle handover and gate pass clearance.'
            : '1. All repairs and parts are guaranteed for 30 days or 1,000 km. 2. Storage charges apply 48 hrs after ready intimation. 3. Vehicle delivered only on settlement of bill.'),
        customer_declaration: canonical === 'ADV_RCPT'
          ? 'I acknowledge payment of the customer advance amount indicated above towards workshop services / spare parts.'
          : (docType === 'RCPT'
            ? 'I acknowledge the payment towards service and spare components as indicated above.'
            : 'I hereby acknowledge receipt of the vehicle in good running condition along with all replaced old parts.'),
        show_customer_sign: true,
        show_advisor_sign: true,
        show_tech_sign: docType === 'JC',
        show_auth_sign: true,
        thank_you_msg: canonical === 'ADV_RCPT'
          ? 'Thank you for your advance payment!'
          : (docType === 'RCPT' ? 'Thank you for your payment! Drive safe.' : 'Thank you for choosing us! Ride safe.'),
        show_timestamp: true,
        show_page_number: true
      },
      conditional_rules: []
    };
  },

  // 19. Utilities & Modal Management
  mountModal(html) {
    if (typeof document === 'undefined') return;
    let root = document.getElementById('doc-print-config-modal-root');
    if (!root || root.parentElement !== document.body) {
      if (root) root.remove();
      root = document.createElement('div');
      root.id = 'doc-print-config-modal-root';
      document.body.appendChild(root);
    }
    root.innerHTML = html;
  },

  closeModal(modalId) {
    if (typeof document === 'undefined') return;
    if (modalId === 'doc-print-designer-modal' || !modalId) {
      if (window.State && typeof window.State.closeModal === 'function') {
        window.State.closeModal();
      }
    }
    const el = document.getElementById(modalId);
    if (el) el.remove();
  },

  escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  numberToWords(num) {
    if (isNaN(num) || num === null || num === undefined) return '';
    const n = Math.floor(Math.abs(Number(num)));
    if (n === 0) return 'Zero Rupees Only';

    const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const inWords = (val) => {
      let str = '';
      if (val > 99) {
        str += a[Math.floor(val / 100)] + ' Hundred ';
        val %= 100;
      }
      if (val > 19) {
        str += b[Math.floor(val / 10)] + (val % 10 !== 0 ? ' ' + a[val % 10] : '');
      } else if (val > 0) {
        str += a[val];
      }
      return str.trim();
    };

    let result = '';
    const crore = Math.floor(n / 10000000);
    let rem = n % 10000000;
    const lakh = Math.floor(rem / 100000);
    rem %= 100000;
    const thousand = Math.floor(rem / 1000);
    rem %= 1000;
    const hundreds = rem;

    if (crore > 0) result += inWords(crore) + ' Crore ';
    if (lakh > 0) result += inWords(lakh) + ' Lakh ';
    if (thousand > 0) result += inWords(thousand) + ' Thousand ';
    if (hundreds > 0) result += inWords(hundreds);

    const paise = Math.round((Math.abs(Number(num)) - n) * 100);
    let paiseStr = '';
    if (paise > 0) {
      paiseStr = ' and ' + inWords(paise) + ' Paise';
    }

    return (result.trim() + ' Rupees' + paiseStr + ' Only');
  }
};
