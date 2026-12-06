const fs = require('fs');
const api = fs.readFileSync('api/rtv.js', 'utf8');

const start = api.indexOf('INSERT INTO rtv_headers');
console.log(api.slice(start - 100, start + 1200));

