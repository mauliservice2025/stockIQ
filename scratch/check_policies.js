const path = require('path');
const pg = require(path.resolve(__dirname, '../database/pg'));
async function run() {
  const res = await pg.query("SELECT * FROM hr_records WHERE collection_name = 'hr_policies'");
  console.log('Policies in hr_records (' + res.rowCount + '):');
  res.rows.forEach(r => {
    console.log(r.record_id, r.payload);
  });
  process.exit(0);
}
run();

