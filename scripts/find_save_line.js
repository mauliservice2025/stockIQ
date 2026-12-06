const fs = require('fs');
const code = fs.readFileSync('js/modules/returns.js', 'utf8');

const lines = code.split('\n');
lines.forEach((l, i) => {
  if (l.includes('handleSaveRtv(e)')) {
    console.log(`Line ${i+1}: ${l}`);
  }
});

