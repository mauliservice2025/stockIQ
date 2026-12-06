const path = require('path');
const pg = require(path.resolve(__dirname, '../database/pg'));
async function run() {
  const res = await pg.query("SELECT * FROM hr_records WHERE collection_name = 'hr_policies' AND record_id = 'HR-POLICY-DEFAULT'");
  if (res.rows.length > 0) {
    const payload = res.rows[0].payload;
    payload.face_match_threshold_pct = 70;
    await pg.query("UPDATE hr_records SET payload = $1, updated_at = NOW() WHERE collection_name = 'hr_policies' AND record_id = 'HR-POLICY-DEFAULT'", [JSON.stringify(payload)]);
    console.log('Successfully updated HR-POLICY-DEFAULT in PostgreSQL with face_match_threshold_pct = 70');
  }
  process.exit(0);
}
run();

