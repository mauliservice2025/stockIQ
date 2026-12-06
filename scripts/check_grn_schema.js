const fs = require('fs');
const schema = fs.readFileSync('database/schema.sql', 'utf8');

const start = schema.indexOf('CREATE TABLE IF NOT EXISTS goods_receipt_notes');
console.log(schema.slice(start, start + 1200));

