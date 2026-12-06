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
  const items = await pool.query('SELECT * FROM items LIMIT 2');
  console.log('Items columns:', Object.keys(items.rows[0]));
  pool.end();
}

main();
