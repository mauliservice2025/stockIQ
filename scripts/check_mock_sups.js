const fs = require('fs');
const mock = fs.readFileSync('js/data/mock-data.js', 'utf8');

const sIdx = mock.indexOf('suppliers:');
console.log('Suppliers in mock-data:');
console.log(mock.slice(sIdx, sIdx + 1000));

const gIdx = mock.indexOf('goodsReceipts:');
console.log('\nGoodsReceipts in mock-data:');
console.log(mock.slice(gIdx, gIdx + 1000));

