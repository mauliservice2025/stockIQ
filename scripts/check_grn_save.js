const fs = require('fs');
const grnCode = fs.readFileSync('js/modules/goods-receipt.js', 'utf8');

const lines = grnCode.split('\n');
lines.forEach((l, i) => {
  if (l.includes('DB.insert') || l.includes('fetch(') || l.includes('save') && l.includes('grn') || l.includes('goodsReceipts')) {
    console.log(`Line ${i+1}: ${l.trim()}`);
  }
});

