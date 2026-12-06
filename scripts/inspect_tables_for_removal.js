const { Pool } = require('pg');

async function main() {
  const pool = new Pool({ connectionString: 'postgresql://postgres:postgres@localhost:5432/stockiq' });
  try {
    const res = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
    console.log('Postgres Tables:', res.rows.map(r => r.table_name));

    const perms = await pool.query("SELECT id, name, perm_code FROM permissions WHERE name ILIKE '%physical%' OR name ILIKE '%warranty%' OR name ILIKE '%rules%' OR perm_code ILIKE '%COUNT%' OR perm_code ILIKE '%WARRANTY%' OR perm_code ILIKE '%RULES%'");
    console.log('\nMatching Permissions:', perms.rows);

    const submodules = await pool.query("SELECT * FROM system_sub_modules WHERE name ILIKE '%count%' OR name ILIKE '%warranty%' OR name ILIKE '%scrap%' OR name ILIKE '%rules%' OR code ILIKE '%count%' OR code ILIKE '%warranty%' OR code ILIKE '%rules%'");
    console.log('\nMatching Sub Modules:', submodules.rows);

    const rolePerms = await pool.query("SELECT * FROM role_permissions WHERE perm_code ILIKE '%COUNT%' OR perm_code ILIKE '%WARRANTY%' OR perm_code ILIKE '%RULES%'");
    console.log('\nMatching Role Permissions:', rolePerms.rows);
  } catch (err) {
    console.error(err);
  } finally {
    await pool.end();
  }
}

main();
