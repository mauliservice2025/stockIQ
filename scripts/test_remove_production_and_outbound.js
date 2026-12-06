const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

async function verifyAll() {
  console.log('====================================================');
  console.log('VERIFYING REMOVAL OF PRODUCTION & BOM, AND DISPATCH');
  console.log('====================================================\n');

  let errors = 0;

  // 1. Files deleted
  console.log('--- 1. Checking Deleted JS Files ---');
  ['js/modules/production.js', 'js/modules/dispatch.js'].forEach(file => {
    if (fs.existsSync(file)) {
      console.error(`[FAIL] File still exists: ${file}`);
      errors++;
    } else {
      console.log(`[PASS] Deleted: ${file}`);
    }
  });

  // 2. index.html
  console.log('\n--- 2. Checking index.html ---');
  const indexHtml = fs.readFileSync('index.html', 'utf8');
  ['id="group-production"', 'id="group-dispatch"', 'js/modules/production.js', 'js/modules/dispatch.js'].forEach(needle => {
    if (indexHtml.includes(needle)) {
      console.error(`[FAIL] index.html contains: ${needle}`);
      errors++;
    } else {
      console.log(`[PASS] index.html does not contain: ${needle}`);
    }
  });

  // 3. js/app.js
  console.log('\n--- 3. Checking js/app.js ---');
  const appJs = fs.readFileSync('js/app.js', 'utf8');
  ['ProductionModule', 'DispatchModule', "'#/production'", "'#/dispatch'"].forEach(needle => {
    if (appJs.includes(needle)) {
      console.error(`[FAIL] js/app.js contains: ${needle}`);
      errors++;
    } else {
      console.log(`[PASS] js/app.js does not contain: ${needle}`);
    }
  });

  // 4. js/modules/pinned-submodules.js
  console.log('\n--- 4. Checking js/modules/pinned-submodules.js ---');
  const pinnedJs = fs.readFileSync('js/modules/pinned-submodules.js', 'utf8');
  if (pinnedJs.includes("'#/production'") || pinnedJs.includes("'#/dispatch'")) {
    console.error(`[FAIL] pinned-submodules.js contains production or dispatch route`);
    errors++;
  } else {
    console.log(`[PASS] pinned-submodules.js has no production or dispatch routes`);
  }

  // 5. js/modules/user-management.js
  console.log('\n--- 5. Checking js/modules/user-management.js ---');
  const userMgmt = fs.readFileSync('js/modules/user-management.js', 'utf8');
  if (userMgmt.includes("code: 'PRODUCTION'") || userMgmt.includes("code: 'DISPATCH'")) {
    console.error(`[FAIL] user-management.js contains PRODUCTION or DISPATCH perm code definition`);
    errors++;
  } else {
    console.log(`[PASS] user-management.js contains no PRODUCTION or DISPATCH permissions`);
  }

  // 6. js/modules/dashboard.js
  console.log('\n--- 6. Checking js/modules/dashboard.js ---');
  const dashboardJs = fs.readFileSync('js/modules/dashboard.js', 'utf8');
  if (dashboardJs.includes('#/production') || dashboardJs.includes('#/dispatch')) {
    console.error(`[FAIL] dashboard.js contains #/production or #/dispatch`);
    errors++;
  } else {
    console.log(`[PASS] dashboard.js has no #/production or #/dispatch in lifecycle stepper`);
  }

  // 7. js/modules/reports.js
  console.log('\n--- 7. Checking js/modules/reports.js ---');
  const reportsJs = fs.readFileSync('js/modules/reports.js', 'utf8');
  ['PROD_CONSUMPTION_VARIANCE', 'SCRAP_WASTAGE', 'FG_YIELD', 'SALES_DISPATCH', 'renderProdVarianceReport', 'renderDispatchReport'].forEach(needle => {
    if (reportsJs.includes(needle)) {
      console.error(`[FAIL] reports.js contains: ${needle}`);
      errors++;
    } else {
      console.log(`[PASS] reports.js does not contain: ${needle}`);
    }
  });

  // 8. js/modules/returns.js
  console.log('\n--- 8. Checking js/modules/returns.js ---');
  const returnsJs = fs.readFileSync('js/modules/returns.js', 'utf8');
  if (returnsJs.includes('PRODUCTION_RETURN_FLOOR')) {
    console.error(`[FAIL] returns.js contains PRODUCTION_RETURN_FLOOR`);
    errors++;
  } else {
    console.log(`[PASS] returns.js does not contain PRODUCTION_RETURN_FLOOR`);
  }

  // 9. js/data/mock-data.js
  console.log('\n--- 9. Checking js/data/mock-data.js ---');
  const mockData = fs.readFileSync('js/data/mock-data.js', 'utf8');
  ['PERM-PROD', 'PERM-DISPATCH', 'DPC-DSP-STD'].forEach(needle => {
    if (mockData.includes(needle)) {
      console.error(`[FAIL] mock-data.js contains: ${needle}`);
      errors++;
    } else {
      console.log(`[PASS] mock-data.js does not contain: ${needle}`);
    }
  });

  // 10. database/schema.sql
  console.log('\n--- 10. Checking database/schema.sql ---');
  const schemaSql = fs.readFileSync('database/schema.sql', 'utf8');
  ['production_orders', 'bom_headers', 'sales_orders', 'shipments', 'idx_prod_order'].forEach(needle => {
    if (schemaSql.includes(needle)) {
      console.error(`[FAIL] schema.sql contains: ${needle}`);
      errors++;
    } else {
      console.log(`[PASS] schema.sql does not contain: ${needle}`);
    }
  });

  // 11. PostgreSQL Database
  console.log('\n--- 11. Checking PostgreSQL Database ---');
  const client = new Client({
    connectionString: 'postgresql://postgres:postgres@localhost:5432/stockiq'
  });

  try {
    await client.connect();

    const tablesToCheck = [
      'production_orders', 'production_order_materials', 'production_consumptions',
      'finished_goods_receipts', 'bom_headers', 'bom_items', 'routing_headers',
      'routing_operations', 'sales_orders', 'sales_order_items', 'shipments', 'shipment_items'
    ];

    const res = await client.query(`
      SELECT table_name FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name = ANY($1)
    `, [tablesToCheck]);

    if (res.rows.length > 0) {
      console.error(`[FAIL] Postgres still has tables:`, res.rows.map(r => r.table_name));
      errors += res.rows.length;
    } else {
      console.log(`[PASS] All 12 production & outbound tables successfully dropped from Postgres`);
    }

    // Check permissions
    const permRes = await client.query(`
      SELECT perm_code FROM permissions WHERE perm_code IN ('PRODUCTION', 'BOM', 'DISPATCH')
    `);
    if (permRes.rows.length > 0) {
      console.error(`[FAIL] Postgres permissions table still contains:`, permRes.rows);
      errors++;
    } else {
      console.log(`[PASS] Postgres permissions cleaned (no PRODUCTION, BOM, DISPATCH)`);
    }

    // Check column
    const colRes = await client.query(`
      SELECT column_name FROM information_schema.columns 
      WHERE table_name = 'item_batches' AND column_name = 'production_order_id'
    `);
    if (colRes.rows.length > 0) {
      console.error(`[FAIL] Column production_order_id still exists on item_batches`);
      errors++;
    } else {
      console.log(`[PASS] Column production_order_id dropped from item_batches`);
    }

    await client.end();
  } catch (err) {
    console.error(`Postgres error: ${err.message}`);
    errors++;
  }

  // Summary
  console.log('\n====================================================');
  if (errors === 0) {
    console.log('SUCCESS: All checks passed with 0 errors!');
  } else {
    console.error(`FAILURE: Found ${errors} error(s).`);
    process.exit(1);
  }
  console.log('====================================================');
}

verifyAll();

