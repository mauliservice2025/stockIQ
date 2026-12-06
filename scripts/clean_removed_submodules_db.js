const { Pool } = require('pg');

async function cleanDatabase() {
  const pool = new Pool({ connectionString: 'postgresql://postgres:postgres@localhost:5432/stockiq' });
  try {
    const delRolePerms = await pool.query("DELETE FROM role_permissions WHERE perm_code IN ('STORE_TX_PHYSICAL_COUNT', 'STORE_TX_WARRANTY_RETURN', 'STORE_INVENTORY_RULES', 'STORE_TX_SCRAP_DISPOSAL')");
    console.log('Deleted role_permissions:', delRolePerms.rowCount);

    const delPerms = await pool.query("DELETE FROM permissions WHERE id IN ('PERM-STORE-COUNT', 'PERM-STORE-WARRANTY', 'PERM-STORE-RULES', 'PERM-STORE-SCRAP') OR perm_code IN ('STORE_TX_PHYSICAL_COUNT', 'STORE_TX_WARRANTY_RETURN', 'STORE_INVENTORY_RULES', 'STORE_TX_SCRAP_DISPOSAL')");
    console.log('Deleted permissions:', delPerms.rowCount);

    console.log('Database cleanup completed successfully!');
  } catch (err) {
    console.error('Error cleaning database:', err);
  } finally {
    await pool.end();
  }
}

cleanDatabase();
