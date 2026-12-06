const fs = require('fs');
const masters = fs.readFileSync('js/modules/masters.js', 'utf8');

const sIdx = masters.indexOf('suppliers');
console.log('Snippet in masters.js:');
const lines = masters.split('\n');
lines.forEach((l, i) => {
  if (l.includes('suppliers') && (l.includes('insert') || l.includes('save') || l.includes('code'))) {
    console.log(`Line ${i+1}: ${l.trim()}`);
  }
});

