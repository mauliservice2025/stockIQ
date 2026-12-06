const path = require('path');
const pg = require(path.resolve(__dirname, '../database/pg'));
async function run() {
  const res = await pg.query("SELECT * FROM hr_records WHERE collection_name = 'hr_face_profiles'");
  console.log('Profiles in hr_records (' + res.rowCount + '):');
  res.rows.forEach(r => {
    const p = r.payload;
    console.log('ID:', r.record_id, 'Status:', p.status, 'Emp:', p.employee_code, p.employee_name, 'has_template:', !!p.encrypted_template, 'hash:', p.template_hash);
  });
  process.exit(0);
}
run().catch(e => { console.error(e); process.exit(1); });

