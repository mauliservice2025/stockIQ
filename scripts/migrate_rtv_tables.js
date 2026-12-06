const { Client } = require('pg');

async function migrate() {
  const c = new Client({ connectionString: 'postgresql://postgres:postgres@localhost:5432/stockiq' });
  await c.connect();
  console.log('Connected to Postgres.');

  // Check if PERM-RETURNS exists
  const pCheck = await c.query("SELECT * FROM permissions WHERE id = 'PERM-RETURNS' OR perm_code = 'RETURNS'");
  if (pCheck.rows.length === 0) {
    await c.query(`
      INSERT INTO permissions (id, module, module_code, perm_code, name, description, risk_level, status)
      VALUES ('PERM-RETURNS', 'Inventory & Logistics', 'INVENTORY', 'RETURNS', 'Return to Vendor (RTV) & Reverse Logistics', 'Create, approve, dispatch and settle supplier returns', 'MEDIUM', 'ACTIVE');
    `);
    console.log('Inserted PERM-RETURNS permission.');
  }

  // Check role_permissions
  const rpCheck = await c.query("SELECT * FROM role_permissions WHERE role_id = 'ROLE-ADMIN' AND perm_code = 'RETURNS'");
  if (rpCheck.rows.length === 0) {
    await c.query(`
      INSERT INTO role_permissions (id, role_id, perm_code, "view", "add", "edit", "delete", "submit", "approve", "reject", "cancel", "print", "export", "import", "post", "reverse", "close", "reopen")
      VALUES ('RP-ADMIN-RETURNS', 'ROLE-ADMIN', 'RETURNS', true, true, true, true, true, true, true, true, true, true, true, true, true, true, true);
    `);
    console.log('Inserted ROLE-ADMIN role permission.');
  }

  await c.end();
  console.log('Migration completed successfully.');
}

migrate().catch(e => {
  console.error('Migration failed:', e);
  process.exit(1);
});
