const http = require('http');

function check(url) {
  return new Promise((resolve) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log(`[${url}] Status ${res.statusCode}:`, data);
        resolve();
      });
    }).on('error', err => {
      console.error(`[${url}] Error:`, err.message);
      resolve();
    });
  });
}

async function main() {
  await check('http://localhost:3000/api/health');
  await check('http://localhost:3000/api/db-status');
  await check('http://localhost:3000/api/suppliers');
  await check('http://localhost:3000/api/rtv');
}

main();

