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
  const sups = await pool.query('SELECT id, code, name FROM suppliers');
  console.log('Suppliers in PG:', sups.rows);

  const grns = await pool.query('SELECT id, grn_number, supplier_id, supplier_name, status, invoice_no FROM goods_receipt_notes');
  console.log('GRNs in PG:', grns.rows);

  pool.end();
}

main();

