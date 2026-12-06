const fs = require('fs');
const path = require('path');

const dir = 'js/modules';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));

const plantLabels = [];

files.forEach(file => {
  const filePath = path.join(dir, file);
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');

  lines.forEach((line, idx) => {
    // Check for user-visible occurrences of "Plant" or "PLANT"
    // e.g. >...Plant...< or label...Plant or th...Plant or title="...Plant..."
    const m = line.match(/(>[^<]*plant[^<]*<|label[^>]*>[^<]*plant[^<]*<|<th>[^<]*plant[^<]*<\/th>|title="[^"]*plant[^"]*")/i);
    if (m) {
      plantLabels.push({
        file,
        lineNum: idx + 1,
        match: m[0],
        full: line.trim()
      });
    }
  });
});

console.log(`Found ${plantLabels.length} user-visible labels with 'plant':`);
plantLabels.forEach(p => {
  console.log(`${p.file}:${p.lineNum}: [${p.match}] -> ${p.full.substring(0, 120)}`);
});

