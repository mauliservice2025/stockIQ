const fs = require('fs');
const path = require('path');

const dir = 'js/modules';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));

const results = [];

files.forEach(file => {
  const filePath = path.join(dir, file);
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');

  lines.forEach((line, idx) => {
    // Check if line contains plant 1 / plant 2 / plant-01 / plant-02 / plant1 / plant2
    if (/plant[-\s_]?0?[12]/i.test(line)) {
      // Check if it looks like UI / HTML / template / text / message / label
      results.push({
        file,
        line: idx + 1,
        code: line.trim()
      });
    }
  });
});

console.log(`Total occurrences: ${results.length}`);
results.forEach(r => {
  console.log(`${r.file}:${r.line}: ${r.code.substring(0, 150)}`);
});

