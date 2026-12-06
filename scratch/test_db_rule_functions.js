const http = require('http');

http.get('http://127.0.0.1:9222/json', (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => {
    try {
      const targets = JSON.parse(body);
      console.log('Open browser targets:', targets.length);
      const iscmTab = targets.find(t => t.url.includes('3000') || t.title.includes('StockIQ') || t.title.includes('ISCM'));
      if (iscmTab) {
        console.log('Found ISCM tab:', iscmTab.title, iscmTab.url);
      } else {
        console.log('Targets:', targets.map(t => ({ title: t.title, url: t.url })));
      }
    } catch (e) {
      console.error(e.message);
    }
  });
}).on('error', err => {
  console.log('Chrome debug port 9222 not open:', err.message);
});

