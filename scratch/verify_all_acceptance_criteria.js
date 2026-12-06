/**
 * Test & Verification Suite for Attendance & Leave Application Rules
 * Tests TC01 - TC15 comprehensively on server & engine.
 */

const http = require('http');

function postJson(path, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request({
      hostname: 'localhost',
      port: 3000,
      path: path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (_) {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function getJson(path) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:3000${path}`, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (_) {
          resolve({ status: res.statusCode, data: body });
        }
      });
    }).on('error', reject);
  });
}

async function runTests() {
  console.log('================================================================');
  console.log('🧪 RUNNING VERIFICATION SUITE: TC01 - TC15');
  console.log('================================================================\n');

  let passedCount = 0;
  let failedCount = 0;

  function assert(tc, condition, desc, extra = '') {
    if (condition) {
      console.log(`✅ [${tc}] PASS: ${desc}`);
      passedCount++;
    } else {
      console.error(`❌ [${tc}] FAIL: ${desc} ${extra}`);
      failedCount++;
    }
  }

  // Set default config: Missed Punch 7 Days, Leave 7 Days, Active
  await postJson('/api/hr/application-rules', {
    configuration_name: 'Attendance & Leave Rules',
    missed_punch_allowed: true,
    missed_punch_period: 'WITHIN_7_DAYS',
    leave_allowed: true,
    leave_period: 'WITHIN_7_DAYS',
    period_type: 'DAYS',
    effective_from: '2026-11-01',
    status: 'Active',
    updated_by: 'Test Admin'
  });

  // Current server date is assumed 2026-11-19 (or today)
  const timeRes = await getJson('/api/hr/server-time');
  const serverDate = timeRes.data.serverDate; // e.g. 2026-11-19
  console.log(`Current Server Date: ${serverDate}\n`);

  // Target employee: EMP-9112 (Sunil Jadhav, user_id: USR-112, reporting_manager_id: EMP-1005)
  // Manager: EMP-1005 (Seema Patil, user_id: USR-113)
  // Unrelated Employee / outsider: EMP-9042 or outside hierarchy

  // Ensure Sunil reports to Seema for the test
  await postJson('/api/hr/records/hr_employees', {
    id: 'EMP-9112',
    employee_code: 'EMP-9112',
    full_name: 'Sunil Jadhav',
    user_id: 'USR-112',
    reporting_manager_id: 'EMP-1005',
    status: 'Active'
  });

  // Ensure Seema reports to EMP-9042
  await postJson('/api/hr/records/hr_employees', {
    id: 'EMP-1005',
    employee_code: 'EMP-1005',
    full_name: 'Seema Patil',
    user_id: 'USR-113',
    reporting_manager_id: 'EMP-9042',
    status: 'Active'
  });

  // TC01: Missed Punch – 7 Days | Apply within 7 days | Expected: Allow
  // 18-Nov-2026 (1 day prior to 19-Nov-2026)
  const tc01Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC01-COR-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-112', // Self application
    attendance_date: '2026-11-18',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Forgot punch out yesterday'
  });
  assert('TC01', tc01Res.status === 200, 'Missed Punch within 7 days allowed', JSON.stringify(tc01Res.data));

  // TC02: Missed Punch – 7 Days | Apply after 7 days | Expected: Block
  // 10-Nov-2026 (9 days prior to 19-Nov-2026)
  const tc02Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC02-COR-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-112', // Self application
    attendance_date: '2026-11-10',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Forgot punch out last week'
  });
  assert(
    'TC02',
    tc02Res.status === 400 && tc02Res.data.error === 'Attendance correction request period has expired.',
    'Missed Punch after 7 days blocked with exact expired message',
    JSON.stringify(tc02Res.data)
  );

  // TC03: Leave – 7 Days | Apply leave for yesterday | Expected: Allow
  const tc03Res = await postJson('/api/hr/records/hr_leave_applications', {
    id: `TC03-LVE-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-112', // Self application
    from_date: '2026-11-18',
    to_date: '2026-11-18',
    leave_code: 'CL',
    reason: 'Family urgent work yesterday'
  });
  assert('TC03', tc03Res.status === 200, 'Leave for yesterday allowed', JSON.stringify(tc03Res.data));

  // TC04: Leave – 7 Days | Apply leave after 7 days | Expected: Block
  const tc04Res = await postJson('/api/hr/records/hr_leave_applications', {
    id: `TC04-LVE-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-112', // Self application
    from_date: '2026-11-10',
    to_date: '2026-11-10',
    leave_code: 'CL',
    reason: 'Took leave 9 days ago'
  });
  assert(
    'TC04',
    tc04Res.status === 400 && tc04Res.data.error === 'Leave application period has expired.',
    'Leave after 7 days blocked with exact expired message',
    JSON.stringify(tc04Res.data)
  );

  // Set config for TC05 & TC06: Current Month Only
  await postJson('/api/hr/application-rules', {
    configuration_name: 'Attendance & Leave Rules - Current Month',
    missed_punch_allowed: true,
    missed_punch_period: 'CURRENT_MONTH_ONLY',
    leave_allowed: true,
    leave_period: 'CURRENT_MONTH_ONLY',
    period_type: 'CURRENT_MONTH',
    effective_from: '2026-11-01',
    status: 'Active',
    updated_by: 'Admin TC05-06'
  });

  // TC05: Current Month | Apply for previous month | Expected: Block
  // 31-Oct-2026 (previous month)
  const tc05Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC05-COR-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-112',
    attendance_date: '2026-10-31',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Previous month punch'
  });
  assert('TC05', tc05Res.status === 400 && tc05Res.data.error === 'Attendance correction request period has expired.', 'Current month rule blocks previous month dates', JSON.stringify(tc05Res.data));

  // TC06: Current Month | Apply for current month | Expected: Allow
  // 05-Nov-2026 (14 days ago, but inside current month)
  const tc06Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC06-COR-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-112',
    attendance_date: '2026-11-05',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Earlier this month punch'
  });
  assert('TC06', tc06Res.status === 200, 'Current month rule allows dates within current calendar month', JSON.stringify(tc06Res.data));

  // TC07: Disabled | Submit missed punch request | Expected: Block
  await postJson('/api/hr/application-rules', {
    configuration_name: 'Attendance & Leave Rules - Disabled',
    missed_punch_allowed: false,
    missed_punch_period: 'WITHIN_7_DAYS',
    leave_allowed: true,
    leave_period: 'WITHIN_7_DAYS',
    period_type: 'DAYS',
    effective_from: '2026-11-01',
    status: 'Active',
    updated_by: 'Admin TC07'
  });
  const tc07Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC07-COR-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-112',
    attendance_date: '2026-11-18',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Should be disabled'
  });
  assert('TC07', tc07Res.status === 400 && tc07Res.data.error === 'Attendance correction requests are currently disabled.', 'Disabled missed punch blocks submission', JSON.stringify(tc07Res.data));

  // TC08: Disabled | Submit leave application | Expected: Block
  await postJson('/api/hr/application-rules', {
    configuration_name: 'Attendance & Leave Rules - Disabled Leave',
    missed_punch_allowed: true,
    missed_punch_period: 'WITHIN_7_DAYS',
    leave_allowed: false,
    leave_period: 'WITHIN_7_DAYS',
    period_type: 'DAYS',
    effective_from: '2026-11-01',
    status: 'Active',
    updated_by: 'Admin TC08'
  });
  const tc08Res = await postJson('/api/hr/records/hr_leave_applications', {
    id: `TC08-LVE-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-112',
    from_date: '2026-11-18',
    to_date: '2026-11-18',
    leave_code: 'CL',
    reason: 'Should be disabled'
  });
  assert('TC08', tc08Res.status === 400 && tc08Res.data.error === 'Leave applications are currently disabled.', 'Disabled leave blocks submission', JSON.stringify(tc08Res.data));

  // TC09: Configuration Changed | Submit using the new rule | Expected: Apply new configuration
  // Change period to WITHIN_30_DAYS
  const changeRes = await postJson('/api/hr/application-rules', {
    configuration_name: 'Attendance & Leave Rules - 30 Days',
    missed_punch_allowed: true,
    missed_punch_period: 'WITHIN_30_DAYS',
    leave_allowed: true,
    leave_period: 'WITHIN_30_DAYS',
    period_type: 'DAYS',
    effective_from: '2026-11-01',
    status: 'Active',
    updated_by: 'Admin TC09'
  });
  assert('TC09', changeRes.status === 200, 'Admin updated configuration to 30 Days successfully');

  // Now 10-Nov-2026 (9 days old, which failed under 7 days) should now succeed under 30 days!
  const tc09SubRes = await postJson('/api/hr/records/hr_corrections', {
    id: `TC09-COR-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-112',
    attendance_date: '2026-11-10',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Applying under new 30 days rule'
  });
  assert('TC09', tc09SubRes.status === 200, 'New configuration rule takes effect immediately without restart', JSON.stringify(tc09SubRes.data));

  // Reset back to 7 Days for TC10 - TC15
  await postJson('/api/hr/application-rules', {
    configuration_name: 'Attendance & Leave Rules',
    missed_punch_allowed: true,
    missed_punch_period: 'WITHIN_7_DAYS',
    leave_allowed: true,
    leave_period: 'WITHIN_7_DAYS',
    period_type: 'DAYS',
    effective_from: '2026-11-01',
    status: 'Active',
    updated_by: 'Admin Setup 7D'
  });

  // TC10: Manager applies for staff within 7 days | Expected: Allow
  // Seema (USR-113 / EMP-1005) applies for Sunil (EMP-9112) for 18-Nov-2026
  const tc10Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC10-COR-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-113', // Manager Seema
    attendance_date: '2026-11-18',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Manager verified staff missed punch out'
  });
  assert('TC10', tc10Res.status === 200, 'Manager applies for direct report within 7 days allowed', JSON.stringify(tc10Res.data));

  // TC11: Manager applies for staff after 7 days | Expected: Allow (Manager bypass rule)
  // Seema applies for Sunil for 10-Nov-2026 (9 days old)
  const tc11Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC11-COR-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-113', // Manager Seema
    attendance_date: '2026-11-10',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Manager verified past attendance on behalf of employee'
  });
  assert('TC11', tc11Res.status === 200, 'Manager applies for staff after 7 days allowed (Bypass limit)', JSON.stringify(tc11Res.data));

  // TC12: Manager applies for own missed punch after 7 days | Expected: Block
  // Seema applies for Seema (EMP-1005) for 10-Nov-2026 (after 7 days limit)
  const tc12Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC12-COR-${Date.now()}`,
    employee_id: 'EMP-1005',
    applied_by_user_id: 'USR-113', // Self application by Manager
    attendance_date: '2026-11-10',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Manager applying for own past punch'
  });
  assert(
    'TC12',
    tc12Res.status === 400 && tc12Res.data.error === 'Attendance correction request period has expired.',
    'Manager applying for own missed punch after 7 days is strictly blocked',
    JSON.stringify(tc12Res.data)
  );

  // TC13: Manager applies for own leave after 7 days | Expected: Block
  const tc13Res = await postJson('/api/hr/records/hr_leave_applications', {
    id: `TC13-LVE-${Date.now()}`,
    employee_id: 'EMP-1005',
    applied_by_user_id: 'USR-113', // Self application by Manager
    from_date: '2026-11-10',
    to_date: '2026-11-10',
    leave_code: 'CL',
    reason: 'Manager applying for own retrospective leave'
  });
  assert(
    'TC13',
    tc13Res.status === 400 && tc13Res.data.error === 'Leave application period has expired.',
    'Manager applying for own leave after 7 days is strictly blocked',
    JSON.stringify(tc13Res.data)
  );

  // TC14: Manager applies for employee outside assigned hierarchy | Expected: Block
  // Sunil (USR-112) tries to apply for Seema (EMP-1005) or Pravin (EMP-9042)
  const tc14Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC14-COR-${Date.now()}`,
    employee_id: 'EMP-9042', // Pravin is not Sunil's subordinate
    applied_by_user_id: 'USR-112', // Sunil
    attendance_date: '2026-11-18',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: 'Unauthorized peer submission'
  });
  assert(
    'TC14',
    tc14Res.status === 400 && tc14Res.data.error === 'You are only authorized to submit requests for employees reporting to you.',
    'Application for employee outside assigned hierarchy is blocked',
    JSON.stringify(tc14Res.data)
  );

  // TC15: Manager submits request without reason | Expected: Block
  // Seema applies for Sunil without a reason
  const tc15Res = await postJson('/api/hr/records/hr_corrections', {
    id: `TC15-COR-${Date.now()}`,
    employee_id: 'EMP-9112',
    applied_by_user_id: 'USR-113', // Manager Seema
    attendance_date: '2026-11-18',
    category: 'FORGOTTEN_PUNCH',
    corrected_out_time: '18:00',
    reason: '   ' // Empty reason
  });
  assert(
    'TC15',
    tc15Res.status === 400 && tc15Res.data.error === 'Reason is required when submitting a request on behalf of an employee.',
    'Manager submission without reason is blocked',
    JSON.stringify(tc15Res.data)
  );

  // Verify Audit Log entry was recorded for configuration changes (Requirement 6.9)
  const auditRes = await getJson('/api/hr/records/audit_logs');
  const auditEntries = Array.isArray(auditRes.data) ? auditRes.data : [];
  const appRuleAudit = auditEntries.find(a => a && a.action === 'HR_APP_RULES_UPDATE');
  assert('AUDIT', Boolean(appRuleAudit), 'Administrator configuration change recorded in audit log', JSON.stringify(appRuleAudit));

  console.log('\n================================================================');
  console.log(`📊 RESULTS SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED out of 16 CHECKS`);
  console.log('================================================================');

  if (failedCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTests().catch(err => {
  console.error('Test suite error:', err);
  process.exit(1);
});

