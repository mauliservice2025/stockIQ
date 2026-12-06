const { Pool } = require('pg');
const pool = new Pool({ connectionString: 'postgresql://postgres:postgres@localhost:5432/stockiq' });

async function check() {
  const cols = await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'items'");
  console.log('Items columns:', cols.rows.map(r => r.column_name));
  const items = await pool.query("SELECT * FROM items LIMIT 5");
  console.log('Sample items:', items.rows);
  await pool.end();
}
check();

