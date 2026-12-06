const { Client } = require('pg');

async function migrate() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/stockiq'
  });

  try {
    await client.connect();
    console.log('Connected to PostgreSQL stockiq database.');

    // 1. Create customer_advance_receipts table
    await client.query(`
      CREATE TABLE IF NOT EXISTS customer_advance_receipts (
        id VARCHAR(50) PRIMARY KEY,
        receipt_no VARCHAR(50) UNIQUE NOT NULL,
        plant_id VARCHAR(50) NOT NULL DEFAULT 'PLANT-01',
        customer_id VARCHAR(50),
        customer_cin VARCHAR(50) NOT NULL,
        customer_name VARCHAR(200) NOT NULL,
        customer_mobile VARCHAR(30) NOT NULL,
        vehicle_reg_no VARCHAR(30) NOT NULL,
        vehicle_model VARCHAR(100),
        job_card_id VARCHAR(50),
        job_card_no VARCHAR(50),
        estimate_id VARCHAR(50),
        estimate_no VARCHAR(50),
        
        -- Financial quantities
        total_amount NUMERIC(14, 2) NOT NULL CHECK (total_amount > 0),
        available_balance NUMERIC(14, 2) NOT NULL CHECK (available_balance >= 0),
        adjusted_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
        refunded_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
        
        -- Payment metadata
        payment_mode VARCHAR(50) NOT NULL,
        payment_ref VARCHAR(100),
        clearing_status VARCHAR(30) NOT NULL DEFAULT 'CLEARED',
        
        -- Purpose & Special parts linkage
        purpose_tag VARCHAR(50) NOT NULL DEFAULT 'GENERAL_SERVICE',
        is_special_order_parts BOOLEAN DEFAULT FALSE,
        linked_po_id VARCHAR(50),
        special_part_description TEXT,
        
        -- Status
        status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
        
        -- Audit & SoD
        collected_by VARCHAR(100) NOT NULL,
        collected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        cancellation_reason TEXT,
        cancelled_by VARCHAR(100),
        cancelled_at TIMESTAMP,
        expires_at TIMESTAMP DEFAULT (CURRENT_TIMESTAMP + INTERVAL '180 days'),
        version INT NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✓ Table customer_advance_receipts ready.');

    // 2. Create customer_advance_adjustments table
    await client.query(`
      CREATE TABLE IF NOT EXISTS customer_advance_adjustments (
        id VARCHAR(50) PRIMARY KEY,
        adjustment_voucher_no VARCHAR(50) UNIQUE NOT NULL,
        advance_receipt_id VARCHAR(50) NOT NULL REFERENCES customer_advance_receipts(id),
        receipt_no VARCHAR(50) NOT NULL,
        invoice_id VARCHAR(50) NOT NULL,
        invoice_no VARCHAR(50) NOT NULL,
        job_card_no VARCHAR(50),
        customer_cin VARCHAR(50) NOT NULL,
        adjusted_amount NUMERIC(14, 2) NOT NULL CHECK (adjusted_amount > 0),
        balance_before NUMERIC(14, 2) NOT NULL,
        balance_after NUMERIC(14, 2) NOT NULL,
        adjusted_by VARCHAR(100) NOT NULL,
        adjusted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✓ Table customer_advance_adjustments ready.');

    // 3. Create customer_advance_refunds table
    await client.query(`
      CREATE TABLE IF NOT EXISTS customer_advance_refunds (
        id VARCHAR(50) PRIMARY KEY,
        refund_voucher_no VARCHAR(50) UNIQUE NOT NULL,
        advance_receipt_id VARCHAR(50) NOT NULL REFERENCES customer_advance_receipts(id),
        receipt_no VARCHAR(50) NOT NULL,
        customer_cin VARCHAR(50) NOT NULL,
        customer_name VARCHAR(200) NOT NULL,
        refund_amount NUMERIC(14, 2) NOT NULL CHECK (refund_amount > 0),
        cancellation_fee NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
        net_refund_paid NUMERIC(14, 2) NOT NULL CHECK (net_refund_paid >= 0),
        refund_mode VARCHAR(50) NOT NULL,
        original_payment_mode VARCHAR(50) NOT NULL,
        refund_ref VARCHAR(100),
        reason TEXT NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
        requested_by VARCHAR(100) NOT NULL,
        requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        approved_by VARCHAR(100),
        approved_at TIMESTAMP,
        rejection_remarks TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✓ Table customer_advance_refunds ready.');

    // 4. Create Indexes
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_adv_cust_status ON customer_advance_receipts(customer_cin, status);
      CREATE INDEX IF NOT EXISTS idx_adv_jc ON customer_advance_receipts(job_card_no);
      CREATE INDEX IF NOT EXISTS idx_adv_veh ON customer_advance_receipts(vehicle_reg_no);
      CREATE INDEX IF NOT EXISTS idx_adv_adj_inv ON customer_advance_adjustments(invoice_no);
      CREATE INDEX IF NOT EXISTS idx_adv_ref_status ON customer_advance_refunds(status);
    `);
    console.log('✓ Indexes on advance tables created.');

    console.log('\n======================================================');
    console.log('✓ CUSTOMER ADVANCE DATABASE MIGRATION COMPLETED 100%!');
    console.log('======================================================');
  } catch (err) {
    console.error('Migration error:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

migrate();

