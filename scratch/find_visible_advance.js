const fs = require('fs');

const content = fs.readFileSync('js/modules/billing.js', 'utf8');
const lines = content.split('\n');

const results = [];
lines.forEach((line, i) => {
  // Check if line has user-visible HTML with 'Advance'
  if (/Advance/i.test(line)) {
    // Look for tags, labels, th, td, buttons, titles
    if (/<(th|td|label|h[1-6]|span|button|div|strong|a)[^>]*>[^<]*advance[^<]*/i.test(line) ||
        /title="[^"]*advance[^"]*"/i.test(line) ||
        /placeholder="[^"]*advance[^"]*"/i.test(line)) {
      results.push({ lineNum: i + 1, text: line.trim() });
    }
  }
});

console.log(`Total occurrences in billing.js: ${results.length}`);
results.forEach(r => console.log(`${r.lineNum}: ${r.text.substring(0, 130)}`));

