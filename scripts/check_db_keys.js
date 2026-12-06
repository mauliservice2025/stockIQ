const fs = require('fs');
if (fs.existsSync('db.json')) {
  const db = JSON.parse(fs.readFileSync('db.json', 'utf8'));
  console.log('db.json keys:');
  const targetKeys = ['sod_rules', 'sodRules', 'approval_delegations', 'delegations', 'access_requests', 'accessRequests', 'user_roles', 'user_hierarchy', 'userRoles'];
  targetKeys.forEach(k => {
    if (db[k]) {
      console.log(`Found "${k}": ${Array.isArray(db[k]) ? db[k].length + ' items' : typeof db[k]}`);
    }
  });
} else {
  console.log('db.json does not exist');
}

