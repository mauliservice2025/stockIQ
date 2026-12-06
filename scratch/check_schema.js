const path = require('path');
const pg = require(path.resolve(__dirname, '../database/pg'));
async function run() {
  const res = await pg.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'role_permissions'");
  console.log('Columns:', res.rows.map(r => r.column_name));
  const constraints = await pg.query("SELECT conname, pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE conrelid = 'role_permissions'::regclass");
  console.log('Constraints:', constraints.rows);
  process.exit(0);
}
run().catch(e => { console.error(e); process.exit(1); });
