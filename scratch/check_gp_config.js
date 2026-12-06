const pg = require('../database/pg');
(async () => {
  const res = await pg.query("SELECT id, body_config, footer_config FROM document_print_configurations WHERE document_type = 'GP'");
  for (const row of res.rows) {
    const bc = typeof row.body_config === 'string' ? JSON.parse(row.body_config) : (row.body_config || {});
    bc.show_bill_totals = true;
    bc.show_discount = true;
    bc.show_tax_breakup = true;
    bc.show_payment_history = true;
    bc.show_outstanding_details = true;
    bc.show_amount_in_words = true;
    bc.show_payment_mode = true;
    await pg.query("UPDATE document_print_configurations SET body_config = $1 WHERE id = $2", [JSON.stringify(bc), row.id]);
    console.log('Updated PG config:', row.id, bc);
  }
  process.exit(0);
})();
