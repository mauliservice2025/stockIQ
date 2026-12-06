const { Client } = require('pg');

async function testCycle() {
  const c = new Client({ connectionString: 'postgres://postgres:postgres@localhost:5432/stockiq' });
  await c.connect();

  console.log('Testing Attendance Correction workflow in database...');
  const res = await c.query("SELECT * FROM hr_punches WHERE employee_id = 'EMP-1005' AND attendance_date = '2026-11-12';");
  console.log('2026-11-12 punches count:', res.rows.length);
  res.rows.forEach(r => console.log(' - Punch:', r.id, r.event_type, r.capture_mode, r.server_timestamp));

  await c.end();
}

testCycle().catch(console.error);

