const path = require('path');
const pg = require(path.resolve(__dirname, '../database/pg'));
async function run() {
  await pg.query("DELETE FROM hr_punches WHERE id = 'PCH-MWD20WNW-2TX7'");
  await pg.query("DELETE FROM hr_verification_logs WHERE id = 'VLOG-MWD20WOB-X1A9'");
  console.log('Cleaned test punch out');
  process.exit(0);
}
run();

