const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  host: process.env.PG_HOST || 'localhost',
  port: process.env.PG_PORT || 5432,
  database: process.env.PG_DATABASE || 'stockiq',
  user: process.env.PG_USER || 'postgres',
  password: process.env.PG_PASSWORD || 'postgres'
});

async function main() {
  const sups = (await pool.query('SELECT id, code, name FROM suppliers')).rows;

  for (const s of sups) {
    const existing = await pool.query('SELECT id, grn_number, invoice_no FROM goods_receipt_notes WHERE supplier_id = $1', [s.id]);
    console.log(`Supplier ${s.id} (${s.name}) has ${existing.rows.length} GRNs`);

    if (existing.rows.length === 0) {
      const cleanCode = s.code.replace(/[^A-Z0-9]/gi, '');
      const grnId = 'GRN-' + cleanCode + '-01';
      const grnNum = 'GRN-' + s.code.slice(0, 5).toUpperCase() + '-2026-001';
      const invNum = 'INV-' + s.code.slice(0, 4).toUpperCase() + '-8821';

      console.log(`Creating sample GRN ${grnNum} for supplier ${s.name}...`);
      await pool.query(`
        INSERT INTO goods_receipt_notes (
          id, grn_number, plant_id, warehouse_id, supplier_id, supplier_name,
          invoice_no, challan_no, received_date, received_by, inspection_status, status,
          grn_type, total_gross_amount, total_taxable_amount, total_tax_amount, total_net_amount
        ) VALUES (
          $1, $2, 'PLANT-01', 'WH-MSC-001', $3, $4,
          $5, 'DC-9901', NOW() - INTERVAL '5 days', 'Pravin Patil', 'APPROVED', 'APPROVED',
          'DIRECT', 5000.00, 5000.00, 900.00, 5900.00
        ) ON CONFLICT (id) DO NOTHING
      `, [grnId, grnNum, s.id, s.name, invNum]);

      // Add GRN Item with received_qty
      const giId = 'GI-' + grnId + '-1';
      await pool.query(`
        INSERT INTO grn_items (
          id, grn_id, item_id, item_code, item_name, uom, batch_number,
          received_qty, accepted_qty, unit_cost, tax_rate, taxable_amount, net_amount
        ) VALUES (
          $1, $2, 'ITEM-2W-001', 'ITEM-2W-001', 'Front Brake Pad Set (Disc)', 'SET', 'LOT-GEN-01',
          50, 50, 100.00, 18.00, 5000.00, 5900.00
        ) ON CONFLICT (id) DO NOTHING
      `, [giId, grnId]);
      console.log(`Added GRN line item for ${grnNum}`);
    }
  }

  pool.end();
}

main();
