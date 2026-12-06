const fs = require('fs');
const content = fs.readFileSync('js/modules/billing.js', 'utf8');
const lines = content.split('\n');
lines.forEach((l, i) => {
  if (l.includes("activeTab === 'JOB_CARDS'")) {
    console.log(i + 1, l.trim());
  }
});

