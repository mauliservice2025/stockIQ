const fs = require('fs');

let jsdom;
try {
  jsdom = require('jsdom');
} catch (e) {
  console.log('jsdom not installed');
}

if (jsdom) {
  const { JSDOM } = jsdom;
  const html = fs.readFileSync('index.html', 'utf8');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    resources: 'usable',
    url: 'http://localhost:3000/#/dashboard'
  });

  dom.window.addEventListener('error', (event) => {
    console.error('Browser Window Error:', event.error || event.message);
  });

  setTimeout(() => {
    console.log('Title in dom:', dom.window.document.title);
    const viewContainer = dom.window.document.getElementById('view-container');
    console.log('View container content length:', viewContainer ? viewContainer.innerHTML.length : 0);
  }, 1000);
}

