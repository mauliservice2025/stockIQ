const fs = require('fs');

function searchFiles(dir) {
  const files = fs.readdirSync(dir);
  for (const f of files) {
    const full = dir + '/' + f;
    const stat = fs.statSync(full);
    if (stat.isDirectory() && f !== 'node_modules' && f !== '.git') {
      searchFiles(full);
    } else if (f.endsWith('.js') || f.endsWith('.sql') || f.endsWith('.json')) {
      const content = fs.readFileSync(full, 'utf8');
      if (content.includes('Khushi') || content.includes('khushi')) {
        console.log(`Found in ${full}`);
      }
    }
  }
}

searchFiles('js');
searchFiles('database');

