const { Pool } = require('pg');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/stockiq'
});

async function checkDb() {
  try {
    const colRes = await pool.query(`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'permissions'
    `);
    console.log('Columns in permissions:', colRes.rows.map(r => r.column_name));

    const permRes = await pool.query(`
      SELECT * FROM permissions 
      WHERE id IN ('PERM-STORE-COUNT', 'PERM-STORE-WARRANTY', 'PERM-STORE-SCRAP', 'PERM-STORE-RULES')
    `);
    console.log('DB permissions found:', permRes.rows.length);

    const rolePermRes = await pool.query(`
      SELECT * FROM role_permissions 
      WHERE perm_code IN ('STORE_TX_PHYSICAL_COUNT', 'STORE_TX_WARRANTY_RETURN', 'STORE_TX_SCRAP_DISPOSAL', 'STORE_INVENTORY_RULES')
    `);
    console.log('DB role_permissions found:', rolePermRes.rows.length);

    const tablesRes = await pool.query(`
      SELECT table_name FROM information_schema.tables 
      WHERE table_schema = 'public' 
        AND table_name IN ('stock_count_sessions', 'stock_counts', 'warranty_claims', 'scrap_disposals', 'inventory_rules')
    `);
    console.log('Matching DB tables:', tablesRes.rows.map(r => r.table_name));
  } catch (e) {
    console.error('DB error:', e.message);
  } finally {
    await pool.end();
  }
}

checkDb();
