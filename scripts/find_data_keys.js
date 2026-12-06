const fs = require('fs');
const mock = fs.readFileSync('js/data/mock-data.js', 'utf8');

const m = mock.match(/"([a-zA-Z0-9_]+)":\s*\[/g) || [];
console.log('Keys in INITIAL_DATA:\n', m.map(s => s.replace(/":\s*\[/, '').replace(/"/, '')));

