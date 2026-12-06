const fs = require('fs');
const path = require('path');

const dir = 'js/modules';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));

files.forEach(f => {
  const content = fs.readFileSync(path.join(dir, f), 'utf8');
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    if (/advance/i.test(line)) {
      if (
        line.includes('<h') ||
        line.includes('title') ||
        line.includes('header') ||
        line.includes('legend') ||
        /advance\s+(details|info|payment|section|card|box|summary|breakup|adjustment|receipt)/i.test(line)
      ) {
        console.log(`${f}:${idx + 1}: ${line.trim().substring(0, 140)}`);
      }
    }
  });
});

