const fs = require('fs');
const path = require('path');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      if (file !== 'node_modules' && file !== '.git') results = results.concat(walk(fullPath));
    } else if (file.endsWith('.js') || file.endsWith('.html')) {
      results.push(fullPath);
    }
  });
  return results;
}

const files = walk('js').concat(['index.html']);
const out = [];

files.forEach(file => {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    if (/plant[-\s]?0?[12]/i.test(line)) {
      out.push(`${file}:${idx + 1}: ${line.trim()}`);
    }
  });
});

fs.writeFileSync('scratch/all_plant_matches.txt', out.join('\n'));
console.log(`Saved ${out.length} matches to scratch/all_plant_matches.txt`);
