const fs = require('fs');
const path = require('path');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      if (file !== 'node_modules' && file !== '.git' && file !== 'brain') results = results.concat(walk(fullPath));
    } else if (file.endsWith('.js') || file.endsWith('.html')) {
      results.push(fullPath);
    }
  });
  return results;
}

const allFiles = walk('.');

const matches = [];

allFiles.forEach(file => {
  if (file.includes('scratch') || file.includes('scripts')) return;
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split('\n');

  lines.forEach((line, idx) => {
    if (/plant[-\s_]?0?[12]\b/i.test(line)) {
      matches.push({ file, lineNum: idx + 1, text: line.trim() });
    }
  });
});

console.log(`Total occurrences in app code (excl scratch/scripts): ${matches.length}`);
matches.forEach(m => {
  console.log(`${m.file}:${m.lineNum}: ${m.text.substring(0, 160)}`);
});

