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
  const allSups = await pool.query('SELECT * FROM suppliers');
  console.log('All suppliers in PG:', allSups.rows);

  const allGrns = await pool.query('SELECT * FROM goods_receipt_notes');
  console.log('All GRNs in PG:', allGrns.rows);

  pool.end();
}

main();

