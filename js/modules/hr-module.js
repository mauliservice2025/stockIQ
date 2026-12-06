/* ==========================================================================
   STOCKIQ ENTERPRISE - HR MODULE CONTROLLER (BRD v1.0 REVIEW COMPLIANT)
   Employee Lifecycle, Attendance & Kiosk Punch, Shifts & Rosters, Corrections,
   Leave & Comp-Off, Overtime, Monthly Lock & Payroll Export, Exit Clearance,
   Control Reports & Effective-Dated Policy Settings.
   ========================================================================== */

window.HrModule = {
  activeTab: 'DASHBOARD',
  selectedDate: null,
  selectedMonth: null,
  _userSelectedDate: false,
  _userSelectedMonth: false,
  _clockInterval: null,
  _rejectConfirmCallback: null,
  selectedBranchFilter: 'ALL',
  selectedStatusFilter: 'ALL',
  searchQuery: '',
  activeReportType: 'DAILY_ATTENDANCE',
  selectedEmpForLeaveId: '',
  registerViewMode: 'LIST',
  registerCalendarEmpId: 'ALL',
  _fileBlobCache: new Map(),
  _selectedDocFile: null,

  tabConfig: [
    { key: 'DASHBOARD', perm: 'HR_DASHBOARD', label: 'HR Dashboard', icon: '📊', route: '#/hr-dashboard' },
    { key: 'EMPLOYEES', perm: 'HR_EMPLOYEES', label: 'Employee Master', icon: '👤', route: '#/hr-employees' },
    { key: 'ATTENDANCE', perm: 'HR_ATTENDANCE_PUNCH', label: 'Punch & Kiosk', icon: '⏱️', route: '#/hr-attendance' },
    { key: 'BIOMETRICS', perm: 'HR_BIOMETRICS', label: 'Face & Geofence', icon: '🪪', route: '#/hr-biometrics' },
    { key: 'REGISTER', perm: 'HR_DAILY_REGISTER', label: 'Daily Register', icon: '📋', route: '#/hr-register' },
    { key: 'SHIFTS', perm: 'HR_SHIFTS_ROSTERS', label: 'Shifts & Rosters', icon: '🔄', route: '#/hr-shifts' },
    { key: 'CORRECTIONS', perm: 'HR_CORRECTIONS', label: 'Corrections & OD', icon: '✏️', route: '#/hr-corrections' },
    { key: 'LEAVE', perm: 'HR_LEAVE', label: 'Leave & Policy', icon: '🏖️', route: '#/hr-leave' },
    { key: 'OVERTIME', perm: 'HR_OVERTIME', label: 'Overtime', icon: '⚡', route: '#/hr-overtime' },
    { key: 'MONTH_CLOSE', perm: 'HR_MONTH_CLOSE', label: 'Month Lock & Payroll', icon: '🔒', route: '#/hr-monthly-close' },
    { key: 'SEPARATION', perm: 'HR_SEPARATION', label: 'Exit Clearance', icon: '🚪', route: '#/hr-separation' },
    { key: 'REPORTS', perm: 'HR_REPORTS', label: 'HR Reports', icon: '📈', route: '#/hr-reports' },
    { key: 'POLICIES', perm: 'HR_POLICY_CONFIG', label: 'HR Policies', icon: '⚙️', route: '#/hr-policies' }
  ],

  hashToTabMap: {
    '#/hr': 'DASHBOARD',
    '#/hr-dashboard': 'DASHBOARD',
    '#/hr-employees': 'EMPLOYEES',
    '#/hr-attendance': 'ATTENDANCE',
    '#/hr-kiosk': 'ATTENDANCE',
    '#/hr-biometrics': 'BIOMETRICS',
    '#/hr-register': 'REGISTER',
    '#/hr-shifts': 'SHIFTS',
    '#/hr-rosters': 'SHIFTS',
    '#/hr-corrections': 'CORRECTIONS',
    '#/hr-leave': 'LEAVE',
    '#/hr-overtime': 'OVERTIME',
    '#/hr-monthly-close': 'MONTH_CLOSE',
    '#/hr-separation': 'SEPARATION',
    '#/hr-reports': 'REPORTS',
    '#/hr-policies': 'POLICIES'
  },

  esc(val) {
    return String(val === undefined || val === null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  initDates() {
    const today = (window.HrEngine && window.HrEngine.getServerNow().dateStr) || '';
    if (!today) return;
    if (!this._userSelectedDate || !this.selectedDate) this.selectedDate = today;
    if (!this._userSelectedMonth || !this.selectedMonth) this.selectedMonth = today.slice(0, 7);
  },

  _syncLiveClock() {
    if (this._clockInterval) {
      clearInterval(this._clockInterval);
      this._clockInterval = null;
    }
    const updateClock = () => {
      const el = document.getElementById('hr-live-server-clock');
      if (!el) {
        if (this._clockInterval) {
          clearInterval(this._clockInterval);
          this._clockInterval = null;
        }
        return;
      }
      if (window.HrEngine) {
        el.textContent = window.HrEngine.getServerNow().localDateTime12h;
      }
    };
    if (document.getElementById('hr-live-server-clock')) {
      updateClock();
      this._clockInterval = setInterval(updateClock, 1000);
    }
  },

  render(container) {
    if (!container) container = document.getElementById('view-container');
    if (!container) return;
    this.initDates();

    const hash = (typeof window !== 'undefined' && window.location && window.location.hash) ? window.location.hash.split('?')[0] : '';
    if (this.hashToTabMap[hash]) {
      this.activeTab = this.hashToTabMap[hash];
    }

    const visibleTabs = this.tabConfig.filter(t => {
      if (!window.State || typeof window.State.hasPermission !== 'function') return true;
      return window.State.hasPermission(t.perm, 'VIEW');
    });

    if (visibleTabs.length === 0) {
      container.innerHTML = `<div class="content-card" style="padding: 36px; text-align: center;"><h3>Access Restricted</h3><p style="color:var(--text-muted);">Your role does not have access to HR sub-modules.</p></div>`;
      return;
    }

    if (!visibleTabs.some(t => t.key === this.activeTab)) {
      this.activeTab = visibleTabs[0].key;
    }

    container.innerHTML = `
      <div class="submodule-nav-wrapper hr-nav-ribbon" id="hr-submodule-nav">
        <div class="tabs-header submodule-nav-header" role="tablist" aria-label="HR Management Sub-Modules">
          ${visibleTabs.map(t => `
            <button
              type="button"
              role="tab"
              aria-selected="${this.activeTab === t.key ? 'true' : 'false'}"
              class="tab-btn submodule-tab-btn ${this.activeTab === t.key ? 'active' : ''}"
              onclick="window.HrModule.switchTab('${t.key}')"
            >
              <span>${t.icon} ${t.label}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div id="hr-module-content">${this.renderActiveTab()}</div>
    `;
    this._syncLiveClock();
  },

  switchTab(tabKey) {
    const def = this.tabConfig.find(t => t.key === tabKey);
    if (def && window.State && typeof window.State.hasPermission === 'function') {
      if (!window.State.hasPermission(def.perm, 'VIEW')) {
        window.State.showToast(`Access Restricted: Missing permission (${def.perm}) for ${def.label}.`, 'warning');
        return;
      }
    }
    if (def && def.route && window.location.hash !== def.route) {
      this.activeTab = tabKey;
      window.location.hash = def.route;
      return;
    }
    this.initDates();
    this.activeTab = tabKey;
    const content = document.getElementById('hr-module-content');
    if (content) content.innerHTML = this.renderActiveTab();
    else this.render();
    this._syncLiveClock();
  },

  refreshBody() {
    this.initDates();
    const content = document.getElementById('hr-module-content');
    if (content) content.innerHTML = this.renderActiveTab();
    else this.render();
    this._syncLiveClock();
  },

  renderActiveTab() {
    const def = this.tabConfig.find(t => t.key === this.activeTab);
    if (def && window.State && typeof window.State.hasPermission === 'function' && !window.State.hasPermission(def.perm, 'VIEW')) {
      return `
        <div class="content-card" style="padding: 48px 24px; text-align: center; max-width: 520px; margin: 40px auto; border: 1px solid var(--border-medium); border-radius: var(--radius-lg); background: var(--bg-surface);">
          <div style="font-size: 38px; margin-bottom: 12px;">🛡️</div>
          <h3 style="font-size: 18px; font-weight: 700; color: var(--text-primary); margin-bottom: 8px;">Access Restricted</h3>
          <p style="color: var(--text-muted); font-size: 13.5px; line-height: 1.5; margin-bottom: 20px;">
            Your assigned role does not have permission to view <strong>${def.label}</strong> (<code>${def.perm}</code>).
          </p>
          <button class="btn btn-primary btn-sm" onclick="window.App.navigateToFirstAuthorizedRoute()">Go to Authorized Screen</button>
        </div>
      `;
    }
    switch (this.activeTab) {
      case 'DASHBOARD': return this.renderDashboardTab();
      case 'EMPLOYEES': return this.renderEmployeesTab();
      case 'ATTENDANCE': return this.renderAttendancePunchTab();
      case 'BIOMETRICS': return window.HrBiometricUI ? window.HrBiometricUI.renderBiometricsAndGeofenceTab() : '';
      case 'REGISTER': return this.renderDailyRegisterTab();
      case 'SHIFTS': return this.renderShiftsRostersTab();
      case 'CORRECTIONS': return this.renderCorrectionsTab();
      case 'LEAVE': return this.renderLeaveTab();
      case 'OVERTIME': return this.renderOvertimeTab();
      case 'MONTH_CLOSE': return this.renderMonthlyCloseTab();
      case 'SEPARATION': return this.renderSeparationTab();
      case 'REPORTS': return this.renderReportsTab();
      case 'POLICIES': return this.renderPoliciesTab();
      default: return this.renderDashboardTab();
    }
  },

  getBranches() {
    return (window.DB && window.DB.getAll('plants')) || [];
  },

  getBranchName(plantId) {
    const p = this.getBranches().find(x => x.id === plantId || x.code === plantId);
    return p ? (p.name || p.code) : (plantId || 'All Branches');
  },

  promptRejectReason({ title = 'Reject Request', summaryHtml = '', onConfirm }) {
    this._rejectConfirmCallback = typeof onConfirm === 'function' ? onConfirm : null;
    window.State.showModal({
      title,
      maxWidth: '460px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitRejectReasonPrompt();" style="display:flex; flex-direction:column; gap:12px;">
          ${summaryHtml ? `<div style="font-size:12px; color:var(--text-secondary); padding:8px 10px; border-radius:6px; background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.22);">${summaryHtml}</div>` : ''}
          <div class="form-group">
            <label class="form-label">Rejection Reason <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <textarea id="hr-reject-reason-input" class="form-control" rows="3" required placeholder="Please specify the mandatory reason for rejecting this request..."></textarea>
            <div id="hr-reject-reason-err" style="display:none; color:#ef4444; font-size:11.5px; font-weight:600; margin-top:4px;"></div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.HrModule._rejectConfirmCallback=null; window.State.closeModal();">Cancel</button>
            <button type="submit" id="hr-confirm-reject-btn" class="btn btn-danger btn-sm">Confirm Rejection</button>
          </div>
        </form>
      `
    });
    setTimeout(() => {
      const ta = document.getElementById('hr-reject-reason-input');
      if (ta) ta.focus();
    }, 50);
  },

  submitRejectReasonPrompt() {
    const ta = document.getElementById('hr-reject-reason-input');
    const errEl = document.getElementById('hr-reject-reason-err');
    const reason = (ta ? ta.value : '').trim();
    if (!reason) {
      if (errEl) {
        errEl.textContent = 'Rejection reason is mandatory.';
        errEl.style.display = 'block';
      }
      if (ta) ta.focus();
      window.State.showToast('Rejection reason is mandatory.', 'error');
      return;
    }
    const cb = this._rejectConfirmCallback;
    this._rejectConfirmCallback = null;
    window.State.closeModal();
    if (typeof cb === 'function') cb(reason);
  },

  statusBadge(status) {
    const map = {
      PRESENT: 'badge-success',
      ON_DUTY: 'badge-info',
      WORKING: 'badge-primary',
      SHORT_HOURS: 'badge-warning',
      HALF_DAY: 'badge-warning',
      HALF_DAY_LEAVE: 'badge-warning',
      LEAVE: 'badge-subtle',
      HOLIDAY: 'badge-subtle',
      WEEKLY_OFF: 'badge-subtle',
      HOLIDAY_WORKED: 'badge-primary',
      WEEKLY_OFF_WORKED: 'badge-primary',
      MISSING_PUNCH: 'badge-danger',
      LEAVE_PUNCH_CONFLICT: 'badge-danger',
      ABSENT: 'badge-danger',
      APPROVED: 'badge-success',
      PENDING_APPROVAL: 'badge-warning',
      REJECTED: 'badge-danger',
      CANCELLED: 'badge-subtle',
      LOCKED: 'badge-success',
      REOPENED: 'badge-warning',
      Active: 'badge-success',
      'On Notice': 'badge-warning',
      Resigned: 'badge-subtle',
      Terminated: 'badge-danger',
      Inactive: 'badge-danger'
    };
    const cls = map[status] || 'badge-subtle';
    return `<span class="badge ${cls}" style="font-size: 10.5px;">${this.esc(status || '—')}</span>`;
  },

  // =========================================================================
  // TAB 1: HR DASHBOARD & MY APPROVALS
  // =========================================================================

  renderDashboardTab() {
    const today = window.HrEngine.getServerNow().dateStr;
    const emps = window.DB.getAll('hr_employees') || [];
    const activeEmps = emps.filter(e => e.status === 'Active' || e.status === 'On Notice');
    const sums = (window.DB.getAll('hr_daily_attendance') || []).filter(s => s.attendance_date === today);
    const presentCnt = sums.filter(s => ['PRESENT', 'WORKING', 'ON_DUTY', 'SHORT_HOURS', 'HOLIDAY_WORKED', 'WEEKLY_OFF_WORKED'].includes(s.status)).length;
    const lateCnt = sums.filter(s => s.is_late).length;
    const missingCnt = sums.filter(s => s.status === 'MISSING_PUNCH' || s.missing_punch).length;
    const onLeaveCnt = (window.DB.getAll('hr_leave_applications') || []).filter(lv => lv.status === 'APPROVED' && lv.from_date <= today && lv.to_date >= today).length;

    const expiringLicences = activeEmps.filter(e => e.driving_licence_no && e.licence_expiry && e.licence_expiry <= window.HrEngine.addDaysStr(today, 30));
    const pendingCorrs = (window.DB.getAll('hr_corrections') || []).filter(c => c.status === 'PENDING_APPROVAL');
    const pendingLeaves = (window.DB.getAll('hr_leave_applications') || []).filter(l => l.status === 'PENDING_APPROVAL');
    const pendingOt = (window.DB.getAll('hr_overtime_requests') || []).filter(o => o.status === 'PENDING_APPROVAL');
    const pendingOd = (window.DB.getAll('hr_onduty_requests') || []).filter(o => o.status === 'PENDING_APPROVAL');
    const notifications = (window.DB.getAll('hr_notifications') || []).slice(0, 8);
    const { emp: actingEmp } = window.HrEngine.getActingEmployee();
    const actingOpenSession = actingEmp ? window.HrEngine.getOpenSession(actingEmp.id) : { openIn: null, openBreak: null };
    const actingShift = actingEmp ? window.HrEngine.getShiftForEmployeeOnDate(actingEmp, today) : null;
    const pendingAssist = (window.DB.getAll('hr_assistance_requests') || []).filter(r => r.status === 'PENDING_SUPERVISOR_VERIFY' || r.status === 'SUPERVISOR_VERIFIED');
    const pendingFaceEnroll = (window.DB.getAll('hr_face_profiles') || []).filter(p => p.status === 'PENDING_APPROVAL');

    const kpis = [
      { label: 'Active Headcount', val: activeEmps.length, sub: `${emps.length} total profiles`, color: 'var(--primary-300)' },
      { label: 'Present / On Shift', val: presentCnt, sub: `${today}`, color: 'var(--color-success)' },
      { label: 'On Approved Leave', val: onLeaveCnt, sub: 'Today', color: 'var(--accent-300)' },
      { label: 'Late Flags Today', val: lateCnt, sub: 'Beyond grace mins', color: 'var(--color-warning)' },
      { label: 'Missing Punch / Conflicts', val: missingCnt, sub: 'Action required', color: 'var(--color-danger)' },
      { label: 'Pending Approvals', val: pendingCorrs.length + pendingLeaves.length + pendingOt.length + pendingOd.length + pendingAssist.length + pendingFaceEnroll.length, sub: 'Corr / Leave / Assist / Face', color: '#a78bfa' }
    ];

    return `
      ${actingEmp && window.HrBiometricUI ? `
        <div class="content-card" style="padding: 14px 16px; margin-bottom: 14px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
            <div style="font-size:14px; font-weight:700;">Location &amp; Face Recognition Attendance — Quick Punch</div>
            <button class="btn btn-outline btn-xs" onclick="window.HrModule.switchTab('BIOMETRICS')">🪪 Configure Geofence &amp; Face Profiles</button>
          </div>
          ${window.HrBiometricUI.renderVerifiedPunchCard(actingEmp, actingOpenSession, actingShift)}
        </div>
      ` : ''}
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; margin-bottom: 16px;">
        ${kpis.map(k => `
          <div class="content-card" style="padding: 14px 16px; margin: 0;">
            <div style="font-size: 11px; font-weight: 600; color: var(--text-muted); text-transform: uppercase;">${k.label}</div>
            <div style="font-size: 24px; font-weight: 800; color: ${k.color}; margin: 4px 0;">${k.val}</div>
            <div style="font-size: 11px; color: var(--text-secondary);">${k.sub}</div>
          </div>
        `).join('')}
      </div>

      <div style="display: grid; grid-template-columns: 1.3fr 1fr; gap: 14px; align-items: start;">
        <div class="content-card" style="margin: 0;">
          <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 16px;">
            <div class="card-title" style="font-size: 14px; font-weight: 700;">Unified Pending Approvals Inbox</div>
            <div style="display: flex; gap: 6px;">
              <button class="btn btn-primary btn-xs" onclick="window.HrModule.switchTab('ATTENDANCE')">⏱️ Quick Punch / Kiosk</button>
              <button class="btn btn-secondary btn-xs" onclick="window.HrModule.showCorrectionModal('CORRECTION')">+ Request Correction</button>
            </div>
          </div>
          <div style="padding: 12px 16px; display: flex; flex-direction: column; gap: 8px; max-height: 360px; overflow-y: auto;">
            ${pendingLeaves.length + pendingCorrs.length + pendingOt.length + pendingOd.length === 0 ? `
              <div style="padding: 24px; text-align: center; color: var(--text-muted); font-size: 12.5px;">No pending HR approvals. All workflows up to date.</div>
            ` : ''}
            ${pendingCorrs.map(c => `
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 6px; font-size: 12px;">
                <div>
                  <span class="badge badge-info">${this.esc(c.request_type)}</span>
                  <strong>${this.esc(c.employee_name)}</strong> • ${this.esc(c.attendance_date)} (${this.esc(c.category)})
                  ${c.high_risk_ot_flag ? '<span class="badge badge-danger" style="margin-left:4px;">High Risk OT+</span>' : ''}
                  ${c.delegated_note ? `<div style="font-size:10.5px; color:var(--color-warning);">${this.esc(c.delegated_note)}</div>` : ''}
                </div>
                <div style="display: flex; gap: 6px;">
                  <button class="btn btn-primary btn-xs" onclick="window.HrModule.handleApproveCorrection('${c.id}', 'APPROVE')">Approve</button>
                  <button class="btn btn-outline btn-xs" style="color: var(--color-danger);" onclick="window.HrModule.handleApproveCorrection('${c.id}', 'REJECT')">Reject</button>
                </div>
              </div>
            `).join('')}
            ${pendingLeaves.map(lv => `
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 6px; font-size: 12px;">
                <div>
                  <span class="badge badge-primary">LEAVE (${this.esc(lv.leave_code)})</span>
                  <strong>${this.esc(lv.employee_name)}</strong> • ${lv.from_date} to ${lv.to_date} (${lv.days}d)
                  ${lv.team_clash_count > 0 ? `<span class="badge badge-warning" style="margin-left:4px;">⚠ ${lv.team_clash_count} dept clash</span>` : ''}
                  ${lv.delegated_note ? `<div style="font-size:10.5px; color:var(--color-warning);">${this.esc(lv.delegated_note)}</div>` : ''}
                </div>
                <div style="display: flex; gap: 6px;">
                  <button class="btn btn-primary btn-xs" onclick="window.HrModule.handleLeaveDecision('${lv.id}', 'APPROVE')">Approve</button>
                  <button class="btn btn-outline btn-xs" style="color: var(--color-danger);" onclick="window.HrModule.handleLeaveDecision('${lv.id}', 'REJECT')">Reject</button>
                </div>
              </div>
            `).join('')}
            ${pendingOt.map(ot => `
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 6px; font-size: 12px;">
                <div>
                  <span class="badge badge-warning">OVERTIME</span>
                  <strong>${this.esc(ot.employee_name)}</strong> • ${ot.attendance_date} (${ot.requested_mins}m${ot.job_card_no ? ' • JC ' + this.esc(ot.job_card_no) : ''})
                </div>
                <div style="display: flex; gap: 6px;">
                  <button class="btn btn-primary btn-xs" onclick="window.HrModule.handleOvertimeDecision('${ot.id}', 'APPROVE')">Approve</button>
                  <button class="btn btn-outline btn-xs" style="color: var(--color-danger);" onclick="window.HrModule.handleOvertimeDecision('${ot.id}', 'REJECT')">Reject</button>
                </div>
              </div>
            `).join('')}
            ${pendingOd.map(od => `
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 6px; font-size: 12px;">
                <div>
                  <span class="badge badge-subtle">ON-DUTY</span>
                  <strong>${this.esc(od.employee_name)}</strong> • ${od.from_date} (${this.esc(od.purpose)}${od.job_card_no ? ' • ' + this.esc(od.job_card_no) : ''})
                </div>
                <div style="display: flex; gap: 6px;">
                  <button class="btn btn-primary btn-xs" onclick="window.HrModule.handleOnDutyDecision('${od.id}', 'APPROVE')">Approve</button>
                  <button class="btn btn-outline btn-xs" style="color: var(--color-danger);" onclick="window.HrModule.handleOnDutyDecision('${od.id}', 'REJECT')">Reject</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="content-card" style="margin: 0;">
          <div class="card-header" style="padding: 12px 16px;">
            <div class="card-title" style="font-size: 14px; font-weight: 700;">Alerts, Anomalies & Compliance (${notifications.length + expiringLicences.length})</div>
          </div>
          <div style="padding: 12px 16px; display: flex; flex-direction: column; gap: 8px; max-height: 360px; overflow-y: auto; font-size: 12px;">
            ${expiringLicences.map(e => `
              <div style="padding: 8px 10px; border-left: 3px solid #f59e0b; background: rgba(245,158,11,0.08); border-radius: 4px;">
                <strong>Licence Alert (${e.employee_code}):</strong> ${this.esc(e.full_name)} DL ${this.esc(e.driving_licence_no)} expires <strong>${e.licence_expiry}</strong>
              </div>
            `).join('')}
            ${notifications.length === 0 && expiringLicences.length === 0 ? `<div style="color: var(--text-muted); text-align:center; padding: 20px;">No anomaly or expiry notifications.</div>` : ''}
            ${notifications.map(n => `
              <div style="padding: 8px 10px; border-left: 3px solid ${n.severity === 'CRITICAL' || n.severity === 'HIGH' ? '#ef4444' : '#3b82f6'}; background: rgba(255,255,255,0.02); border-radius: 4px;">
                <div style="font-weight: 700;">${this.esc(n.title)}</div>
                <div style="font-size: 11px; color: var(--text-secondary);">${this.esc(n.message)}</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  },

  // =========================================================================
  // TAB 2: EMPLOYEE MASTER & LIFECYCLE (USER MASTER REPLICA)
  // =========================================================================

  renderEmployeesTab() {
    const profReqs = (window.DB.getAll('hr_profile_requests') || []).filter(r => r.status === 'PENDING_APPROVAL');
    const profBanner = profReqs.length > 0 ? `
      <div style="padding: 8px 16px; margin-bottom: 8px; background: rgba(59,130,246,0.08); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); font-size: 12px;">
        <strong>Pending Profile Change Requests (${profReqs.length}):</strong>
        ${profReqs.map(r => `<span style="margin-left:10px;">${this.esc(r.employee_name)} (${this.esc(r.field_summary)}) <button class="btn btn-primary btn-xs" onclick="window.HrModule.approveProfileRequest('${r.id}', true)">Approve</button> <button class="btn btn-outline btn-xs" onclick="window.HrModule.approveProfileRequest('${r.id}', false)">Reject</button></span>`).join('')}
      </div>
    ` : '';

    if (window.UserManagementModule && typeof window.UserManagementModule.renderUserMaster === 'function') {
      return profBanner + window.UserManagementModule.renderUserMaster({
        isEmployeeMaster: true,
        title: 'Employee Master',
        entityLabel: 'Employees',
        registerBtnText: '+ Register New Employee'
      });
    }

    return profBanner + '<div class="content-card" style="padding: 24px; text-align: center;">Loading Employee Master...</div>';
  },

  showEmployeeModal(empId = null) {
    if (empId) {
      let user = null;
      const emp = window.DB.getById('hr_employees', empId);
      if (emp) {
        user = (window.DB.getAll('users') || []).find(u => 
          (u.employee_id && (u.employee_id === emp.employee_code || u.employee_id === emp.id)) ||
          u.id === emp.user_id || u.id === emp.id
        );
      } else {
        user = window.DB.getById('users', empId);
      }
      if (user && window.UserManagementModule && typeof window.UserManagementModule.showEditUserModal === 'function') {
        window.UserManagementModule.showEditUserModal(user.id);
        return;
      }
    } else {
      if (window.UserManagementModule && typeof window.UserManagementModule.showCreateUserModal === 'function') {
        window.UserManagementModule.showCreateUserModal();
        return;
      }
    }

    const existing = empId ? window.DB.getById('hr_employees', empId) : null;
    const allEmps = window.DB.getAll('hr_employees') || [];
    const users = window.DB.getAll('users') || [];
    const shifts = window.DB.getAll('hr_shifts') || [];
    const roles = window.DB.getAll('roles') || [];
    const e = existing ? { ...existing } : {
      employee_code: `EMP-${1001 + allEmps.length}`,
      full_name: '',
      first_name: '',
      middle_name: '',
      last_name: '',
      gender: 'Male',
      mobile_number: '',
      email: '',
      specialty: '',
      plant_id: (this.getBranches()[0] || {}).id || 'PLANT-01',
      department: 'Service Workshop',
      designation: 'Workshop Technician',
      employment_type: 'Full-Time',
      status: 'Active',
      join_date: window.HrEngine.getServerNow().dateStr,
      probation_end_date: '',
      primary_role: 'ROLE-TECHNICIAN',
      reporting_manager_id: '',
      delegate_user_id: '',
      shift_id: 'SHIFT-GEN',
      weekly_off_mode: 'FIXED',
      weekly_off_days: ['Sunday'],
      ot_eligible: true,
      kiosk_pin: '1234',
      driving_licence_no: '',
      licence_expiry: '',
      test_drive_authorized: false,
      national_id_masked: '',
      privacy_consent_accepted: true
    };

    if (existing && !e.first_name && e.full_name) {
      const parts = e.full_name.trim().split(/\s+/);
      e.first_name = parts[0] || '';
      if (parts.length === 2) {
        e.last_name = parts[1] || '';
      } else if (parts.length > 2) {
        e.middle_name = parts.slice(1, -1).join(' ');
        e.last_name = parts[parts.length - 1];
      }
    }

    const footerHtml = `
      <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
        <div style="font-size: 11.5px; color: var(--text-muted); display: flex; align-items: center; gap: 8px;">
          <span>💡 Employee Master changes automatically synchronize with User Roles &amp; Security (User Master).</span>
        </div>
        <div style="display: flex; gap: 10px;">
          <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
          <button type="button" class="btn btn-primary" onclick="window.HrModule.submitEmployeeForm('${existing ? existing.id : ''}')">Save Employee Profile</button>
        </div>
      </div>
    `;

    window.State.showModal({
      title: existing ? `Edit Employee: ${this.esc(e.full_name)}` : 'Register New Employee',
      maxWidth: '96vw',
      isFullScreen: true,
      footerHtml: footerHtml,
      contentHtml: `
        <form id="hr-emp-form" onsubmit="event.preventDefault(); window.HrModule.submitEmployeeForm('${existing ? existing.id : ''}')" style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 16px;">
          <div class="form-group">
            <label class="form-label">Employee ID <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <input type="text" id="hr-emp-code" class="form-control cell-mono" value="${this.esc(e.employee_code)}" ${existing ? 'readonly' : 'required'} placeholder="e.g. EMP-1004" />
          </div>
          <div class="form-group">
            <label class="form-label">First Name <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <input type="text" id="hr-emp-firstname" class="form-control" value="${this.esc(e.first_name || '')}" placeholder="First name" required oninput="window.HrModule.autoUpdateEmpFullName()" />
          </div>
          <div class="form-group">
            <label class="form-label">Middle Name</label>
            <input type="text" id="hr-emp-middlename" class="form-control" value="${this.esc(e.middle_name || '')}" placeholder="Middle name" oninput="window.HrModule.autoUpdateEmpFullName()" />
          </div>
          <div class="form-group">
            <label class="form-label">Last Name <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <input type="text" id="hr-emp-lastname" class="form-control" value="${this.esc(e.last_name || '')}" placeholder="Last name" required oninput="window.HrModule.autoUpdateEmpFullName()" />
          </div>
          <div class="form-group">
            <label class="form-label">Employee Name <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <input type="text" id="hr-emp-name" class="form-control" value="${this.esc(e.full_name)}" placeholder="Employee name" required />
          </div>
          <div class="form-group">
            <label class="form-label">User Type <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <select id="hr-emp-usertype" class="form-control" required>
              ${['Employee', 'Admin', 'Technician', 'Supervisor', 'Manager', 'Other'].map(t => `<option value="${t}" ${(e.user_type || 'Employee') === t ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Email ID <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <input type="email" id="hr-emp-email" class="form-control" value="${this.esc(e.email || '')}" placeholder="name@stockiq.com" required />
          </div>
          <div class="form-group">
            <label class="form-label">Mobile (10 digits) <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <input type="tel" id="hr-emp-mobile" class="form-control cell-mono" value="${this.esc(e.mobile_number)}" maxlength="10" placeholder="98XXXXXXXX" required oninput="this.value = this.value.replace(/\\D/g, '').slice(0, 10)" />
          </div>
          <div class="form-group">
            <label class="form-label">Specialty / Domain</label>
            <input type="text" id="hr-emp-specialty" class="form-control" value="${this.esc(e.specialty || '')}" placeholder="e.g. Engine Diagnostics, Transmission, MIS" />
          </div>
          <div class="form-group">
            <label class="form-label">Gender (Leave Eligibility)</label>
            <select id="hr-emp-gender" class="form-control">
              <option value="Male" ${e.gender === 'Male' ? 'selected' : ''}>Male</option>
              <option value="Female" ${e.gender === 'Female' ? 'selected' : ''}>Female</option>
              <option value="Other" ${e.gender === 'Other' ? 'selected' : ''}>Other</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Employment Type</label>
            <select id="hr-emp-type" class="form-control">
              ${['Full-Time', 'Part-Time', 'Contract', 'Apprentice', 'Trainee', 'Helper', 'Daily-Wage', 'Intern', 'Probationary'].map(t => `<option value="${t}" ${e.employment_type === t ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Branch / Facility</label>
            <select id="hr-emp-plant" class="form-control">
              ${this.getBranches().map(b => `<option value="${b.id}" ${e.plant_id === b.id ? 'selected' : ''}>${this.esc(b.name || b.code)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Department</label>
            <input type="text" id="hr-emp-dept" class="form-control" value="${this.esc(e.department)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Designation</label>
            <input type="text" id="hr-emp-desig" class="form-control" value="${this.esc(e.designation)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Join Date <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <input type="date" id="hr-emp-join" class="form-control" value="${e.join_date || ''}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Probation End Date</label>
            <input type="date" id="hr-emp-prob" class="form-control" value="${e.probation_end_date || ''}" />
          </div>
          <div class="form-group">
            <label class="form-label">Lifecycle Status</label>
            <select id="hr-emp-status" class="form-control">
              ${['Active', 'On Notice', 'Resigned', 'Terminated', 'Inactive'].map(s => `<option value="${s}" ${e.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Reporting Manager</label>
            <select id="hr-emp-mgr" class="form-control">
              <option value="">-- Top Level / None --</option>
              ${allEmps.filter(x => !existing || x.id !== existing.id).map(m => `<option value="${m.id}" ${e.reporting_manager_id === m.id ? 'selected' : ''}>${this.esc(m.full_name)} (${this.esc(m.employee_code)})</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Leave / Absence Delegate</label>
            <select id="hr-emp-delegate" class="form-control">
              <option value="">-- Auto Resolve Chain --</option>
              ${allEmps.filter(x => !existing || x.id !== existing.id).map(m => `<option value="${m.id}" ${e.delegate_user_id === m.id ? 'selected' : ''}>${this.esc(m.full_name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Linked User Master Account</label>
            <select id="hr-emp-user" class="form-control">
              ${!existing ? `<option value="AUTO" selected>✨ Auto-Create & Link User Master Account (Recommended)</option>` : ''}
              <option value="" ${existing && !e.user_id ? 'selected' : ''}>-- No Login (Kiosk PIN Only) --</option>
              ${existing && !e.user_id ? `<option value="AUTO">✨ Auto-Create & Link User Master Account</option>` : ''}
              ${users.map(u => `<option value="${u.id}" ${e.user_id === u.id ? 'selected' : ''}>${this.esc(u.full_name || u.username)} (${this.esc(u.id)})</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Unified Role</label>
            <select id="hr-emp-role" class="form-control">
              ${roles.map(r => `<option value="${r.id}" ${e.primary_role === r.id ? 'selected' : ''}>${this.esc(r.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Default Shift</label>
            <select id="hr-emp-shift" class="form-control">
              ${shifts.filter((s, i, a) => a.findIndex(x => (x.base_shift_id || x.id) === (s.base_shift_id || s.id)) === i).map(s => `<option value="${s.id}" ${e.shift_id === s.id ? 'selected' : ''}>${this.esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Weekly Off Mode & Day</label>
            <div style="display:flex; gap:6px;">
              <select id="hr-emp-womode" class="form-control" style="flex:1;">
                <option value="FIXED" ${e.weekly_off_mode === 'FIXED' ? 'selected' : ''}>Fixed</option>
                <option value="ROTATING" ${e.weekly_off_mode === 'ROTATING' ? 'selected' : ''}>Rotating</option>
                <option value="ALTERNATE_SAT" ${e.weekly_off_mode === 'ALTERNATE_SAT' ? 'selected' : ''}>Alt Sat + Sun</option>
              </select>
              <select id="hr-emp-woday" class="form-control" style="flex:1;">
                ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(d => `<option value="${d}" ${(e.weekly_off_days || ['Sunday']).includes(d) ? 'selected' : ''}>${d}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Kiosk Punch PIN (4-6 digits)</label>
            <input type="text" id="hr-emp-pin" class="form-control cell-mono" value="${this.esc(e.kiosk_pin || '1234')}" maxlength="6" />
          </div>
          <div class="form-group">
            <label class="form-label">Driving Licence # (GAR-05)</label>
            <input type="text" id="hr-emp-dl" class="form-control cell-mono" value="${this.esc(e.driving_licence_no || '')}" placeholder="e.g. MH14-DL-202601" />
          </div>
          <div class="form-group">
            <label class="form-label">Licence Expiry Date</label>
            <input type="date" id="hr-emp-dlexp" class="form-control" value="${e.licence_expiry || ''}" />
          </div>
          <div class="form-group">
            <label class="form-label">ID Number (Stored Masked)</label>
            <input type="text" id="hr-emp-natid" class="form-control cell-mono" value="${this.esc(e.national_id_masked || '')}" placeholder="Last 4 digits shown only" />
          </div>
          <div class="form-group" style="grid-column: span 3; display:flex; align-items:center; gap: 24px; padding: 10px 14px; background: rgba(255,255,255,0.02); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); margin-top: 4px;">
            <label style="display:flex; align-items:center; gap:8px; font-size: 12.5px; cursor: pointer; margin: 0;">
              <input type="checkbox" id="hr-emp-ot" ${e.ot_eligible !== false ? 'checked' : ''} /> Overtime Eligible
            </label>
            <label style="display:flex; align-items:center; gap:8px; font-size: 12.5px; cursor: pointer; margin: 0;">
              <input type="checkbox" id="hr-emp-td" ${e.test_drive_authorized ? 'checked' : ''} /> Authorized for Vehicle Pickup / Test Drive
            </label>
          </div>
        </form>
      `
    });
  },

  autoUpdateEmpFullName() {
    const first = (document.getElementById('hr-emp-firstname')?.value || '').trim();
    const middle = (document.getElementById('hr-emp-middlename')?.value || '').trim();
    const last = (document.getElementById('hr-emp-lastname')?.value || '').trim();
    const fullNameEl = document.getElementById('hr-emp-name');
    if (fullNameEl) {
      fullNameEl.value = `${first} ${middle ? middle + ' ' : ''}${last}`.trim();
    }
  },

  submitEmployeeForm(editId) {
    try {
      const rawId = document.getElementById('hr-emp-natid')?.value.trim() || '';
      const maskedId = rawId ? (rawId.includes('XXXX') ? rawId : `XXXX-XXXX-${rawId.slice(-4)}`) : '';
      const firstName = document.getElementById('hr-emp-firstname')?.value.trim() || '';
      const middleName = document.getElementById('hr-emp-middlename')?.value.trim() || '';
      const lastName = document.getElementById('hr-emp-lastname')?.value.trim() || '';
      const fullName = document.getElementById('hr-emp-name')?.value.trim() || `${firstName} ${middleName ? middleName + ' ' : ''}${lastName}`.trim();
      const email = document.getElementById('hr-emp-email')?.value.trim() || '';
      const specialty = document.getElementById('hr-emp-specialty')?.value.trim() || '';

      if (!email) {
        throw new Error('Email ID is mandatory.');
      }

      const payload = {
        id: editId || undefined,
        employee_code: document.getElementById('hr-emp-code')?.value.trim(),
        first_name: firstName,
        middle_name: middleName,
        last_name: lastName,
        full_name: fullName,
        user_type: document.getElementById('hr-emp-usertype')?.value || 'Employee',
        email: email,
        specialty: specialty,
        mobile_number: document.getElementById('hr-emp-mobile')?.value.trim(),
        gender: document.getElementById('hr-emp-gender')?.value || 'Male',
        employment_type: document.getElementById('hr-emp-type')?.value || 'Full-Time',
        plant_id: document.getElementById('hr-emp-plant')?.value || '',
        department: document.getElementById('hr-emp-dept')?.value.trim(),
        designation: document.getElementById('hr-emp-desig')?.value.trim(),
        join_date: document.getElementById('hr-emp-join')?.value,
        probation_end_date: document.getElementById('hr-emp-prob')?.value || '',
        status: document.getElementById('hr-emp-status')?.value || 'Active',
        reporting_manager_id: document.getElementById('hr-emp-mgr')?.value || '',
        delegate_user_id: document.getElementById('hr-emp-delegate')?.value || '',
        user_id: document.getElementById('hr-emp-user')?.value || '',
        primary_role: document.getElementById('hr-emp-role')?.value || 'ROLE-TECHNICIAN',
        shift_id: document.getElementById('hr-emp-shift')?.value || 'SHIFT-GEN',
        weekly_off_mode: document.getElementById('hr-emp-womode')?.value || 'FIXED',
        weekly_off_days: [document.getElementById('hr-emp-woday')?.value || 'Sunday'],
        kiosk_pin: document.getElementById('hr-emp-pin')?.value.trim() || '1234',
        driving_licence_no: document.getElementById('hr-emp-dl')?.value.trim() || '',
        licence_expiry: document.getElementById('hr-emp-dlexp')?.value || '',
        national_id_masked: maskedId,
        ot_eligible: Boolean(document.getElementById('hr-emp-ot')?.checked),
        test_drive_authorized: Boolean(document.getElementById('hr-emp-td')?.checked)
      };
      const savedEmp = window.HrEngine.saveEmployee(payload);
      window.State.closeModal();
      window.State.showToast(`Employee "${payload.full_name}" saved successfully.`, 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  formatDocFileSize(bytes) {
    if (!bytes || isNaN(bytes)) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let size = Number(bytes);
    let u = 0;
    while (size >= 1024 && u < units.length - 1) {
      size /= 1024;
      u++;
    }
    return `${size.toFixed(size >= 10 || u === 0 ? 0 : 1)} ${units[u]}`;
  },

  getDocTypeBadge(type) {
    const t = String(type || '').trim();
    switch (t) {
      case 'Aadhaar Card':
        return `<span style="background:#e0e7ff; color:#3730a3; font-weight:600; padding:2px 8px; border-radius:4px; font-size:11px; display:inline-flex; align-items:center; gap:4px;">🪪 Aadhaar Card</span>`;
      case 'PAN Card':
        return `<span style="background:#fef3c7; color:#92400e; font-weight:600; padding:2px 8px; border-radius:4px; font-size:11px; display:inline-flex; align-items:center; gap:4px;">💳 PAN Card</span>`;
      case 'Driving Licence':
        return `<span style="background:#dcfce7; color:#166534; font-weight:600; padding:2px 8px; border-radius:4px; font-size:11px; display:inline-flex; align-items:center; gap:4px;">🚗 Driving Licence</span>`;
      case 'Voter ID Card':
        return `<span style="background:#ffedd5; color:#9a3412; font-weight:600; padding:2px 8px; border-radius:4px; font-size:11px; display:inline-flex; align-items:center; gap:4px;">🗳️ Voter ID</span>`;
      case 'Passport':
        return `<span style="background:#fae8ff; color:#86198f; font-weight:600; padding:2px 8px; border-radius:4px; font-size:11px; display:inline-flex; align-items:center; gap:4px;">🛂 Passport</span>`;
      case 'Bank Passbook / Cancelled Cheque':
        return `<span style="background:#ccfbf1; color:#115e59; font-weight:600; padding:2px 8px; border-radius:4px; font-size:11px; display:inline-flex; align-items:center; gap:4px;">🏦 Bank Passbook</span>`;
      case 'Medical Fitness Certificate':
      case 'Medical Certificate':
        return `<span style="background:#e0f2fe; color:#0369a1; font-weight:600; padding:2px 8px; border-radius:4px; font-size:11px; display:inline-flex; align-items:center; gap:4px;">🩺 Medical Cert</span>`;
      case 'Trade / Technical Certificate':
      case 'Trade Certificate':
        return `<span style="background:#fef9c3; color:#854d0e; font-weight:600; padding:2px 8px; border-radius:4px; font-size:11px; display:inline-flex; align-items:center; gap:4px;">📜 Trade Cert</span>`;
      default:
        return `<span style="background:#f3f4f6; color:#374151; font-weight:600; padding:2px 8px; border-radius:4px; font-size:11px; display:inline-flex; align-items:center; gap:4px;">📁 ${this.esc(t || 'Document')}</span>`;
    }
  },

  onDocTypeChange() {
    const type = document.getElementById('hr-doc-type')?.value;
    const refInput = document.getElementById('hr-doc-ref');
    if (!refInput) return;
    if (type === 'Aadhaar Card') {
      refInput.placeholder = 'Aadhaar Number (e.g. 1234 5678 9012 or last 4 digits)';
    } else if (type === 'PAN Card') {
      refInput.placeholder = 'PAN Number (e.g. ABCDE1234F)';
    } else if (type === 'Driving Licence') {
      refInput.placeholder = 'Licence No (e.g. MH14-DL-202002)';
    } else if (type === 'Passport') {
      refInput.placeholder = 'Passport Number (e.g. Z1234567)';
    } else if (type === 'Voter ID Card') {
      refInput.placeholder = 'EPIC / Voter ID Number';
    } else {
      refInput.placeholder = 'Document reference / remarks (optional)...';
    }
  },

  onDocumentFileSelected(input) {
    const file = input.files && input.files[0];
    const errBox = document.getElementById('hr-doc-error');
    const fileInfo = document.getElementById('hr-doc-file-info');

    if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }
    this._selectedDocFile = null;

    if (!file) {
      if (fileInfo) fileInfo.innerHTML = `<span style="color: var(--text-muted); font-size: 11px;">No file chosen</span>`;
      return;
    }

    // Format validation: JPEG, PNG, PDF
    const ext = (file.name || '').split('.').pop().toLowerCase();
    const allowedExts = ['jpg', 'jpeg', 'png', 'pdf'];
    const allowedMimes = ['image/jpeg', 'image/png', 'application/pdf'];
    const mime = (file.type || '').toLowerCase();

    const isExtValid = allowedExts.includes(ext);
    const isMimeValid = !mime || allowedMimes.includes(mime) || mime === 'application/octet-stream';

    if (!isExtValid || (!allowedMimes.includes(mime) && mime && mime !== 'application/octet-stream')) {
      const msg = `Invalid file format "${file.name}". Only JPEG, PNG, and PDF files are allowed.`;
      if (errBox) { errBox.style.display = 'block'; errBox.textContent = msg; }
      if (fileInfo) fileInfo.innerHTML = `<span style="color: var(--danger-color); font-size: 11px;">⚠️ Invalid format (.${this.esc(ext)})</span>`;
      input.value = '';
      window.State.showToast(msg, 'error');
      return;
    }

    // Size validation: Max 5 MB = 5 * 1024 * 1024 bytes
    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      const msg = `File size (${sizeMb} MB) exceeds maximum allowed limit of 5 MB. Please select a smaller file.`;
      if (errBox) { errBox.style.display = 'block'; errBox.textContent = msg; }
      if (fileInfo) fileInfo.innerHTML = `<span style="color: var(--danger-color); font-size: 11px;">⚠️ File exceeds 5 MB (${sizeMb} MB)</span>`;
      input.value = '';
      window.State.showToast(msg, 'error');
      return;
    }

    if (file.size === 0) {
      const msg = 'Selected file is empty (0 bytes).';
      if (errBox) { errBox.style.display = 'block'; errBox.textContent = msg; }
      if (fileInfo) fileInfo.innerHTML = `<span style="color: var(--danger-color); font-size: 11px;">⚠️ Empty file</span>`;
      input.value = '';
      return;
    }

    this._selectedDocFile = file;
    const isPdf = ext === 'pdf';
    const icon = isPdf ? '📄' : '🖼️';
    const badgeColor = isPdf ? '#fee2e2; color:#991b1b' : '#e0f2fe; color:#0369a1';

    if (fileInfo) {
      fileInfo.innerHTML = `
        <div style="display:inline-flex; align-items:center; gap:8px; background:var(--bg-card); border:1px solid var(--border-subtle); padding:4px 8px; border-radius:6px; max-width:100%;">
          <span style="font-size:14px;">${icon}</span>
          <span style="font-weight:600; font-size:12px; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${this.esc(file.name)}">${this.esc(file.name)}</span>
          <span style="background:${badgeColor}; font-size:10px; font-weight:700; padding:1px 5px; border-radius:3px;">${ext.toUpperCase()}</span>
          <span style="font-size:11px; color:var(--text-muted);">${this.formatDocFileSize(file.size)}</span>
          <button type="button" onclick="window.HrModule.clearSelectedDocumentFile()" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:13px; padding:0 2px;" title="Remove file">&times;</button>
        </div>
      `;
    }
  },

  clearSelectedDocumentFile() {
    this._selectedDocFile = null;
    const input = document.getElementById('hr-doc-file');
    if (input) input.value = '';
    const fileInfo = document.getElementById('hr-doc-file-info');
    if (fileInfo) fileInfo.innerHTML = `<span style="color: var(--text-muted); font-size: 11px;">No file chosen</span>`;
    const errBox = document.getElementById('hr-doc-error');
    if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }
  },

  showProtectedDocumentsModal(empId) {
    let emp = window.DB.getById('hr_employees', empId);
    if (!emp) {
      const emps = window.DB.getAll('hr_employees') || [];
      emp = emps.find(e => e.id === empId || e.user_id === empId || e.employee_code === empId);
    }
    if (!emp) {
      const u = window.DB.getById('users', empId);
      if (u) {
        emp = {
          id: u.employee_id || u.id,
          employee_code: u.employee_id || u.id,
          user_id: u.id,
          full_name: u.full_name || u.display_name || u.username,
          first_name: u.first_name || '',
          middle_name: u.middle_name || '',
          last_name: u.last_name || '',
          mobile_number: u.mobile_number || u.phone || '',
          email: u.email || '',
          plant_id: u.plant_id || 'PLANT-01',
          designation: u.designation || 'Staff',
          department: u.department || 'Operations',
          driving_licence_no: u.driving_licence_no || '',
          licence_expiry: u.licence_expiry || '',
          national_id_masked: u.national_id_masked || '',
          documents: Array.isArray(u.documents) ? u.documents : [],
          status: u.status === 'ACTIVE' ? 'Active' : 'Inactive'
        };
        window.DB.upsert('hr_employees', emp);
      }
    }
    if (!emp) return;
    const { user } = window.HrEngine.getActingEmployee();
    const check = window.HrEngine.canViewEmployeeDocuments(user, emp);
    if (!check.allowed) {
      window.DB.logAudit('HR_DOC_ACCESS_DENIED', 'HR_PRIVACY', empId, `Blocked document access by ${user ? user.username : 'Unknown'}: ${check.reason}`);
      window.State.showToast(check.reason, 'error');
      return;
    }

    window.DB.insert('hr_doc_access_logs', {
      id: `DOCLOG-${Date.now().toString(36)}`,
      employee_id: emp.id,
      viewed_by: user.full_name || user.username,
      viewed_at: window.HrEngine.getServerNow().iso
    });
    window.DB.logAudit('HR_DOC_VIEWED', 'HR_PRIVACY', emp.id, `Sensitive documents viewed for ${emp.full_name} by ${user.full_name || user.username}.`);

    const docs = Array.isArray(emp.documents) ? emp.documents : [];
    this._selectedDocFile = null;

    window.State.showModal({
      title: `Sensitive HR Documents: ${this.esc(emp.full_name)} (Audited Access)`,
      maxWidth: '680px',
      contentHtml: `
        <!-- Employee Header Summary -->
        <div style="background: var(--bg-hover, #f8fafc); border: 1px solid var(--border-subtle); border-radius: 6px; padding: 10px 14px; margin-bottom: 12px; font-size: 12px; display:flex; flex-wrap:wrap; gap:16px; align-items:center;">
          <div>
            <span style="color:var(--text-secondary);">Masked National ID:</span>
            <strong class="cell-mono" style="color:var(--text-primary); margin-left:4px;">${this.esc(emp.national_id_masked || 'Not Uploaded')}</strong>
          </div>
          <div>
            <span style="color:var(--text-secondary);">Driving Licence:</span>
            <strong class="cell-mono" style="color:var(--text-primary); margin-left:4px;">${this.esc(emp.driving_licence_no || '—')}</strong>
            <span style="color:var(--text-muted); font-size:11px;">(Exp: ${this.esc(emp.licence_expiry || '—')})</span>
          </div>
          ${emp.pan_masked ? `
          <div>
            <span style="color:var(--text-secondary);">PAN:</span>
            <strong class="cell-mono" style="color:var(--text-primary); margin-left:4px;">${this.esc(emp.pan_masked)}</strong>
          </div>
          ` : ''}
          <div style="margin-left:auto; font-size:11px; color:#059669; display:inline-flex; align-items:center; gap:4px;">
            <span>🛡️ Audited & Encrypted</span>
          </div>
        </div>

        <!-- Document List Area -->
        <div style="margin-bottom: 14px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 6px;">
            <span style="font-weight:600; font-size:12px; color:var(--text-secondary);">UPLOADED DOCUMENTS (${docs.length})</span>
            <span style="font-size:11px; color:var(--text-muted);">Access strictly logged for HR compliance</span>
          </div>
          <div style="border: 1px solid var(--border-subtle); border-radius: 6px; max-height: 240px; overflow-y: auto; background: var(--bg-card);">
            ${docs.length === 0 ? `
              <div style="color: var(--text-muted); text-align: center; padding: 24px 16px;">
                <div style="font-size: 28px; margin-bottom: 6px;">📁</div>
                <div style="font-weight:500;">No documents uploaded yet.</div>
                <div style="font-size:11px; margin-top:2px;">Upload Aadhaar Card, PAN Card, Driving Licence, or other certificates below.</div>
              </div>
            ` : docs.map((d, idx) => {
              const docId = d.id || `idx-${idx}`;
              const isPdf = (d.file_type === 'application/pdf') || (d.file_name && d.file_name.toLowerCase().endsWith('.pdf'));
              const fileIcon = isPdf ? '📄' : '🖼️';
              const sizeLabel = this.formatDocFileSize(d.file_size);
              const dateStr = window.HrEngine.toLocalDateStr ? window.HrEngine.toLocalDateStr(d.uploaded_at) : (d.uploaded_at ? String(d.uploaded_at).slice(0, 10) : '—');
              return `
                <div style="display:flex; align-items:center; justify-content:space-between; padding: 10px 14px; border-bottom: 1px solid var(--border-subtle); gap:12px; transition: background 0.15s;">
                  <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
                    <span style="font-size: 22px; flex-shrink:0;">${fileIcon}</span>
                    <div style="min-width:0;">
                      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        ${this.getDocTypeBadge(d.doc_type)}
                        <span style="font-weight:600; font-size:12px; color:var(--text-primary); text-overflow:ellipsis; overflow:hidden; white-space:nowrap;" title="${this.esc(d.file_name)}">${this.esc(d.file_name)}</span>
                        ${d.doc_ref ? `<span class="cell-mono" style="font-size:11px; color:var(--text-muted); background:var(--bg-hover); padding:1px 5px; border-radius:3px;">Ref: ${this.esc(d.doc_ref)}</span>` : ''}
                      </div>
                      <div style="font-size:11px; color:var(--text-muted); margin-top:2px; display:flex; gap:12px; align-items:center;">
                        <span>Size: <strong style="color:var(--text-secondary);">${sizeLabel}</strong></span>
                        <span>&bull;</span>
                        <span>Uploaded: ${this.esc(dateStr)}</span>
                        ${d.uploaded_by ? `<span>by ${this.esc(d.uploaded_by)}</span>` : ''}
                      </div>
                    </div>
                  </div>
                  <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                    <button type="button" class="btn btn-outline btn-xs" onclick="window.HrModule.previewEmployeeDocument('${emp.id}', '${docId}')" title="Preview document" style="display:inline-flex; align-items:center; gap:4px;">
                      👁️ View
                    </button>
                    <button type="button" class="btn btn-outline btn-xs" onclick="window.HrModule.downloadEmployeeDocument('${emp.id}', '${docId}')" title="Download original document" style="display:inline-flex; align-items:center; gap:4px;">
                      ⬇️ Download
                    </button>
                    <button type="button" class="btn btn-outline btn-xs" onclick="window.HrModule.deleteEmployeeDocument('${emp.id}', '${docId}')" title="Delete document" style="color:var(--danger-color); display:inline-flex; align-items:center; gap:4px;">
                      🗑️
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Upload Form Section -->
        <div style="background: var(--bg-hover, #f8fafc); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 14px;">
          <div style="font-size: 12px; font-weight: 600; color: var(--text-primary); margin-bottom: 10px; display:flex; align-items:center; justify-content:space-between;">
            <span>📤 Upload New Document</span>
            <span style="font-weight:400; font-size:11px; color:var(--text-muted);">Allowed: <strong style="color:var(--text-secondary);">JPEG, PNG, PDF</strong> &bull; Max: <strong style="color:var(--text-secondary);">5 MB</strong></span>
          </div>

          <form id="hr-doc-upload-form" onsubmit="event.preventDefault(); window.HrModule.addEmployeeDocument('${emp.id}')">
            <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px; margin-bottom: 10px;">
              <div>
                <label class="form-label" style="font-size:11px; margin-bottom:3px; display:block;">Document Type *</label>
                <select id="hr-doc-type" class="form-control form-control-sm" onchange="window.HrModule.onDocTypeChange()" required>
                  <option value="Aadhaar Card">Aadhaar Card (National ID)</option>
                  <option value="PAN Card">PAN Card</option>
                  <option value="Driving Licence">Driving Licence</option>
                  <option value="Voter ID Card">Voter ID Card</option>
                  <option value="Passport">Passport</option>
                  <option value="Bank Passbook / Cancelled Cheque">Bank Passbook / Cancelled Cheque</option>
                  <option value="Medical Certificate">Medical Certificate</option>
                  <option value="Trade Certificate">Trade / Skill Certificate</option>
                  <option value="Other Compliance Document">Other Compliance Document</option>
                </select>
              </div>
              <div>
                <label class="form-label" style="font-size:11px; margin-bottom:3px; display:block;">Document Number / Reference</label>
                <input type="text" id="hr-doc-ref" class="form-control form-control-sm" placeholder="Aadhaar Number (e.g. 1234 5678 9012 or last 4 digits)" />
              </div>
            </div>

            <!-- File Upload Input Area -->
            <div style="border: 1px dashed var(--border-subtle); border-radius: 6px; padding: 10px 14px; background: var(--bg-card); display:flex; align-items:center; justify-content:space-between; gap:12px;">
              <input type="file" id="hr-doc-file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" style="display:none;" onchange="window.HrModule.onDocumentFileSelected(this)" />
              <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
                <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('hr-doc-file').click()" style="display:inline-flex; align-items:center; gap:6px; flex-shrink:0;">
                  📁 Choose File
                </button>
                <div id="hr-doc-file-info" style="min-width:0; flex:1;">
                  <span style="color: var(--text-muted); font-size: 11px;">No file chosen</span>
                </div>
              </div>
              <button type="submit" id="hr-doc-upload-btn" class="btn btn-primary btn-sm" style="display:inline-flex; align-items:center; gap:6px; flex-shrink:0;">
                <i class="fas fa-upload"></i> Upload & Attach
              </button>
            </div>

            <div id="hr-doc-error" style="display:none; color: #dc2626; background: #fef2f2; border: 1px solid #fecaca; border-radius: 4px; padding: 6px 10px; font-size: 12px; margin-top: 8px;"></div>
          </form>
        </div>
      `
    });
  },

  async addEmployeeDocument(empId) {
    const emp = window.DB.getById('hr_employees', empId);
    if (!emp) return;
    const { user } = window.HrEngine.getActingEmployee();

    const fileInput = document.getElementById('hr-doc-file');
    const file = (fileInput && fileInput.files && fileInput.files[0]) || this._selectedDocFile;
    const errBox = document.getElementById('hr-doc-error');
    const uploadBtn = document.getElementById('hr-doc-upload-btn');

    if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }

    if (!file) {
      const msg = 'Please choose a document file (JPEG, PNG, or PDF) to upload.';
      if (errBox) { errBox.style.display = 'block'; errBox.textContent = msg; }
      window.State.showToast(msg, 'warning');
      return;
    }

    // Format check: JPEG, PNG, PDF
    const ext = (file.name || '').split('.').pop().toLowerCase();
    const allowedExts = ['jpg', 'jpeg', 'png', 'pdf'];
    const allowedMimes = ['image/jpeg', 'image/png', 'application/pdf'];
    const mime = (file.type || '').toLowerCase();

    if (!allowedExts.includes(ext) || (!allowedMimes.includes(mime) && mime && mime !== 'application/octet-stream')) {
      const msg = `Invalid file format "${file.name}". Only JPEG, PNG, and PDF files are allowed.`;
      if (errBox) { errBox.style.display = 'block'; errBox.textContent = msg; }
      window.State.showToast(msg, 'error');
      return;
    }

    // Size check: Max 5 MB
    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      const msg = `File size (${sizeMb} MB) exceeds maximum allowed limit of 5 MB.`;
      if (errBox) { errBox.style.display = 'block'; errBox.textContent = msg; }
      window.State.showToast(msg, 'error');
      return;
    }

    const docType = document.getElementById('hr-doc-type')?.value || 'Aadhaar Card';
    const docRef = document.getElementById('hr-doc-ref')?.value.trim() || '';

    if (uploadBtn) {
      uploadBtn.disabled = true;
      uploadBtn.innerHTML = '⏳ Uploading...';
    }

    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Failed to read file from disk.'));
        reader.readAsDataURL(file);
      });

      let docRecord = null;

      // Try uploading to authoritative backend API
      try {
        const res = await fetch('/api/hr/documents/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employee_id: emp.id,
            doc_type: docType,
            doc_ref: docRef,
            file_name: file.name,
            file_type: file.type || (ext === 'pdf' ? 'application/pdf' : (ext === 'png' ? 'image/png' : 'image/jpeg')),
            file_size: file.size,
            file_data: dataUrl,
            uploaded_by: user.full_name || user.username || 'Admin'
          })
        });
        if (res.ok) {
          const json = await res.json();
          if (json && json.doc) {
            docRecord = json.doc;
          }
        }
      } catch (netErr) {
        console.warn('[HR Doc Upload] Backend upload fallback to offline store:', netErr.message);
      }

      if (!docRecord) {
        docRecord = {
          id: `DOC-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          employee_id: emp.id,
          doc_type: docType,
          doc_ref: docRef,
          file_name: file.name,
          file_type: file.type || (ext === 'pdf' ? 'application/pdf' : (ext === 'png' ? 'image/png' : 'image/jpeg')),
          file_size: file.size,
          file_url: dataUrl,
          uploaded_at: window.HrEngine.getServerNow().iso,
          uploaded_by: user.full_name || user.username || 'Admin'
        };
      }

      // Cache dataUrl in memory for zero-latency preview
      if (this._fileBlobCache && docRecord.id) {
        this._fileBlobCache.set(docRecord.id, dataUrl);
      }

      const docs = Array.isArray(emp.documents) ? [...emp.documents] : [];
      docs.unshift(docRecord);

      const updates = { documents: docs };

      // Dynamic field updates for Aadhaar / PAN / DL
      if (docType === 'Aadhaar Card' && docRef) {
        const cleanRef = docRef.replace(/\s+/g, '');
        updates.national_id_masked = cleanRef.length >= 4 ? `XXXX-XXXX-${cleanRef.slice(-4)}` : docRef;
      } else if (docType === 'PAN Card' && docRef) {
        updates.pan_masked = docRef;
      } else if (docType === 'Driving Licence' && docRef && !emp.driving_licence_no) {
        updates.driving_licence_no = docRef;
      }

      window.DB.update('hr_employees', emp.id, updates);

      if (emp.user_id) {
        window.DB.update('users', emp.user_id, updates);
        if (typeof window.DB.syncUserToBackend === 'function') {
          try {
            const u = window.DB.getById('users', emp.user_id);
            if (u) window.DB.syncUserToBackend(u, 'PUT');
          } catch (_) {}
        }
      }
      if (window.UserManagementModule && typeof window.UserManagementModule.renderUsers === 'function') {
        window.UserManagementModule.renderUsers();
      }

      window.DB.logAudit(
        'HR_DOC_UPLOADED',
        'HR_PRIVACY',
        emp.id,
        `Uploaded ${docType}: "${file.name}" (${this.formatDocFileSize(file.size)}) for ${emp.full_name} by ${user.full_name || user.username}.`
      );

      this._selectedDocFile = null;
      window.State.showToast(`Document "${file.name}" uploaded successfully.`, 'success');
      this.showProtectedDocumentsModal(empId);
    } catch (err) {
      console.error('[HR Doc Upload Error]', err);
      if (errBox) { errBox.style.display = 'block'; errBox.textContent = err.message; }
      window.State.showToast(err.message, 'error');
      if (uploadBtn) {
        uploadBtn.disabled = false;
        uploadBtn.innerHTML = '<i class="fas fa-upload"></i> Upload & Attach';
      }
    }
  },

  previewEmployeeDocument(empId, docId) {
    const emp = window.DB.getById('hr_employees', empId);
    if (!emp) return;
    const { user } = window.HrEngine.getActingEmployee();
    const docs = Array.isArray(emp.documents) ? emp.documents : [];
    const doc = docs.find((d, idx) => d.id === docId || `idx-${idx}` === docId);
    if (!doc) {
      window.State.showToast('Document not found.', 'error');
      return;
    }

    window.DB.logAudit('HR_DOC_VIEWED', 'HR_PRIVACY', emp.id, `Previewed document "${doc.file_name}" (${doc.doc_type}) for ${emp.full_name} by ${user.full_name || user.username}.`);

    const cached = this._fileBlobCache && this._fileBlobCache.get(doc.id);
    const fileSrc = cached || doc.file_url || doc.file_data;

    const isPdf = (doc.file_type === 'application/pdf') || (doc.file_name && doc.file_name.toLowerCase().endsWith('.pdf'));

    if (isPdf) {
      window.State.showModal({
        title: `PDF Preview: ${this.esc(doc.file_name)} (${this.esc(doc.doc_type)})`,
        maxWidth: '820px',
        contentHtml: `
          <div style="margin-bottom: 10px; display:flex; justify-content:space-between; align-items:center; font-size:12px;">
            <div>
              <strong>${this.esc(doc.doc_type)}</strong> &bull; ${this.esc(doc.file_name)} (${this.formatDocFileSize(doc.file_size)})
            </div>
            <div style="display:flex; gap:8px;">
              <a href="${fileSrc}" target="_blank" download="${this.esc(doc.file_name)}" class="btn btn-outline btn-xs" style="display:inline-flex; align-items:center; gap:4px;">
                ⬇️ Download PDF
              </a>
              <button type="button" class="btn btn-secondary btn-xs" onclick="window.HrModule.showProtectedDocumentsModal('${emp.id}')">
                ← Back to Documents
              </button>
            </div>
          </div>
          <div style="border: 1px solid var(--border-subtle); border-radius: 6px; overflow: hidden; background: #525659; height: 520px;">
            <iframe src="${fileSrc}" style="width: 100%; height: 100%; border: none;"></iframe>
          </div>
        `
      });
    } else {
      window.State.showModal({
        title: `Document Preview: ${this.esc(doc.file_name)} (${this.esc(doc.doc_type)})`,
        maxWidth: '720px',
        contentHtml: `
          <div style="margin-bottom: 10px; display:flex; justify-content:space-between; align-items:center; font-size:12px;">
            <div>
              <strong>${this.esc(doc.doc_type)}</strong> &bull; ${this.esc(doc.file_name)} (${this.formatDocFileSize(doc.file_size)})
            </div>
            <div style="display:flex; gap:8px;">
              <a href="${fileSrc}" download="${this.esc(doc.file_name)}" class="btn btn-outline btn-xs" style="display:inline-flex; align-items:center; gap:4px;">
                ⬇️ Download Image
              </a>
              <button type="button" class="btn btn-secondary btn-xs" onclick="window.HrModule.showProtectedDocumentsModal('${emp.id}')">
                ← Back to Documents
              </button>
            </div>
          </div>
          <div style="border: 1px solid var(--border-subtle); border-radius: 6px; padding: 12px; background: #1e293b; display:flex; justify-content:center; align-items:center; min-height: 340px; max-height: 520px; overflow: auto;">
            <img src="${fileSrc}" style="max-width: 100%; max-height: 480px; object-fit: contain; border-radius: 4px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.3);" alt="${this.esc(doc.file_name)}" />
          </div>
        `
      });
    }
  },

  downloadEmployeeDocument(empId, docId) {
    const emp = window.DB.getById('hr_employees', empId);
    if (!emp) return;
    const { user } = window.HrEngine.getActingEmployee();
    const docs = Array.isArray(emp.documents) ? emp.documents : [];
    const doc = docs.find((d, idx) => d.id === docId || `idx-${idx}` === docId);
    if (!doc) {
      window.State.showToast('Document not found.', 'error');
      return;
    }

    window.DB.logAudit('HR_DOC_DOWNLOADED', 'HR_PRIVACY', emp.id, `Downloaded document "${doc.file_name}" (${doc.doc_type}) for ${emp.full_name} by ${user.full_name || user.username}.`);

    const cached = this._fileBlobCache && this._fileBlobCache.get(doc.id);
    const fileSrc = cached || doc.file_url || doc.file_data;

    const link = document.createElement('a');
    link.href = fileSrc;
    link.download = doc.file_name || 'employee-document';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.State.showToast(`Downloading "${doc.file_name}"...`, 'info');
  },

  async deleteEmployeeDocument(empId, docId) {
    const emp = window.DB.getById('hr_employees', empId);
    if (!emp) return;
    const { user } = window.HrEngine.getActingEmployee();
    const docs = Array.isArray(emp.documents) ? emp.documents : [];
    const doc = docs.find((d, idx) => d.id === docId || `idx-${idx}` === docId);
    if (!doc) {
      window.State.showToast('Document not found.', 'error');
      return;
    }

    if (!confirm(`Are you sure you want to permanently delete document "${doc.file_name}" (${doc.doc_type})?`)) {
      return;
    }

    // Call server DELETE endpoint
    if (doc.id) {
      try {
        await fetch(`/api/hr/documents/file/${doc.id}`, { method: 'DELETE' });
      } catch (_) {}
    }

    if (this._fileBlobCache && doc.id) {
      this._fileBlobCache.delete(doc.id);
    }

    const updatedDocs = docs.filter((d, idx) => (d.id !== doc.id && `idx-${idx}` !== docId));
    window.DB.update('hr_employees', emp.id, { documents: updatedDocs });

    if (emp.user_id) {
      window.DB.update('users', emp.user_id, { documents: updatedDocs });
      if (typeof window.DB.syncUserToBackend === 'function') {
        try {
          const u = window.DB.getById('users', emp.user_id);
          if (u) window.DB.syncUserToBackend(u, 'PUT');
        } catch (_) {}
      }
    }
    if (window.UserManagementModule && typeof window.UserManagementModule.renderUsers === 'function') {
      window.UserManagementModule.renderUsers();
    }

    window.DB.logAudit(
      'HR_DOC_DELETED',
      'HR_PRIVACY',
      emp.id,
      `Deleted document "${doc.file_name}" (${doc.doc_type}) for ${emp.full_name} by ${user.full_name || user.username}.`
    );

    window.State.showToast(`Document "${doc.file_name}" deleted.`, 'info');
    this.showProtectedDocumentsModal(empId);
  },

  showSelfProfileEditModal() {
    const { emp } = window.HrEngine.getActingEmployee();
    if (!emp) { window.State.showToast('No linked HR employee profile for current user.', 'warning'); return; }
    window.State.showModal({
      title: `Self-Service Profile Update Request (${this.esc(emp.full_name)})`,
      maxWidth: '480px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitProfileUpdateRequest('${emp.id}')" style="display:flex; flex-direction:column; gap:10px;">
          <div class="form-group">
            <label class="form-label">New Mobile Number</label>
            <input type="tel" id="hr-self-mob" class="form-control" value="${this.esc(emp.mobile_number)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Emergency Contact Name</label>
            <input type="text" id="hr-self-emg-name" class="form-control" value="${this.esc(emp.emergency_contact_name || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Emergency Contact Phone</label>
            <input type="tel" id="hr-self-emg-phone" class="form-control" value="${this.esc(emp.emergency_contact_phone || '')}" />
          </div>
          <button type="submit" class="btn btn-primary">Submit for HR Approval</button>
        </form>
      `
    });
  },

  submitProfileUpdateRequest(empId) {
    const emp = window.DB.getById('hr_employees', empId);
    if (!emp) return;
    const reqRec = {
      id: `PRFREQ-${Date.now().toString(36)}`,
      employee_id: emp.id,
      employee_name: emp.full_name,
      mobile_number: document.getElementById('hr-self-mob')?.value.trim() || emp.mobile_number,
      emergency_contact_name: document.getElementById('hr-self-emg-name')?.value.trim() || '',
      emergency_contact_phone: document.getElementById('hr-self-emg-phone')?.value.trim() || '',
      field_summary: 'Mobile / Emergency Contact',
      status: 'PENDING_APPROVAL',
      created_at: window.HrEngine.getServerNow().iso
    };
    window.DB.insert('hr_profile_requests', reqRec);
    window.State.closeModal();
    window.State.showToast('Profile update request submitted for HR approval.', 'success');
    this.refreshBody();
  },

  approveProfileRequest(reqId, approve, remarks = '') {
    const reqRec = window.DB.getById('hr_profile_requests', reqId);
    if (!reqRec) return;
    if (!approve) {
      const cleanRemarks = String(remarks || '').trim();
      if (!cleanRemarks) {
        this.promptRejectReason({
          title: `Reject Profile Update Request (${this.esc(reqRec.employee_name || reqId)})`,
          summaryHtml: `Changes: <strong>${this.esc(reqRec.field_summary || 'Profile Update')}</strong>`,
          onConfirm: (reason) => this.approveProfileRequest(reqId, false, reason)
        });
        return;
      }
      window.DB.update('hr_profile_requests', reqId, {
        status: 'REJECTED',
        rejection_reason: cleanRemarks,
        decision_remarks: cleanRemarks
      });
      window.State.showToast('Profile request rejected with reason.', 'success');
      this.refreshBody();
      return;
    }
    window.DB.update('hr_employees', reqRec.employee_id, {
      mobile_number: reqRec.mobile_number,
      emergency_contact_name: reqRec.emergency_contact_name,
      emergency_contact_phone: reqRec.emergency_contact_phone
    });
    window.DB.update('hr_profile_requests', reqId, { status: 'APPROVED' });
    window.State.showToast('Profile request approved.', 'success');
    this.refreshBody();
  },

  // =========================================================================
  // TAB 3: WEB PUNCH + SHARED BRANCH KIOSK + OFFLINE QUEUE (PCH-01..08 / SES-01)
  // =========================================================================

  renderAttendancePunchTab() {
    if (window.HrEngine && typeof window.HrEngine.autoCloseStaleSessions === 'function') {
      window.HrEngine.autoCloseStaleSessions();
    }
    const { emp } = window.HrEngine.getActingEmployee();
    const now = window.HrEngine.getServerNow();
    const openSession = emp ? window.HrEngine.getOpenSession(emp.id) : { openIn: null, openBreak: null };
    const shift = emp ? window.HrEngine.getShiftForEmployeeOnDate(emp, now.dateStr) : null;
    const pol = window.HrEngine.getPolicy();
    const offlineQueue = window.DB.getAll('hr_offline_queue') || [];
    const recentPunches = (window.DB.getAll('hr_punches') || []).slice(0, 12);

    return `
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 16px;">
        <!-- Web Punch Card -->
        <div class="content-card" style="margin: 0; padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-subtle); padding-bottom: 10px; margin-bottom: 12px;">
            <div>
              <h3 style="margin: 0; font-size: 15px;">Location &amp; Face Verified Attendance</h3>
              <div style="font-size: 11px; color: var(--text-muted);">System Date &amp; Time: <strong id="hr-live-server-clock" class="cell-mono">${this.esc(now.localDateTime12h || window.HrEngine.formatLocalDateTime12h(now.iso))}</strong></div>
            </div>
            <button class="btn btn-outline btn-xs" onclick="window.HrModule.runAutoCloseNow()">Run Stale Session Auto-Close</button>
          </div>
          ${window.HrBiometricUI
            ? window.HrBiometricUI.renderVerifiedPunchCard(emp, openSession, shift) + `<div style="font-size: 11px; color: var(--text-muted);">${this.esc(pol.location_consent_notice || 'Location & live face verified strictly at punch time per facility policy.')}</div>`
            : `<div style="padding: 20px; color: var(--text-muted);">Biometric UI loading...</div>`}
        </div>

        <!-- Shared Branch Kiosk Card (PCH-02 / PCH-03) -->
        <div class="content-card" style="margin: 0; padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-subtle); padding-bottom: 10px; margin-bottom: 12px;">
            <div>
              <h3 style="margin: 0; font-size: 15px;">Shared Workshop Kiosk (ID + PIN)</h3>
              <div style="font-size: 11px; color: var(--text-muted);">For mechanics, helpers &amp; trainees without personal app accounts</div>
            </div>
            <span class="badge badge-info">Kiosk Mode</span>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
            <div class="form-group">
              <label class="form-label">Employee Code <span style="color: #ef4444; font-weight: 700;">*</span></label>
              <input type="text" id="kiosk-emp-code" class="form-control cell-mono" placeholder="e.g. EMP-1001" />
            </div>
            <div class="form-group">
              <label class="form-label">Kiosk PIN <span style="color: #ef4444; font-weight: 700;">*</span></label>
              <input type="password" id="kiosk-emp-pin" class="form-control cell-mono" placeholder="4-6 digits" maxlength="6" />
            </div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px;">
            <select id="kiosk-branch" class="form-control form-control-sm">
              ${this.getBranches().map(b => `<option value="${b.id}">Kiosk @ ${this.esc(b.name || b.code)}</option>`).join('')}
            </select>
            <select id="kiosk-event" class="form-control form-control-sm">
              <option value="PUNCH_IN">PUNCH IN</option>
              <option value="BREAK_START">BREAK START</option>
              <option value="BREAK_END">BREAK END</option>
              <option value="PUNCH_OUT">PUNCH OUT</option>
            </select>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button id="btn-kiosk-submit" class="btn btn-primary" onclick="window.HrModule.triggerKioskPunch(false)">Submit Kiosk Punch</button>
            <button class="btn btn-outline btn-sm" onclick="window.HrModule.triggerKioskPunch(true)" title="Simulate offline queue punch">Queue Offline Punch</button>
            ${offlineQueue.length > 0 ? `<button class="btn btn-warning btn-sm" onclick="window.HrModule.syncOfflineQueue()">Sync Offline (${offlineQueue.length})</button>` : ''}
          </div>
        </div>
      </div>

      <!-- Immutable Punch Event Feed -->
      <div class="content-card" style="margin-top: 14px;">
        <div class="card-header" style="padding: 10px 16px;">
          <div class="card-title" style="font-size: 13.5px; font-weight: 700;">Append-Only Raw Punch Event Ledger (Immutable • Server Time)</div>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Event ID</th>
                <th>Emp Code</th>
                <th>Event</th>
                <th>Attendance Date</th>
                <th>Server Timestamp</th>
                <th>Source &amp; Mode</th>
                <th>Location / Face / Verification Ref</th>
              </tr>
            </thead>
            <tbody>
              ${recentPunches.length === 0 ? `<tr><td colspan="7" style="text-align:center; padding: 20px; color: var(--text-muted);">No punch events recorded yet.</td></tr>` : recentPunches.map(p => `
                <tr>
                  <td class="cell-mono" style="font-size: 11px;">${this.esc(p.id)}</td>
                  <td class="cell-mono font-bold">${this.esc(p.employee_code || p.employee_id)}</td>
                  <td><span class="badge ${p.event_type === 'PUNCH_IN' ? 'badge-success' : (p.event_type === 'PUNCH_OUT' ? 'badge-primary' : 'badge-warning')}">${this.esc(p.event_type)}</span></td>
                  <td class="cell-mono">${this.esc(p.attendance_date)}</td>
                  <td class="cell-mono" style="font-size: 11px;">${this.esc(window.HrEngine.formatLocalDateTime12h(p.server_timestamp))}</td>
                  <td>
                    <span class="badge badge-subtle">${this.esc(p.attendance_source || p.capture_mode || 'WEB')}</span>
                    ${p.is_offline ? '<span class="badge badge-warning">Offline</span>' : ''}
                  </td>
                  <td style="font-size:11px;">
                    <span class="badge ${p.location_result === 'INSIDE_ZONE' ? 'badge-success' : (p.location_result === 'OUTSIDE_ZONE' ? 'badge-danger' : 'badge-subtle')}">${this.esc(p.location_result || 'OK')}</span>
                    ${p.face_verification_status && p.face_verification_status !== 'NOT_REQUIRED' ? `<span class="badge ${p.face_verification_status === 'SUCCESS' ? 'badge-success' : 'badge-warning'}">Face: ${this.esc(p.face_verification_status)}</span>` : ''}
                    ${p.verification_reference ? `<span class="cell-mono" style="font-size:10px; color:var(--text-muted);">Ref: ${this.esc(p.verification_reference)}</span>` : ''}
                    ${p.metadata && p.metadata.auto_ended_break ? '<span class="badge badge-warning">Auto-End Break</span>' : ''}
                    ${p.metadata && p.metadata.shared_device_anomaly ? '<span class="badge badge-danger">Shared Device</span>' : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
      ${window.HrBiometricUI ? window.HrBiometricUI.renderVerificationLogTable() : ''}
    `;
  },

  async triggerWebPunch(eventType) {
    try {
      const { emp } = window.HrEngine.getActingEmployee();
      if (!emp) throw new Error('No HR employee linked to current user.');
      const branchId = document.getElementById('web-punch-branch')?.value || emp.plant_id;
      const breakType = document.getElementById('web-punch-break-type')?.value || 'LUNCH';
      const reqKey = `WEB-${emp.id}-${eventType}-${Math.floor(Date.now() / 3000)}`;
      const res = await window.HrEngine.recordPunch({
        employee: emp,
        event_type: eventType,
        capture_mode: 'WEB',
        branch_id: branchId,
        device_id: `WEB-${navigator.userAgent.slice(0, 24)}`,
        break_type: breakType,
        request_key: reqKey
      });
      if (res.punch && res.punch.duplicate) {
        window.State.showToast('Double-tap suppressed cleanly (idempotent punch).', 'info');
      } else {
        window.State.showToast(`${eventType} recorded at ${window.HrEngine.formatTime12h(res.punch.server_timestamp)}`, 'success');
      }
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  async triggerKioskPunch(queueOffline = false) {
    try {
      const empCode = document.getElementById('kiosk-emp-code')?.value.trim();
      const pin = document.getElementById('kiosk-emp-pin')?.value.trim();
      const branchId = document.getElementById('kiosk-branch')?.value;
      const eventType = document.getElementById('kiosk-event')?.value || 'PUNCH_IN';

      const pinRes = window.HrEngine.verifyKioskPin(empCode, pin);
      if (!pinRes.ok) throw new Error(pinRes.reason);

      if (queueOffline) {
        const qItem = {
          id: `OFF-${Date.now().toString(36)}`,
          employee_id: pinRes.employee.id,
          employee_code: pinRes.employee.employee_code,
          event_type: eventType,
          branch_id: branchId,
          device_id: `KIOSK-${branchId}`,
          device_timestamp: new Date(Date.now() - 25 * 60000).toISOString(),
          request_key: `OFF-${pinRes.employee.id}-${eventType}-${Date.now()}`
        };
        window.DB.insert('hr_offline_queue', qItem);
        window.State.showToast(`Offline punch queued for ${pinRes.employee.full_name}. Click Sync Offline to reconcile.`, 'info');
        this.refreshBody();
        return;
      }

      const res = await window.HrEngine.recordPunch({
        employee: pinRes.employee,
        event_type: eventType,
        capture_mode: 'KIOSK',
        branch_id: branchId,
        device_id: `KIOSK-${branchId}`
      });
      window.State.showToast(`Kiosk ${eventType} recorded for ${pinRes.employee.full_name} at ${window.HrEngine.formatTime12h(res.punch.server_timestamp)}`, 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  async syncOfflineQueue() {
    const queue = [...(window.DB.getAll('hr_offline_queue') || [])];
    for (const q of queue) {
      const emp = window.DB.getById('hr_employees', q.employee_id);
      if (emp) {
        await window.HrEngine.recordPunch({
          employee: emp,
          event_type: q.event_type,
          capture_mode: 'KIOSK',
          branch_id: q.branch_id,
          device_id: q.device_id,
          is_offline: true,
          device_timestamp: q.device_timestamp,
          request_key: q.request_key
        });
      }
      window.DB.delete('hr_offline_queue', q.id);
    }
    window.State.showToast(`Synchronized ${queue.length} offline punch(es) with server time.`, 'success');
    this.refreshBody();
  },

  runAutoCloseNow() {
    const count = window.HrEngine.autoCloseStaleSessions();
    window.State.showToast(`Auto-close check complete: ${count} stale session(s) closed cleanly.`, count > 0 ? 'warning' : 'info');
    this.refreshBody();
  },

  // =========================================================================
  // TAB 4: DAILY ATTENDANCE REGISTER - LIST & CALENDAR VIEWS (SHF-01 / SES-02)
  // =========================================================================

  _getDayAttendanceSummary(emp, dateStr, sums, leaves, onDuties, todayStr) {
    let existing = sums.find(s => s.employee_id === emp.id && s.attendance_date === dateStr);
    if (existing && existing.status === 'WORKING' && dateStr < todayStr && window.HrEngine) {
      existing = window.HrEngine.recomputeDailyAttendance(emp.id, dateStr);
    }
    if (!existing && window.HrEngine && typeof window.HrEngine.recomputeDailyAttendance === 'function') {
      const punches = (window.DB && window.DB.getAll('hr_punches')) || [];
      const hasPunchesOnDate = punches.some(p => p.employee_id === emp.id && p.attendance_date === dateStr);
      if (hasPunchesOnDate) {
        existing = window.HrEngine.recomputeDailyAttendance(emp.id, dateStr);
      }
    }
    if (existing) return existing;

    const hol = window.HrEngine.getHolidayOnDate(emp.plant_id, dateStr);
    const wo = window.HrEngine.isWeeklyOff(emp, dateStr);
    const shift = window.HrEngine.getShiftForEmployeeOnDate(emp, dateStr);
    const appLv = leaves.find(lv => lv.employee_id === emp.id && lv.from_date <= dateStr && lv.to_date >= dateStr);
    const appOd = onDuties.find(od => od.employee_id === emp.id && od.from_date <= dateStr && od.to_date >= dateStr);

    let status = 'ABSENT';
    if (appOd) status = 'ON_DUTY';
    else if (appLv) status = appLv.is_half_day ? 'HALF_DAY_LEAVE' : 'LEAVE';
    else if (hol) status = 'HOLIDAY';
    else if (wo) status = 'WEEKLY_OFF';
    else if (dateStr > todayStr) status = 'UPCOMING';

    return {
      employee_id: emp.id,
      employee_code: emp.employee_code,
      employee_name: emp.full_name,
      plant_id: emp.plant_id,
      attendance_date: dateStr,
      shift_code: shift ? shift.code : '—',
      shift_version: shift ? (shift.version || 1) : 1,
      first_in: '',
      last_out: '',
      deducted_break_mins: 0,
      net_mins: 0,
      net_hours_label: '0h 00m',
      status,
      holiday_name: hol ? hol.holiday_name : '',
      leave_code: appLv ? appLv.leave_code : '',
      on_duty_ref: appOd ? (appOd.job_card_no || appOd.purpose) : '',
      is_late: false,
      is_early_going: false,
      eligible_ot_mins: 0
    };
  },

  _getCalendarCellMeta(status) {
    const map = {
      PRESENT: { code: 'P', label: 'Present', bg: 'rgba(16,185,129,0.18)', border: 'rgba(16,185,129,0.45)', color: '#34d399' },
      WORKING: { code: 'W', label: 'Working', bg: 'rgba(59,130,246,0.18)', border: 'rgba(59,130,246,0.45)', color: '#60a5fa' },
      ON_DUTY: { code: 'OD', label: 'On Duty', bg: 'rgba(6,182,212,0.18)', border: 'rgba(6,182,212,0.45)', color: '#22d3ee' },
      HOLIDAY_WORKED: { code: 'HW', label: 'Holiday Worked', bg: 'rgba(14,165,233,0.2)', border: 'rgba(14,165,233,0.48)', color: '#38bdf8' },
      WEEKLY_OFF_WORKED: { code: 'WW', label: 'Weekly Off Worked', bg: 'rgba(14,165,233,0.2)', border: 'rgba(14,165,233,0.48)', color: '#38bdf8' },
      HALF_DAY: { code: 'HD', label: 'Half Day', bg: 'rgba(245,158,11,0.18)', border: 'rgba(245,158,11,0.45)', color: '#fbbf24' },
      HALF_DAY_LEAVE: { code: 'HL', label: 'Half Day Leave', bg: 'rgba(245,158,11,0.18)', border: 'rgba(245,158,11,0.45)', color: '#fbbf24' },
      SHORT_HOURS: { code: 'SH', label: 'Short Hours', bg: 'rgba(245,158,11,0.18)', border: 'rgba(245,158,11,0.45)', color: '#fbbf24' },
      LEAVE: { code: 'LV', label: 'On Leave', bg: 'rgba(168,85,247,0.18)', border: 'rgba(168,85,247,0.45)', color: '#c084fc' },
      HOLIDAY: { code: 'H', label: 'Holiday', bg: 'rgba(148,163,184,0.16)', border: 'rgba(148,163,184,0.35)', color: '#cbd5e1' },
      WEEKLY_OFF: { code: 'WO', label: 'Weekly Off', bg: 'rgba(148,163,184,0.12)', border: 'rgba(148,163,184,0.28)', color: '#94a3b8' },
      MISSING_PUNCH: { code: 'MP', label: 'Missing Punch', bg: 'rgba(239,68,68,0.24)', border: 'rgba(239,68,68,0.55)', color: '#f87171' },
      LEAVE_PUNCH_CONFLICT: { code: 'CF', label: 'Leave Conflict', bg: 'rgba(239,68,68,0.24)', border: 'rgba(239,68,68,0.55)', color: '#f87171' },
      ABSENT: { code: 'A', label: 'Absent', bg: 'rgba(239,68,68,0.12)', border: 'rgba(239,68,68,0.3)', color: '#f87171' },
      UPCOMING: { code: '—', label: 'Scheduled / Future', bg: 'rgba(255,255,255,0.02)', border: 'rgba(148,163,184,0.16)', color: 'var(--text-muted)' }
    };
    return map[status] || map.ABSENT;
  },

  shiftRegisterMonth(delta) {
    const todayMonth = (window.HrEngine && window.HrEngine.getServerNow().dateStr.slice(0, 7)) || '';
    const base = String(this.selectedMonth || this.selectedDate || todayMonth).slice(0, 7);
    const [y, m] = base.split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m - 1) + delta, 1));
    const ny = dt.getUTCFullYear();
    const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    this.selectedMonth = `${ny}-${nm}`;
    this._userSelectedMonth = true;
    this.refreshBody();
  },

  resetToSystemToday() {
    this._userSelectedDate = false;
    this._userSelectedMonth = false;
    const today = (window.HrEngine && window.HrEngine.getServerNow().dateStr) || '';
    if (today) {
      this.selectedDate = today;
      this.selectedMonth = today.slice(0, 7);
    }
    this.refreshBody();
  },

  renderDailyRegisterTab() {
    if (window.HrEngine && typeof window.HrEngine.autoCloseStaleSessions === 'function') {
      window.HrEngine.autoCloseStaleSessions();
    }
    const emps = window.DB.getAll('hr_employees') || [];
    const sums = window.DB.getAll('hr_daily_attendance') || [];
    const leaves = (window.DB.getAll('hr_leave_applications') || []).filter(l => l.status === 'APPROVED');
    const onDuties = (window.DB.getAll('hr_onduty_requests') || []).filter(o => o.status === 'APPROVED');
    const todayStr = window.HrEngine.getServerNow().dateStr;
    const targetDate = this.selectedDate;
    if (!this.selectedMonth) this.selectedMonth = String(targetDate || todayStr).slice(0, 7);

    const branchFilteredEmps = emps.filter(e => this.selectedBranchFilter === 'ALL' || e.plant_id === this.selectedBranchFilter);
    const isCal = this.registerViewMode === 'CALENDAR';

    return `
      <div class="content-card">
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
          <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
            <div style="display: inline-flex; border: 1px solid var(--border-subtle); border-radius: 6px; overflow: hidden;">
              <button type="button" id="btn-reg-view-list" class="btn btn-sm ${!isCal ? 'btn-primary' : 'btn-secondary'}" style="border-radius: 0; border: none;" onclick="window.HrModule.registerViewMode='LIST'; window.HrModule.refreshBody();">
                📋 Table View
              </button>
              <button type="button" id="btn-reg-view-calendar" class="btn btn-sm ${isCal ? 'btn-primary' : 'btn-secondary'}" style="border-radius: 0; border: none;" onclick="window.HrModule.registerViewMode='CALENDAR'; window.HrModule.selectedMonth=String(window.HrModule.selectedMonth || window.HrModule.selectedDate || '').slice(0,7); window.HrModule.refreshBody();">
                📅 Calendar View
              </button>
            </div>

            ${isCal ? `
              <div style="display: inline-flex; align-items: center; gap: 4px;">
                <button type="button" class="btn btn-secondary btn-xs" onclick="window.HrModule.shiftRegisterMonth(-1)" title="Previous Month">&#9664;</button>
                <input type="month" id="reg-cal-month" class="form-control form-control-sm" value="${this.selectedMonth}" onchange="window.HrModule._userSelectedMonth=true; window.HrModule.selectedMonth=this.value; window.HrModule.refreshBody();" style="width: 155px;" />
                <button type="button" class="btn btn-secondary btn-xs" onclick="window.HrModule.shiftRegisterMonth(1)" title="Next Month">&#9654;</button>
              </div>
              <select id="reg-cal-emp-filter" class="form-control form-control-sm" onchange="window.HrModule.registerCalendarEmpId=this.value; window.HrModule.refreshBody();" style="width: 210px;">
                <option value="ALL" ${this.registerCalendarEmpId === 'ALL' ? 'selected' : ''}>All Employees (Team Calendar)</option>
                ${branchFilteredEmps.map(e => `<option value="${this.esc(e.id)}" ${this.registerCalendarEmpId === e.id ? 'selected' : ''}>${this.esc(e.employee_code)} — ${this.esc(e.full_name)}</option>`).join('')}
              </select>
              ${this.selectedMonth !== todayStr.slice(0, 7) ? `<button type="button" class="btn btn-outline btn-xs" onclick="window.HrModule.resetToSystemToday()">Today</button>` : ''}
            ` : `
              <label style="font-size: 12px; font-weight: 600;">Date:</label>
              <input type="date" class="form-control form-control-sm" value="${this.selectedDate}" onchange="window.HrModule._userSelectedDate=true; window.HrModule._userSelectedMonth=true; window.HrModule.selectedDate=this.value; window.HrModule.selectedMonth=this.value.slice(0,7); window.HrModule.refreshBody();" style="width: 150px;" />
              ${this.selectedDate !== todayStr ? `<button type="button" class="btn btn-outline btn-xs" onclick="window.HrModule.resetToSystemToday()">Today</button>` : ''}
            `}

            <select class="form-control form-control-sm" onchange="window.HrModule.selectedBranchFilter=this.value; window.HrModule.refreshBody();" style="width: 170px;">
              <option value="ALL">All Branches</option>
              ${this.getBranches().map(b => `<option value="${b.id}" ${this.selectedBranchFilter === b.id ? 'selected' : ''}>${this.esc(b.name || b.code)}</option>`).join('')}
            </select>
          </div>
          <div style="display: flex; gap: 8px;">
            ${!isCal ? `<button class="btn btn-secondary btn-sm" onclick="window.HrModule.recomputeDateAll()">Recompute Date</button>` : ''}
            <button class="btn btn-primary btn-sm" onclick="window.HrModule.showCorrectionModal('MANUAL_ATTENDANCE')">+ Manual Attendance Request</button>
          </div>
        </div>
        ${isCal
          ? this._renderDailyRegisterCalendarView(branchFilteredEmps, sums, leaves, onDuties, todayStr)
          : this._renderDailyRegisterListView(branchFilteredEmps, sums, leaves, onDuties, todayStr, targetDate)}
      </div>
    `;
  },

  _renderDailyRegisterListView(emps, sums, leaves, onDuties, todayStr, targetDate) {
    const rows = emps.map(emp => this._getDayAttendanceSummary(emp, targetDate, sums, leaves, onDuties, todayStr));
    return `
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Shift (Ver)</th>
              <th>First In / Last Out</th>
              <th>Break</th>
              <th>Net Hrs</th>
              <th>OT (Min)</th>
              <th>Status</th>
              <th>Flags & Anomalies</th>
              <th class="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            ${rows.length === 0 ? `<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">No employees match the selected branch filter.</td></tr>` : rows.map(r => `
              <tr>
                <td>
                  <div class="cell-mono font-bold" style="color: var(--primary-300);">${this.esc(r.employee_code)}</div>
                  <div>${this.esc(r.employee_name)}</div>
                </td>
                <td class="cell-mono">${this.esc(r.shift_code)} <span class="badge badge-subtle">v${r.shift_version || 1}</span></td>
                <td class="cell-mono" style="font-size: 11px;">
                  ${r.first_in ? window.HrEngine.formatTimeHm(r.first_in) : '—'} &rarr; ${r.last_out ? window.HrEngine.formatTimeHm(r.last_out) : (r.single_punch || r.missing_punch ? '<span style="color:var(--color-danger); font-weight:700;">MISSING (Single Punch)</span>' : '—')}
                </td>
                <td class="cell-mono">${r.deducted_break_mins || 0}m</td>
                <td class="cell-mono font-bold">${this.esc(r.net_hours_label || '0h 00m')}</td>
                <td class="cell-mono">${r.approved_ot_mins || r.eligible_ot_mins || 0}m</td>
                <td>${this.statusBadge(r.status)}</td>
                <td>
                  ${r.is_late ? `<span class="badge badge-warning">Late (${r.late_mins}m)</span>` : ''}
                  ${r.is_early_going ? `<span class="badge badge-warning">Early (${r.early_mins}m)</span>` : ''}
                  ${r.corrected ? `<span class="badge badge-info">Corrected</span>` : ''}
                  ${r.auto_ended_break ? `<span class="badge badge-warning">Auto-Break</span>` : ''}
                  ${r.outside_zone ? `<span class="badge badge-danger">Out-Zone</span>` : ''}
                  ${r.leave_conflict ? `<button class="btn btn-danger btn-xs" onclick="window.HrModule.showConflictModal('${r.employee_id}', '${targetDate}')">Resolve Leave Conflict</button>` : ''}
                </td>
                <td class="text-right">
                  <button class="btn btn-outline btn-xs" onclick="window.HrModule.showCorrectionModal('CORRECTION', '${r.employee_id}', '${targetDate}')">Correct</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  },

  _renderDailyRegisterCalendarView(emps, sums, leaves, onDuties, todayStr) {
    const monthStr = String(this.selectedMonth || todayStr.slice(0, 7)).slice(0, 7);
    const [yearNum, monNum] = monthStr.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(yearNum, monNum, 0)).getUTCDate();
    const monthName = new Date(Date.UTC(yearNum, monNum - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const weekdayShort = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
    const days = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dd = String(d).padStart(2, '0');
      const dateStr = `${monthStr}-${dd}`;
      const dow = new Date(Date.UTC(yearNum, monNum - 1, d)).getUTCDay();
      days.push({ day: d, dateStr, dow, weekday: weekdayShort[dow] });
    }

    const legendItems = [
      { status: 'PRESENT', label: 'Present' },
      { status: 'WORKING', label: 'Working' },
      { status: 'HOLIDAY_WORKED', label: 'Holiday Worked' },
      { status: 'HOLIDAY', label: 'Holiday' },
      { status: 'WEEKLY_OFF', label: 'Weekly Off' },
      { status: 'LEAVE', label: 'Leave' },
      { status: 'HALF_DAY', label: 'Half / Short' },
      { status: 'MISSING_PUNCH', label: 'Missing / Conflict' },
      { status: 'ABSENT', label: 'Absent' }
    ];

    const legendHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 16px; border-bottom:1px solid var(--border-subtle); background:rgba(255,255,255,0.015); font-size:11px;">
        <div style="font-weight:700; font-size:13px;">📅 ${this.esc(monthName)} Attendance Calendar</div>
        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
          ${legendItems.map(item => {
            const m = this._getCalendarCellMeta(item.status);
            return `<span style="display:inline-flex; align-items:center; gap:4px;"><span style="display:inline-block; min-width:22px; text-align:center; padding:1px 4px; border-radius:4px; font-weight:700; font-size:10px; background:${m.bg}; border:1px solid ${m.border}; color:${m.color};">${m.code}</span> ${item.label}</span>`;
          }).join('')}
        </div>
      </div>
    `;

    const selectedSingleEmp = this.registerCalendarEmpId !== 'ALL'
      ? emps.find(e => e.id === this.registerCalendarEmpId) || null
      : null;

    if (selectedSingleEmp) {
      return legendHtml + this._renderSingleEmployeeMonthCalendar(selectedSingleEmp, days, monthName, yearNum, monNum, sums, leaves, onDuties, todayStr);
    }

    // Team Attendance Calendar Matrix (Employees x Days 1..31)
    return legendHtml + `
      <div id="reg-team-calendar-matrix" class="table-responsive" style="overflow-x: auto;">
        <table class="data-table" style="font-size: 11px; border-collapse: separate; border-spacing: 0;">
          <thead>
            <tr>
              <th style="position: sticky; left: 0; z-index: 2; background: var(--bg-surface, #0f172a); min-width: 175px; border-right: 1px solid var(--border-subtle);">Employee</th>
              ${days.map(d => {
                const isToday = d.dateStr === todayStr;
                const isSun = d.dow === 0;
                return `
                  <th style="text-align: center; padding: 6px 3px; min-width: 30px; ${isToday ? 'background: rgba(59,130,246,0.18); color: var(--primary-300);' : (isSun ? 'color: #f87171;' : '')}" title="${d.dateStr}">
                    <div>${d.day}</div>
                    <div style="font-size: 9px; font-weight: 500; opacity: 0.8;">${d.weekday}</div>
                  </th>
                `;
              }).join('')}
              <th style="text-align: center; min-width: 40px; border-left: 1px solid var(--border-subtle);" title="Present + Worked Days">P</th>
              <th style="text-align: center; min-width: 40px;" title="Absent Days">A</th>
              <th style="text-align: center; min-width: 40px;" title="Holiday / Weekly Off / Leave">H/L</th>
              <th style="text-align: right; min-width: 65px;" title="Total Net Hours">Hrs</th>
            </tr>
          </thead>
          <tbody>
            ${emps.length === 0 ? `<tr><td colspan="${days.length + 5}" style="text-align:center; padding:24px; color:var(--text-muted);">No employees match filter.</td></tr>` : emps.map(emp => {
              let pCnt = 0; let aCnt = 0; let hlCnt = 0; let totMins = 0;
              const cellsHtml = days.map(d => {
                const rec = this._getDayAttendanceSummary(emp, d.dateStr, sums, leaves, onDuties, todayStr);
                const meta = this._getCalendarCellMeta(rec.status);
                if (['PRESENT', 'WORKING', 'ON_DUTY', 'HOLIDAY_WORKED', 'WEEKLY_OFF_WORKED', 'HALF_DAY', 'HALF_DAY_LEAVE', 'SHORT_HOURS'].includes(rec.status)) {
                  pCnt += ['HALF_DAY', 'HALF_DAY_LEAVE'].includes(rec.status) ? 0.5 : 1;
                } else if (rec.status === 'ABSENT') {
                  aCnt++;
                } else if (['HOLIDAY', 'WEEKLY_OFF', 'LEAVE'].includes(rec.status)) {
                  hlCnt++;
                }
                totMins += Number(rec.net_mins || 0);
                const inHm = rec.first_in ? window.HrEngine.formatTimeHm(rec.first_in) : '';
                const outHm = rec.last_out ? window.HrEngine.formatTimeHm(rec.last_out) : '';
                const tip = `${emp.full_name} (${d.dateStr}): ${meta.label}${inHm ? ` | ${inHm}-${outHm || '...'}` : ''}${rec.net_hours_label && rec.net_mins > 0 ? ` | Net ${rec.net_hours_label}` : ''}`;
                return `
                  <td style="padding: 3px 2px; text-align: center; ${d.dateStr === todayStr ? 'background: rgba(59,130,246,0.06);' : ''}">
                    <button
                      type="button"
                      onclick="window.HrModule.openRegisterDayModal('${this.esc(emp.id)}', '${d.dateStr}')"
                      title="${this.esc(tip)}"
                      style="width: 26px; height: 24px; border-radius: 4px; border: 1px solid ${meta.border}; background: ${meta.bg}; color: ${meta.color}; font-weight: 700; font-size: 10px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0;"
                    >${meta.code}</button>
                  </td>
                `;
              }).join('');
              return `
                <tr>
                  <td style="position: sticky; left: 0; z-index: 1; background: var(--bg-surface, #0f172a); border-right: 1px solid var(--border-subtle); cursor: pointer;" onclick="window.HrModule.registerCalendarEmpId='${this.esc(emp.id)}'; window.HrModule.refreshBody();" title="Click to open full 7-column monthly calendar grid for ${this.esc(emp.full_name)}">
                    <div class="cell-mono font-bold" style="color: var(--primary-300);">${this.esc(emp.employee_code)}</div>
                    <div style="font-weight: 600;">${this.esc(emp.full_name)}</div>
                  </td>
                  ${cellsHtml}
                  <td class="cell-mono font-bold" style="text-align: center; color: var(--color-success); border-left: 1px solid var(--border-subtle);">${pCnt}</td>
                  <td class="cell-mono" style="text-align: center; color: ${aCnt > 0 ? 'var(--color-danger)' : 'var(--text-muted)'};">${aCnt}</td>
                  <td class="cell-mono" style="text-align: center; color: var(--text-muted);">${hlCnt}</td>
                  <td class="cell-mono font-bold" style="text-align: right;">${window.HrEngine.formatDurationLabel ? window.HrEngine.formatDurationLabel(totMins) : `${Math.round(totMins / 60)}h`}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div style="padding: 8px 16px; font-size: 11px; color: var(--text-muted); border-top: 1px solid var(--border-subtle);">
        Tip: Click any <strong>Employee name</strong> to open their full 7-column monthly calendar grid, or click any <strong>date badge</strong> to inspect/correct that day.
      </div>
    `;
  },

  _renderSingleEmployeeMonthCalendar(emp, days, monthName, yearNum, monNum, sums, leaves, onDuties, todayStr) {
    const firstDow = new Date(Date.UTC(yearNum, monNum - 1, 1)).getUTCDay(); // 0=Sun
    const weeksHeaders = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    let presentCnt = 0; let absentCnt = 0; let leaveCnt = 0; let offHolCnt = 0; let lateCnt = 0; let netMins = 0; let otMins = 0;

    const dayCards = days.map(d => {
      const rec = this._getDayAttendanceSummary(emp, d.dateStr, sums, leaves, onDuties, todayStr);
      const meta = this._getCalendarCellMeta(rec.status);
      if (['PRESENT', 'WORKING', 'ON_DUTY', 'HOLIDAY_WORKED', 'WEEKLY_OFF_WORKED'].includes(rec.status)) presentCnt++;
      else if (['HALF_DAY', 'HALF_DAY_LEAVE', 'SHORT_HOURS'].includes(rec.status)) presentCnt += 0.5;
      else if (rec.status === 'ABSENT') absentCnt++;
      else if (rec.status === 'LEAVE') leaveCnt++;
      else if (['HOLIDAY', 'WEEKLY_OFF'].includes(rec.status)) offHolCnt++;
      if (rec.is_late) lateCnt++;
      netMins += Number(rec.net_mins || 0);
      otMins += Number(rec.approved_ot_mins || rec.eligible_ot_mins || 0);

      const inHm = rec.first_in ? window.HrEngine.formatTimeHm(rec.first_in) : '';
      const outHm = rec.last_out ? window.HrEngine.formatTimeHm(rec.last_out) : '';
      const isToday = d.dateStr === todayStr;

      return `
        <div
          onclick="window.HrModule.openRegisterDayModal('${this.esc(emp.id)}', '${d.dateStr}')"
          style="min-height: 92px; padding: 8px; border-radius: 6px; border: 1px solid ${isToday ? 'var(--primary-400, #60a5fa)' : meta.border}; background: ${meta.bg}; cursor: pointer; display: flex; flex-direction: column; justify-content: space-between; gap: 4px;"
        >
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="cell-mono" style="font-weight: 800; font-size: 13px; ${isToday ? 'color:var(--primary-300);' : ''}">${d.day}</span>
            <span style="padding: 1px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 700; background: rgba(0,0,0,0.22); color: ${meta.color};">${meta.code}</span>
          </div>
          <div style="font-size: 11px; font-weight: 600; color: ${meta.color};">${this.esc(meta.label)}</div>
          ${inHm ? `<div class="cell-mono" style="font-size: 10px; color: var(--text-primary);">${inHm} &rarr; ${outHm || (rec.missing_punch ? 'MISS' : '...')}</div>` : ''}
          <div style="display:flex; justify-content:space-between; font-size: 10px; color: var(--text-muted);">
            <span>${rec.net_mins > 0 ? this.esc(rec.net_hours_label) : (rec.holiday_name ? this.esc(rec.holiday_name) : '')}</span>
            <span>${rec.is_late ? `<strong style="color:var(--color-warning);">Late</strong>` : ''}</span>
          </div>
        </div>
      `;
    });

    const leadingBlanks = Array.from({ length: firstDow }, () => `<div style="min-height:92px; border-radius:6px; border:1px dashed rgba(148,163,184,0.12); background:rgba(0,0,0,0.04);"></div>`).join('');

    return `
      <div id="reg-single-emp-calendar" style="padding: 14px 16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
          <div>
            <strong style="font-size:14px;">${this.esc(emp.full_name)}</strong>
            <span class="cell-mono" style="color:var(--primary-300); font-size:12px;">(${this.esc(emp.employee_code)})</span>
            <span style="font-size:12px; color:var(--text-muted);"> &bull; ${this.esc(this.getBranchName(emp.plant_id))}</span>
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap; font-size:11.5px; align-items:center;">
            <span>Present: <strong style="color:var(--color-success);">${presentCnt}d</strong></span>
            <span>Absent: <strong style="color:var(--color-danger);">${absentCnt}d</strong></span>
            <span>Leaves: <strong>${leaveCnt}d</strong></span>
            <span>Holidays/WO: <strong>${offHolCnt}d</strong></span>
            <span>Late: <strong style="color:var(--color-warning);">${lateCnt}</strong></span>
            <span>Net Hrs: <strong>${window.HrEngine.formatDurationLabel ? window.HrEngine.formatDurationLabel(netMins) : Math.round(netMins / 60) + 'h'}</strong></span>
            <span>OT: <strong>${otMins}m</strong></span>
            <button type="button" class="btn btn-secondary btn-xs" onclick="window.HrModule.registerCalendarEmpId='ALL'; window.HrModule.refreshBody();">&larr; All Employees Matrix</button>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin-bottom: 6px;">
          ${weeksHeaders.map((w, idx) => `<div style="text-align:center; font-size:11px; font-weight:700; padding:4px; color:${idx === 0 ? '#f87171' : 'var(--text-secondary)'};">${w}</div>`).join('')}
        </div>
        <div style="display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px;">
          ${leadingBlanks}${dayCards.join('')}
        </div>
      </div>
    `;
  },

  openRegisterDayModal(empId, dateStr) {
    const emp = window.DB.getById('hr_employees', empId);
    if (!emp) return;
    const sums = window.DB.getAll('hr_daily_attendance') || [];
    const leaves = (window.DB.getAll('hr_leave_applications') || []).filter(l => l.status === 'APPROVED');
    const onDuties = (window.DB.getAll('hr_onduty_requests') || []).filter(o => o.status === 'APPROVED');
    const todayStr = window.HrEngine.getServerNow().dateStr;
    const rec = this._getDayAttendanceSummary(emp, dateStr, sums, leaves, onDuties, todayStr);
    const meta = this._getCalendarCellMeta(rec.status);

    window.State.showModal({
      title: `Daily Register Details: ${this.esc(emp.full_name)} (${dateStr})`,
      maxWidth: '500px',
      contentHtml: `
        <div style="font-size: 12.5px;">
          <table class="data-table">
            <tbody>
              <tr><td>Employee</td><td><strong>${this.esc(emp.full_name)}</strong> <span class="cell-mono">(${this.esc(emp.employee_code)})</span></td></tr>
              <tr><td>Date</td><td class="cell-mono">${this.esc(dateStr)}</td></tr>
              <tr><td>Shift</td><td class="cell-mono">${this.esc(rec.shift_code || '—')} (v${rec.shift_version || 1})</td></tr>
              <tr><td>Attendance Status</td><td><span class="badge" style="background:${meta.bg}; border:1px solid ${meta.border}; color:${meta.color};">${this.esc(rec.status)}</span></td></tr>
              <tr><td>First In / Last Out</td><td class="cell-mono">${rec.first_in ? window.HrEngine.formatTime12h(rec.first_in) : '—'} &rarr; ${rec.last_out ? window.HrEngine.formatTime12h(rec.last_out) : '—'}</td></tr>
              <tr><td>Break / Net Hours</td><td class="cell-mono">${rec.deducted_break_mins || 0}m &bull; <strong>${this.esc(rec.net_hours_label || '0h 00m')}</strong></td></tr>
              <tr><td>OT Minutes</td><td class="cell-mono">${rec.approved_ot_mins || rec.eligible_ot_mins || 0}m</td></tr>
              ${rec.holiday_name ? `<tr><td>Holiday</td><td>${this.esc(rec.holiday_name)}</td></tr>` : ''}
              ${rec.leave_code ? `<tr><td>Leave Code</td><td>${this.esc(rec.leave_code)}</td></tr>` : ''}
              ${rec.on_duty_ref ? `<tr><td>On-Duty Ref</td><td>${this.esc(rec.on_duty_ref)}</td></tr>` : ''}
            </tbody>
          </table>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:14px;">
            <button class="btn btn-secondary btn-sm" onclick="window.HrModule._userSelectedDate=true; window.HrModule._userSelectedMonth=true; window.HrModule.selectedDate='${dateStr}'; window.HrModule.selectedMonth='${dateStr.slice(0,7)}'; window.HrModule.registerViewMode='LIST'; window.State.closeModal(); window.HrModule.refreshBody();">Open Day in Table</button>
            <button class="btn btn-primary btn-sm" onclick="window.State.closeModal(); window.HrModule.showCorrectionModal('CORRECTION', '${this.esc(emp.id)}', '${dateStr}');">Request Correction</button>
          </div>
        </div>
      `
    });
  },

  recomputeDateAll() {
    (window.DB.getAll('hr_employees') || []).forEach(e => {
      window.HrEngine.recomputeDailyAttendance(e.id, this.selectedDate);
    });
    window.State.showToast(`Recomputed daily summaries for ${this.selectedDate}.`, 'success');
    this.refreshBody();
  },

  showConflictModal(empId, dateStr) {
    window.State.showModal({
      title: `Resolve Leave vs Punch Conflict (${dateStr})`,
      maxWidth: '460px',
      contentHtml: `
        <div style="font-size: 13px; margin-bottom: 14px;">Employee punched in on an approved leave day. Select manager decision:</div>
        <div style="display: flex; flex-direction: column; gap: 8px;">
          <button class="btn btn-primary" onclick="window.HrModule.resolveConflict('${empId}', '${dateStr}', 'CANCEL_LEAVE')">Cancel Approved Leave &amp; Keep Attendance</button>
          <button class="btn btn-secondary" onclick="window.HrModule.resolveConflict('${empId}', '${dateStr}', 'CONVERT_HALF_DAY')">Convert Leave to Half-Day (0.5d)</button>
          <button class="btn btn-outline" style="color:var(--color-danger);" onclick="window.HrModule.resolveConflict('${empId}', '${dateStr}', 'REJECT_PUNCH')">Reject Punch &amp; Retain Leave</button>
        </div>
      `
    });
  },

  resolveConflict(empId, dateStr, action) {
    try {
      window.HrEngine.resolveLeavePunchConflict(empId, dateStr, action);
      window.State.closeModal();
      window.State.showToast(`Leave-punch conflict resolved (${action}).`, 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  // =========================================================================
  // TAB 5: VERSIONED SHIFTS, ROSTERS & HOLIDAY BRIDGE (SHF-02..07)
  // =========================================================================

  renderShiftsRostersTab() {
    const rawShifts = window.DB.getAll('hr_shifts') || [];
    const rosters = window.DB.getAll('hr_rosters') || [];
    const holidays = (window.DB.getAll('holidays') || []).filter(h => h.active_yn !== false);

    // Sorting rule:
    // 1. Inactive shifts must show LAST (Active shifts first).
    // 2. Between entries of the same status (e.g. between all inactive entries, or between active entries),
    //    the most recent must be on top (sorted by updated_at / created_at / effective_from descending).
    const shifts = [...rawShifts].sort((a, b) => {
      const aInactive = (a.status || 'Active').toLowerCase() === 'inactive';
      const bInactive = (b.status || 'Active').toLowerCase() === 'inactive';

      // Inactive shifts show last
      if (!aInactive && bInactive) return -1;
      if (aInactive && !bInactive) return 1;

      // Within the same status (most recent on top):
      const timeA = Date.parse(a.updated_at || a.created_at || a.effective_from || '1970-01-01');
      const timeB = Date.parse(b.updated_at || b.created_at || b.effective_from || '1970-01-01');
      const valA = isNaN(timeA) ? 0 : timeA;
      const valB = isNaN(timeB) ? 0 : timeB;
      if (valB !== valA) return valB - valA;

      const effComp = String(b.effective_from || '').localeCompare(String(a.effective_from || ''));
      if (effComp !== 0) return effComp;

      return (Number(b.version) || 1) - (Number(a.version) || 1);
    });

    return `
      <div class="content-card" style="margin-bottom: 14px;">
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center;">
          <div class="card-title" style="font-size: 14px; font-weight: 700;">Effective-Dated Versioned Shift Definitions</div>
          <button class="btn btn-primary btn-sm" onclick="window.HrModule.showShiftModal()">+ New Shift</button>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Code &amp; Ver</th>
                <th>Shift Name</th>
                <th>Status</th>
                <th>Type &amp; Timing</th>
                <th>Std / Break / Min Day</th>
                <th>OT Basis &amp; Caps</th>
                <th>Effective Window</th>
                <th class="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              ${shifts.length === 0 ? `
                <tr><td colspan="8" style="text-align:center; padding:18px; color:var(--text-muted);">No shift definitions found. Click "+ New Shift" to create one.</td></tr>
              ` : shifts.map(s => {
                const isInactive = (s.status || 'Active').toLowerCase() === 'inactive';
                return `
                <tr style="${isInactive ? 'opacity: 0.72; background: rgba(248, 250, 252, 0.7);' : ''}">
                  <td class="cell-mono font-bold">${this.esc(s.code)} <span class="badge badge-info">v${s.version || 1}</span></td>
                  <td>${this.esc(s.name)}</td>
                  <td>
                    ${isInactive
                      ? '<span class="badge badge-danger" style="font-size: 10.5px;">Inactive</span>'
                      : '<span class="badge badge-success" style="font-size: 10.5px;">Active</span>'}
                  </td>
                  <td><span class="badge badge-subtle">${this.esc(s.shift_type)}</span> <span class="cell-mono">${s.start_time} - ${s.end_time}</span></td>
                  <td class="cell-mono" style="font-size: 11px;">${s.standard_hours}h / ${s.standard_break_mins}m / Full ${s.full_day_min_mins}m</td>
                  <td style="font-size: 11px;">${this.esc(s.ot_basis)} (Min ${s.ot_min_mins}m, Cap ${s.ot_daily_cap_mins}m/d)</td>
                  <td class="cell-mono" style="font-size: 11px;">${s.effective_from} to ${s.effective_to}</td>
                  <td class="text-right" style="white-space: nowrap;">
                    <button class="btn btn-secondary btn-xs" onclick="window.HrModule.showShiftModal('${s.id}')">Edit / New Ver</button>
                    ${isInactive ? `
                      <button class="btn btn-outline btn-xs" style="color:var(--color-success); border-color:var(--color-success); margin-left:4px;" onclick="window.HrModule.toggleShiftStatus('${s.id}')" title="Reactivate Shift">Activate</button>
                    ` : `
                      <button class="btn btn-outline btn-xs" style="color:var(--color-danger); border-color:var(--color-danger); margin-left:4px;" onclick="window.HrModule.toggleShiftStatus('${s.id}')" title="Mark Shift Inactive">Inactivate</button>
                    `}
                  </td>
                </tr>
              `;}).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 14px;">
        <div class="content-card" style="margin: 0;">
          <div class="card-header" style="display: flex; justify-content: space-between; align-items: center;">
            <div class="card-title" style="font-size: 14px; font-weight: 700;">Date-Wise Rosters &amp; Weekly-Off Overrides</div>
            <button class="btn btn-secondary btn-xs" onclick="window.HrModule.showRosterModal()">+ Add Roster Override</button>
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead><tr><th>Employee</th><th>Date / Range</th><th>Shift</th><th>Weekly Off?</th></tr></thead>
              <tbody>
                ${rosters.length === 0 ? `<tr><td colspan="4" style="text-align:center; padding:18px; color:var(--text-muted);">Using employee base shift &amp; weekly-off rules. Add roster overrides above.</td></tr>` : rosters.map(r => `
                  <tr>
                    <td>${this.esc(r.employee_name || r.employee_id)}</td>
                    <td class="cell-mono">${this.esc(r.date || `${r.from_date}..${r.to_date}`)}</td>
                    <td class="cell-mono">${this.esc(r.shift_id)}</td>
                    <td>${r.is_weekly_off ? '<span class="badge badge-info">Weekly Off</span>' : '<span class="badge badge-subtle">Working</span>'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="content-card" style="margin: 0;">
          <div class="card-header" style="display: flex; justify-content: space-between; align-items: center;">
            <div class="card-title" style="font-size: 14px; font-weight: 700;">Integrated Holiday Calendar (${holidays.length})</div>
            <a href="#/holiday-master" class="btn btn-outline btn-xs">Open Holiday Master</a>
          </div>
          <div style="padding: 10px 14px; max-height: 220px; overflow-y: auto; font-size: 12px;">
            ${holidays.slice(0, 10).map(h => `
              <div style="display:flex; justify-content:space-between; padding: 5px 0; border-bottom: 1px dashed var(--border-subtle);">
                <span><strong>${this.esc(h.holiday_name)}</strong> (${this.esc(h.applicable_level)})</span>
                <span class="cell-mono">${String(h.holiday_date || '').slice(0, 10)}</span>
              </div>
            `).join('') || '<div style="color:var(--text-muted); text-align:center;">No active holidays configured in Holiday Master.</div>'}
          </div>
        </div>
      </div>
    `;
  },

  showShiftModal(shiftId = null) {
    const sh = shiftId ? window.DB.getById('hr_shifts', shiftId) : null;
    const s = sh || {
      code: '', name: '', shift_type: 'REGULAR', start_time: '09:00', end_time: '18:00',
      standard_hours: 8, standard_break_mins: 60, paid_break_cap_mins: 15,
      grace_late_mins: 15, full_day_min_mins: 465, half_day_min_mins: 240,
      ot_basis: 'AFTER_SHIFT_END', ot_min_mins: 30, ot_round_mins: 15, ot_daily_cap_mins: 180,
      effective_from: window.HrEngine.getServerNow().dateStr
    };
    const nextVerEstimate = sh ? ((Number(sh.version) || 1) + 1) : 1;
    window.State.showModal({
      title: sh ? `Edit Shift / New Version (Creates v${nextVerEstimate}): ${this.esc(s.name)}` : 'Create Shift Definition',
      maxWidth: '680px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitShiftForm('${sh ? sh.id : ''}')" style="display:grid; grid-template-columns: repeat(3, 1fr); gap:10px;">
          <div class="form-group"><label class="form-label">Code <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="text" id="sh-code" class="form-control cell-mono" value="${this.esc(s.code)}" required /></div>
          <div class="form-group" style="grid-column: span 2;"><label class="form-label">Name <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="text" id="sh-name" class="form-control" value="${this.esc(s.name)}" required /></div>
          <div class="form-group"><label class="form-label">Type</label><select id="sh-type" class="form-control"><option value="REGULAR" ${s.shift_type === 'REGULAR' ? 'selected' : ''}>Regular</option><option value="OVERNIGHT" ${s.shift_type === 'OVERNIGHT' ? 'selected' : ''}>Overnight</option><option value="SPLIT" ${s.shift_type === 'SPLIT' ? 'selected' : ''}>Split Shift</option></select></div>
          <div class="form-group"><label class="form-label">Start Time <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="time" id="sh-start" class="form-control" value="${s.start_time}" required /></div>
          <div class="form-group"><label class="form-label">End Time <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="time" id="sh-end" class="form-control" value="${s.end_time}" required /></div>
          <div class="form-group"><label class="form-label">Std Hours</label><input type="number" step="0.5" id="sh-stdhrs" class="form-control" value="${s.standard_hours}" /></div>
          <div class="form-group"><label class="form-label">Unpaid Break (m)</label><input type="number" id="sh-brk" class="form-control" value="${s.standard_break_mins}" /></div>
          <div class="form-group"><label class="form-label">Full-Day Min (m)</label><input type="number" id="sh-fullm" class="form-control" value="${s.full_day_min_mins}" /></div>
          <div class="form-group"><label class="form-label">Half-Day Min (m)</label><input type="number" id="sh-halfm" class="form-control" value="${s.half_day_min_mins}" /></div>
          <div class="form-group"><label class="form-label">OT Basis</label><select id="sh-otbasis" class="form-control"><option value="AFTER_SHIFT_END" ${s.ot_basis === 'AFTER_SHIFT_END' ? 'selected' : ''}>After Shift End</option><option value="NET_ABOVE_STANDARD" ${s.ot_basis === 'NET_ABOVE_STANDARD' ? 'selected' : ''}>Net Above Std Hours</option></select></div>
          <div class="form-group"><label class="form-label">Effective From <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="date" id="sh-eff" class="form-control" value="${s.effective_from}" required /></div>
          <div class="form-group"><label class="form-label">Status (New Version)</label><select id="sh-status" class="form-control"><option value="Active" selected>Active</option><option value="Inactive">Inactive</option></select></div>
          <div style="grid-column: span 3; display:flex; justify-content:flex-end; gap:8px; padding-top:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Shift</button>
          </div>
        </form>
      `
    });
  },

  submitShiftForm(editId) {
    const res = window.HrEngine.saveShiftVersion({
      id: editId || undefined,
      code: document.getElementById('sh-code')?.value.trim().toUpperCase(),
      name: document.getElementById('sh-name')?.value.trim(),
      shift_type: document.getElementById('sh-type')?.value || 'REGULAR',
      start_time: document.getElementById('sh-start')?.value,
      end_time: document.getElementById('sh-end')?.value,
      standard_hours: Number(document.getElementById('sh-stdhrs')?.value || 8),
      standard_break_mins: Number(document.getElementById('sh-brk')?.value || 60),
      full_day_min_mins: Number(document.getElementById('sh-fullm')?.value || 465),
      half_day_min_mins: Number(document.getElementById('sh-halfm')?.value || 240),
      ot_basis: document.getElementById('sh-otbasis')?.value || 'AFTER_SHIFT_END',
      effective_from: document.getElementById('sh-eff')?.value,
      status: 'Active' // Create new version with Activate status per user requirement
    });
    window.State.closeModal();
    const verMsg = res.versioned
      ? `Created new shift version v${res.record.version} for "${res.record.name}" with Active status.`
      : `Shift "${res.record.name}" saved with Active status.`;
    window.State.showToast(verMsg, 'success');
    this.refreshBody();
  },

  toggleShiftStatus(shiftId) {
    const shift = window.DB.getById('hr_shifts', shiftId);
    if (!shift) return;
    const isInactive = (shift.status || 'Active').toLowerCase() === 'inactive';
    const nextStatus = isInactive ? 'Active' : 'Inactive';

    const confirmed = window.confirm(`Are you sure you want to mark shift "${shift.name}" (${shift.code} v${shift.version || 1}) as ${nextStatus}?`);
    if (!confirmed) return;

    const nowIso = new Date().toISOString();
    const updated = {
      ...shift,
      status: nextStatus,
      updated_at: nowIso
    };

    window.DB.update('hr_shifts', shift.id, updated);
    if (typeof window.DB._syncHrCollectionRecord === 'function') {
      window.DB._syncHrCollectionRecord('hr_shifts', updated, 'POST');
    }
    window.DB.logAudit(
      nextStatus === 'Inactive' ? 'SHIFT_DEACTIVATED' : 'SHIFT_ACTIVATED',
      'HR_SHIFTS',
      shift.id,
      `Shift "${shift.name}" (${shift.code} v${shift.version || 1}) marked ${nextStatus}.`
    );
    window.State.showToast(`Shift "${shift.name}" is now ${nextStatus}.`, 'success');
    this.refreshBody();
  },

  showRosterModal() {
    const emps = (window.DB.getAll('hr_employees') || []).filter(e => e.status === 'Active');
    const shifts = window.DB.getAll('hr_shifts') || [];
    window.State.showModal({
      title: 'Add Date-Wise Shift / Weekly-Off Roster Override',
      maxWidth: '480px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitRosterOverride()" style="display:flex; flex-direction:column; gap:10px;">
          <div class="form-group"><label class="form-label">Employee <span style="color: #ef4444; font-weight: 700;">*</span></label><select id="ros-emp" class="form-control">${emps.map(e => `<option value="${e.id}">${this.esc(e.full_name)} (${this.esc(e.employee_code)})</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Date <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="date" id="ros-date" class="form-control" value="${window.HrEngine.getServerNow().dateStr}" required /></div>
          <div class="form-group"><label class="form-label">Shift</label><select id="ros-shift" class="form-control">${shifts.map(s => `<option value="${s.id}">${this.esc(s.name)}</option>`).join('')}</select></div>
          <label style="display:flex; gap:6px; align-items:center; font-size: 12.5px;"><input type="checkbox" id="ros-wo" /> Mark Date as Weekly Off</label>
          <button type="submit" class="btn btn-primary">Save Roster Override</button>
        </form>
      `
    });
  },

  submitRosterOverride() {
    const empId = document.getElementById('ros-emp')?.value;
    const emp = window.DB.getById('hr_employees', empId);
    const date = document.getElementById('ros-date')?.value;
    const shiftId = document.getElementById('ros-shift')?.value;
    const isWo = Boolean(document.getElementById('ros-wo')?.checked);
    window.DB.upsert('hr_rosters', {
      id: `ROS-${empId}-${date}`,
      employee_id: empId,
      employee_name: emp ? emp.full_name : empId,
      date,
      shift_id: shiftId,
      is_weekly_off: isWo,
      status: 'ACTIVE'
    });
    window.HrEngine.recomputeDailyAttendance(empId, date);
    window.State.closeModal();
    window.State.showToast('Roster override saved.', 'success');
    this.refreshBody();
  },

  // =========================================================================
  // TAB 6: CORRECTIONS, MANUAL ATTENDANCE & ON-DUTY (COR-01..07 / SHF-04)
  // =========================================================================

  renderCorrectionsTab() {
    const corrs = window.DB.getAll('hr_corrections') || [];
    const ods = window.DB.getAll('hr_onduty_requests') || [];
    const { user: actingUser } = window.HrEngine.getActingEmployee();

    return `
      <div class="content-card" style="margin-bottom: 14px;">
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
          <div class="card-title" style="font-size: 14px; font-weight: 700;">Attendance Corrections &amp; Authorized Manual Attendance</div>
          <div style="display: flex; gap: 8px;">
            <button class="btn btn-secondary btn-sm" onclick="window.HrModule.showCorrectionModal('MANUAL_ATTENDANCE')">+ Manual Attendance Request</button>
            <button class="btn btn-primary btn-sm" onclick="window.HrModule.showCorrectionModal('CORRECTION')">+ Correction Request</button>
          </div>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr><th>ID & Type</th><th>Employee</th><th>Date</th><th>In - Out</th><th>Category & Reason</th><th>Flags & Approver</th><th>Status</th><th class="text-right">Action</th></tr>
            </thead>
            <tbody>
              ${corrs.length === 0 ? `<tr><td colspan="8" style="text-align:center; padding: 20px; color: var(--text-muted);">No correction requests submitted.</td></tr>` : corrs.map(c => `
                <tr>
                  <td><div class="cell-mono" style="font-size: 11px;">${this.esc(c.id)}</div><span class="badge badge-subtle">${this.esc(c.request_type)}</span></td>
                  <td><strong>${this.esc(c.employee_name)}</strong><div style="font-size:10.5px; color:var(--text-muted);">${this.esc(c.employee_code)}</div></td>
                  <td class="cell-mono">${this.esc(c.attendance_date)}</td>
                  <td class="cell-mono">${this.esc(c.corrected_in_time || '—')} &rarr; ${this.esc(c.corrected_out_time || '—')}</td>
                  <td><span class="badge badge-info">${this.esc(c.category)}</span> ${this.esc(c.reason)}</td>
                  <td style="font-size: 11px;">
                    ${c.high_risk_ot_flag ? '<span class="badge badge-danger">Extends Hrs / OT</span> ' : ''}
                    ${c.repeated_monthly_flag ? '<span class="badge badge-warning">Repeated</span> ' : ''}
                    <div>Mgr: ${this.esc(c.assigned_approver_name || '—')}</div>
                    <div style="color:var(--text-muted); font-size:10px;">By: ${this.esc(c.applied_by_name || c.employee_name)} ${c.is_manager_submission ? '<span class="badge badge-warning" style="font-size:9px;">Mgr</span>' : ''}</div>
                  </td>
                  <td>
                    ${this.statusBadge(c.status)}
                    ${c.status === 'REJECTED' && (c.rejection_reason || c.decision_remarks) ? `<div style="font-size:10.5px; color:#f87171; margin-top:3px;">Reason: ${this.esc(c.rejection_reason || c.decision_remarks)}</div>` : ''}
                  </td>
                  <td class="text-right">
                    ${c.status === 'PENDING_APPROVAL' ? (
                      actingUser && c.applied_by_user_id && String(c.applied_by_user_id) === String(actingUser.id)
                        ? '<span class="badge badge-subtle" title="Segregation of Duties: Cannot approve request submitted by self" style="font-size:10px;">Self-Submitted</span>'
                        : `
                          <button class="btn btn-primary btn-xs" onclick="window.HrModule.handleApproveCorrection('${c.id}', 'APPROVE')">Approve</button>
                          <button class="btn btn-outline btn-xs" style="color:var(--color-danger);" onclick="window.HrModule.handleApproveCorrection('${c.id}', 'REJECT')">Reject</button>
                        `
                    ) : `<span style="font-size:11px; color:var(--text-muted);">${this.esc(c.approved_by || '—')}</span>`}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="content-card">
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center;">
          <div class="card-title" style="font-size: 14px; font-weight: 700;">On-Duty / Official Visit / Pickup &amp; RSA Requests</div>
          <button class="btn btn-secondary btn-sm" onclick="window.HrModule.showOnDutyModal()">+ Request On-Duty</button>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead><tr><th>Employee</th><th>Dates</th><th>Purpose / Job Card</th><th>Status</th><th class="text-right">Action</th></tr></thead>
            <tbody>
              ${ods.length === 0 ? `<tr><td colspan="5" style="text-align:center; padding: 18px; color:var(--text-muted);">No On-Duty requests.</td></tr>` : ods.map(od => `
                <tr>
                  <td>${this.esc(od.employee_name)}</td>
                  <td class="cell-mono">${od.from_date} to ${od.to_date}</td>
                  <td>${this.esc(od.purpose)} ${od.job_card_no ? `<span class="badge badge-info">JC: ${this.esc(od.job_card_no)}</span>` : ''}</td>
                  <td>
                    ${this.statusBadge(od.status)}
                    ${od.status === 'REJECTED' && (od.rejection_reason || od.decision_remarks) ? `<div style="font-size:10.5px; color:#f87171; margin-top:3px;">Reason: ${this.esc(od.rejection_reason || od.decision_remarks)}</div>` : ''}
                  </td>
                  <td class="text-right">
                    ${od.status === 'PENDING_APPROVAL' ? `
                      <button class="btn btn-primary btn-xs" onclick="window.HrModule.handleOnDutyDecision('${od.id}', 'APPROVE')">Approve</button>
                      <button class="btn btn-outline btn-xs" style="color:var(--color-danger);" onclick="window.HrModule.handleOnDutyDecision('${od.id}', 'REJECT')">Reject</button>
                    ` : '—'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  showCorrectionModal(type = 'CORRECTION', empId = '', dateStr = '') {
    const emps = (window.DB.getAll('hr_employees') || []).filter(e => e.status === 'Active' || e.status === 'On Notice');
    const { emp } = window.HrEngine.getActingEmployee();
    const defEmp = empId || (emp ? emp.id : (emps[0] ? emps[0].id : ''));
    const now = window.HrEngine.getServerNow();
    const defDate = dateStr || now.dateStr;
    window.State.showModal({
      title: type === 'MANUAL_ATTENDANCE' ? 'Request Authorized Manual Attendance' : 'Submit Attendance Correction Request',
      maxWidth: '520px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitCorrectionForm('${type}')" style="display:flex; flex-direction:column; gap:10px;">
          <div style="font-size:11px; color:var(--text-muted); display:flex; justify-content:space-between; align-items:center;">
            <span>Current System Date &amp; Time:</span>
            <strong class="cell-mono" style="color:var(--text-primary);">${this.esc(now.localDateTime12h)}</strong>
          </div>
          <div class="form-group">
            <label class="form-label">Employee <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <select id="cor-emp" class="form-control" onchange="window.HrModule._refreshCorrectionValidation()">${emps.map(e => `<option value="${e.id}" ${e.id === defEmp ? 'selected' : ''}>${this.esc(e.full_name)} (${this.esc(e.employee_code)})</option>`).join('')}</select>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div class="form-group">
              <label class="form-label">Attendance Date <span style="color: #ef4444; font-weight: 700;">*</span></label>
              <input type="date" id="cor-date" class="form-control" value="${defDate}" onchange="window.HrModule._refreshCorrectionValidation()" required />
            </div>
            <div class="form-group">
              <label class="form-label">Correction Type <span style="color: #ef4444; font-weight: 700;">*</span></label>
              <select id="cor-correction-type" class="form-control" onchange="window.HrModule._onCorrectionTypeChange()">
                <option value="MISSED_IN">Missed Punch In</option>
                <option value="MISSED_OUT" selected>Missed Punch Out</option>
                <option value="BOTH">Both Punch In and Punch Out</option>
              </select>
            </div>
          </div>
          <div id="cor-period-alert" style="padding:9px 12px; border-radius:6px; font-size:12px; font-weight:600; display:none;"></div>
          <div id="cor-dup-warning" style="display:none; font-size:11.5px; padding:7px 10px; border-radius:6px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.3); color:#f87171;"></div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div class="form-group" id="cor-in-group" style="display:none;">
              <label class="form-label">Actual Punch In Time</label>
              <input type="time" id="cor-in" class="form-control" value="09:00" />
            </div>
            <div class="form-group" id="cor-out-group">
              <label class="form-label">Actual Punch Out Time</label>
              <input type="time" id="cor-out" class="form-control" value="18:00" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Evidence / Job Card Ref</label>
            <input type="text" id="cor-ev" class="form-control" placeholder="e.g. JC/2026/0012 or Manager email" />
          </div>
          <div class="form-group">
            <label class="form-label">Reason <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <textarea id="cor-reason" class="form-control" rows="2" required placeholder="Explain actual punch time or reason..." oninput="window.HrModule._refreshCorrectionValidation()"></textarea>
          </div>
          <label style="display:flex; align-items:center; gap:6px; font-size:11.5px;">
            <input type="checkbox" id="cor-hr-override" onchange="window.HrModule._refreshCorrectionValidation()" /> HR Exception Override (Past Allowed Period)
          </label>
          <button type="submit" id="cor-submit-btn" class="btn btn-primary">Submit Request (Original Punches Preserved)</button>
        </form>
      `
    });
    setTimeout(() => {
      this._onCorrectionTypeChange();
      this._refreshCorrectionValidation();
    }, 0);
  },

  _onCorrectionTypeChange() {
    const val = document.getElementById('cor-correction-type')?.value;
    const inGrp = document.getElementById('cor-in-group');
    const outGrp = document.getElementById('cor-out-group');
    if (inGrp && outGrp) {
      if (val === 'MISSED_IN') {
        inGrp.style.display = 'block';
        outGrp.style.display = 'none';
      } else if (val === 'MISSED_OUT') {
        inGrp.style.display = 'none';
        outGrp.style.display = 'block';
      } else {
        inGrp.style.display = 'block';
        outGrp.style.display = 'block';
      }
    }
  },

  _refreshCorrectionDupWarning() {
    this._refreshCorrectionValidation();
  },

  _refreshCorrectionValidation() {
    const warn = document.getElementById('cor-dup-warning');
    const alert = document.getElementById('cor-period-alert');
    const btn = document.getElementById('cor-submit-btn');
    const empId = document.getElementById('cor-emp')?.value;
    const dateVal = String(document.getElementById('cor-date')?.value || '').trim().slice(0, 10);
    const reasonVal = document.getElementById('cor-reason')?.value || '';
    const hrOverride = Boolean(document.getElementById('cor-hr-override')?.checked);

    if (!empId || !dateVal) return;

    // Check duplicate requests
    const existing = (window.DB.getAll('hr_corrections') || []).find(c =>
      String(c.employee_id) === String(empId) &&
      String(c.attendance_date || '').slice(0, 10) === dateVal &&
      !['REJECTED', 'CANCELLED'].includes(String(c.status || '').toUpperCase())
    );
    if (existing) {
      if (warn) {
        const label = existing.request_type === 'MANUAL_ATTENDANCE' ? 'Manual Attendance Request' : 'Correction Request';
        warn.textContent = `Multiple requests blocked: A ${label} (${existing.id}, Status: ${existing.status}) already exists for this employee on ${dateVal}.`;
        warn.style.display = 'block';
      }
      if (alert) alert.style.display = 'none';
      if (btn) btn.disabled = true;
      return;
    } else if (warn) {
      warn.style.display = 'none';
    }

    // Evaluate application period rule
    const { user } = window.HrEngine.getActingEmployee();
    const chk = window.HrEngine.validateApplicationPeriod({
      type: 'MISSED_PUNCH',
      targetDate: dateVal,
      employeeId: empId,
      actingUser: user,
      reason: reasonVal,
      specialOverride: hrOverride
    });

    if (alert) {
      alert.style.display = 'block';
      if (hrOverride) {
        alert.style.background = 'rgba(59, 130, 246, 0.15)';
        alert.style.border = '1px solid #3b82f6';
        alert.style.color = '#60a5fa';
        alert.textContent = 'ℹ️ Administrator-authorized exception active. Requires justification reason.';
        if (btn) btn.disabled = false;
      } else if (chk.allowed) {
        alert.style.background = 'rgba(16, 185, 129, 0.15)';
        alert.style.border = '1px solid #10b981';
        alert.style.color = '#34d399';
        alert.textContent = chk.note ? `✓ ${chk.note} — ${chk.message}` : `✓ ${chk.message}`;
        if (btn) btn.disabled = false;
      } else {
        alert.style.background = 'rgba(239, 68, 68, 0.15)';
        alert.style.border = '1px solid #ef4444';
        alert.style.color = '#f87171';
        alert.textContent = `⚠️ ${chk.message}`;
        if (btn) btn.disabled = true;
      }
    }
  },

  submitCorrectionForm(type) {
    try {
      const cType = document.getElementById('cor-correction-type')?.value || 'BOTH';
      window.HrEngine.submitCorrectionRequest({
        request_type: type,
        correction_type: cType,
        employee_id: document.getElementById('cor-emp')?.value,
        attendance_date: document.getElementById('cor-date')?.value,
        category: document.getElementById('cor-cat')?.value,
        corrected_in_time: (cType === 'MISSED_OUT' ? '' : document.getElementById('cor-in')?.value),
        corrected_out_time: (cType === 'MISSED_IN' ? '' : document.getElementById('cor-out')?.value),
        evidence_ref: document.getElementById('cor-ev')?.value,
        reason: document.getElementById('cor-reason')?.value,
        special_window_override: Boolean(document.getElementById('cor-hr-override')?.checked)
      });
      window.State.closeModal();
      window.State.showToast(`${type} request submitted for approval.`, 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  handleApproveCorrection(id, decision, remarks = '') {
    try {
      const rec = window.DB.getById('hr_corrections', id);
      if (!rec) throw new Error('Correction record not found.');
      const { user } = window.HrEngine.getActingEmployee();
      const permAction = rec.request_type === 'MANUAL_ATTENDANCE' ? 'HR_MANUAL_ATTENDANCE_APPROVE' : 'HR_CORRECTION_APPROVE';
      const guard = window.HrEngine.canApproveRecord(user, rec.employee_id, permAction);
      if (!guard.allowed) throw new Error(guard.reason);

      const isReject = decision === 'REJECT' || decision === 'REJECTED';
      const cleanRemarks = String(remarks || '').trim();
      if (isReject && !cleanRemarks) {
        const typeLabel = rec.request_type === 'MANUAL_ATTENDANCE' ? 'Manual Attendance' : 'Correction';
        this.promptRejectReason({
          title: `Reject ${typeLabel} Request (${this.esc(rec.id)})`,
          summaryHtml: `Employee: <strong>${this.esc(rec.employee_name)}</strong> (${this.esc(rec.employee_code)}) &bull; Date: <span class="cell-mono">${this.esc(rec.attendance_date)}</span>`,
          onConfirm: (reason) => this.handleApproveCorrection(id, decision, reason)
        });
        return;
      }

      window.HrEngine.decideCorrectionRequest(id, decision, cleanRemarks);
      window.State.showToast(`Correction ${isReject ? 'rejected' : 'approved'} cleanly.`, 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  showOnDutyModal() {
    const emps = (window.DB.getAll('hr_employees') || []).filter(e => e.status === 'Active');
    const todayStr = window.HrEngine.getServerNow().dateStr;
    window.State.showModal({
      title: 'Request On-Duty / Vehicle Pickup / Roadside Assistance',
      maxWidth: '480px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitOnDutyForm()" style="display:flex; flex-direction:column; gap:10px;">
          <div class="form-group"><label class="form-label">Employee <span style="color: #ef4444; font-weight: 700;">*</span></label><select id="od-emp" class="form-control">${emps.map(e => `<option value="${e.id}">${this.esc(e.full_name)}</option>`).join('')}</select></div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div class="form-group"><label class="form-label">From Date</label><input type="date" id="od-from" class="form-control" value="${todayStr}" required /></div>
            <div class="form-group"><label class="form-label">To Date</label><input type="date" id="od-to" class="form-control" value="${todayStr}" required /></div>
          </div>
          <div class="form-group"><label class="form-label">Job Card # (Optional)</label><input type="text" id="od-jc" class="form-control" placeholder="e.g. JC/MSC1/2026/0014" /></div>
          <div class="form-group"><label class="form-label">Official Visit Purpose <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="text" id="od-purpose" class="form-control" required placeholder="Customer pickup / Parts collection / RSA" /></div>
          <button type="submit" class="btn btn-primary">Submit On-Duty Request</button>
        </form>
      `
    });
  },

  submitOnDutyForm() {
    const emp = window.DB.getById('hr_employees', document.getElementById('od-emp')?.value);
    const rec = {
      id: `OD-${Date.now().toString(36).toUpperCase()}`,
      employee_id: emp.id,
      employee_name: emp.full_name,
      from_date: document.getElementById('od-from')?.value,
      to_date: document.getElementById('od-to')?.value,
      job_card_no: document.getElementById('od-jc')?.value.trim() || '',
      purpose: document.getElementById('od-purpose')?.value.trim(),
      status: 'PENDING_APPROVAL',
      created_at: window.HrEngine.getServerNow().iso
    };
    window.DB.insert('hr_onduty_requests', rec);
    window.State.closeModal();
    window.State.showToast('On-Duty request submitted.', 'success');
    this.refreshBody();
  },

  handleOnDutyDecision(odId, decision, remarks = '') {
    try {
      const { user } = window.HrEngine.getActingEmployee();
      const rec = window.DB.getById('hr_onduty_requests', odId);
      if (!rec) throw new Error('On-Duty request not found.');
      const guard = window.HrEngine.canApproveRecord(user, rec.employee_id, 'HR_CORRECTION_APPROVE');
      if (!guard.allowed) throw new Error(guard.reason);

      const isReject = decision === 'REJECT' || decision === 'REJECTED';
      const cleanRemarks = String(remarks || '').trim();
      if (isReject && !cleanRemarks) {
        this.promptRejectReason({
          title: `Reject On-Duty Request (${this.esc(rec.id)})`,
          summaryHtml: `Employee: <strong>${this.esc(rec.employee_name)}</strong> &bull; Dates: <span class="cell-mono">${this.esc(rec.from_date)} to ${this.esc(rec.to_date)}</span>`,
          onConfirm: (reason) => this.handleOnDutyDecision(odId, decision, reason)
        });
        return;
      }

      window.DB.update('hr_onduty_requests', odId, {
        status: decision === 'APPROVE' || decision === 'APPROVED' ? 'APPROVED' : 'REJECTED',
        approved_by: user.full_name || user.username,
        decision_remarks: cleanRemarks,
        rejection_reason: isReject ? cleanRemarks : ''
      });
      if (decision === 'APPROVE' || decision === 'APPROVED') {
        window.HrEngine.recomputeDailyAttendance(rec.employee_id, rec.from_date);
      }
      window.State.showToast(`On-Duty ${isReject ? 'rejected' : 'approved'}.`, 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  // =========================================================================
  // TAB 7: LEAVE MANAGEMENT, BALANCE LEDGER & COMP-OFF (LVE-01..12)
  // =========================================================================

  renderLeaveTab() {
    const emps = window.DB.getAll('hr_employees') || [];
    const { emp, user: actingUser } = window.HrEngine.getActingEmployee();
    const targetEmpId = this.selectedEmpForLeaveId || (emp ? emp.id : (emps[0] ? emps[0].id : ''));
    const ledger = targetEmpId ? window.HrEngine.getEmployeeLeaveLedger(targetEmpId) : [];
    const apps = window.DB.getAll('hr_leave_applications') || [];
    const compOffs = window.DB.getAll('hr_comp_offs') || [];
    const policies = window.DB.getAll('hr_leave_policies') || [];

    return `
      <div class="content-card" style="margin-bottom: 14px;">
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
          <div style="display: flex; gap: 10px; align-items: center;">
            <strong style="font-size: 13.5px;">Leave Balance Ledger for:</strong>
            <select class="form-control form-control-sm" onchange="window.HrModule.selectedEmpForLeaveId=this.value; window.HrModule.refreshBody();" style="width: 240px;">
              ${emps.map(e => `<option value="${e.id}" ${e.id === targetEmpId ? 'selected' : ''}>${this.esc(e.full_name)} (${this.esc(e.employee_code)})</option>`).join('')}
            </select>
          </div>
          <div style="display: flex; gap: 8px;">
            <button class="btn btn-secondary btn-sm" onclick="window.HrModule.showLeavePoliciesModal()">Configure Leave Policies</button>
            <button class="btn btn-primary btn-sm" onclick="window.HrModule.showApplyLeaveModal('${targetEmpId}')">+ Apply Leave</button>
          </div>
        </div>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px; padding: 12px 16px;">
          ${ledger.map(l => `
            <div style="border: 1px solid var(--border-subtle); border-radius: 6px; padding: 10px 12px;">
              <div style="font-weight: 700; font-size: 12.5px; color: var(--primary-300);">${this.esc(l.leave_code)} - ${this.esc(l.leave_name)}</div>
              <div style="font-size: 20px; font-weight: 800; margin: 4px 0;">${l.available} <span style="font-size: 11px; color: var(--text-muted); font-weight: 500;">avail</span></div>
              <div style="font-size: 10.5px; color: var(--text-secondary);">Entitled: ${l.entitled} &bull; Used: ${l.used} &bull; Reserved: ${l.pending_reserved}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div style="display: grid; grid-template-columns: 1.5fr 1fr; gap: 14px;">
        <div class="content-card" style="margin: 0;">
          <div class="card-header" style="padding: 10px 16px;"><div class="card-title" style="font-size: 14px; font-weight: 700;">Leave Applications &amp; Workflow</div></div>
          <div class="table-responsive">
            <table class="data-table">
              <thead><tr><th>Employee</th><th>Type & Dates</th><th>Days (LOP)</th><th>Approver & Clashes</th><th>Status</th><th class="text-right">Actions</th></tr></thead>
              <tbody>
                ${apps.length === 0 ? `<tr><td colspan="6" style="text-align:center; padding: 20px; color:var(--text-muted);">No leave applications recorded.</td></tr>` : apps.map(a => `
                  <tr>
                    <td><strong>${this.esc(a.employee_name)}</strong><div style="font-size:10px; color:var(--text-muted);">${this.esc(a.department)}</div></td>
                    <td><span class="badge badge-primary">${this.esc(a.leave_code)}</span> <span class="cell-mono" style="font-size:11px;">${a.from_date}..${a.to_date}</span></td>
                    <td class="cell-mono">${a.days}d ${a.lop_converted_days > 0 ? `<span class="badge badge-warning">(${a.lop_converted_days} LOP)</span>` : ''}</td>
                    <td style="font-size: 11px;">
                      ${this.esc(a.assigned_approver_name || '—')}
                      <div style="color:var(--text-muted); font-size:10px;">By: ${this.esc(a.applied_by_name || a.employee_name)} ${a.is_manager_submission ? '<span class="badge badge-warning" style="font-size:9px;">Mgr</span>' : ''}</div>
                      ${a.team_clash_count > 0 ? `<div style="color:var(--color-warning);">⚠ Clash: ${this.esc(a.team_clash_names)}</div>` : ''}
                    </td>
                    <td>
                      ${this.statusBadge(a.status)}
                      ${a.status === 'REJECTED' && (a.rejection_reason || a.decision_remarks) ? `<div style="font-size:10.5px; color:#f87171; margin-top:3px;">Reason: ${this.esc(a.rejection_reason || a.decision_remarks)}</div>` : ''}
                    </td>
                    <td class="text-right">
                      <div style="display:inline-flex; gap:4px;">
                        ${a.status === 'PENDING_APPROVAL' ? (
                          actingUser && a.applied_by_user_id && String(a.applied_by_user_id) === String(actingUser.id)
                            ? '<span class="badge badge-subtle" title="Segregation of Duties: Cannot approve request submitted by self" style="font-size:10px;">Self-Submitted</span>'
                            : `
                              <button class="btn btn-primary btn-xs" onclick="window.HrModule.handleLeaveDecision('${a.id}', 'APPROVE')">Approve</button>
                              <button class="btn btn-outline btn-xs" style="color:var(--color-danger);" onclick="window.HrModule.handleLeaveDecision('${a.id}', 'REJECT')">Reject</button>
                            `
                        ) : ''}
                        ${(a.status === 'PENDING_APPROVAL' || a.status === 'APPROVED') ? `
                          <button class="btn btn-outline btn-xs" onclick="window.HrModule.handleLeaveDecision('${a.id}', 'CANCEL')">Cancel</button>
                        ` : ''}
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="content-card" style="margin: 0;">
          <div class="card-header" style="padding: 10px 16px;"><div class="card-title" style="font-size: 14px; font-weight: 700;">Compensatory Off Credits (${compOffs.length})</div></div>
          <div class="table-responsive">
            <table class="data-table">
              <thead><tr><th>Employee</th><th>Worked Date</th><th>Days</th><th>Status</th><th></th></tr></thead>
              <tbody>
                ${compOffs.length === 0 ? `<tr><td colspan="5" style="text-align:center; padding: 18px; color:var(--text-muted);">No Comp-Off credits earned yet.</td></tr>` : compOffs.map(c => `
                  <tr>
                    <td>${this.esc(c.employee_name)}</td>
                    <td class="cell-mono">${c.worked_date} (${this.esc(c.day_type)})</td>
                    <td class="cell-mono font-bold">${c.days_earned}d</td>
                    <td>
                    ${this.statusBadge(c.status)}
                    ${c.status === 'REJECTED' && (c.rejection_reason || c.decision_remarks) ? `<div style="font-size:10.5px; color:#f87171; margin-top:3px;">Reason: ${this.esc(c.rejection_reason || c.decision_remarks)}</div>` : ''}
                  </td>
                    <td>${c.status === 'PENDING_APPROVAL' ? `<button class="btn btn-primary btn-xs" onclick="window.HrModule.approveCompOff('${c.id}')">Approve</button>` : '—'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="padding: 10px 14px; font-size: 11px; color: var(--text-muted); border-top: 1px solid var(--border-subtle);">
            Active Leave Types: ${policies.map(p => p.code).join(', ')}
          </div>
        </div>
      </div>
    `;
  },

  showApplyLeaveModal(defaultEmpId = '') {
    const emps = (window.DB.getAll('hr_employees') || []).filter(e => e.status === 'Active' || e.status === 'On Notice');
    const policies = window.DB.getAll('hr_leave_policies') || [];
    const now = window.HrEngine.getServerNow();
    const { emp } = window.HrEngine.getActingEmployee();
    const defEmp = defaultEmpId || (emp ? emp.id : (emps[0] ? emps[0].id : ''));
    window.State.showModal({
      title: 'Apply Leave (Auto-Reserves Balance & Checks Team Capacity)',
      maxWidth: '500px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitApplyLeave()" style="display:flex; flex-direction:column; gap:10px;">
          <div style="font-size:11px; color:var(--text-muted); display:flex; justify-content:space-between; align-items:center;">
            <span>Current System Date &amp; Time:</span>
            <strong class="cell-mono" style="color:var(--text-primary);">${this.esc(now.localDateTime12h)}</strong>
          </div>
          <div class="form-group">
            <label class="form-label">Employee <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <select id="lv-emp" class="form-control" onchange="window.HrModule._refreshLeavePeriodValidation()">${emps.map(e => `<option value="${e.id}" ${e.id === defEmp ? 'selected' : ''}>${this.esc(e.full_name)} (${this.esc(e.employee_code)})</option>`).join('')}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Leave Type <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <select id="lv-code" class="form-control">${policies.map(p => `<option value="${p.code}">${this.esc(p.code)} - ${this.esc(p.name)} (${p.insufficient_rule})</option>`).join('')}</select>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div class="form-group">
              <label class="form-label">From Date <span style="color: #ef4444; font-weight: 700;">*</span></label>
              <input type="date" id="lv-from" class="form-control" value="${now.dateStr}" onchange="window.HrModule._refreshLeavePeriodValidation()" required />
            </div>
            <div class="form-group">
              <label class="form-label">To Date <span style="color: #ef4444; font-weight: 700;">*</span></label>
              <input type="date" id="lv-to" class="form-control" value="${now.dateStr}" onchange="window.HrModule._refreshLeavePeriodValidation()" required />
            </div>
          </div>
          <div id="lv-period-alert" style="padding:9px 12px; border-radius:6px; font-size:12px; font-weight:600; display:none;"></div>
          <label style="display:flex; align-items:center; gap:6px; font-size: 12px;">
            <input type="checkbox" id="lv-half" /> Half-Day Leave (0.5 day)
          </label>
          <div class="form-group">
            <label class="form-label">Medical / Supporting Doc Ref</label>
            <input type="text" id="lv-doc" class="form-control" placeholder="Optional reference" />
          </div>
          <div class="form-group">
            <label class="form-label">Reason <span style="color: #ef4444; font-weight: 700;">*</span></label>
            <textarea id="lv-reason" class="form-control" rows="2" required placeholder="Explain reason for leave..." oninput="window.HrModule._refreshLeavePeriodValidation()"></textarea>
          </div>
          <label style="display:flex; align-items:center; gap:6px; font-size:11.5px;">
            <input type="checkbox" id="lv-hr-override" onchange="window.HrModule._refreshLeavePeriodValidation()" /> HR Exception Override (Past Allowed Period)
          </label>
          <button type="submit" id="lv-submit-btn" class="btn btn-primary">Submit Leave Application</button>
        </form>
      `
    });
    setTimeout(() => this._refreshLeavePeriodValidation(), 0);
  },

  _refreshLeavePeriodValidation() {
    const alert = document.getElementById('lv-period-alert');
    const btn = document.getElementById('lv-submit-btn');
    const empId = document.getElementById('lv-emp')?.value;
    const fromVal = String(document.getElementById('lv-from')?.value || '').trim().slice(0, 10);
    const toVal = String(document.getElementById('lv-to')?.value || '').trim().slice(0, 10);
    const reasonVal = document.getElementById('lv-reason')?.value || '';
    const hrOverride = Boolean(document.getElementById('lv-hr-override')?.checked);

    if (!empId || !fromVal) return;

    const { user } = window.HrEngine.getActingEmployee();
    const chk = window.HrEngine.validateApplicationPeriod({
      type: 'LEAVE',
      targetDate: fromVal,
      toDate: toVal,
      employeeId: empId,
      actingUser: user,
      reason: reasonVal,
      specialOverride: hrOverride
    });

    if (alert) {
      alert.style.display = 'block';
      if (hrOverride) {
        alert.style.background = 'rgba(59, 130, 246, 0.15)';
        alert.style.border = '1px solid #3b82f6';
        alert.style.color = '#60a5fa';
        alert.textContent = 'ℹ️ Administrator-authorized exception active. Requires justification reason.';
        if (btn) btn.disabled = false;
      } else if (chk.allowed) {
        alert.style.background = 'rgba(16, 185, 129, 0.15)';
        alert.style.border = '1px solid #10b981';
        alert.style.color = '#34d399';
        alert.textContent = chk.note ? `✓ ${chk.note} — ${chk.message}` : `✓ ${chk.message}`;
        if (btn) btn.disabled = false;
      } else {
        alert.style.background = 'rgba(239, 68, 68, 0.15)';
        alert.style.border = '1px solid #ef4444';
        alert.style.color = '#f87171';
        alert.textContent = `⚠️ ${chk.message}`;
        if (btn) btn.disabled = true;
      }
    }
  },

  submitApplyLeave() {
    try {
      const rec = window.HrEngine.applyLeave({
        employee_id: document.getElementById('lv-emp')?.value,
        leave_code: document.getElementById('lv-code')?.value,
        from_date: document.getElementById('lv-from')?.value,
        to_date: document.getElementById('lv-to')?.value,
        is_half_day: Boolean(document.getElementById('lv-half')?.checked),
        doc_ref: document.getElementById('lv-doc')?.value.trim(),
        reason: document.getElementById('lv-reason')?.value.trim(),
        special_window_override: Boolean(document.getElementById('lv-hr-override')?.checked)
      });
      window.State.closeModal();
      const extra = rec.team_clash_count > 0 ? ` (Warning: ${rec.team_clash_count} dept peer(s) off)` : '';
      window.State.showToast(`Leave ${rec.id} applied (${rec.days}d). Balance reserved.${extra}`, rec.team_clash_count > 0 ? 'warning' : 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  handleLeaveDecision(leaveId, decision, remarks = '') {
    try {
      const isReject = decision === 'REJECT' || decision === 'REJECTED';
      const cleanRemarks = String(remarks || '').trim();
      if (isReject && !cleanRemarks) {
        const rec = window.DB.getById('hr_leave_applications', leaveId);
        if (!rec) throw new Error('Leave application not found.');
        const { user } = window.HrEngine.getActingEmployee();
        const guard = window.HrEngine.canApproveRecord(user, rec.employee_id, 'HR_LEAVE_APPROVE');
        if (!guard.allowed) throw new Error(guard.reason);
        this.promptRejectReason({
          title: `Reject Leave Application (${this.esc(rec.id)})`,
          summaryHtml: `Employee: <strong>${this.esc(rec.employee_name)}</strong> &bull; ${this.esc(rec.leave_code)} (<span class="cell-mono">${this.esc(rec.from_date)}..${this.esc(rec.to_date)}</span>)`,
          onConfirm: (reason) => this.handleLeaveDecision(leaveId, decision, reason)
        });
        return;
      }
      window.HrEngine.decideLeave(leaveId, decision, cleanRemarks);
      const actionVerb = isReject ? 'rejected' : (decision === 'APPROVE' ? 'approved' : 'cancelled');
      window.State.showToast(`Leave ${actionVerb} cleanly.`, 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  approveCompOff(coId) {
    try {
      const { user } = window.HrEngine.getActingEmployee();
      const rec = window.DB.getById('hr_comp_offs', coId);
      const guard = window.HrEngine.canApproveRecord(user, rec.employee_id, 'HR_LEAVE_APPROVE');
      if (!guard.allowed) throw new Error(guard.reason);
      window.DB.update('hr_comp_offs', coId, { status: 'APPROVED', approved_by: user.full_name || user.username });
      window.State.showToast('Comp-Off credit approved and added to CO leave balance.', 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  showLeavePoliciesModal() {
    const policies = window.DB.getAll('hr_leave_policies') || [];
    window.State.showModal({
      title: 'Leave Policies Configuration (Accrual, Carry-Forward & Sandwich Rules)',
      maxWidth: '760px',
      contentHtml: `
        <div class="table-responsive" style="margin-bottom: 12px;">
          <table class="data-table" style="font-size: 11.5px;">
            <thead><tr><th>Code</th><th>Name</th><th>Annual</th><th>Accrual</th><th>CF Cap</th><th>Insufficient Rule</th><th>Sandwich</th></tr></thead>
            <tbody>
              ${policies.map(p => `
                <tr>
                  <td class="cell-mono font-bold">${this.esc(p.code)}</td>
                  <td>${this.esc(p.name)}</td>
                  <td><input type="number" class="form-control form-control-sm" style="width:65px;" value="${p.annual_entitlement}" onchange="window.DB.update('hr_leave_policies','${p.id}',{annual_entitlement:Number(this.value)})" /></td>
                  <td>
                    <select class="form-control form-control-sm" onchange="window.DB.update('hr_leave_policies','${p.id}',{accrual_method:this.value})">
                      ${['UPFRONT', 'MONTHLY', 'EARNED_WORK'].map(m => `<option value="${m}" ${p.accrual_method === m ? 'selected' : ''}>${m}</option>`).join('')}
                    </select>
                  </td>
                  <td><input type="number" class="form-control form-control-sm" style="width:60px;" value="${p.max_carry_forward || 0}" onchange="window.DB.update('hr_leave_policies','${p.id}',{max_carry_forward:Number(this.value)})" /></td>
                  <td>
                    <select class="form-control form-control-sm" onchange="window.DB.update('hr_leave_policies','${p.id}',{insufficient_rule:this.value})">
                      ${['BLOCK', 'CONVERT_LOP', 'ALLOW_UNLIMITED'].map(r => `<option value="${r}" ${p.insufficient_rule === r ? 'selected' : ''}>${r}</option>`).join('')}
                    </select>
                  </td>
                  <td class="text-center"><input type="checkbox" ${p.sandwich_rule ? 'checked' : ''} onchange="window.DB.update('hr_leave_policies','${p.id}',{sandwich_rule:this.checked})" /></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div style="text-align:right;"><button class="btn btn-primary btn-sm" onclick="window.State.closeModal(); window.HrModule.refreshBody();">Done</button></div>
      `
    });
  },

  // =========================================================================
  // TAB 8: OVERTIME MANAGEMENT & PRE-APPROVAL (OTM-01..07)
  // =========================================================================

  renderOvertimeTab() {
    const otReqs = window.DB.getAll('hr_overtime_requests') || [];
    const otDays = (window.DB.getAll('hr_daily_attendance') || []).filter(d => Number(d.eligible_ot_mins || 0) > 0);
    return `
      <div class="content-card" style="margin-bottom: 14px;">
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center;">
          <div class="card-title" style="font-size: 14px; font-weight: 700;">Overtime Pre-Approvals &amp; Authorizations</div>
          <button class="btn btn-primary btn-sm" onclick="window.HrModule.showOvertimeRequestModal()">+ Pre-Approve / Request Overtime</button>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead><tr><th>Employee</th><th>Date</th><th>Requested Mins</th><th>Job Card / Reason</th><th>Rate Type</th><th>Status</th><th class="text-right">Action</th></tr></thead>
            <tbody>
              ${otReqs.length === 0 ? `<tr><td colspan="7" style="text-align:center; padding: 18px; color:var(--text-muted);">No overtime requests recorded.</td></tr>` : otReqs.map(o => `
                <tr>
                  <td><strong>${this.esc(o.employee_name)}</strong></td>
                  <td class="cell-mono">${this.esc(o.attendance_date)}</td>
                  <td class="cell-mono font-bold">${o.requested_mins}m</td>
                  <td>${this.esc(o.reason)} ${o.job_card_no ? `<span class="badge badge-info">${this.esc(o.job_card_no)}</span>` : ''}</td>
                  <td><span class="badge badge-subtle">${this.esc(o.rate_category || 'NORMAL')}</span></td>
                  <td>
                    ${this.statusBadge(o.status)}
                    ${o.status === 'REJECTED' && (o.rejection_reason || o.decision_remarks) ? `<div style="font-size:10.5px; color:#f87171; margin-top:3px;">Reason: ${this.esc(o.rejection_reason || o.decision_remarks)}</div>` : ''}
                  </td>
                  <td class="text-right">
                    ${o.status === 'PENDING_APPROVAL' ? `
                      <button class="btn btn-primary btn-xs" onclick="window.HrModule.handleOvertimeDecision('${o.id}', 'APPROVE')">Approve</button>
                      <button class="btn btn-outline btn-xs" style="color:var(--color-danger);" onclick="window.HrModule.handleOvertimeDecision('${o.id}', 'REJECT')">Reject</button>
                    ` : '—'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="content-card">
        <div class="card-header" style="padding: 10px 16px;"><div class="card-title" style="font-size: 14px; font-weight: 700;">Detected Worked Overtime vs Cap (${otDays.length})</div></div>
        <div class="table-responsive">
          <table class="data-table">
            <thead><tr><th>Employee</th><th>Date</th><th>Eligible OT</th><th>Approved OT</th><th>Unapproved OT</th><th>Rate Type</th><th>Cap Alert</th></tr></thead>
            <tbody>
              ${otDays.length === 0 ? `<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);">No eligible worked overtime detected yet.</td></tr>` : otDays.map(d => `
                <tr>
                  <td>${this.esc(d.employee_name)}</td>
                  <td class="cell-mono">${d.attendance_date}</td>
                  <td class="cell-mono font-bold">${d.eligible_ot_mins}m</td>
                  <td class="cell-mono" style="color:var(--color-success);">${d.approved_ot_mins || 0}m</td>
                  <td class="cell-mono" style="color:var(--color-warning);">${d.unapproved_ot_mins || 0}m</td>
                  <td>${this.esc(d.ot_rate_category)}</td>
                  <td>${d.ot_cap_exceeded ? '<span class="badge badge-danger">Daily Cap Exceeded</span>' : '<span class="badge badge-success">Within Cap</span>'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  showOvertimeRequestModal() {
    const emps = (window.DB.getAll('hr_employees') || []).filter(e => e.status === 'Active' && e.ot_eligible !== false);
    window.State.showModal({
      title: 'Pre-Approve / Request Overtime (OTM-04)',
      maxWidth: '460px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitOvertimeForm()" style="display:flex; flex-direction:column; gap:10px;">
          <div class="form-group"><label class="form-label">Employee <span style="color: #ef4444; font-weight: 700;">*</span></label><select id="ot-emp" class="form-control">${emps.map(e => `<option value="${e.id}">${this.esc(e.full_name)}</option>`).join('')}</select></div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div class="form-group"><label class="form-label">Date <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="date" id="ot-date" class="form-control" value="${window.HrEngine.getServerNow().dateStr}" required /></div>
            <div class="form-group"><label class="form-label">Minutes <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="number" id="ot-mins" class="form-control" value="60" min="30" required /></div>
          </div>
          <div class="form-group"><label class="form-label">Job Card #</label><input type="text" id="ot-jc" class="form-control" placeholder="Optional JC ref" /></div>
          <div class="form-group"><label class="form-label">Reason <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="text" id="ot-reason" class="form-control" required placeholder="Urgent engine overhaul delivery" /></div>
          <button type="submit" class="btn btn-primary">Submit Overtime Request</button>
        </form>
      `
    });
  },

  submitOvertimeForm() {
    const emp = window.DB.getById('hr_employees', document.getElementById('ot-emp')?.value);
    const dStr = document.getElementById('ot-date')?.value;
    const isHol = Boolean(window.HrEngine.getHolidayOnDate(emp.plant_id, dStr));
    const isWo = window.HrEngine.isWeeklyOff(emp, dStr);
    window.DB.insert('hr_overtime_requests', {
      id: `OT-${Date.now().toString(36).toUpperCase()}`,
      employee_id: emp.id,
      employee_name: emp.full_name,
      attendance_date: dStr,
      requested_mins: Number(document.getElementById('ot-mins')?.value || 60),
      job_card_no: document.getElementById('ot-jc')?.value.trim() || '',
      reason: document.getElementById('ot-reason')?.value.trim(),
      rate_category: isHol ? 'HOLIDAY' : (isWo ? 'WEEKLY_OFF' : 'NORMAL'),
      status: 'PENDING_APPROVAL',
      created_at: window.HrEngine.getServerNow().iso
    });
    window.State.closeModal();
    window.State.showToast('Overtime request submitted.', 'success');
    this.refreshBody();
  },

  handleOvertimeDecision(otId, decision, remarks = '') {
    try {
      const { user } = window.HrEngine.getActingEmployee();
      const rec = window.DB.getById('hr_overtime_requests', otId);
      if (!rec) throw new Error('Overtime request not found.');
      const guard = window.HrEngine.canApproveRecord(user, rec.employee_id, 'HR_OVERTIME_APPROVE');
      if (!guard.allowed) throw new Error(guard.reason);

      const isReject = decision === 'REJECT' || decision === 'REJECTED';
      const cleanRemarks = String(remarks || '').trim();
      if (isReject && !cleanRemarks) {
        this.promptRejectReason({
          title: `Reject Overtime Request (${this.esc(rec.id)})`,
          summaryHtml: `Employee: <strong>${this.esc(rec.employee_name)}</strong> &bull; Date: <span class="cell-mono">${this.esc(rec.attendance_date)}</span> (${rec.requested_mins}m)`,
          onConfirm: (reason) => this.handleOvertimeDecision(otId, decision, reason)
        });
        return;
      }

      window.DB.update('hr_overtime_requests', otId, {
        status: decision === 'APPROVE' || decision === 'APPROVED' ? 'APPROVED' : 'REJECTED',
        approved_mins: decision === 'APPROVE' || decision === 'APPROVED' ? rec.requested_mins : 0,
        approved_by: user.full_name || user.username,
        decision_remarks: cleanRemarks,
        rejection_reason: isReject ? cleanRemarks : ''
      });
      window.HrEngine.recomputeDailyAttendance(rec.employee_id, rec.attendance_date);
      window.State.showToast(`Overtime request ${isReject ? 'rejected' : 'approved'}.`, 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  // =========================================================================
  // TAB 9: MONTHLY CLOSURE, PARTIAL REOPEN & PAYROLL EXPORT (MTH-01..09)
  // =========================================================================

  renderMonthlyCloseTab() {
    const { bounds, rows } = window.HrEngine.computeMonthlyPayrollData(this.selectedMonth, this.selectedBranchFilter);
    const closure = (window.DB.getAll('hr_monthly_closures') || []).find(c => c.month === this.selectedMonth);
    const exports = (window.DB.getAll('hr_payroll_exports') || []).filter(x => x.month === this.selectedMonth);
    const missingTotal = rows.reduce((s, r) => s + r.missing_punches + r.leave_conflicts, 0);

    return `
      <div class="content-card" style="margin-bottom: 14px;">
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
          <div style="display: flex; gap: 10px; align-items: center;">
            <label style="font-size: 12px; font-weight: 600;">Payroll Month:</label>
            <input type="month" class="form-control form-control-sm" value="${this.selectedMonth}" onchange="window.HrModule._userSelectedMonth=true; window.HrModule.selectedMonth=this.value; window.HrModule.refreshBody();" style="width: 150px;" />
            <span class="badge badge-subtle cell-mono">Period: ${bounds.start} to ${bounds.end}</span>
            ${closure ? this.statusBadge(closure.status) : '<span class="badge badge-warning">OPEN</span>'}
            ${closure && closure.payroll_retransfer_required ? '<span class="badge badge-danger">Re-Transfer Needed</span>' : ''}
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            ${(!closure || closure.status !== 'LOCKED')
              ? `<button class="btn btn-primary btn-sm" onclick="window.HrModule.handleLockMonth()">Approve &amp; Lock Month</button>`
              : `<button class="btn btn-warning btn-sm" onclick="window.HrModule.showReopenMonthModal()">Reopen Month / Single Emp</button>`
            }
            <button class="btn btn-secondary btn-sm" onclick="window.HrModule.handleExportPayrollCsv()">Export Versioned Payroll CSV</button>
          </div>
        </div>
        ${missingTotal > 0 ? `<div style="padding: 8px 16px; background: rgba(239,68,68,0.1); color: #f87171; font-size: 12px;">⚠ Closure Gatekeeper: ${missingTotal} unresolved Missing Punch / Leave Conflict entries exist in ${this.selectedMonth}. Resolve before locking.</div>` : ''}
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr><th>Employee</th><th>Active Days</th><th>Present</th><th>Half-Day</th><th>Paid Leave</th><th>LOP</th><th>Absent</th><th>Missing / Conflicts</th><th>Approved OT</th><th>Payable Days</th></tr>
            </thead>
            <tbody>
              ${rows.map(r => `
                <tr>
                  <td><strong>${this.esc(r.employee_name)}</strong><div class="cell-mono" style="font-size:10.5px; color:var(--text-muted);">${this.esc(r.employee_code)}</div></td>
                  <td class="cell-mono">${r.active_calendar_days}</td>
                  <td class="cell-mono">${r.present_days}</td>
                  <td class="cell-mono">${r.half_days}</td>
                  <td class="cell-mono">${r.paid_leave_days}</td>
                  <td class="cell-mono">${r.lop_days}</td>
                  <td class="cell-mono">${r.absent_days}</td>
                  <td class="cell-mono" style="color:${r.missing_punches + r.leave_conflicts > 0 ? 'var(--color-danger)' : 'var(--text-muted)'};">${r.missing_punches + r.leave_conflicts}</td>
                  <td class="cell-mono">${r.approved_ot_hours}h <span style="color:var(--text-muted); font-size:10px;">(Unapp ${r.unapproved_ot_hours}h)</span></td>
                  <td class="cell-mono font-bold" style="color: var(--color-success);">${r.payable_days}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="content-card">
        <div class="card-header" style="padding: 10px 16px;"><div class="card-title" style="font-size: 13.5px; font-weight: 700;">Versioned Payroll Hand-Off History (${exports.length})</div></div>
        <div class="table-responsive">
          <table class="data-table">
            <thead><tr><th>Export ID</th><th>Version</th><th>Closure Status</th><th>Employees</th><th>Exported By</th><th>Timestamp</th></tr></thead>
            <tbody>
              ${exports.length === 0 ? `<tr><td colspan="6" style="text-align:center; padding:18px; color:var(--text-muted);">No payroll export generated yet for ${this.selectedMonth}.</td></tr>` : exports.map(x => `
                <tr>
                  <td class="cell-mono">${this.esc(x.id)}</td>
                  <td><span class="badge badge-info">v${x.version}</span></td>
                  <td>${this.statusBadge(x.closure_status)}</td>
                  <td class="cell-mono">${x.employee_count}</td>
                  <td>${this.esc(x.exported_by)}</td>
                  <td class="cell-mono" style="font-size:11px;">${this.esc(window.HrEngine.formatLocalDateTime12h(x.exported_at))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  handleLockMonth() {
    try {
      window.HrEngine.lockMonthAttendance(this.selectedMonth, this.selectedBranchFilter);
      window.State.showToast(`Month ${this.selectedMonth} approved & LOCKED.`, 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  showReopenMonthModal() {
    const emps = window.DB.getAll('hr_employees') || [];
    window.State.showModal({
      title: `Reopen Locked Month (${this.selectedMonth})`,
      maxWidth: '460px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitReopenMonth()" style="display:flex; flex-direction:column; gap:10px;">
          <div class="form-group"><label class="form-label">Scope (Optional Single Employee)</label><select id="reopen-emp" class="form-control"><option value="">Entire Branch / All Employees</option>${emps.map(e => `<option value="${e.id}">${this.esc(e.full_name)} (${this.esc(e.employee_code)})</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Mandatory Audit Reason <span style="color: #ef4444; font-weight: 700;">*</span></label><textarea id="reopen-reason" class="form-control" rows="2" required placeholder="State approval reference & correction reason..."></textarea></div>
          <button type="submit" class="btn btn-warning">Authorize Reopen &amp; Notify Payroll</button>
        </form>
      `
    });
  },

  submitReopenMonth() {
    try {
      window.HrEngine.reopenMonthAttendance(this.selectedMonth, document.getElementById('reopen-reason')?.value, document.getElementById('reopen-emp')?.value);
      window.State.closeModal();
      window.State.showToast(`Attendance reopened & payroll notified for re-transfer.`, 'warning');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  handleExportPayrollCsv() {
    const exp = window.HrEngine.exportPayrollVersioned(this.selectedMonth, this.selectedBranchFilter);
    const headers = ['Employee Code', 'Employee Name', 'Active Days', 'Present', 'Half Days', 'Paid Leave', 'LOP', 'Absent', 'Approved OT Hrs', 'Payable Days'];
    const lines = [headers.join(','), ...exp.rows.map(r => [r.employee_code, `"${r.employee_name}"`, r.active_calendar_days, r.present_days, r.half_days, r.paid_leave_days, r.lop_days, r.absent_days, r.approved_ot_hours, r.payable_days].join(','))];
    this.downloadCsv(`Payroll_${this.selectedMonth}_v${exp.version}.csv`, lines.join('\n'));
    window.State.showToast(`Generated Payroll Export v${exp.version} (${exp.rows.length} rows).`, 'success');
    this.refreshBody();
  },

  // =========================================================================
  // TAB 10: SEPARATION & EXIT CUSTODY CLEARANCE (GAR-04 / EMP-01)
  // =========================================================================

  renderSeparationTab() {
    const seps = window.DB.getAll('hr_separations') || [];
    return `
      <div class="content-card">
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center;">
          <div class="card-title" style="font-size: 14px; font-weight: 700;">Employee Separation &amp; 3-Department Custody Clearance</div>
          <button class="btn btn-primary btn-sm" onclick="window.HrModule.showInitiateSeparationModal()">+ Initiate Employee Exit</button>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead><tr><th>Employee</th><th>Type & LWD</th><th>Store (Tools/Parts)</th><th>Accounts (Cash/Adv)</th><th>Branch (Keys/Handover)</th><th>Status</th><th class="text-right">Finalize Exit</th></tr></thead>
            <tbody>
              ${seps.length === 0 ? `<tr><td colspan="7" style="text-align:center; padding: 24px; color:var(--text-muted);">No separation workflows initiated.</td></tr>` : seps.map(s => `
                <tr>
                  <td><strong>${this.esc(s.employee_name)}</strong><div class="cell-mono" style="font-size:11px;">${this.esc(s.employee_code)}</div></td>
                  <td><span class="badge badge-subtle">${this.esc(s.separation_type)}</span> <div class="cell-mono" style="font-size:11px;">LWD: ${s.last_working_day}</div></td>
                  <td><label style="cursor:pointer; font-size:12px;"><input type="checkbox" ${s.store_cleared ? 'checked' : ''} ${s.status === 'COMPLETED' ? 'disabled' : ''} onchange="window.HrModule.toggleClearance('${s.id}','store_cleared',this.checked)" /> Cleared</label></td>
                  <td><label style="cursor:pointer; font-size:12px;"><input type="checkbox" ${s.accounts_cleared ? 'checked' : ''} ${s.status === 'COMPLETED' ? 'disabled' : ''} onchange="window.HrModule.toggleClearance('${s.id}','accounts_cleared',this.checked)" /> Cleared</label></td>
                  <td><label style="cursor:pointer; font-size:12px;"><input type="checkbox" ${s.branch_cleared ? 'checked' : ''} ${s.status === 'COMPLETED' ? 'disabled' : ''} onchange="window.HrModule.toggleClearance('${s.id}','branch_cleared',this.checked)" /> Cleared</label></td>
                  <td>${this.statusBadge(s.status)}</td>
                  <td class="text-right">
                    ${s.status !== 'COMPLETED' ? `<button class="btn btn-danger btn-xs" onclick="window.HrModule.handleFinalizeSeparation('${s.id}')">Finalize Exit &amp; Revoke Access</button>` : '<span class="badge badge-success">Access Revoked</span>'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  showInitiateSeparationModal() {
    const emps = (window.DB.getAll('hr_employees') || []).filter(e => e.status === 'Active');
    window.State.showModal({
      title: 'Initiate Employee Exit & Clearance',
      maxWidth: '460px',
      contentHtml: `
        <form onsubmit="event.preventDefault(); window.HrModule.submitInitiateSeparation()" style="display:flex; flex-direction:column; gap:10px;">
          <div class="form-group"><label class="form-label">Employee <span style="color: #ef4444; font-weight: 700;">*</span></label><select id="sep-emp" class="form-control">${emps.map(e => `<option value="${e.id}">${this.esc(e.full_name)} (${this.esc(e.employee_code)})</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Exit Type</label><select id="sep-type" class="form-control"><option value="Resigned">Resigned</option><option value="Terminated">Terminated</option></select></div>
          <div class="form-group"><label class="form-label">Last Working Day <span style="color: #ef4444; font-weight: 700;">*</span></label><input type="date" id="sep-lwd" class="form-control" value="${window.HrEngine.getServerNow().dateStr}" required /></div>
          <div class="form-group"><label class="form-label">Notes</label><input type="text" id="sep-reason" class="form-control" /></div>
          <button type="submit" class="btn btn-primary">Move to On Notice &amp; Start Clearance</button>
        </form>
      `
    });
  },

  submitInitiateSeparation() {
    window.HrEngine.initiateSeparation({
      employee_id: document.getElementById('sep-emp')?.value,
      separation_type: document.getElementById('sep-type')?.value,
      last_working_day: document.getElementById('sep-lwd')?.value,
      reason: document.getElementById('sep-reason')?.value
    });
    window.State.closeModal();
    window.State.showToast('Exit clearance started.', 'success');
    this.refreshBody();
  },

  toggleClearance(sepId, field, checked) {
    window.DB.update('hr_separations', sepId, { [field]: checked });
    this.refreshBody();
  },

  handleFinalizeSeparation(sepId) {
    try {
      window.HrEngine.finalizeSeparation(sepId);
      window.State.showToast('Separation finalized: login disabled & approvals reassigned.', 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  // =========================================================================
  // TAB 11: OPERATIONAL, CONTROL ANOMALY & STATUTORY REPORTS (RPT-02 / PRV-03)
  // =========================================================================

  renderReportsTab() {
    const types = [
      { id: 'DAILY_ATTENDANCE', label: '1. Daily Attendance & Flags' },
      { id: 'PUNCH_ANOMALY', label: '2. Punch & Transaction Anomalies' },
      { id: 'CORRECTIONS_AUDIT', label: '3. Corrections & Manual Audit' },
      { id: 'OVERTIME_CAP', label: '4. Overtime vs Cap Register' },
      { id: 'STATUTORY_MUSTER', label: '5. Statutory Attendance & Leave Register' }
    ];
    let headCols = [];
    let bodyRows = [];

    if (this.activeReportType === 'PUNCH_ANOMALY') {
      headCols = ['Date/Time', 'Employee', 'Type', 'Detail'];
      const punches = (window.DB.getAll('hr_punches') || []).filter(p => p.location_result === 'OUTSIDE_ZONE' || p.offline_flagged || (p.metadata && (p.metadata.shared_device_anomaly || p.metadata.auto_ended_break)));
      const govAudits = (window.DB.getAll('auditLogs') || []).filter(a => a.module === 'HR_GOVERNANCE');
      bodyRows = [
        ...punches.map(p => [window.HrEngine.formatLocalDateTime12h(p.server_timestamp), p.employee_code || p.employee_id, 'PUNCH_FLAG', `${p.event_type} ${p.location_result} ${p.offline_flagged ? 'Offline' : ''}`]),
        ...govAudits.map(g => [window.HrEngine.formatLocalDateTime12h(g.timestamp), g.record_id, g.action, g.details])
      ];
    } else if (this.activeReportType === 'CORRECTIONS_AUDIT') {
      headCols = ['ID', 'Type', 'Employee', 'Date', 'High Risk OT?', 'Status', 'Approver'];
      bodyRows = (window.DB.getAll('hr_corrections') || []).map(c => [c.id, c.request_type, c.employee_name, c.attendance_date, c.high_risk_ot_flag ? 'YES' : 'NO', c.status, c.approved_by || '—']);
    } else if (this.activeReportType === 'OVERTIME_CAP') {
      headCols = ['Employee', 'Date', 'Eligible OT', 'Approved OT', 'Unapproved', 'Rate', 'Cap Exceeded'];
      bodyRows = (window.DB.getAll('hr_daily_attendance') || []).filter(d => d.eligible_ot_mins > 0).map(d => [d.employee_name, d.attendance_date, `${d.eligible_ot_mins}m`, `${d.approved_ot_mins}m`, `${d.unapproved_ot_mins}m`, d.ot_rate_category, d.ot_cap_exceeded ? 'EXCEEDED' : 'OK']);
    } else {
      const { rows } = window.HrEngine.computeMonthlyPayrollData(this.selectedMonth, this.selectedBranchFilter);
      headCols = ['Code', 'Employee', 'Active Days', 'Present', 'Half-Day', 'Paid Leave', 'LOP', 'Absent', 'Approved OT (h)', 'Payable Days'];
      bodyRows = rows.map(r => [r.employee_code, r.employee_name, r.active_calendar_days, r.present_days, r.half_days, r.paid_leave_days, r.lop_days, r.absent_days, r.approved_ot_hours, r.payable_days]);
    }

    return `
      <div class="content-card">
        <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
          <div style="display: flex; gap: 6px; flex-wrap: wrap;">
            ${types.map(t => `<button class="btn ${this.activeReportType === t.id ? 'btn-primary' : 'btn-secondary'} btn-sm" onclick="window.HrModule.activeReportType='${t.id}'; window.HrModule.refreshBody();">${t.label}</button>`).join('')}
          </div>
          <button class="btn btn-outline btn-sm" onclick="window.HrModule.exportCurrentReportCsv()">Export CSV</button>
        </div>
        <div class="table-responsive">
          <table class="data-table" id="hr-report-table">
            <thead><tr>${headCols.map(h => `<th>${this.esc(h)}</th>`).join('')}</tr></thead>
            <tbody>
              ${bodyRows.length === 0 ? `<tr><td colspan="${headCols.length}" style="text-align:center; padding: 24px; color:var(--text-muted);">No records found for this report.</td></tr>` : bodyRows.map(r => `<tr>${r.map(cell => `<td>${this.esc(cell)}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  exportCurrentReportCsv() {
    const tbl = document.getElementById('hr-report-table');
    if (!tbl) return;
    const csv = Array.from(tbl.querySelectorAll('tr')).map(tr => Array.from(tr.children).map(td => `"${td.innerText.replace(/"/g, '""')}"`).join(',')).join('\n');
    this.downloadCsv(`HR_${this.activeReportType}_${this.selectedMonth}.csv`, csv);
  },

  downloadCsv(filename, csvText) {
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  },

  // =========================================================================
  // TAB 12: HR POLICIES & PRIVACY GOVERNANCE (Section 5.2)
  // =========================================================================

  renderPoliciesTab() {
    const p = window.HrEngine.getPolicy();
    const rule = window.HrEngine.getApplicationRules();
    return `
      <!-- Master Configuration: Attendance & Leave Application Rules (§1) -->
      <div class="content-card" style="padding: 16px; margin-bottom: 16px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-subtle); padding-bottom: 8px;">
          <div>
            <h3 style="margin: 0; font-size: 15px; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
              <span>📋 Master Configuration – Attendance &amp; Leave Application Rules</span>
              <span class="badge ${rule.status === 'Active' ? 'badge-success' : 'badge-danger'}">${this.esc(rule.status)}</span>
            </h3>
            <div style="font-size: 11.5px; color: var(--text-muted); margin-top: 2px;">
              Configurable eligibility rules, periods, and manager hierarchy governance for Missed Punches &amp; Leave applications.
            </div>
          </div>
          <button type="button" class="btn btn-outline btn-xs" onclick="window.HrModule.loadDefaultApplicationRules()">Reset Default Rules</button>
        </div>

        <form onsubmit="event.preventDefault(); window.HrModule.saveApplicationRulesForm()" style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px;">
          <div class="form-group">
            <label class="form-label">Configuration Name <span style="color:#ef4444; font-weight:700;">*</span></label>
            <input type="text" id="rule-config-name" class="form-control" value="${this.esc(rule.configuration_name)}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Period Type <span style="color:#ef4444; font-weight:700;">*</span></label>
            <select id="rule-period-type" class="form-control">
              <option value="DAYS" ${rule.period_type === 'DAYS' ? 'selected' : ''}>Days</option>
              <option value="CURRENT_MONTH" ${rule.period_type === 'CURRENT_MONTH' ? 'selected' : ''}>Current Month</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Status <span style="color:#ef4444; font-weight:700;">*</span></label>
            <select id="rule-status" class="form-control">
              <option value="Active" ${rule.status === 'Active' ? 'selected' : ''}>Active</option>
              <option value="Inactive" ${rule.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
            </select>
          </div>

          <!-- Missed Punch Configuration Column -->
          <div style="background: rgba(59, 130, 246, 0.05); border: 1px solid rgba(59, 130, 246, 0.2); border-radius: 8px; padding: 12px;">
            <div style="font-weight: 700; font-size: 13px; color: var(--primary-300); margin-bottom: 8px;">
              ⏱️ Missed Punch Application Rules
            </div>
            <div class="form-group" style="margin-bottom: 8px;">
              <label class="form-label">Missed Punch Application Allowed</label>
              <select id="rule-missed-allowed" class="form-control">
                <option value="true" ${rule.missed_punch_allowed ? 'selected' : ''}>Yes / Allowed</option>
                <option value="false" ${!rule.missed_punch_allowed ? 'selected' : ''}>No / Disabled</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Missed Punch Application Period</label>
              <select id="rule-missed-period" class="form-control">
                <option value="WITHIN_7_DAYS" ${rule.missed_punch_period === 'WITHIN_7_DAYS' ? 'selected' : ''}>Within 7 Days</option>
                <option value="WITHIN_15_DAYS" ${rule.missed_punch_period === 'WITHIN_15_DAYS' ? 'selected' : ''}>Within 15 Days</option>
                <option value="WITHIN_30_DAYS" ${rule.missed_punch_period === 'WITHIN_30_DAYS' ? 'selected' : ''}>Within 30 Days</option>
                <option value="CURRENT_MONTH_ONLY" ${rule.missed_punch_period === 'CURRENT_MONTH_ONLY' ? 'selected' : ''}>Current Month Only</option>
                <option value="PREV_AND_CURRENT_MONTH" ${rule.missed_punch_period === 'PREV_AND_CURRENT_MONTH' ? 'selected' : ''}>Previous Month + Current Month</option>
              </select>
            </div>
          </div>

          <!-- Leave Application Configuration Column -->
          <div style="background: rgba(16, 185, 129, 0.05); border: 1px solid rgba(16, 185, 129, 0.2); border-radius: 8px; padding: 12px;">
            <div style="font-weight: 700; font-size: 13px; color: #34d399; margin-bottom: 8px;">
              🏖️ Leave Application Rules
            </div>
            <div class="form-group" style="margin-bottom: 8px;">
              <label class="form-label">Leave Application Allowed</label>
              <select id="rule-leave-allowed" class="form-control">
                <option value="true" ${rule.leave_allowed ? 'selected' : ''}>Yes / Allowed</option>
                <option value="false" ${!rule.leave_allowed ? 'selected' : ''}>No / Disabled</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Leave Application Period</label>
              <select id="rule-leave-period" class="form-control">
                <option value="WITHIN_7_DAYS" ${rule.leave_period === 'WITHIN_7_DAYS' ? 'selected' : ''}>Within 7 Days</option>
                <option value="WITHIN_15_DAYS" ${rule.leave_period === 'WITHIN_15_DAYS' ? 'selected' : ''}>Within 15 Days</option>
                <option value="WITHIN_30_DAYS" ${rule.leave_period === 'WITHIN_30_DAYS' ? 'selected' : ''}>Within 30 Days</option>
                <option value="CURRENT_MONTH_ONLY" ${rule.leave_period === 'CURRENT_MONTH_ONLY' ? 'selected' : ''}>Current Month Only</option>
                <option value="PREV_AND_CURRENT_MONTH" ${rule.leave_period === 'PREV_AND_CURRENT_MONTH' ? 'selected' : ''}>Previous Month + Current Month</option>
              </select>
            </div>
          </div>

          <!-- Validity Dates & Authority Governance Column -->
          <div style="background: rgba(245, 158, 11, 0.05); border: 1px solid rgba(245, 158, 11, 0.2); border-radius: 8px; padding: 12px;">
            <div style="font-weight: 700; font-size: 13px; color: #fbbf24; margin-bottom: 8px;">
              📅 Validity &amp; Authority Governance
            </div>
            <div class="form-group" style="margin-bottom: 8px;">
              <label class="form-label">Effective From</label>
              <input type="date" id="rule-eff-from" class="form-control" value="${rule.effective_from || '2026-11-01'}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Effective To (Optional)</label>
              <input type="date" id="rule-eff-to" class="form-control" value="${rule.effective_to || ''}" />
            </div>
            <div style="font-size: 11px; color: var(--text-muted); margin-top: 6px;">
              🛡️ <strong>Manager Bypass Enabled:</strong> Reporting managers can apply on behalf of direct staff at any time regardless of period limits (own records strictly subject to rules).
            </div>
          </div>

          <div style="grid-column: span 3; display: flex; justify-content: flex-end; gap: 10px; margin-top: 4px;">
            <button type="submit" class="btn btn-primary">Save Application Rules Configuration</button>
          </div>
        </form>
      </div>

      <div class="content-card" style="padding: 16px;">
        <h3 style="margin-top: 0; font-size: 15px;">HR Attendance, Overtime, Closure &amp; Cross-Module Governance Settings</h3>
        <form onsubmit="event.preventDefault(); window.HrModule.savePoliciesForm()" style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px;">
          <div class="form-group">
            <label class="form-label">Pay Period Cycle</label>
            <select id="pol-pay-period" class="form-control">
              <option value="CALENDAR_MONTH" ${p.pay_period_type === 'CALENDAR_MONTH' ? 'selected' : ''}>Calendar Month (1st - End)</option>
              <option value="CYCLE_26_25" ${p.pay_period_type === 'CYCLE_26_25' ? 'selected' : ''}>Custom Cycle (26th - 25th)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Auto-Close Stale Session (Hours After Shift)</label>
            <input type="number" id="pol-autoclose" class="form-control" value="${p.auto_close_hours_after_shift || 6}" min="1" max="16" />
          </div>
          <div class="form-group">
            <label class="form-label">Break Deduction Policy</label>
            <select id="pol-brk" class="form-control">
              <option value="MAX_STANDARD_OR_RECORDED" ${p.break_deduction_rule === 'MAX_STANDARD_OR_RECORDED' ? 'selected' : ''}>Greater of Standard &amp; Recorded</option>
              <option value="STANDARD_ONLY" ${p.break_deduction_rule === 'STANDARD_ONLY' ? 'selected' : ''}>Always Deduct Standard Break</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Short-Hours Band Action</label>
            <select id="pol-short" class="form-control">
              <option value="FLAG_SHORT_HOURS" ${p.short_hours_action === 'FLAG_SHORT_HOURS' ? 'selected' : ''}>Mark SHORT_HOURS Flag</option>
              <option value="CONVERT_HALF_DAY" ${p.short_hours_action === 'CONVERT_HALF_DAY' ? 'selected' : ''}>Convert to HALF_DAY</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Late Arrival Deduction Rule</label>
            <select id="pol-late" class="form-control">
              <option value="FLAG_ONLY" ${p.late_flag_deduction_rule === 'FLAG_ONLY' ? 'selected' : ''}>Flag Only</option>
              <option value="THREE_LATE_HALF_DAY" ${p.late_flag_deduction_rule === 'THREE_LATE_HALF_DAY' ? 'selected' : ''}>3 Lates = 0.5 Day Deduction</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Correction Window (Days)</label>
            <input type="number" id="pol-corwin" class="form-control" value="${p.correction_window_days || 3}" min="1" max="30" />
          </div>
          <div class="form-group">
            <label class="form-label">Missing Punch at Closure</label>
            <select id="pol-miss" class="form-control">
              <option value="BLOCK" ${p.missing_punch_at_closure === 'BLOCK' ? 'selected' : ''}>Block Monthly Lock Until Resolved</option>
              <option value="MARK_ABSENT" ${p.missing_punch_at_closure === 'MARK_ABSENT' ? 'selected' : ''}>Deduct as Absent</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Punch Validation Mode</label>
            <select id="pol-punchmode" class="form-control">
              <option value="BRANCH_KIOSK_OR_NETWORK" ${p.punch_validation_mode === 'BRANCH_KIOSK_OR_NETWORK' ? 'selected' : ''}>Branch Kiosk / Flag Out-Zone</option>
              <option value="STRICT_GEOFENCE" ${p.punch_validation_mode === 'STRICT_GEOFENCE' ? 'selected' : ''}>Strict Geofence Block</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Document Retention (Years)</label>
            <input type="number" id="pol-ret" class="form-control" value="${p.doc_retention_years || 7}" min="1" max="20" />
          </div>
          <div style="grid-column: span 3; border-top: 1px solid var(--border-subtle); padding-top: 10px; margin-top: 4px;">
            <div style="font-weight: 700; font-size: 13px; margin-bottom: 8px;">Biometric Face Recognition, Liveness &amp; Geofence Security Policies</div>
            <div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:12px;">
              <div class="form-group">
                <label class="form-label">Face Match Similarity Threshold (%)</label>
                <input type="number" id="pol-face-thresh" class="form-control" value="${p.face_match_threshold_pct || 70}" min="40" max="99" />
              </div>
              <div class="form-group">
                <label class="form-label">Min Liveness Score (%)</label>
                <input type="number" id="pol-live-thresh" class="form-control" value="${p.min_liveness_score || 50}" min="20" max="95" />
              </div>
              <div class="form-group">
                <label class="form-label">Max Failed Attempts Before Lockout</label>
                <input type="number" id="pol-max-fail" class="form-control" value="${p.max_failed_attempts || 5}" min="2" max="15" />
              </div>
              <div class="form-group">
                <label class="form-label">Verification Lockout Cooldown (Mins)</label>
                <input type="number" id="pol-lock-mins" class="form-control" value="${p.lockout_minutes || 5}" min="1" max="120" />
              </div>
              <div class="form-group">
                <label class="form-label">Default Geofence Radius (Metres)</label>
                <input type="number" id="pol-geo-rad" class="form-control" value="${p.default_geofence_radius_m || 100}" min="10" max="5000" />
              </div>
              <div class="form-group">
                <label class="form-label">Max GPS Accuracy Allowed (Metres)</label>
                <input type="number" id="pol-gps-acc" class="form-control" value="${p.default_max_gps_accuracy_m || 300}" min="10" max="3000" />
              </div>
              <div class="form-group">
                <label class="form-label">Biometric Template Retention (Years)</label>
                <input type="number" id="pol-bio-ret" class="form-control" value="${p.biometric_retention_years || 3}" min="1" max="10" />
              </div>
              <div class="form-group" style="grid-column: span 2;">
                <label class="form-label">Biometric Consent &amp; Privacy Notice</label>
                <input type="text" id="pol-bio-notice" class="form-control" value="${this.esc(p.biometric_consent_notice || '')}" />
              </div>
            </div>
          </div>
          <div style="grid-column: span 3; display:flex; gap: 20px; flex-wrap: wrap; padding: 6px 0; font-size: 12.5px;">
            <label><input type="checkbox" id="pol-autodel" ${p.auto_delegate_when_on_leave !== false ? 'checked' : ''} /> Auto-Delegate Approvals When Approver on Leave</label>
            <label><input type="checkbox" id="pol-blockabsent" ${p.block_absent_user_sensitive_tx ? 'checked' : ''} /> Block (vs Flag) Sensitive Transactions When User Absent / On Leave</label>
            <label><input type="checkbox" id="pol-blockdl" ${p.block_expired_licence_test_drive !== false ? 'checked' : ''} /> Block Expired Driving Licence for Test Drive / Vehicle Pickup</label>
            <label><input type="checkbox" id="pol-altmanual" ${p.allow_alternative_manual_attendance !== false ? 'checked' : ''} /> Allow Alternative Supervisor-Verified Manual Attendance Request</label>
          </div>
          <div style="grid-column: span 3; display:flex; justify-content: flex-end;">
            <button type="submit" class="btn btn-primary">Save HR Governance Policies</button>
          </div>
        </form>
      </div>
    `;
  },

  savePoliciesForm() {
    const p = window.HrEngine.getPolicy();
    window.DB.upsert('hr_policies', {
      ...p,
      id: 'HR-POLICY-DEFAULT',
      pay_period_type: document.getElementById('pol-pay-period')?.value || 'CALENDAR_MONTH',
      auto_close_hours_after_shift: Number(document.getElementById('pol-autoclose')?.value || 6),
      break_deduction_rule: document.getElementById('pol-brk')?.value || 'MAX_STANDARD_OR_RECORDED',
      short_hours_action: document.getElementById('pol-short')?.value || 'FLAG_SHORT_HOURS',
      late_flag_deduction_rule: document.getElementById('pol-late')?.value || 'FLAG_ONLY',
      correction_window_days: Number(document.getElementById('pol-corwin')?.value || 3),
      missing_punch_at_closure: document.getElementById('pol-miss')?.value || 'BLOCK',
      punch_validation_mode: document.getElementById('pol-punchmode')?.value || 'BRANCH_KIOSK_OR_NETWORK',
      doc_retention_years: Number(document.getElementById('pol-ret')?.value || 7),
      face_match_threshold_pct: Number(document.getElementById('pol-face-thresh')?.value || 70),
      min_liveness_score: Number(document.getElementById('pol-live-thresh')?.value || 50),
      max_failed_attempts: Number(document.getElementById('pol-max-fail')?.value || 5),
      lockout_minutes: Number(document.getElementById('pol-lock-mins')?.value || 5),
      default_geofence_radius_m: Number(document.getElementById('pol-geo-rad')?.value || 100),
      default_max_gps_accuracy_m: Number(document.getElementById('pol-gps-acc')?.value || 300),
      biometric_retention_years: Number(document.getElementById('pol-bio-ret')?.value || 3),
      biometric_consent_notice: document.getElementById('pol-bio-notice')?.value.trim() || p.biometric_consent_notice,
      allow_alternative_manual_attendance: Boolean(document.getElementById('pol-altmanual')?.checked),
      auto_delegate_when_on_leave: Boolean(document.getElementById('pol-autodel')?.checked),
      block_absent_user_sensitive_tx: Boolean(document.getElementById('pol-blockabsent')?.checked),
      block_expired_licence_test_drive: Boolean(document.getElementById('pol-blockdl')?.checked),
      updated_at: new Date().toISOString()
    });
    window.State.showToast('HR governance policies saved.', 'success');
    this.refreshBody();
  },

  saveApplicationRulesForm() {
    try {
      const { user } = window.HrEngine.getActingEmployee();
      const updatedBy = user ? (user.full_name || user.username) : 'Administrator';
      const record = {
        id: 'HR-APP-RULE-DEFAULT',
        configuration_name: document.getElementById('rule-config-name')?.value.trim() || 'Attendance & Leave Rules',
        missed_punch_allowed: document.getElementById('rule-missed-allowed')?.value === 'true',
        missed_punch_period: document.getElementById('rule-missed-period')?.value || 'WITHIN_7_DAYS',
        leave_allowed: document.getElementById('rule-leave-allowed')?.value === 'true',
        leave_period: document.getElementById('rule-leave-period')?.value || 'WITHIN_7_DAYS',
        period_type: document.getElementById('rule-period-type')?.value || 'DAYS',
        effective_from: document.getElementById('rule-eff-from')?.value || '2026-11-01',
        effective_to: document.getElementById('rule-eff-to')?.value || '',
        status: document.getElementById('rule-status')?.value || 'Active',
        updated_at: window.HrEngine.getServerNow().iso,
        updated_by: updatedBy
      };

      // Upsert to local DB
      window.DB.upsert('hr_application_rules', record);

      // Log administrator audit trail (Requirement 6.9)
      window.DB.logAudit(
        'HR_APP_RULES_UPDATE',
        'HR_GOVERNANCE',
        record.id,
        `Attendance & Leave Application Configuration updated. Missed Punch: ${record.missed_punch_period} (Allowed: ${record.missed_punch_allowed}), Leave: ${record.leave_period} (Allowed: ${record.leave_allowed}), Status: ${record.status}`,
        updatedBy
      );

      // Push to backend REST API
      fetch('/api/hr/application-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record)
      }).catch(err => console.warn('[AppRules API] Sync deferred:', err.message));

      window.State.showToast('Attendance & Leave Application Configuration saved successfully.', 'success');
      this.refreshBody();
    } catch (err) {
      window.State.showToast(err.message, 'error');
    }
  },

  loadDefaultApplicationRules() {
    const def = {
      id: 'HR-APP-RULE-DEFAULT',
      configuration_name: 'Attendance & Leave Rules',
      missed_punch_allowed: true,
      missed_punch_period: 'WITHIN_7_DAYS',
      leave_allowed: true,
      leave_period: 'WITHIN_7_DAYS',
      period_type: 'DAYS',
      effective_from: '2026-11-01',
      effective_to: '',
      status: 'Active',
      updated_at: window.HrEngine.getServerNow().iso,
      updated_by: 'Administrator'
    };
    window.DB.upsert('hr_application_rules', def);
    window.State.showToast('Default Attendance & Leave Application Rules loaded.', 'info');
    this.refreshBody();
  }
};
