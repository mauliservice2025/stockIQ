const fs = require('fs');
const seed = fs.readFileSync('database/seed.js', 'utf8');

const gIdx = seed.indexOf('goods_receipt_notes');
if (gIdx !== -1) {
  console.log('GRN in seed.js:');
  console.log(seed.slice(gIdx, gIdx + 1000));
} else {
  console.log('No goods_receipt_notes in seed.js');
}

