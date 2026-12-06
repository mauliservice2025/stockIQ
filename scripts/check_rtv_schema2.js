const fs = require('fs');
const schema = fs.readFileSync('database/schema.sql', 'utf8');

const start = schema.indexOf('CREATE TABLE IF NOT EXISTS rtv_headers');
console.log(schema.slice(start + 1100, start + 2200));

