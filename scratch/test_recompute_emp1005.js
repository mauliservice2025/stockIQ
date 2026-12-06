const { Client } = require('pg');

async function check() {
  const c = new Client({ connectionString: 'postgres://postgres:postgres@localhost:5432/stockiq' });
  await c.connect();

  const punches = await c.query("SELECT * FROM hr_punches WHERE employee_id = 'EMP-1005' ORDER BY server_timestamp DESC;");
  console.log('Punches for EMP-1005:');
  punches.rows.forEach(p => console.log(p.id, p.event_type, p.attendance_date, p.capture_mode, p.server_timestamp));

  const atd = await c.query("SELECT * FROM hr_records WHERE collection_name = 'hr_daily_attendance' AND record_id LIKE '%EMP-1005%';");
  console.log('\nDaily attendance records for EMP-1005:');
  atd.rows.forEach(r => console.log(r.record_id, r.payload.attendance_date, r.payload.status, r.payload.first_in, r.payload.last_out));

  await c.end();
}

check().catch(console.error);

