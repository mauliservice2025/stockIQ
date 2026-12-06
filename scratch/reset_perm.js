const path = require('path');
const pg = require(path.resolve(__dirname, '../database/pg'));
async function run() {
  await pg.query("UPDATE role_permissions SET view = false WHERE role_id = 'ROLE-TECHNICIAN' AND perm_code = 'HR_POLICY_CONFIG'");
  console.log('Reset completed successfully');
  process.exit(0);
}
run();
