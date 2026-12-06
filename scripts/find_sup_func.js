const fs = require('fs');
const code = fs.readFileSync('js/modules/returns.js', 'utf8');

const regex = /onSupplierSelect\s*\(([^)]*)\)\s*\{/g;
let m;
while ((m = regex.exec(code)) !== null) {
  console.log('Position:', m.index);
  console.log(code.slice(m.index, m.index + 1500));
}

