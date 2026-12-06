const { Client } = require('pg');

async function migrate() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/stockiq'
  });

  try {
    await client.connect();
    console.log('Connected to PostgreSQL stockiq.');

    // 1. Create write_off_reasons table
    await client.query(`
      CREATE TABLE IF NOT EXISTS write_off_reasons (
        reason_code VARCHAR(50) PRIMARY KEY,
        reason_name VARCHAR(150) NOT NULL,
        category VARCHAR(50) NOT NULL,
        ledger_account_code VARCHAR(50) NOT NULL,
        ledger_account_name VARCHAR(150) NOT NULL,
        requires_credit_note_review BOOLEAN DEFAULT FALSE,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✓ Table write_off_reasons ready.');

    // 2. Create customer_write_off_requests table
    await client.query(`
      CREATE TABLE IF NOT EXISTS customer_write_off_requests (
        id VARCHAR(36) PRIMARY KEY,
        voucher_no VARCHAR(50) UNIQUE,
        plant_id VARCHAR(36) NOT NULL,
        invoice_id VARCHAR(50) NOT NULL,
        invoice_no VARCHAR(50) NOT NULL,
        job_card_id VARCHAR(50),
        job_card_no VARCHAR(50),
        customer_id VARCHAR(50),
        customer_name VARCHAR(200) NOT NULL,
        customer_mobile VARCHAR(30),
        vehicle_reg_no VARCHAR(30) NOT NULL,
        
        total_invoice_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
        total_paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
        outstanding_before NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
        requested_amount NUMERIC(14, 2) NOT NULL,
        approved_amount NUMERIC(14, 2) DEFAULT 0.00,
        outstanding_after NUMERIC(14, 2) DEFAULT 0.00,
        
        parts_total NUMERIC(14, 2) DEFAULT 0.00,
        labor_total NUMERIC(14, 2) DEFAULT 0.00,
        estimated_parts_cost NUMERIC(14, 2) DEFAULT 0.00,
        gross_margin_amount NUMERIC(14, 2) DEFAULT 0.00,
        gross_margin_percentage NUMERIC(6, 2) DEFAULT 0.00,
        
        taxable_portion NUMERIC(14, 2) DEFAULT 0.00,
        tax_portion NUMERIC(14, 2) DEFAULT 0.00,
        
        reason_code VARCHAR(50) REFERENCES write_off_reasons(reason_code),
        reason_name VARCHAR(150) NOT NULL,
        ledger_account_code VARCHAR(50) NOT NULL,
        remarks TEXT NOT NULL,
        
        is_handover_linked BOOLEAN DEFAULT FALSE,
        handover_approval_id VARCHAR(50),
        handover_approval_no VARCHAR(50),
        handover_recovery_id VARCHAR(50),
        
        status VARCHAR(40) NOT NULL DEFAULT 'PENDING_APPROVAL',
        
        payment_collector_user VARCHAR(100),
        requested_by VARCHAR(100) NOT NULL,
        requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        approved_by VARCHAR(100),
        approved_at TIMESTAMP,
        approval_remarks TEXT,
        rejection_remarks TEXT,
        posted_at TIMESTAMP,
        posting_error TEXT,
        
        expires_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✓ Table customer_write_off_requests ready.');

    // 3. Create customer_write_off_reversals table
    await client.query(`
      CREATE TABLE IF NOT EXISTS customer_write_off_reversals (
        id VARCHAR(36) PRIMARY KEY,
        reversal_voucher_no VARCHAR(50) UNIQUE NOT NULL,
        write_off_id VARCHAR(36) REFERENCES customer_write_off_requests(id),
        voucher_no VARCHAR(50) NOT NULL,
        invoice_no VARCHAR(50) NOT NULL,
        reversal_type VARCHAR(30) NOT NULL DEFAULT 'FULL_REVERSAL',
        reversal_amount NUMERIC(14, 2) NOT NULL,
        recovery_handling VARCHAR(40) NOT NULL DEFAULT 'REINSTATE_RECEIVABLE',
        reason TEXT NOT NULL,
        
        status VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
        requested_by VARCHAR(100) NOT NULL,
        requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        approved_by VARCHAR(100),
        approved_at TIMESTAMP,
        rejection_remarks TEXT,
        posted_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✓ Table customer_write_off_reversals ready.');

    // 4. Create write_off_approval_limits table
    await client.query(`
      CREATE TABLE IF NOT EXISTS write_off_approval_limits (
        id VARCHAR(36) PRIMARY KEY,
        role_id VARCHAR(50) NOT NULL,
        role_name VARCHAR(100) NOT NULL,
        plant_id VARCHAR(36) NOT NULL DEFAULT 'ALL',
        max_amount_per_request NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
        max_percentage_of_invoice NUMERIC(6, 2) NOT NULL DEFAULT 10.00,
        can_approve_handover_linked BOOLEAN DEFAULT FALSE,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✓ Table write_off_approval_limits ready.');

    // Seed Write-Off Reasons
    const defaultReasons = [
      { code: 'BAD_DEBT_UNRECOVERABLE', name: 'Collection Not Recoverable', cat: 'BAD_DEBT', ledger: '5010', ledgerName: '5010 - Bad Debt Expense', cn: false },
      { code: 'MGMT_DISCOUNT_APPROVED', name: 'Management Approved Settlement Discount', cat: 'DISCOUNT', ledger: '4020', ledgerName: '4020 - Discount Allowed', cn: true },
      { code: 'SERVICE_COMPLAINT_ADJ', name: 'Customer Complaint / Quality Adjustment', cat: 'SERVICE_COMPLAINT', ledger: '4030', ledgerName: '4030 - Service Allowances & Adjustments', cn: true },
      { code: 'ROUNDING_DIFFERENCE', name: 'Rounding Off Difference', cat: 'ROUNDING', ledger: '5090', ledgerName: '5090 - Rounding Off Expense', cn: false },
      { code: 'UNREACHABLE_CUSTOMER', name: 'Customer Absconded / Unreachable', cat: 'BAD_DEBT', ledger: '5010', ledgerName: '5010 - Bad Debt Expense', cn: false }
    ];

    for (const r of defaultReasons) {
      await client.query(`
        INSERT INTO write_off_reasons (reason_code, reason_name, category, ledger_account_code, ledger_account_name, requires_credit_note_review, is_active)
        VALUES ($1, $2, $3, $4, $5, $6, true)
        ON CONFLICT (reason_code) DO UPDATE SET
          reason_name = EXCLUDED.reason_name,
          category = EXCLUDED.category,
          ledger_account_code = EXCLUDED.ledger_account_code,
          ledger_account_name = EXCLUDED.ledger_account_name,
          requires_credit_note_review = EXCLUDED.requires_credit_note_review;
      `, [r.code, r.name, r.cat, r.ledger, r.ledgerName, r.cn]);
    }
    console.log('✓ Default write_off_reasons seeded.');

    // Seed Tiered Limits
    const defaultLimits = [
      { id: 'LIMIT-SA', role_id: 'ROLE-SERVICE-ADVISOR', role_name: 'Service Advisor', plant_id: 'ALL', max_amount: 0.00, max_pct: 0.00, handover: false },
      { id: 'LIMIT-CASHIER', role_id: 'ROLE-CASHIER', role_name: 'Cashier', plant_id: 'ALL', max_amount: 100.00, max_pct: 5.00, handover: false },
      { id: 'LIMIT-WM', role_id: 'ROLE-WORKSHOP-MANAGER', role_name: 'Workshop Manager', plant_id: 'ALL', max_amount: 1000.00, max_pct: 20.00, handover: true },
      { id: 'LIMIT-AH', role_id: 'ROLE-ACCOUNTS-HEAD', role_name: 'Accounts Head', plant_id: 'ALL', max_amount: 5000.00, max_pct: 50.00, handover: true },
      { id: 'LIMIT-ADMIN', role_id: 'ROLE-SUPER-ADMIN', role_name: 'System Administrator / Owner', plant_id: 'ALL', max_amount: 999999.00, max_pct: 100.00, handover: true }
    ];

    for (const l of defaultLimits) {
      await client.query(`
        INSERT INTO write_off_approval_limits (id, role_id, role_name, plant_id, max_amount_per_request, max_percentage_of_invoice, can_approve_handover_linked, is_active)
        VALUES ($1, $2, $3, $4, $5, $6, $7, true)
        ON CONFLICT (id) DO UPDATE SET
          role_name = EXCLUDED.role_name,
          max_amount_per_request = EXCLUDED.max_amount_per_request,
          max_percentage_of_invoice = EXCLUDED.max_percentage_of_invoice,
          can_approve_handover_linked = EXCLUDED.can_approve_handover_linked;
      `, [l.id, l.role_id, l.role_name, l.plant_id, l.max_amount, l.max_pct, l.handover]);
    }
    console.log('✓ Default write_off_approval_limits seeded.');

    console.log('🎉 Migration completed successfully!');
  } catch (err) {
    console.error('Migration error:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

migrate();

