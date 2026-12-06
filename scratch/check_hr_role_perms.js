const pg = require('../database/pg');
async function run() {
  try {
    const res = await pg.query('SELECT role_id, perm_code, "view", "add", "edit", "delete" FROM role_permissions WHERE perm_code LIKE $1', ['HR_%']);
    console.log('HR role_permissions in PG count:', res.rows.length);
    console.log('Rows:', res.rows);
  } catch (err) {
    console.error(err);
  } finally {
    process.exit(0);
  }
}
run();
