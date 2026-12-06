const pg = require('../database/pg');
(async () => {
  try {
    const res = await pg.query("SELECT id, code, name, transaction_rules FROM warehouses WHERE id='WH-002'");
    console.log('WH-002 transaction_rules:', JSON.stringify(res.rows[0].transaction_rules, null, 2));
  } catch (e) {
    console.error(e.message);
  } finally {
    process.exit(0);
  }
})();
