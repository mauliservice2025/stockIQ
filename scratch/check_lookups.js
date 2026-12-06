const pg = require('../database/pg');
(async () => {
  const r = await pg.query("SELECT * FROM facilities");
  console.log('facilities in db:', r.rows);
  process.exit(0);
})();
