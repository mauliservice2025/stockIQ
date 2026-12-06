const pg = require('../database/pg');

(async () => {
  try {
    const res = await pg.query("SELECT id, employee_id, employee_code, event_type, attendance_date, server_timestamp, capture_mode, remarks FROM hr_punches WHERE employee_code='EMP-1005' ORDER BY server_timestamp DESC LIMIT 10;");
    console.log('EMP-1005 punches:');
    console.table(res.rows);
  } catch (e) {
    console.error(e.message);
  } finally {
    process.exit(0);
  }
})();

