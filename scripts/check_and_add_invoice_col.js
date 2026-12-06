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
  const cols = await pool.query(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'rtv_headers'
  `);
  console.log('Columns in rtv_headers:', cols.rows.map(c => c.column_name));

  const hasInvoiceNo = cols.rows.some(c => c.column_name === 'invoice_no');
  if (!hasInvoiceNo) {
    console.log('Adding invoice_no column to rtv_headers...');
    await pool.query('ALTER TABLE rtv_headers ADD COLUMN invoice_no VARCHAR(100)');
    console.log('Column invoice_no added successfully!');
  } else {
    console.log('Column invoice_no already exists in rtv_headers.');
  }

  pool.end();
}

main();

