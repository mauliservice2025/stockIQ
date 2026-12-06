const fs = require('fs');
const mock = fs.readFileSync('js/data/mock-data.js', 'utf8');

const matches = mock.match(/[a-zA-Z0-9_]+:\s*\[/g) || [];
console.log('Keys in mock-data:', matches.slice(0, 30));

