require('dotenv').config();
const pg = require('../database/pg');

async function migrate() {
  console.log('Connecting to PostgreSQL for Handover Approval migration...');
  const status = await pg.testConnection();
  if (!status.connected) {
    console.error('PostgreSQL not connected:', status.error);
    process.exit(1);
  }

  console.log('Applying Handover Approval and Recovery DDL schemas...');

  await pg.query(`
    CREATE TABLE IF NOT EXISTS vehicle_handover_approvals (
      id VARCHAR(36) PRIMARY KEY,
      approval_no VARCHAR(50) UNIQUE NOT NULL,
      plant_id VARCHAR(36),
      job_card_id VARCHAR(36) NOT NULL,
      job_card_no VARCHAR(50) NOT NULL,
      invoice_no VARCHAR(50) NOT NULL,
      bill_revision_no VARCHAR(20) DEFAULT '0',
      vehicle_reg_no VARCHAR(30) NOT NULL,
      customer_id VARCHAR(36),
      customer_name VARCHAR(200) NOT NULL,
      customer_mobile VARCHAR(30),
      total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      outstanding_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      parts_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      labor_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      stock_reconciled BOOLEAN DEFAULT TRUE,
      stock_reconciliation_note TEXT,
      old_parts_action VARCHAR(50) DEFAULT 'RETURNED_TO_CUSTOMER',
      warranty_claim_portion NUMERIC(14, 2) DEFAULT 0.00,
      promised_payment_date DATE NOT NULL,
      customer_commitment TEXT,
      reason VARCHAR(100) NOT NULL,
      reason_notes TEXT,
      requested_by VARCHAR(100) NOT NULL,
      requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      approved_by VARCHAR(100),
      approved_at TIMESTAMP,
      approval_remarks TEXT,
      rejection_remarks TEXT,
      status VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
      valid_until TIMESTAMP,
      gate_pass_no VARCHAR(50),
      consumed_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS vehicle_handover_recoveries (
      id VARCHAR(36) PRIMARY KEY,
      approval_id VARCHAR(36) REFERENCES vehicle_handover_approvals(id),
      plant_id VARCHAR(36),
      gate_pass_no VARCHAR(50) NOT NULL,
      job_card_no VARCHAR(50) NOT NULL,
      invoice_no VARCHAR(50) NOT NULL,
      vehicle_reg_no VARCHAR(30) NOT NULL,
      customer_name VARCHAR(200) NOT NULL,
      customer_mobile VARCHAR(30),
      delivery_date TIMESTAMP NOT NULL,
      promised_payment_date DATE NOT NULL,
      initial_outstanding NUMERIC(14, 2) NOT NULL,
      parts_amount NUMERIC(14, 2) NOT NULL,
      labor_amount NUMERIC(14, 2) NOT NULL,
      current_balance NUMERIC(14, 2) NOT NULL,
      amount_recovered NUMERIC(14, 2) DEFAULT 0.00,
      recovery_status VARCHAR(30) DEFAULT 'PENDING_RECOVERY',
      last_payment_date TIMESTAMP,
      last_payment_ref VARCHAR(100),
      followup_notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  console.log('✅ Handover Approval tables successfully created in PostgreSQL!');
  process.exit(0);
}

migrate().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});

