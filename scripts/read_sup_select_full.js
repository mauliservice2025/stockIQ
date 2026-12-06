const fs = require('fs');
const code = fs.readFileSync('js/modules/returns.js', 'utf8');

const sIdx = code.indexOf('onSupplierSelect(');
console.log(code.slice(sIdx, sIdx + 1200));

