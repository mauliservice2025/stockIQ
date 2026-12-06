const fs = require('fs');
const db = fs.readFileSync('js/data/db.js', 'utf8');

const lines = db.split('\n');
lines.forEach((l, i) => {
  if (l.includes('suppliers') || l.includes('goodsReceipts') || l.includes('grn')) {
    console.log(`Line ${i+1}: ${l}`);
  }
});

