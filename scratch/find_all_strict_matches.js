const fs = require('fs');
const path = require('path');

const files = fs.readdirSync('js/modules').filter(f => f.endsWith('.js'));

files.forEach(f => {
  const content = fs.readFileSync(path.join('js/modules', f), 'utf8');
  const lines = content.split('\n');
  lines.forEach((l, idx) => {
    if (/(plant[-\s_]?0?[12]|plant\s*[12])/i.test(l)) {
      // If it has HTML tags, quotes with English text, or object labels
      if (l.includes('<') || l.includes('>') || l.includes('name:') || l.includes('title:') || l.includes('label:') || l.includes('description:')) {
        console.log(`${f}:${idx+1}: ${l.trim().substring(0, 140)}`);
      }
    }
  });
});

