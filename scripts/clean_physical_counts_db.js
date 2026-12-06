const { Pool } = require('pg');

async function cleanDb() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/stockiq'
  });

  try {
    console.log('Checking PostgreSQL database tables...');
    const res = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema='public' 
        AND table_name IN ('stock_count_items', 'stock_count_plans', 'stock_counts');
    `);

    console.log('Found tables:', res.rows.map(r => r.table_name));

    for (const row of res.rows) {
      console.log(`Dropping table ${row.table_name}...`);
      await pool.query(`DROP TABLE IF EXISTS ${row.table_name} CASCADE;`);
      console.log(`Dropped ${row.table_name}`);
    }

    console.log('PostgreSQL database cleanup completed successfully.');
  } catch (err) {
    console.error('Database query error:', err.message);
  } finally {
    await pool.end();
  }
}

cleanDb();

