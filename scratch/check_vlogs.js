const path = require('path');
const pg = require(path.resolve(__dirname, '../database/pg'));
async function run() {
  const res = await pg.query("SELECT id, employee_code, attendance_date, face_verification, face_match_score, failure_code, remarks FROM hr_verification_logs ORDER BY server_timestamp DESC LIMIT 4");
  console.log('Recent Verification Logs:');
  res.rows.forEach(r => console.log(r.id, r.employee_code, r.face_verification, 'score: ' + r.face_match_score + '%', r.failure_code, r.remarks));
  process.exit(0);
}
run();

