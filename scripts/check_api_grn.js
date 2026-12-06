const fs = require('fs');
const api = fs.readFileSync('api/rtv.js', 'utf8');

const start = api.indexOf('eligible-grns');
console.log(api.slice(start - 50, start + 1200));

