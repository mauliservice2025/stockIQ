const pg = require('../database/pg');

(async () => {
  try {
    const testRules = {
      STOCK_ADJUSTMENT: {
        min_qty: 1,
        max_qty: 99999,
        allow_decimal: false,
        decimal_places: 2,
        configured: true
      }
    };
    const txRulesJson = JSON.stringify(testRules);
    const sql = `
      UPDATE warehouses SET
        transaction_rules = COALESCE($2::jsonb, transaction_rules),
        updated_at = NOW()
      WHERE id = $1 OR code = $1
      RETURNING id, code, name, transaction_rules;
    `;
    const res = await pg.query(sql, ['WH-002', txRulesJson]);
    console.log('Update result:', res.rows[0]);
  } catch (e) {
    console.error('Error:', e.message);
  } finally {
    process.exit(0);
  }
})();

