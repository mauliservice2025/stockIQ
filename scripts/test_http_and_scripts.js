const http = require('http');
const fs = require('fs');

http.get('http://localhost:3000', (res) => {
  console.log('HTTP GET / -> Status:', res.statusCode);
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('Received HTML length:', data.length);
    // Find all <script src="...">
    const scriptMatches = [...data.matchAll(/<script\s+src="([^"]+)"><\/script>/g)];
    console.log(`Found ${scriptMatches.length} script tags:`);
    let checked = 0;
    scriptMatches.forEach(m => {
      const src = m[1];
      http.get(`http://localhost:3000/${src}`, (sRes) => {
        if (sRes.statusCode !== 200) {
          console.error(`[FAIL] ${src} -> Status ${sRes.statusCode}`);
        } else {
          // console.log(`[OK] ${src}`);
        }
        checked++;
        if (checked === scriptMatches.length) {
          console.log('All scripts checked via HTTP!');
        }
      }).on('error', err => {
        console.error(`[ERROR] ${src}:`, err.message);
      });
    });
  });
}).on('error', err => {
  console.error('HTTP error:', err.message);
});

