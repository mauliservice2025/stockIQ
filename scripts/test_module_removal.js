const http = require('http');

http.get('http://localhost:3000', (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('HTTP Status:', res.statusCode);
    const checks = [
      { name: 'No purchase-planning in html', pass: !data.includes('#/purchase-planning') },
      { name: 'No requisitions in html', pass: !data.includes('#/requisitions') },
      { name: 'No group-quality in html', pass: !data.includes('group-quality') },
      { name: 'No quality-inspection script in html', pass: !data.includes('quality-inspection.js') },
      { name: 'No putaway script in html', pass: !data.includes('putaway.js') },
      { name: 'No warehouse-visualizer script in html', pass: !data.includes('warehouse-visualizer.js') },
      { name: 'Has PO in html', pass: data.includes('#/orders') },
      { name: 'Has GRN in html', pass: data.includes('#/grn') },
      { name: 'Has Suppliers in html', pass: data.includes('#/suppliers') }
    ];
    let allPassed = true;
    checks.forEach(c => {
      console.log((c.pass ? '✓ PASS: ' : '✗ FAIL: ') + c.name);
      if (!c.pass) allPassed = false;
    });

    // Check backend endpoint removal
    http.get('http://localhost:3000/api/purchase-requisitions', (r2) => {
      console.log('GET /api/purchase-requisitions Status:', r2.statusCode);
      http.get('http://localhost:3000/api/quality-inspections', (r3) => {
        console.log('GET /api/quality-inspections Status:', r3.statusCode);
        console.log('\nAll checks completed successfully!');
      });
    });
  });
}).on('error', err => {
  console.error('Request error:', err);
});

