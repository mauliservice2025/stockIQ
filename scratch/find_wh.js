const fs = require('fs');
const content = fs.readFileSync('js/data/mock-data.js', 'utf8');
const lines = content.split('\n');
console.log('Total lines:', lines.length);
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('"warehouses":')) {
    console.log('warehouses at line', i + 1);
    for (let j = i; j < i + 30; j++) {
      console.log(lines[j]);
    }
    break;
  }
}

