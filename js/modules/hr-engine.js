/* ==========================================================================
   STOCKIQ ENTERPRISE - HR DOMAIN ENGINE (BRD v1.0 REVIEW COMPLIANT)
   Pure calculation, policy, workflow, segregation-of-duties, leave,
   overtime, monthly closure & cross-module integration logic.
   ========================================================================== */

(function() {
  'use strict';

  function parseTimeToMins(hhmm) {
    if (!hhmm || !/^\d{1,2}:\d{2}$/.test(String(hhmm).trim())) return null;
    const [h, m] = String(hhmm).trim().split(':').map(Number);
    return (h * 60) + m;
  }

  function minsToHm(mins) {
    const m = Math.max(0, Math.round(Number(mins) || 0));
    const hrs = Math.floor(m / 60);
    const rem = m % 60;
    return `${hrs}h ${String(rem).padStart(2, '0')}m`;
  }

  function toLocalDateStr(dateInput = new Date()) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatLocalDateTime12h(dateInput) {
    if (!dateInput) return '—';
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (isNaN(d.getTime())) return String(dateInput);
    return `${toLocalDateStr(d)} ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}`;
  }

  function addDaysStr(dateStr, delta) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  }

  function getWeekdayName(dateStr) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()];
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const toRad = (v) => (v * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * (Math.sin(dLon / 2) ** 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  const HrEngine = {
    parseTimeToMins,
    minsToHm,
    toLocalDateStr,
    formatLocalDateTime12h,
    addDaysStr,

    getPolicy() {
      const list = (window.DB && window.DB.getAll('hr_policies')) || [];
      const saved = list[0] || {};
      return {
        id: 'HR-POLICY-DEFAULT',
        pay_period_type: 'CALENDAR_MONTH',
        pay_cycle_start_day: 1,
        auto_close_hours_after_shift: 6,
        max_session_alert_hours: 14,
        break_deduction_rule: 'MAX_STANDARD_OR_RECORDED',
        short_hours_action: 'FLAG_SHORT_HOURS',
        late_flag_deduction_rule: 'FLAG_ONLY',
        ot_pre_approval_required: false,
        ot_rate_normal_mult: 1.5,
        ot_rate_wo_mult: 2.0,
        ot_rate_holiday_mult: 2.0,
        weekly_off_holiday_reward: 'BOTH_CHOICE',
        correction_window_days: 3,
        max_corrections_per_month: 5,
        offline_sync_tolerance_mins: 15,
        missing_punch_at_closure: 'BLOCK',
        punch_validation_mode: 'BRANCH_KIOSK_OR_NETWORK',
        capture_location_at_punch: true,
        doc_retention_years: 7,
        block_absent_user_sensitive_tx: false,
        flag_absent_user_sensitive_tx: true,
        auto_delegate_when_on_leave: true,
        block_expired_licence_test_drive: true,
        face_match_threshold_pct: 70,
        min_liveness_score: 50,
        max_failed_attempts: 5,
        lockout_minutes: 5,
        default_geofence_radius_m: 100,
        default_max_gps_accuracy_m: 300,
        biometric_retention_years: 3,
        biometric_consent_notice: 'Facial landmarks are converted into an encrypted one-way biometric template solely for attendance verification at authorized facilities. Raw photos are never saved in attendance transaction logs.',
        allow_alternative_manual_attendance: true,
        ...saved,
        face_match_threshold_pct: (saved.face_match_threshold_pct !== undefined && Number(saved.face_match_threshold_pct) >= 40 && Number(saved.face_match_threshold_pct) <= 95)
          ? Number(saved.face_match_threshold_pct)
          : 70,
        min_liveness_score: (saved.min_liveness_score !== undefined && Number(saved.min_liveness_score) <= 50)
          ? Number(saved.min_liveness_score)
          : 50,
        lockout_minutes: (saved.lockout_minutes !== undefined && Number(saved.lockout_minutes) <= 5)
          ? Number(saved.lockout_minutes)
          : 5
      };
    },

    getApplicationRules() {
      const list = (window.DB && window.DB.getAll('hr_application_rules')) || [];
      const saved = list.find(r => r && r.status === 'Active') || list[0] || {};
      return {
        id: saved.id || 'HR-APP-RULE-DEFAULT',
        configuration_name: saved.configuration_name || 'Attendance & Leave Rules',
        missed_punch_allowed: saved.missed_punch_allowed !== false,
        missed_punch_period: saved.missed_punch_period || 'WITHIN_7_DAYS', // WITHIN_7_DAYS | WITHIN_15_DAYS | WITHIN_30_DAYS | CURRENT_MONTH_ONLY | PREV_AND_CURRENT_MONTH
        leave_allowed: saved.leave_allowed !== false,
        leave_period: saved.leave_period || 'WITHIN_7_DAYS', // WITHIN_7_DAYS | WITHIN_15_DAYS | WITHIN_30_DAYS | CURRENT_MONTH_ONLY | PREV_AND_CURRENT_MONTH
        period_type: saved.period_type || 'DAYS', // DAYS | CURRENT_MONTH
        effective_from: saved.effective_from || '2026-11-01',
        effective_to: saved.effective_to || '',
        status: saved.status || 'Active',
        created_at: saved.created_at || (this.getServerNow ? this.getServerNow().iso : new Date().toISOString()),
        updated_at: saved.updated_at || (this.getServerNow ? this.getServerNow().iso : new Date().toISOString())
      };
    },

    /**
     * Attendance & Leave Application Period & Manager Hierarchy Validation (Section 1..8, TC01..TC15)
     */
    validateApplicationPeriod({ type, targetDate, toDate, employeeId, actingUser, reason, specialOverride }) {
      const rules = this.getApplicationRules();
      const now = this.getServerNow ? this.getServerNow() : { dateStr: toLocalDateStr(new Date()) };
      const today = now.dateStr;

      // Check if disabled by policy (TC07, TC08)
      if (type === 'MISSED_PUNCH' && rules.missed_punch_allowed === false) {
        return {
          allowed: false,
          expired: false,
          disabled: true,
          message: 'Attendance correction requests are currently disabled.'
        };
      }
      if (type === 'LEAVE' && rules.leave_allowed === false) {
        return {
          allowed: false,
          expired: false,
          disabled: true,
          message: 'Leave applications are currently disabled.'
        };
      }

      // Resolve acting user and target employee
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const targetEmp = emps.find(e => e && (String(e.id) === String(employeeId) || String(e.employee_code) === String(employeeId)));
      const currentUser = actingUser || (window.State && typeof window.State.getCurrentUser === 'function' ? window.State.getCurrentUser() : null) || { id: 'USR-001', full_name: 'Pravin Patil', role: 'admin' };
      const actingEmp = emps.find(e => e && (
        String(e.user_id) === String(currentUser.id) ||
        String(e.id) === String(currentUser.id) ||
        (currentUser.employee_id && String(e.id) === String(currentUser.employee_id))
      ));

      // Determine isSelf (manager applying for self vs applying for staff)
      const isSelf = Boolean(
        targetEmp && (
          String(targetEmp.user_id) === String(currentUser.id) ||
          String(targetEmp.id) === String(currentUser.id) ||
          (currentUser.employee_id && String(targetEmp.id) === String(currentUser.employee_id)) ||
          (actingEmp && String(actingEmp.id) === String(targetEmp.id))
        )
      );

      // Section 8: Manager / Authorized Person Application Permission
      if (!isSelf) {
        // Hierarchy check (TC14)
        const isAdmin = currentUser.id === 'USR-001' ||
          currentUser.role === 'admin' ||
          currentUser.primary_role === 'ROLE-ADMIN' ||
          currentUser.primary_role === 'ROLE-OWNER' ||
          currentUser.primary_role === 'ROLE-HR-MGR';
        const isDirectManager = targetEmp && (
          (actingEmp && String(targetEmp.reporting_manager_id) === String(actingEmp.id)) ||
          (actingEmp && String(targetEmp.reporting_manager_id) === String(actingEmp.employee_code)) ||
          String(targetEmp.reporting_manager_id) === String(currentUser.id)
        );

        if (!isDirectManager && !isAdmin) {
          return {
            allowed: false,
            isSelf: false,
            isStaff: true,
            isHierarchyMismatch: true,
            message: 'You are only authorized to submit requests for employees reporting to you.'
          };
        }

        // Reason is mandatory when manager submits on behalf of staff (TC15)
        if (reason !== undefined && reason !== null && !String(reason).trim()) {
          return {
            allowed: false,
            isSelf: false,
            isStaff: true,
            reasonRequired: true,
            message: 'Reason is required when submitting a request on behalf of an employee.'
          };
        }

        // Manager bypasses period restrictions for staff! (TC10, TC11)
        return {
          allowed: true,
          isSelf: false,
          isStaff: true,
          bypassed: true,
          message: type === 'MISSED_PUNCH'
            ? 'You can submit the attendance correction request.'
            : 'You can submit the leave application.',
          note: 'Manager submission on behalf of staff (Period restriction bypassed).'
        };
      }

      // Self-Application: Period limits strictly apply (Manager applying for own record has NO bypass - TC12, TC13)
      if (specialOverride) {
        return {
          allowed: true,
          isSelf: true,
          isStaff: false,
          specialOverride: true,
          message: type === 'MISSED_PUNCH'
            ? 'You can submit the attendance correction request.'
            : 'You can submit the leave application.'
        };
      }

      const periodConfig = type === 'MISSED_PUNCH' ? rules.missed_punch_period : rules.leave_period;
      const tDate = String(targetDate || '').slice(0, 10);
      if (!tDate) {
        return {
          allowed: false,
          expired: false,
          message: 'Date is required.'
        };
      }

      const diffDays = Math.floor((Date.parse(today + 'T00:00:00Z') - Date.parse(tDate + 'T00:00:00Z')) / 86400000);

      let expired = false;
      if (periodConfig === 'WITHIN_7_DAYS') {
        if (diffDays > 7) expired = true;
      } else if (periodConfig === 'WITHIN_15_DAYS') {
        if (diffDays > 15) expired = true;
      } else if (periodConfig === 'WITHIN_30_DAYS') {
        if (diffDays > 30) expired = true;
      } else if (periodConfig === 'CURRENT_MONTH_ONLY') {
        if (tDate.slice(0, 7) !== today.slice(0, 7)) expired = true;
        if (type === 'LEAVE' && toDate && String(toDate).slice(0, 7) !== today.slice(0, 7)) expired = true;
      } else if (periodConfig === 'PREV_AND_CURRENT_MONTH') {
        const [y, m] = today.split('-').map(Number);
        const prevM = m === 1 ? 12 : m - 1;
        const prevY = m === 1 ? y - 1 : y;
        const prevMonthStr = `${prevY}-${String(prevM).padStart(2, '0')}`;
        const curMonthStr = today.slice(0, 7);
        if (tDate.slice(0, 7) !== curMonthStr && tDate.slice(0, 7) !== prevMonthStr) expired = true;
      }

      if (expired) {
        const errorMsg = type === 'MISSED_PUNCH'
          ? 'Attendance correction request period has expired.'
          : 'Leave application period has expired.';
        return {
          allowed: false,
          expired: true,
          isSelf: true,
          isStaff: false,
          message: errorMsg
        };
      }

      return {
        allowed: true,
        expired: false,
        isSelf: true,
        isStaff: false,
        message: type === 'MISSED_PUNCH'
          ? 'You can submit the attendance correction request.'
          : 'You can submit the leave application.'
      };
    },

    getServerNow() {
      const iso = (window.DB && typeof window.DB.getServerNowIso === 'function')
        ? window.DB.getServerNowIso()
        : new Date().toISOString();
      const parsedMs = Date.parse(iso);
      const ms = isNaN(parsedMs) ? Date.now() : parsedMs;
      const dateStr = (window.DB && typeof window.DB.getServerTodayStr === 'function')
        ? window.DB.getServerTodayStr()
        : toLocalDateStr(new Date(ms));
      const localDateTime12h = formatLocalDateTime12h(ms);
      const time12h = this.formatTime12h(iso);
      return { iso, dateStr, ms, time12h, localDateTime12h };
    },

    getActingEmployee() {
      const user = (window.State && typeof window.State.getCurrentUser === 'function')
        ? window.State.getCurrentUser()
        : null;
      if (!user) return { user: null, emp: null };
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const emp = emps.find(e =>
        e.user_id === user.id ||
        (user.employee_id && (e.id === user.employee_id || e.employee_code === user.employee_id)) ||
        (e.username && user.username && e.username.toLowerCase() === user.username.toLowerCase())
      ) || null;
      return { user, emp };
    },

    /**
     * Segregation of duties: self-approval block (COR-01 / UAT-46) and technical-vs-business role split (PM-02 / UAT-66).
     */
    canApproveRecord(actingUser, targetEmpId, businessAction = 'APPROVE') {
      if (!actingUser) return { allowed: false, reason: 'No active user session.' };
      if (actingUser.status && actingUser.status !== 'ACTIVE' && actingUser.id !== 'USR-001') {
        return { allowed: false, reason: 'Inactive or suspended user cannot approve records.' };
      }

      const roleIds = new Set([actingUser.primary_role, actingUser.primary_role_id, actingUser.role, ...(actingUser.secondary_roles || [])].filter(Boolean));
      const allRoles = (window.DB && window.DB.getAll('roles')) || [];
      [...roleIds].forEach(rid => {
        const ro = allRoles.find(r => r.id === rid || r.code === rid);
        if (ro) { roleIds.add(ro.id); roleIds.add(ro.code); }
      });

      const isTechOnlyAdmin = (roleIds.has('ROLE-ADMIN') || roleIds.has('SYSTEM_ADMIN')) &&
        actingUser.id !== 'USR-001' &&
        !roleIds.has('ROLE-001') &&
        !roleIds.has('ROLE-OWNER') &&
        !roleIds.has('OWNER') &&
        !roleIds.has('ROLE-HR-MGR') &&
        !roleIds.has('HR_MGR') &&
        !roleIds.has('ROLE-BRANCH-MGR') &&
        !roleIds.has('BRANCH_MGR');

      if (isTechOnlyAdmin) {
        return {
          allowed: false,
          reason: `Segregation of Duties (PM-02): System Administrator cannot approve business HR action (${businessAction}). An HR, Branch Manager, or Owner role is required.`
        };
      }

      // Check self-approval guard (COR-01 / UAT-46)
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const actingEmp = emps.find(e => e.user_id === actingUser.id || (actingUser.employee_id && e.id === actingUser.employee_id));
      if (targetEmpId && ((actingEmp && actingEmp.id === targetEmpId) || actingUser.id === targetEmpId || actingUser.employee_id === targetEmpId)) {
        const allowSelf = window.State && typeof window.State.hasPermission === 'function'
          ? window.State.hasPermission('HR_SELF_APPROVE', 'APPROVE')
          : false;
        if (!allowSelf) {
          return {
            allowed: false,
            reason: 'Self-approval is prohibited (COR-01 / HR_SELF_APPROVE is disabled). Another manager in your reporting chain must approve.'
          };
        }
      }

      return { allowed: true, reason: '' };
    },

    // =========================================================================
    // SHIFTS, ROSTERS & HOLIDAYS (SHF-01..10)
    // =========================================================================

    getShiftByIdOnDate(shiftId, dateStr) {
      const shifts = (window.DB && window.DB.getAll('hr_shifts')) || [];
      const candidates = shifts.filter(s => s && (s.id === shiftId || s.code === shiftId || s.base_shift_id === shiftId));
      const matched = candidates.filter(s =>
        (!s.effective_from || s.effective_from <= dateStr) &&
        (!s.effective_to || s.effective_to >= dateStr)
      );
      if (matched.length > 0) {
        matched.sort((a, b) => (b.version || 1) - (a.version || 1));
        return matched[0];
      }
      return candidates[0] || shifts[0] || {
        id: 'SHIFT-GEN', code: 'SH-GEN', name: 'General Shift', version: 1,
        shift_type: 'REGULAR', start_time: '09:00', end_time: '18:00',
        standard_hours: 8, standard_break_mins: 60, paid_break_cap_mins: 15,
        grace_late_mins: 15, early_go_tolerance_mins: 10,
        full_day_min_mins: 450, half_day_min_mins: 240,
        punch_in_earliest_mins: 120, punch_in_latest_mins: 240,
        ot_basis: 'AFTER_SHIFT_END', ot_min_mins: 30, ot_round_mins: 15,
        ot_daily_cap_mins: 180, ot_monthly_cap_mins: 3000
      };
    },

    getShiftForEmployeeOnDate(emp, dateStr) {
      if (!emp) return this.getShiftByIdOnDate('SHIFT-GEN', dateStr);
      const rosters = (window.DB && window.DB.getAll('hr_rosters')) || [];
      const dayRoster = rosters.find(r =>
        r.employee_id === emp.id &&
        ((r.date && r.date === dateStr) || (r.from_date && r.to_date && r.from_date <= dateStr && r.to_date >= dateStr)) &&
        r.status !== 'CANCELLED'
      );
      const shiftId = (dayRoster && dayRoster.shift_id) ? dayRoster.shift_id : (emp.shift_id || 'SHIFT-GEN');
      return this.getShiftByIdOnDate(shiftId, dateStr);
    },

    isWeeklyOff(emp, dateStr) {
      if (!emp) return getWeekdayName(dateStr) === 'Sunday';
      const rosters = (window.DB && window.DB.getAll('hr_rosters')) || [];
      const override = rosters.find(r => r.employee_id === emp.id && r.date === dateStr && r.status !== 'CANCELLED');
      if (override && override.is_weekly_off !== undefined) {
        return Boolean(override.is_weekly_off);
      }

      const dayName = getWeekdayName(dateStr);
      const offDays = Array.isArray(emp.weekly_off_days) && emp.weekly_off_days.length > 0 ? emp.weekly_off_days : ['Sunday'];
      if (emp.weekly_off_mode === 'ROTATING' && emp.rotating_off_anchor_date) {
        const diffDays = Math.floor((Date.parse(`${dateStr}T00:00:00Z`) - Date.parse(`${emp.rotating_off_anchor_date}T00:00:00Z`)) / 86400000);
        const weekIdx = Math.floor(diffDays / 7);
        const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const anchorDayIdx = new Date(`${emp.rotating_off_anchor_date}T00:00:00Z`).getUTCDay();
        const rotatedIdx = ((anchorDayIdx + weekIdx) % 7 + 7) % 7;
        return dayName === weekdays[rotatedIdx];
      }
      if (emp.weekly_off_mode === 'ALTERNATE_SAT') {
        const dom = parseInt(dateStr.slice(8, 10), 10);
        const nthSat = Math.ceil(dom / 7);
        if (dayName === 'Saturday' && (nthSat === 2 || nthSat === 4)) return true;
      }
      return offDays.includes(dayName);
    },

    getHolidayOnDate(branchId, dateStr) {
      const holidays = (window.DB && window.DB.getAll('holidays')) || [];
      return holidays.find(h => {
        if (h.active_yn === false || h.status === 'Inactive') return false;
        const hDate = String(h.holiday_date || '').slice(0, 10);
        if (hDate !== dateStr) return false;
        if (h.applicable_level === 'ORGANIZATION' || !h.facility_id) return true;
        return !branchId || branchId === 'ALL' || h.facility_id === branchId;
      }) || null;
    },

    saveShiftVersion(shiftInput) {
      const shifts = (window.DB && window.DB.getAll('hr_shifts')) || [];
      const codeInput = String(shiftInput.code || '').trim().toUpperCase();
      const existing = shiftInput.id
        ? shifts.find(s => s.id === shiftInput.id)
        : (codeInput ? shifts.find(s => s.code && s.code.toUpperCase() === codeInput) : null);

      if (existing) {
        // When user edits a shift and clicks Save, always create a new version with Activate status
        const effDate = shiftInput.effective_from || this.getServerNow().dateStr;
        const prevEnd = addDaysStr(effDate, -1);
        const baseId = existing.base_shift_id || existing.code || existing.id;

        // Find all related versions for this shift code / base shift
        const relatedShifts = shifts.filter(s =>
          s && (
            s.id === existing.id ||
            s.base_shift_id === baseId ||
            (s.code && existing.code && s.code.toUpperCase() === existing.code.toUpperCase()) ||
            (s.code && codeInput && s.code.toUpperCase() === codeInput) ||
            (s.id && s.id.startsWith(`${baseId}-V`))
          )
        );

        const currentMaxVer = Math.max(
          1,
          ...relatedShifts.map(s => Number(s.version) || 1),
          Number(existing.version) || 1
        );
        const nextVer = currentMaxVer + 1;

        // Cap effective window of prior versions so the new version takes effect
        relatedShifts.forEach(rel => {
          if (!rel.effective_to || rel.effective_to >= effDate) {
            window.DB.update('hr_shifts', rel.id, {
              effective_to: prevEnd,
              updated_at: new Date().toISOString()
            });
          }
        });

        const newRec = {
          ...existing,
          ...shiftInput,
          id: `${baseId}-V${nextVer}`,
          base_shift_id: baseId,
          code: codeInput || existing.code,
          name: (shiftInput.name || existing.name || '').trim(),
          version: nextVer,
          status: 'Active', // Always activate status on new version per requirement
          effective_from: effDate,
          effective_to: shiftInput.effective_to && shiftInput.effective_to > effDate ? shiftInput.effective_to : '2099-12-31',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        window.DB.insert('hr_shifts', newRec);

        // Update employee shift assignments if directly bound to old version id
        const allEmps = (window.DB && window.DB.getAll('hr_employees')) || [];
        allEmps.forEach(emp => {
          if (emp.shift_id === existing.id) {
            window.DB.update('hr_employees', emp.id, { shift_id: newRec.id });
          }
        });

        window.DB.logAudit(
          'SHIFT_VERSION_CREATED',
          'HR_SHIFTS',
          newRec.id,
          `Created shift version v${nextVer} for "${newRec.name}" (${newRec.code}) with Active status effective ${effDate}.`
        );
        return { versioned: true, record: newRec };
      }

      // Brand new shift definition
      const baseId = codeInput || `SHIFT-${Date.now().toString(36).toUpperCase()}`;
      const newShift = {
        ...shiftInput,
        id: shiftInput.id || baseId,
        base_shift_id: baseId,
        code: codeInput,
        version: 1,
        status: 'Active', // Active by default
        effective_from: shiftInput.effective_from || this.getServerNow().dateStr,
        effective_to: shiftInput.effective_to || '2099-12-31',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      window.DB.insert('hr_shifts', newShift);
      window.DB.logAudit('SHIFT_CREATED', 'HR_SHIFTS', newShift.id, `Created shift "${newShift.name}" (${newShift.code}) v1 with Active status.`);
      return { versioned: false, record: newShift };
    },

    // =========================================================================
    // PUNCH CAPTURE, KIOSK PIN, AUTO-CLOSE, BREAK AUTO-END & SUMMARY ENGINE
    // =========================================================================

    getOpenSession(empId, checkDateStr = null) {
      const now = this.getServerNow();
      const todayStr = checkDateStr || now.dateStr;
      const evOrder = { PUNCH_IN: 1, BREAK_START: 2, BREAK_END: 3, PUNCH_OUT: 4 };
      const punches = ((window.DB && window.DB.getAll('hr_punches')) || []).filter(p => p.employee_id === empId);
      const sorted = [...punches].sort((a, b) => {
        const dt = Date.parse(a.server_timestamp) - Date.parse(b.server_timestamp);
        if (dt !== 0) return dt;
        return (evOrder[a.event_type] || 9) - (evOrder[b.event_type] || 9);
      });
      let openIn = null;
      let openBreak = null;
      sorted.forEach(p => {
        const isPunchIn = p.event_type === 'PUNCH_IN' || p.event_type === 'IN' || p.punch_type === 'PUNCH_IN' || p.punch_type === 'IN';
        const isBreakStart = p.event_type === 'BREAK_START';
        const isBreakEnd = p.event_type === 'BREAK_END';
        const isPunchOut = p.event_type === 'PUNCH_OUT' || p.event_type === 'OUT' || p.punch_type === 'PUNCH_OUT' || p.punch_type === 'OUT';

        if (isPunchIn) {
          openIn = p;
          openBreak = null;
        } else if (isBreakStart && openIn) {
          openBreak = p;
        } else if (isBreakEnd && openIn) {
          openBreak = null;
        } else if (isPunchOut) {
          openIn = null;
          openBreak = null;
        }
      });

      let previousSinglePunch = null;
      if (openIn) {
        const isPastDate = openIn.attendance_date < todayStr;
        let isStale = false;
        if (isPastDate) {
          const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
          const emp = emps.find(e => e.id === empId);
          if (emp) {
            const shift = this.getShiftForEmployeeOnDate(emp, openIn.attendance_date);
            const startMins = parseTimeToMins(shift.start_time) ?? 540;
            const endMins = parseTimeToMins(shift.end_time) ?? 1080;
            const isOvernight = shift.shift_type === 'OVERNIGHT' || endMins <= startMins;
            const shiftEndDate = isOvernight ? addDaysStr(openIn.attendance_date, 1) : openIn.attendance_date;
            const shiftEndIso = `${shiftEndDate}T${String(Math.floor(endMins / 60)).padStart(2, '0')}:${String(endMins % 60).padStart(2, '0')}:00`;
            const shiftEndMs = Date.parse(shiftEndIso);
            const pol = this.getPolicy();
            const autoCloseHours = Number(pol.auto_close_hours_after_shift || 6);
            const cutoffMs = shiftEndMs + (autoCloseHours * 3600000);
            if (now.ms >= cutoffMs || (!isOvernight && todayStr > openIn.attendance_date)) {
              isStale = true;
            }
          } else {
            isStale = true;
          }
        }

        if (isStale) {
          previousSinglePunch = openIn;
          openIn = null;
          openBreak = null;
        }
      }

      return { openIn, openBreak, previousSinglePunch };
    },

    /**
     * Finds any past date single punches (missing punch out) that haven't been regularized yet.
     */
    getUnresolvedSinglePunches(empId) {
      if (!empId) return [];
      const now = this.getServerNow();
      const punches = ((window.DB && window.DB.getAll('hr_punches')) || []).filter(p => p.employee_id === empId);
      const pastDates = Array.from(new Set(punches.map(p => p.attendance_date).filter(d => d && d < now.dateStr)));

      // Ensure daily summaries exist and are up to date for past dates with punches
      pastDates.forEach(d => {
        const s = (window.DB && window.DB.getById('hr_daily_attendance', `ATD-${empId}-${d}`));
        if (!s || s.status === 'WORKING' || s.missing_punch === undefined) {
          this.recomputeDailyAttendance(empId, d);
        }
      });

      const summaries = (window.DB && window.DB.getAll('hr_daily_attendance')) || [];
      const corrections = (window.DB && window.DB.getAll('hr_corrections')) || [];

      return summaries.filter(s => {
        if (s.employee_id !== empId) return false;
        if (s.attendance_date >= now.dateStr) return false;
        const isSingleOrMissing = s.status === 'MISSING_PUNCH' || s.missing_punch || s.single_punch;
        if (!isSingleOrMissing) return false;
        if (s.corrected) return false;
        const hasCorr = corrections.some(c =>
          c.employee_id === empId &&
          c.attendance_date === s.attendance_date &&
          ['APPROVED', 'PENDING_APPROVAL'].includes(c.status)
        );
        return !hasCorr;
      }).sort((a, b) => b.attendance_date.localeCompare(a.attendance_date));
    },

    /**
     * Auto-close stale sessions left unclosed past cut-off so next day's punch-in is never blocked (SES-01 / UAT-29).
     * Automatically marks prior day as Single Punch (Missing Out Punch) requiring manual correction request.
     */
    autoCloseStaleSessions(empId = null) {
      const pol = this.getPolicy();
      const autoCloseHours = Number(pol.auto_close_hours_after_shift || 6);
      const now = this.getServerNow();
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const targetEmps = empId ? emps.filter(e => e.id === empId) : emps;
      const evOrder = { PUNCH_IN: 1, BREAK_START: 2, BREAK_END: 3, PUNCH_OUT: 4 };
      let closedCount = 0;

      targetEmps.forEach(emp => {
        const punches = ((window.DB && window.DB.getAll('hr_punches')) || []).filter(p => p.employee_id === emp.id);
        const sorted = [...punches].sort((a, b) => {
          const dt = Date.parse(a.server_timestamp) - Date.parse(b.server_timestamp);
          if (dt !== 0) return dt;
          return (evOrder[a.event_type] || 9) - (evOrder[b.event_type] || 9);
        });
        let openIn = null;
        let openBreak = null;
        sorted.forEach(p => {
          const isPunchIn = p.event_type === 'PUNCH_IN' || p.event_type === 'IN' || p.punch_type === 'PUNCH_IN' || p.punch_type === 'IN';
          const isBreakStart = p.event_type === 'BREAK_START';
          const isBreakEnd = p.event_type === 'BREAK_END';
          const isPunchOut = p.event_type === 'PUNCH_OUT' || p.event_type === 'OUT' || p.punch_type === 'PUNCH_OUT' || p.punch_type === 'OUT';
          if (isPunchIn) {
            openIn = p;
            openBreak = null;
          } else if (isBreakStart && openIn) {
            openBreak = p;
          } else if (isBreakEnd && openIn) {
            openBreak = null;
          } else if (isPunchOut) {
            openIn = null;
            openBreak = null;
          }
        });

        if (!openIn) return;

        const shift = this.getShiftForEmployeeOnDate(emp, openIn.attendance_date);
        const startMins = parseTimeToMins(shift.start_time) ?? 540;
        const endMins = parseTimeToMins(shift.end_time) ?? 1080;
        const isOvernight = shift.shift_type === 'OVERNIGHT' || endMins <= startMins;
        const shiftEndDate = isOvernight ? addDaysStr(openIn.attendance_date, 1) : openIn.attendance_date;
        const shiftEndIso = `${shiftEndDate}T${String(Math.floor(endMins / 60)).padStart(2, '0')}:${String(endMins % 60).padStart(2, '0')}:00`;
        const shiftEndMs = Date.parse(shiftEndIso);
        const cutoffMs = shiftEndMs + (autoCloseHours * 3600000);

        const isPastDate = openIn.attendance_date < now.dateStr;
        const isPastCutoff = (!isNaN(cutoffMs) && now.ms >= cutoffMs);

        if (isPastCutoff || isPastDate) {
          const autoCloseTs = !isNaN(cutoffMs) ? new Date(cutoffMs).toISOString() : new Date().toISOString();
          if (openBreak) {
            window.DB.insert('hr_notifications', {
              id: `HRN-${Date.now().toString(36)}-BRK`,
              type: 'AUTO_ENDED_BREAK',
              severity: 'MEDIUM',
              employee_id: emp.id,
              employee_name: emp.full_name,
              title: 'Open Break Auto-Ended on Auto-Close',
              message: `Break started on ${openIn.attendance_date} was auto-ended when session auto-closed.`,
              created_at: now.iso,
              read: false
            });
          }
          // Record system auto-close summary without fabricating a human punch_out event
          const summary = this._buildOrGetDailySummary(emp.id, openIn.attendance_date);
          summary.auto_closed = true;
          summary.auto_closed_at = autoCloseTs;
          summary.open_break_auto_ended = Boolean(openBreak);
          summary.status = 'MISSING_PUNCH';
          summary.missing_punch = true;
          summary.single_punch = true;
          summary.missing_punch_type = 'MISSING_OUT';
          window.DB.upsert('hr_daily_attendance', summary);

          // Append immutable SYSTEM_AUTO_CLOSE marker so getOpenSession resets cleanly (today's punch-in allowed!)
          window.DB.submitHrPunch({
            employee_id: emp.id,
            employee_code: emp.employee_code,
            request_key: `AUTOCLOSE-${emp.id}-${openIn.id}`,
            event_type: 'PUNCH_OUT',
            attendance_date: openIn.attendance_date,
            capture_mode: 'SYSTEM_AUTO_CLOSE',
            branch_id: openIn.branch_id || emp.plant_id,
            device_id: 'SYSTEM-SCHEDULER',
            location_result: 'SYSTEM_AUTO_CLOSE',
            remarks: `Auto-closed stale session on date turnover (Single Punch / Missing Out Punch).`,
            metadata: { system_auto_close: true, missing_punch_flag: true, single_punch: true, auto_ended_break: Boolean(openBreak) }
          });

          window.DB.insert('hr_notifications', {
            id: `HRN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            type: 'MISSING_PUNCH',
            severity: 'HIGH',
            employee_id: emp.id,
            employee_name: emp.full_name,
            title: `Single Punch (Missing Out) Auto-Closed (${openIn.attendance_date})`,
            message: `Punch In on ${openIn.attendance_date} was marked as Single Punch (Missing Out Punch). Please submit an Attendance Correction to regularize this day.`,
            created_at: now.iso,
            read: false
          });

          this.recomputeDailyAttendance(emp.id, openIn.attendance_date);
          closedCount++;
        }
      });

      return closedCount;
    },

    verifyKioskPin(empCode, pinInput) {
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const emp = emps.find(e =>
        (e.employee_code && e.employee_code.toLowerCase() === String(empCode || '').trim().toLowerCase()) ||
        (e.id && e.id.toLowerCase() === String(empCode || '').trim().toLowerCase())
      );
      if (!emp) return { ok: false, reason: `Employee code "${empCode}" not found.` };
      if (emp.status === 'Inactive' || emp.status === 'Terminated' || emp.status === 'Resigned') {
        return { ok: false, reason: `Employee "${emp.full_name}" is ${emp.status} and cannot punch attendance.` };
      }

      const nowMs = this.getServerNow().ms;
      if (emp.pin_locked_until && Date.parse(emp.pin_locked_until) > nowMs) {
        return { ok: false, reason: 'Kiosk PIN is temporarily locked due to repeated failed attempts. Contact Branch Manager or HR.' };
      }

      const expectedPin = String(emp.kiosk_pin || '1234');
      if (String(pinInput || '').trim() !== expectedPin) {
        const attempts = Number(emp.pin_failed_attempts || 0) + 1;
        const updates = { pin_failed_attempts: attempts };
        if (attempts >= 5) {
          updates.pin_locked_until = new Date(nowMs + 15 * 60000).toISOString();
        }
        window.DB.update('hr_employees', emp.id, updates);
        return { ok: false, reason: attempts >= 5 ? 'PIN locked for 15 minutes after 5 failed attempts.' : `Invalid PIN (${attempts}/5 attempts).` };
      }

      if (emp.pin_failed_attempts || emp.pin_locked_until) {
        window.DB.update('hr_employees', emp.id, { pin_failed_attempts: 0, pin_locked_until: null });
      }
      return { ok: true, employee: emp };
    },

    validatePunchZone(branchId, coords, captureMode) {
      if (captureMode === 'KIOSK') {
        return { result: 'INSIDE_ZONE', note: 'Branch Kiosk terminal verified.' };
      }
      const pol = this.getPolicy();
      const geo = (pol.branch_geofences && branchId) ? pol.branch_geofences[branchId] : null;
      if (!coords || coords.latitude === undefined || coords.latitude === null) {
        return {
          result: pol.punch_validation_mode === 'STRICT_GEOFENCE' ? 'OUTSIDE_ZONE' : 'NOT_CAPTURED',
          note: 'Coordinates not available.'
        };
      }
      if (geo && geo.lat !== undefined && geo.lng !== undefined) {
        const dist = haversineMeters(Number(coords.latitude), Number(coords.longitude), Number(geo.lat), Number(geo.lng));
        const radius = Number(geo.radius_meters || 200);
        return {
          result: dist <= radius ? 'INSIDE_ZONE' : 'OUTSIDE_ZONE',
          distance_meters: dist,
          note: dist <= radius ? `Within branch geofence (${dist}m <= ${radius}m)` : `Outside branch geofence (${dist}m > ${radius}m)`
        };
      }
      return { result: 'INSIDE_ZONE', note: 'Coordinates captured.' };
    },

    async recordPunch({ employee, event_type, capture_mode = 'WEB', branch_id, device_id = 'WEB-BROWSER', coords = null, is_offline = false, device_timestamp = null, request_key = null, break_type = 'LUNCH', alternate_branch_authorized = false }) {
      if (!employee || !employee.id) throw new Error('Valid employee record is required.');
      if (employee.status === 'Inactive' || employee.status === 'Terminated' || employee.status === 'Resigned') {
        throw new Error(`Separated / Inactive employee (${employee.status}) cannot record attendance.`);
      }

      // Always clear stale unclosed sessions first (SES-01 / UAT-29)
      this.autoCloseStaleSessions(employee.id);

      const pol = this.getPolicy();
      const now = this.getServerNow();
      const { openIn, openBreak } = this.getOpenSession(employee.id);
      const attendanceDate = (openIn && (event_type === 'PUNCH_OUT' || event_type === 'BREAK_START' || event_type === 'BREAK_END'))
        ? openIn.attendance_date
        : now.dateStr;

      const shift = this.getShiftForEmployeeOnDate(employee, attendanceDate);
      const devId = device_id || 'WEB-BROWSER';

      // Enforce state machine
      if (event_type === 'PUNCH_IN' && openIn) {
        throw new Error(`You already have an active session punched in on ${openIn.attendance_date}. Please punch out first.`);
      }
      if ((event_type === 'BREAK_START' || event_type === 'PUNCH_OUT') && !openIn) {
        throw new Error('No active Punch In found. Please Punch In first.');
      }
      if (event_type === 'BREAK_START' && openBreak) {
        throw new Error('A break is already open. End the active break first.');
      }
      if (event_type === 'BREAK_END' && !openBreak) {
        throw new Error('No open break found to end.');
      }

      // Check Weekly Off / Holiday / Leave guards (SES-04 / LVE-10 / UAT-55)
      const holiday = this.getHolidayOnDate(branch_id || employee.plant_id, attendanceDate);
      const isWo = this.isWeeklyOff(employee, attendanceDate);
      const leaves = (window.DB && window.DB.getAll('hr_leave_applications')) || [];
      const approvedLeave = leaves.find(lv =>
        lv.employee_id === employee.id && lv.status === 'APPROVED' && lv.from_date <= attendanceDate && lv.to_date >= attendanceDate
      );

      // Punch window validation (PCH-05 / UAT-35)
      let windowViolation = false;
      if (event_type === 'PUNCH_IN' && !is_offline) {
        const nowLocal = new Date(now.ms);
        const curMins = nowLocal.getHours() * 60 + nowLocal.getMinutes();
        const sStart = parseTimeToMins(shift.start_time) ?? 540;
        const earliest = sStart - Number(shift.punch_in_earliest_mins ?? 120);
        const latest = sStart + Number(shift.punch_in_latest_mins ?? 240);
        if (shift.shift_type !== 'OVERNIGHT') {
          if (curMins < earliest || curMins > latest) {
            windowViolation = true;
          }
        }
      }

      // Zone / Alternate Branch validation (PCH-01 / PCH-06)
      const targetBranch = branch_id || employee.plant_id;
      const isAltBranch = Boolean(employee.plant_id && targetBranch && employee.plant_id !== targetBranch);
      const zoneCheck = this.validatePunchZone(targetBranch, coords, capture_mode);

      if (pol.punch_validation_mode === 'STRICT_GEOFENCE' && zoneCheck.result === 'OUTSIDE_ZONE' && !isAltBranch) {
        throw new Error(`Strict Geofence enabled: ${zoneCheck.note || 'Outside branch zone'}`);
      }

      // Shared device anomaly check (PCH-03 / UAT-32)
      const todayDevicePunches = ((window.DB && window.DB.getAll('hr_punches')) || []).filter(p =>
        p.attendance_date === attendanceDate && p.device_id === devId && p.employee_id !== employee.id && capture_mode !== 'KIOSK'
      );
      const sharedDeviceAnomaly = todayDevicePunches.length > 0;

      // Offline sync tolerance check (PCH-04 / UAT-33)
      let offlineGapMins = 0;
      let offlineFlagged = false;
      if (is_offline && device_timestamp) {
        offlineGapMins = Math.round(Math.abs(now.ms - Date.parse(device_timestamp)) / 60000);
        if (offlineGapMins > Number(pol.offline_sync_tolerance_mins || 15)) {
          offlineFlagged = true;
        }
      }

      // Enforce rule: Open break must be closed before Punch Out
      const autoEndedBreak = false;
      if (event_type === 'PUNCH_OUT' && openBreak) {
        throw new Error('Break is still active. Please end your active break before recording Punch Out.');
      }

      const punchSaved = await window.DB.submitHrPunch({
        employee_id: employee.id,
        employee_code: employee.employee_code,
        request_key: request_key || undefined,
        event_type,
        attendance_date: attendanceDate,
        device_timestamp: device_timestamp || now.iso,
        is_offline: Boolean(is_offline),
        capture_mode,
        branch_id: targetBranch,
        device_id: devId,
        latitude: coords ? coords.latitude : null,
        longitude: coords ? coords.longitude : null,
        location_result: zoneCheck.result,
        sync_gap_minutes: offlineGapMins,
        offline_flagged: offlineFlagged,
        shift_id: shift.id,
        metadata: {
          break_type: event_type === 'BREAK_START' ? break_type : (openBreak && event_type === 'BREAK_END' ? (openBreak.break_type || 'LUNCH') : ''),
          auto_ended_break: autoEndedBreak,
          window_violation: windowViolation,
          shared_device_anomaly: sharedDeviceAnomaly,
          alternate_branch: isAltBranch,
          alternate_branch_authorized: isAltBranch ? Boolean(alternate_branch_authorized) : false,
          worked_on_holiday: Boolean(holiday),
          worked_on_weekly_off: Boolean(isWo),
          leave_conflict: Boolean(approvedLeave)
        }
      });

      // Notify manager on anomalies
      if (sharedDeviceAnomaly || zoneCheck.result === 'OUTSIDE_ZONE' || offlineFlagged || approvedLeave || autoEndedBreak || windowViolation) {
        const flags = [
          zoneCheck.result === 'OUTSIDE_ZONE' ? 'Outside Geofence' : '',
          sharedDeviceAnomaly ? 'Shared Device (Multiple Employees)' : '',
          offlineFlagged ? `Offline Gap (${offlineGapMins}m)` : '',
          approvedLeave ? `Punched on Approved ${approvedLeave.leave_code || 'Leave'}` : '',
          autoEndedBreak ? 'Open Break Auto-Ended' : '',
          windowViolation ? 'Outside Punch Window' : ''
        ].filter(Boolean).join(', ');
        window.DB.insert('hr_notifications', {
          id: `HRN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          type: 'PUNCH_ANOMALY',
          severity: approvedLeave || sharedDeviceAnomaly ? 'HIGH' : 'MEDIUM',
          employee_id: employee.id,
          employee_name: employee.full_name,
          title: `Punch Flag: ${flags}`,
          message: `${employee.full_name} (${attendanceDate} ${event_type}) flagged: ${flags}.`,
          created_at: now.iso,
          read: false
        });
      }

      const summary = this.recomputeDailyAttendance(employee.id, attendanceDate);
      return { punch: punchSaved, summary, flags: { autoEndedBreak, windowViolation, sharedDeviceAnomaly, offlineFlagged, leaveConflict: Boolean(approvedLeave), outsideZone: zoneCheck.result === 'OUTSIDE_ZONE' } };
    },

    _buildOrGetDailySummary(empId, dateStr) {
      const list = (window.DB && window.DB.getAll('hr_daily_attendance')) || [];
      const existing = list.find(d => d.employee_id === empId && d.attendance_date === dateStr);
      if (existing) return { ...existing };
      return {
        id: `ATD-${empId}-${dateStr}`,
        employee_id: empId,
        attendance_date: dateStr,
        status: 'ABSENT'
      };
    },

    recomputeDailyAttendance(empId, dateStr) {
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const emp = emps.find(e => e.id === empId || e.employee_code === empId);
      if (!emp) return null;

      const pol = this.getPolicy();
      const shift = this.getShiftForEmployeeOnDate(emp, dateStr);
      const summary = this._buildOrGetDailySummary(emp.id, dateStr);
      const holiday = this.getHolidayOnDate(emp.plant_id, dateStr);
      const isWo = this.isWeeklyOff(emp, dateStr);

      const evOrder = { PUNCH_IN: 1, BREAK_START: 2, BREAK_END: 3, PUNCH_OUT: 4 };
      const punches = ((window.DB && window.DB.getAll('hr_punches')) || [])
        .filter(p => p.employee_id === emp.id && p.attendance_date === dateStr)
        .sort((a, b) => {
          const dt = Date.parse(a.server_timestamp) - Date.parse(b.server_timestamp);
          if (dt !== 0) return dt;
          return (evOrder[a.event_type] || 9) - (evOrder[b.event_type] || 9);
        });

      const corrections = ((window.DB && window.DB.getAll('hr_corrections')) || [])
        .filter(c => c.employee_id === emp.id && c.attendance_date === dateStr && c.status === 'APPROVED');

      const leaves = ((window.DB && window.DB.getAll('hr_leave_applications')) || [])
        .filter(lv => lv.employee_id === emp.id && lv.status === 'APPROVED' && lv.from_date <= dateStr && lv.to_date >= dateStr);

      const onDuties = ((window.DB && window.DB.getAll('hr_onduty_requests')) || [])
        .filter(od => od.employee_id === emp.id && od.status === 'APPROVED' && od.from_date <= dateStr && od.to_date >= dateStr);

      const otRequests = ((window.DB && window.DB.getAll('hr_overtime_requests')) || [])
        .filter(o => o.employee_id === emp.id && o.attendance_date === dateStr);

      // Pair punch sessions + apply approved correction overrides without ever modifying raw hr_punches
      let effectiveInIso = null;
      let effectiveOutIso = null;
      let grossMins = 0;
      let recordedUnpaidBreakMins = 0;
      let recordedPaidBreakMins = 0;
      let hasSystemAutoClose = false;
      let autoEndedBreak = false;
      let hasOutsideZone = false;
      let hasOfflineFlag = false;
      let hasSharedDevice = false;

      let isManualAttendance = false;
      let correctedFlag = false;
      let curIn = null;
      let curBrk = null;
      punches.forEach(p => {
        if (p.attendance_source === 'AUTHORIZED_MANUAL' || p.capture_mode === 'AUTHORIZED_MANUAL') {
          isManualAttendance = true;
        }
        if (p.location_result === 'OUTSIDE_ZONE') hasOutsideZone = true;
        if (p.offline_flagged || (p.metadata && p.metadata.offline_flagged)) hasOfflineFlag = true;
        if (p.metadata && p.metadata.shared_device_anomaly) hasSharedDevice = true;
        if (p.metadata && p.metadata.auto_ended_break) autoEndedBreak = true;

        if (p.event_type === 'PUNCH_IN') {
          if (!effectiveInIso) effectiveInIso = p.server_timestamp;
          curIn = p;
        } else if (p.event_type === 'BREAK_START' && curIn) {
          curBrk = p;
        } else if (p.event_type === 'BREAK_END' && curBrk) {
          const bMins = Math.max(0, Math.round((Date.parse(p.server_timestamp) - Date.parse(curBrk.server_timestamp)) / 60000));
          const bType = (curBrk.metadata && curBrk.metadata.break_type) || 'LUNCH';
          if (bType === 'TEA') recordedPaidBreakMins += bMins;
          else recordedUnpaidBreakMins += bMins;
          curBrk = null;
        } else if (p.event_type === 'PUNCH_OUT' && curIn) {
          if (p.capture_mode === 'SYSTEM_AUTO_CLOSE' || (p.metadata && p.metadata.system_auto_close)) {
            hasSystemAutoClose = true;
          } else {
            effectiveOutIso = p.server_timestamp;
            grossMins += Math.max(0, Math.round((Date.parse(p.server_timestamp) - Date.parse(curIn.server_timestamp)) / 60000));
          }
          curIn = null;
          curBrk = null;
        }
      });

      // Apply approved corrections / manual attendance (COR-02 / Rule 15)
      corrections.forEach(c => {
        correctedFlag = true;
        if (c.request_type === 'MANUAL_ATTENDANCE') isManualAttendance = true;
        if (c.corrected_in_time) effectiveInIso = `${dateStr}T${c.corrected_in_time}:00`;
        if (c.corrected_out_time) {
          const outDate = (c.corrected_out_time < (c.corrected_in_time || shift.start_time) || shift.shift_type === 'OVERNIGHT')
            ? addDaysStr(dateStr, 1)
            : dateStr;
          effectiveOutIso = `${outDate}T${c.corrected_out_time}:00`;
          hasSystemAutoClose = false;
        }
      });
      if (effectiveInIso && effectiveOutIso && correctedFlag) {
        grossMins = Math.max(0, Math.round((Date.parse(effectiveOutIso) - Date.parse(effectiveInIso)) / 60000));
      }

      // Break deduction (SES-02 / UAT-36)
      const stdUnpaid = Number(shift.standard_break_mins || 60);
      const paidCap = Number(shift.paid_break_cap_mins || 15);
      const excessPaidBreakMins = Math.max(0, recordedPaidBreakMins - paidCap);
      let deductedBreakMins = 0;
      if (grossMins >= 300) {
        deductedBreakMins = pol.break_deduction_rule === 'STANDARD_ONLY'
          ? stdUnpaid
          : Math.max(stdUnpaid, recordedUnpaidBreakMins);
      } else {
        deductedBreakMins = recordedUnpaidBreakMins;
      }

      const netMins = Math.max(0, grossMins - deductedBreakMins - excessPaidBreakMins);

      // Late Coming & Early Going flags (FR-11)
      let isLate = false;
      let lateMins = 0;
      let isEarlyGoing = false;
      let earlyMins = 0;

      const sStartMins = parseTimeToMins(shift.start_time) ?? 540;
      const sEndMins = parseTimeToMins(shift.end_time) ?? 1080;
      const isOvernight = shift.shift_type === 'OVERNIGHT' || sEndMins <= sStartMins;
      const shiftDurationMins = isOvernight ? (1440 - sStartMins + sEndMins) : (sEndMins - sStartMins);
      const stdNetMins = Math.round(Number(shift.standard_hours || 8) * 60);

      if (effectiveInIso) {
        const dIn = new Date(effectiveInIso);
        const inMins = dIn.getHours() * 60 + dIn.getMinutes();
        const graceEnd = sStartMins + Number(shift.grace_late_mins || 15);
        if (!isOvernight && inMins > graceEnd) {
          isLate = true;
          lateMins = inMins - sStartMins;
        }
      }
      if (effectiveOutIso && !hasSystemAutoClose) {
        const dOut = new Date(effectiveOutIso);
        let outMins = dOut.getHours() * 60 + dOut.getMinutes();
        if (isOvernight && outMins < sStartMins) outMins += 1440;
        const targetOut = sStartMins + shiftDurationMins;
        if (outMins < targetOut - Number(shift.early_go_tolerance_mins || 10)) {
          isEarlyGoing = true;
          earlyMins = targetOut - outMins;
        }
      }

      // Overtime calculation (OTM-01..07)
      let rawOtMins = 0;
      if (emp.ot_eligible !== false && effectiveOutIso && !hasSystemAutoClose) {
        const basis = shift.ot_basis || 'AFTER_SHIFT_END';
        if (basis === 'NET_ABOVE_STANDARD') {
          rawOtMins = Math.max(0, netMins - stdNetMins);
        } else {
          // Time worked past scheduled shift end (OTM-01 default)
          const dOut = new Date(effectiveOutIso);
          let outMins = dOut.getHours() * 60 + dOut.getMinutes();
          if (isOvernight && outMins < sStartMins) outMins += 1440;
          const targetEnd = sStartMins + shiftDurationMins;
          rawOtMins = Math.max(0, outMins - targetEnd);
        }
        if (isWo || holiday) {
          rawOtMins = Math.max(rawOtMins, netMins);
        }
      }

      const otMinThreshold = Number(shift.ot_min_mins || 30);
      const otRound = Math.max(1, Number(shift.ot_round_mins || 15));
      let eligibleOtMins = rawOtMins >= otMinThreshold ? Math.floor(rawOtMins / otRound) * otRound : 0;
      const dailyCap = Number(shift.ot_daily_cap_mins || 180);
      const otCapExceeded = eligibleOtMins > dailyCap;

      const approvedOtReq = otRequests.find(o => o.status === 'APPROVED');
      const approvedOtMins = approvedOtReq ? Math.min(eligibleOtMins, Number(approvedOtReq.approved_mins || eligibleOtMins), dailyCap) : 0;
      const unapprovedOtMins = Math.max(0, eligibleOtMins - approvedOtMins);

      // Attendance Status evaluation (SHF-01 / UAT-37)
      const now = this.getServerNow();
      const shiftEndDate = isOvernight ? addDaysStr(dateStr, 1) : dateStr;
      const shiftEndIso = `${shiftEndDate}T${String(Math.floor(sEndMins / 60)).padStart(2, '0')}:${String(sEndMins % 60).padStart(2, '0')}:00`;
      const shiftEndMs = Date.parse(shiftEndIso);
      const autoCloseHours = Number(pol.auto_close_hours_after_shift || 6);
      const cutoffMs = shiftEndMs + (autoCloseHours * 3600000);
      const isPastDateOrShift = dateStr < now.dateStr || (dateStr === now.dateStr && !isNaN(cutoffMs) && now.ms >= cutoffMs);

      let status = 'ABSENT';
      const approvedLeave = leaves[0] || null;
      const approvedOnDuty = onDuties[0] || null;
      const fullDayMin = Number(shift.full_day_min_mins || (stdNetMins - 15));
      const halfDayMin = Number(shift.half_day_min_mins || Math.round(stdNetMins / 2));

      if (approvedOnDuty) {
        status = 'ON_DUTY';
      } else if ((hasSystemAutoClose || isPastDateOrShift) && effectiveInIso && !effectiveOutIso) {
        status = 'MISSING_PUNCH';
      } else if (approvedLeave && punches.length > 0 && !correctedFlag) {
        status = approvedLeave.is_half_day ? 'HALF_DAY_LEAVE' : 'LEAVE_PUNCH_CONFLICT';
      } else if (approvedLeave && netMins === 0) {
        status = approvedLeave.is_half_day ? 'HALF_DAY_LEAVE' : 'LEAVE';
      } else if ((isWo || holiday) && netMins === 0) {
        status = holiday ? 'HOLIDAY' : 'WEEKLY_OFF';
      } else if ((isWo || holiday) && netMins >= halfDayMin) {
        status = holiday ? 'HOLIDAY_WORKED' : 'WEEKLY_OFF_WORKED';
      } else if (netMins >= fullDayMin) {
        status = 'PRESENT';
      } else if (netMins >= halfDayMin) {
        status = pol.short_hours_action === 'CONVERT_HALF_DAY' ? 'HALF_DAY' : 'SHORT_HOURS';
      } else if (effectiveInIso && !effectiveOutIso && !isPastDateOrShift) {
        status = 'WORKING';
      } else {
        status = 'ABSENT';
      }

      const nextSummary = {
        ...summary,
        id: `ATD-${emp.id}-${dateStr}`,
        employee_id: emp.id,
        employee_code: emp.employee_code,
        employee_name: emp.full_name,
        plant_id: emp.plant_id,
        department: emp.department,
        attendance_date: dateStr,
        shift_id: shift.id,
        shift_code: shift.code,
        shift_name: shift.name,
        shift_version: shift.version || 1,
        first_in: effectiveInIso,
        last_out: effectiveOutIso,
        gross_mins: grossMins,
        recorded_break_mins: recordedUnpaidBreakMins + recordedPaidBreakMins,
        deducted_break_mins: deductedBreakMins + excessPaidBreakMins,
        excess_break_mins: excessPaidBreakMins,
        net_mins: netMins,
        net_hours_label: minsToHm(netMins),
        is_late: isLate,
        late_mins: lateMins,
        is_early_going: isEarlyGoing,
        early_mins: earlyMins,
        eligible_ot_mins: eligibleOtMins,
        approved_ot_mins: approvedOtMins,
        unapproved_ot_mins: unapprovedOtMins,
        ot_rate_category: holiday ? 'HOLIDAY' : (isWo ? 'WEEKLY_OFF' : 'NORMAL'),
        ot_cap_exceeded: otCapExceeded,
        status,
        missing_punch: status === 'MISSING_PUNCH',
        single_punch: (status === 'MISSING_PUNCH' && Boolean(effectiveInIso) && !effectiveOutIso),
        missing_punch_type: (effectiveInIso && !effectiveOutIso) ? 'MISSING_OUT' : (!effectiveInIso && effectiveOutIso ? 'MISSING_IN' : ''),
        leave_conflict: status === 'LEAVE_PUNCH_CONFLICT',
        corrected: correctedFlag,
        manual_attendance: isManualAttendance,
        outside_zone: hasOutsideZone && !approvedOnDuty,
        offline_flagged: hasOfflineFlag,
        shared_device_anomaly: hasSharedDevice,
        auto_ended_break: autoEndedBreak,
        leave_code: approvedLeave ? approvedLeave.leave_code : '',
        holiday_name: holiday ? holiday.holiday_name : '',
        on_duty_ref: approvedOnDuty ? (approvedOnDuty.job_card_no || approvedOnDuty.purpose) : '',
        updated_at: new Date().toISOString()
      };

      window.DB.upsert('hr_daily_attendance', nextSummary);

      // Auto-credit Comp-Off eligibility for WO/Holiday work >= half-day if configured (SHF-05 / UAT-38)
      if ((isWo || holiday) && netMins >= halfDayMin && (pol.weekly_off_holiday_reward === 'COMP_OFF' || pol.weekly_off_holiday_reward === 'BOTH_CHOICE')) {
        const compOffs = (window.DB && window.DB.getAll('hr_comp_offs')) || [];
        const coId = `CO-${emp.id}-${dateStr}`;
        if (!compOffs.some(c => c.id === coId)) {
          const daysCredited = netMins >= fullDayMin ? 1 : 0.5;
          window.DB.upsert('hr_comp_offs', {
            id: coId,
            employee_id: emp.id,
            employee_name: emp.full_name,
            worked_date: dateStr,
            day_type: holiday ? 'HOLIDAY' : 'WEEKLY_OFF',
            days_earned: daysCredited,
            status: 'PENDING_APPROVAL',
            expiry_date: addDaysStr(dateStr, 90),
            created_at: new Date().toISOString()
          });
        }
      }

      return nextSummary;
    },

    // =========================================================================
    // CORRECTIONS, MANUAL ATTENDANCE, ON-DUTY & OVERTIME WORKFLOWS
    // =========================================================================

    isDateLockedForEmployee(dateStr, empId) {
      const monthStr = String(dateStr || '').slice(0, 7);
      const closures = (window.DB && window.DB.getAll('hr_monthly_closures')) || [];
      const closure = closures.find(c => c.month === monthStr);
      if (!closure) return false;
      if (closure.status !== 'LOCKED') return false;
      if (Array.isArray(closure.reopened_employee_ids) && closure.reopened_employee_ids.includes(empId)) {
        return false;
      }
      return true;
    },

    submitCorrectionRequest(payload) {
      const pol = this.getPolicy();
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const emp = emps.find(e => e.id === payload.employee_id);
      if (!emp) throw new Error('Employee not found.');

      const targetDate = String(payload.attendance_date || '').trim().slice(0, 10);
      if (!targetDate) throw new Error('Attendance date is required.');

      const allCorrs = (window.DB && window.DB.getAll('hr_corrections')) || [];
      const existingSameDay = allCorrs.find(c =>
        String(c.employee_id) === String(emp.id) &&
        String(c.attendance_date || '').slice(0, 10) === targetDate &&
        !['REJECTED', 'CANCELLED'].includes(String(c.status || '').toUpperCase())
      );
      if (existingSameDay) {
        const reqLabel = existingSameDay.request_type === 'MANUAL_ATTENDANCE' ? 'Manual Attendance Request' : 'Correction Request';
        throw new Error(`Multiple requests not allowed: ${emp.full_name} already has a ${reqLabel} (${existingSameDay.id}, Status: ${existingSameDay.status}) for ${targetDate}.`);
      }

      if (this.isDateLockedForEmployee(targetDate, emp.id)) {
        throw new Error(`Month ${targetDate.slice(0, 7)} is LOCKED. Request Next-Period Adjustment or HR Reopen instead (COR-06).`);
      }

      // Application Period & Hierarchy Validation (§1..8 / TC01..TC15)
      const { user: actingUser } = this.getActingEmployee();
      const val = this.validateApplicationPeriod({
        type: 'MISSED_PUNCH',
        targetDate: targetDate,
        employeeId: emp.id,
        actingUser: actingUser,
        reason: payload.reason,
        specialOverride: Boolean(payload.special_window_override)
      });
      if (!val.allowed) {
        throw new Error(val.message);
      }

      const today = this.getServerNow().dateStr;
      const curMonthCorrs = allCorrs.filter(c =>
        c.employee_id === emp.id && String(c.attendance_date || '').slice(0, 7) === targetDate.slice(0, 7)
      );
      const repeatedAlert = curMonthCorrs.length >= Number(pol.max_corrections_per_month || 5);

      const shift = this.getShiftForEmployeeOnDate(emp, payload.attendance_date);
      const inM = parseTimeToMins(payload.corrected_in_time);
      const outM = parseTimeToMins(payload.corrected_out_time);
      const addedMins = (inM !== null && outM !== null) ? ((outM >= inM ? outM - inM : (1440 - inM + outM))) : 0;
      const highRiskOt = addedMins > (Number(shift.standard_hours || 8) * 60 + Number(shift.standard_break_mins || 60));

      const rawMgr = emp.reporting_manager_id || 'USR-001';
      const resolvedApp = window.DB.resolveEffectiveApprover(rawMgr, emp.plant_id, today);

      const rec = {
        id: `COR-${Date.now().toString(36).toUpperCase()}`,
        request_type: payload.request_type || 'CORRECTION', // CORRECTION | MANUAL_ATTENDANCE
        correction_type: payload.correction_type || 'BOTH', // MISSED_IN | MISSED_OUT | BOTH
        employee_id: emp.id,
        employee_code: emp.employee_code,
        employee_name: emp.full_name,
        applied_by_user_id: actingUser ? actingUser.id : (payload.applied_by_user_id || 'USR-001'),
        applied_by_name: actingUser ? (actingUser.full_name || actingUser.username) : emp.full_name,
        is_manager_submission: Boolean(val.isStaff),
        is_self_submission: Boolean(val.isSelf),
        plant_id: emp.plant_id,
        attendance_date: payload.attendance_date,
        category: payload.category || 'FORGOTTEN_PUNCH',
        corrected_in_time: payload.corrected_in_time || '',
        corrected_out_time: payload.corrected_out_time || '',
        actual_in_time: payload.corrected_in_time || '',
        actual_out_time: payload.corrected_out_time || '',
        reason: String(payload.reason || '').trim(),
        evidence_ref: String(payload.evidence_ref || '').trim(),
        special_window_override: Boolean(payload.special_window_override),
        high_risk_ot_flag: highRiskOt,
        repeated_monthly_flag: repeatedAlert,
        assigned_approver_id: resolvedApp.approver_id,
        assigned_approver_name: resolvedApp.employee_name,
        delegated_note: resolvedApp.delegated ? resolvedApp.reason : '',
        status: 'PENDING_APPROVAL',
        submitted_by: actingUser ? (actingUser.full_name || actingUser.username) : emp.full_name,
        submitted_at: this.getServerNow().iso
      };
      if (!rec.reason) throw new Error('Reason is mandatory for corrections / manual attendance.');
      if (highRiskOt && !rec.evidence_ref) {
        rec.requires_second_approver = true;
      }

      window.DB.insert('hr_corrections', rec);
      window.DB.logAudit('HR_CORRECTION_SUBMIT', 'HR_ATTENDANCE', rec.id, `${rec.request_type} submitted for ${emp.full_name} on ${rec.attendance_date} (${rec.category}).`);
      return rec;
    },

    decideCorrectionRequest(corrId, decision, remarks = '') {
      const { user } = this.getActingEmployee();
      const corrs = (window.DB && window.DB.getAll('hr_corrections')) || [];
      const rec = corrs.find(c => c.id === corrId);
      if (!rec) throw new Error('Correction record not found.');

      const permAction = rec.request_type === 'MANUAL_ATTENDANCE' ? 'HR_MANUAL_ATTENDANCE_APPROVE' : 'HR_CORRECTION_APPROVE';
      const guard = this.canApproveRecord(user, rec.employee_id, permAction);
      if (!guard.allowed) throw new Error(guard.reason);

      // Segregation of duties: Submitter cannot approve their own submitted request (§8.7)
      if (rec.applied_by_user_id && user && String(rec.applied_by_user_id) === String(user.id)) {
        throw new Error('Segregation of duties: You cannot approve a request submitted by yourself.');
      }

      if (this.isDateLockedForEmployee(rec.attendance_date, rec.employee_id)) {
        throw new Error(`Attendance date ${rec.attendance_date} falls in a LOCKED period.`);
      }

      const isReject = decision === 'REJECT' || decision === 'REJECTED';
      const cleanRemarks = String(remarks || '').trim();
      if (isReject && !cleanRemarks) {
        throw new Error('Rejection reason is mandatory when rejecting a request.');
      }

      const upd = window.DB.update('hr_corrections', rec.id, {
        status: decision === 'APPROVE' || decision === 'APPROVED' ? 'APPROVED' : 'REJECTED',
        approved_by: user.full_name || user.username,
        approved_by_id: user.id,
        decision_remarks: cleanRemarks,
        rejection_reason: isReject ? cleanRemarks : '',
        decided_at: this.getServerNow().iso
      });

      if (decision === 'APPROVE' || decision === 'APPROVED') {
        this.recomputeDailyAttendance(rec.employee_id, rec.attendance_date);
      }
      window.DB.logAudit(`HR_CORRECTION_${decision}`, 'HR_ATTENDANCE', rec.id, `${decision} ${rec.request_type} for ${rec.employee_name} on ${rec.attendance_date}. ${cleanRemarks}`);
      return upd;
    },

    // =========================================================================
    // LEAVE POLICIES, RESERVATION, CAPACITY & CONFLICT RESOLUTION (LVE-01..12)
    // =========================================================================

    getEmployeeLeaveLedger(empId, year = null) {
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const emp = emps.find(e => e.id === empId);
      if (!emp) return [];

      const nowYear = year || Number(this.getServerNow().dateStr.slice(0, 4));
      const nowMonth = Number(this.getServerNow().dateStr.slice(5, 7));
      const policies = ((window.DB && window.DB.getAll('hr_leave_policies')) || []).filter(p => p.status !== 'Inactive');
      const apps = ((window.DB && window.DB.getAll('hr_leave_applications')) || []).filter(a => a.employee_id === emp.id);
      const compOffs = ((window.DB && window.DB.getAll('hr_comp_offs')) || []).filter(c => c.employee_id === emp.id && c.status === 'APPROVED');

      const joinDate = emp.join_date || `${nowYear}-01-01`;
      const joinYear = Number(joinDate.slice(0, 4));
      const joinMonth = Number(joinDate.slice(5, 7));
      const activeMonthsInYear = joinYear < nowYear ? 12 : (joinYear === nowYear ? Math.max(1, 13 - joinMonth) : 0);
      const accruedMonthsSoFar = joinYear < nowYear ? nowMonth : (joinYear === nowYear ? Math.max(1, nowMonth - joinMonth + 1) : 0);
      const inProbation = Boolean(emp.probation_end_date && this.getServerNow().dateStr <= emp.probation_end_date);

      return policies.map(pol => {
        // Eligibility check
        if (pol.gender_restriction && pol.gender_restriction !== 'ALL' && emp.gender && pol.gender_restriction.toLowerCase() !== emp.gender.toLowerCase()) {
          return null;
        }
        if (Array.isArray(pol.eligible_types) && !pol.eligible_types.includes('ALL') && !pol.eligible_types.includes(emp.employment_type || 'Full-Time')) {
          return null;
        }

        let entitled = Number(pol.annual_entitlement || 0);
        if (pol.code === 'CO') {
          entitled = compOffs.reduce((s, c) => s + Number(c.days_earned || 0), 0);
        } else if (pol.accrual_method === 'MONTHLY') {
          entitled = Math.round((entitled / 12) * accruedMonthsSoFar * 100) / 100;
        } else if (pol.prorate_joiner_leaver) {
          entitled = Math.round((entitled * (activeMonthsInYear / 12)) * 10) / 10;
        }

        const probBlocked = inProbation && pol.probation_eligible === false;
        if (probBlocked) entitled = 0;

        const yearApps = apps.filter(a => a.leave_code === pol.code && String(a.from_date || '').startsWith(String(nowYear)));
        const used = yearApps.filter(a => a.status === 'APPROVED').reduce((s, a) => s + Number(a.days || 0), 0);
        const pending = yearApps.filter(a => a.status === 'PENDING_APPROVAL').reduce((s, a) => s + Number(a.days || 0), 0);
        const available = pol.code === 'LOP' ? 365 : Math.max(0, Math.round((entitled - used - pending) * 100) / 100);

        return {
          policy_id: pol.id,
          leave_code: pol.code,
          leave_name: pol.name,
          entitled,
          used,
          pending_reserved: pending,
          available,
          insufficient_rule: pol.insufficient_rule || 'BLOCK',
          probation_blocked: probBlocked,
          sandwich_rule: Boolean(pol.sandwich_rule),
          half_day_allowed: pol.half_day_allowed !== false
        };
      }).filter(Boolean);
    },

    countLeaveDays(emp, fromDate, toDate, isHalfDay, policy) {
      if (isHalfDay) return 0.5;
      let cur = fromDate;
      let count = 0;
      for (let i = 0; i < 120 && cur <= toDate; i++) {
        const isHol = Boolean(this.getHolidayOnDate(emp.plant_id, cur));
        const isWo = this.isWeeklyOff(emp, cur);
        if (policy && policy.sandwich_rule) {
          count += 1;
        } else if (!isHol && !isWo) {
          count += 1;
        }
        cur = addDaysStr(cur, 1);
      }
      return Math.max(0.5, count);
    },

    applyLeave(payload) {
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const emp = emps.find(e => e.id === payload.employee_id);
      if (!emp) throw new Error('Employee not found.');

      const fromDate = payload.from_date;
      const toDate = payload.to_date || payload.from_date;
      if (!fromDate || toDate < fromDate) throw new Error('Valid From/To dates are required.');

      // Application Period & Hierarchy Validation (§1..8 / TC01..TC15)
      const { user: actingUser } = this.getActingEmployee();
      const val = this.validateApplicationPeriod({
        type: 'LEAVE',
        targetDate: fromDate,
        toDate: toDate,
        employeeId: emp.id,
        actingUser: actingUser,
        reason: payload.reason,
        specialOverride: Boolean(payload.special_window_override)
      });
      if (!val.allowed) {
        throw new Error(val.message);
      }

      // Duplicate/overlapping check (FR-14)
      const apps = (window.DB && window.DB.getAll('hr_leave_applications')) || [];
      const overlap = apps.find(a =>
        a.employee_id === emp.id &&
        (a.status === 'PENDING_APPROVAL' || a.status === 'APPROVED') &&
        !(a.to_date < fromDate || a.from_date > toDate)
      );
      if (overlap) {
        throw new Error(`Overlapping leave already exists (${overlap.leave_code}: ${overlap.from_date} to ${overlap.to_date}).`);
      }

      const policies = (window.DB && window.DB.getAll('hr_leave_policies')) || [];
      const policy = policies.find(p => p.code === payload.leave_code || p.id === payload.leave_code);
      if (!policy) throw new Error('Leave policy not found.');

      const ledger = this.getEmployeeLeaveLedger(emp.id, Number(fromDate.slice(0, 4)));
      const bal = ledger.find(l => l.leave_code === policy.code);
      if (!bal) throw new Error(`Employee is not eligible for ${policy.name}.`);
      if (bal.probation_blocked) throw new Error(`${policy.name} is restricted during probation period.`);

      // Notice period restriction check (LVE-07)
      if (emp.status === 'On Notice' && policy.notice_period_allowed === false && policy.code !== 'LOP') {
        throw new Error(`${policy.name} cannot be applied during notice period. Apply Loss of Pay (LOP) instead.`);
      }

      const days = this.countLeaveDays(emp, fromDate, toDate, Boolean(payload.is_half_day), policy);
      let lopSplitDays = 0;
      if (policy.code !== 'LOP' && days > bal.available) {
        if (policy.insufficient_rule === 'BLOCK') {
          throw new Error(`Insufficient ${policy.code} balance! Requested ${days}d, Available ${bal.available}d (including ${bal.pending_reserved}d reserved pending).`);
        } else if (policy.insufficient_rule === 'CONVERT_LOP') {
          lopSplitDays = Math.round((days - bal.available) * 100) / 100;
        }
      }

      // Team capacity clash warning (LVE-09 / UAT-54)
      const teamPeersOff = apps.filter(a =>
        a.employee_id !== emp.id &&
        (a.status === 'APPROVED' || a.status === 'PENDING_APPROVAL') &&
        !(a.to_date < fromDate || a.from_date > toDate)
      ).filter(a => {
        const peer = emps.find(e => e.id === a.employee_id);
        return peer && peer.plant_id === emp.plant_id && peer.department === emp.department;
      });

      const resolvedApp = window.DB.resolveEffectiveApprover(emp.reporting_manager_id || 'USR-001', emp.plant_id, fromDate);

      const rec = {
        id: `LVE-${Date.now().toString(36).toUpperCase()}`,
        employee_id: emp.id,
        employee_code: emp.employee_code,
        employee_name: emp.full_name,
        applied_by_user_id: actingUser ? actingUser.id : (payload.applied_by_user_id || 'USR-001'),
        applied_by_name: actingUser ? (actingUser.full_name || actingUser.username) : emp.full_name,
        is_manager_submission: Boolean(val.isStaff),
        is_self_submission: Boolean(val.isSelf),
        plant_id: emp.plant_id,
        department: emp.department,
        leave_code: policy.code,
        leave_name: policy.name,
        from_date: fromDate,
        to_date: toDate,
        is_half_day: Boolean(payload.is_half_day),
        half_day_slot: payload.is_half_day ? (payload.half_day_slot || 'FIRST_HALF') : '',
        days,
        lop_converted_days: lopSplitDays,
        reason: String(payload.reason || '').trim(),
        special_window_override: Boolean(payload.special_window_override),
        doc_attached: Boolean(payload.doc_ref),
        doc_ref: payload.doc_ref || '',
        team_clash_count: teamPeersOff.length,
        team_clash_names: teamPeersOff.map(p => p.employee_name).join(', '),
        assigned_approver_id: resolvedApp.approver_id,
        assigned_approver_name: resolvedApp.employee_name,
        delegated_note: resolvedApp.delegated ? resolvedApp.reason : '',
        status: 'PENDING_APPROVAL',
        applied_at: this.getServerNow().iso
      };
      if (!rec.reason) throw new Error('Leave reason is mandatory.');

      window.DB.insert('hr_leave_applications', rec);
      window.DB.logAudit('HR_LEAVE_APPLY', 'HR_LEAVE', rec.id, `${emp.full_name} applied ${days}d ${policy.code} (${fromDate} to ${toDate}). Reserved balance.`);
      return rec;
    },

    decideLeave(leaveId, decision, remarks = '') {
      const { user } = this.getActingEmployee();
      const apps = (window.DB && window.DB.getAll('hr_leave_applications')) || [];
      const rec = apps.find(a => a.id === leaveId);
      if (!rec) throw new Error('Leave application not found.');

      if (decision !== 'CANCEL_SELF') {
        const guard = this.canApproveRecord(user, rec.employee_id, 'HR_LEAVE_APPROVE');
        if (!guard.allowed) throw new Error(guard.reason);

        // Segregation of duties: Submitter cannot approve their own submitted request (§8.7)
        if (rec.applied_by_user_id && user && String(rec.applied_by_user_id) === String(user.id)) {
          throw new Error('Segregation of duties: You cannot approve a request submitted by yourself.');
        }
      }

      const newStatus = decision === 'APPROVE' ? 'APPROVED' : (decision === 'CANCEL' || decision === 'CANCEL_SELF' ? 'CANCELLED' : 'REJECTED');
      const cleanRemarks = String(remarks || '').trim();
      if (newStatus === 'REJECTED' && !cleanRemarks) {
        throw new Error('Rejection reason is mandatory when rejecting a leave application.');
      }
      const updated = window.DB.update('hr_leave_applications', rec.id, {
        status: newStatus,
        approved_by: user ? (user.full_name || user.username) : 'Manager',
        decision_remarks: cleanRemarks,
        rejection_reason: newStatus === 'REJECTED' ? cleanRemarks : '',
        decided_at: this.getServerNow().iso
      });

      // Sync daily attendance summaries across range
      let cur = rec.from_date;
      for (let i = 0; i < 60 && cur <= rec.to_date; i++) {
        this.recomputeDailyAttendance(rec.employee_id, cur);
        cur = addDaysStr(cur, 1);
      }
      window.DB.logAudit(`HR_LEAVE_${newStatus}`, 'HR_LEAVE', rec.id, `${newStatus} leave ${rec.id} for ${rec.employee_name} (${rec.days}d ${rec.leave_code}).`);
      return updated;
    },

    resolveLeavePunchConflict(empId, dateStr, action /* 'CANCEL_LEAVE' | 'CONVERT_HALF_DAY' | 'REJECT_PUNCH' */) {
      const { user } = this.getActingEmployee();
      const guard = this.canApproveRecord(user, empId, 'HR_LEAVE_APPROVE');
      if (!guard.allowed) throw new Error(guard.reason);

      const apps = (window.DB && window.DB.getAll('hr_leave_applications')) || [];
      const leave = apps.find(lv => lv.employee_id === empId && lv.status === 'APPROVED' && lv.from_date <= dateStr && lv.to_date >= dateStr);

      if (action === 'CANCEL_LEAVE' && leave) {
        window.DB.update('hr_leave_applications', leave.id, { status: 'CANCELLED', decision_remarks: `Cancelled due to punch-in on ${dateStr}` });
      } else if (action === 'CONVERT_HALF_DAY' && leave) {
        window.DB.update('hr_leave_applications', leave.id, { is_half_day: true, days: 0.5, decision_remarks: `Converted to Half-Day on ${dateStr}` });
      } else if (action === 'REJECT_PUNCH') {
        const sum = this._buildOrGetDailySummary(empId, dateStr);
        sum.status = 'LEAVE';
        sum.leave_conflict = false;
        window.DB.upsert('hr_daily_attendance', sum);
        return sum;
      }

      const recomputed = this.recomputeDailyAttendance(empId, dateStr);
      window.DB.logAudit('HR_LEAVE_CONFLICT_RESOLVED', 'HR_LEAVE', empId, `Resolved leave-punch conflict on ${dateStr} via ${action}.`);
      return recomputed;
    },

    // =========================================================================
    // MONTHLY CLOSURE, VALIDATIONS, REOPEN & VERSIONED PAYROLL EXPORT (MTH-01..09)
    // =========================================================================

    getPayPeriodBounds(monthStr) {
      const pol = this.getPolicy();
      const [yStr, mStr] = String(monthStr).split('-');
      const year = parseInt(yStr, 10);
      const month = parseInt(mStr, 10);
      if (pol.pay_period_type === 'CYCLE_26_25') {
        const prevMonth = month === 1 ? 12 : month - 1;
        const prevYear = month === 1 ? year - 1 : year;
        return {
          start: `${prevYear}-${String(prevMonth).padStart(2, '0')}-26`,
          end: `${year}-${String(month).padStart(2, '0')}-25`
        };
      }
      const lastDay = new Date(year, month, 0).getDate();
      return {
        start: `${year}-${String(month).padStart(2, '0')}-01`,
        end: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
      };
    },

    computeMonthlyPayrollData(monthStr, branchId = 'ALL') {
      const bounds = this.getPayPeriodBounds(monthStr);
      const emps = ((window.DB && window.DB.getAll('hr_employees')) || []).filter(e => branchId === 'ALL' || e.plant_id === branchId);
      const sums = (window.DB && window.DB.getAll('hr_daily_attendance')) || [];
      const leaves = (window.DB && window.DB.getAll('hr_leave_applications')) || [];
      const pol = this.getPolicy();

      const totalPeriodDays = Math.floor((Date.parse(`${bounds.end}T00:00:00Z`) - Date.parse(`${bounds.start}T00:00:00Z`)) / 86400000) + 1;

      const rows = emps.map(emp => {
        const effStart = (emp.join_date && emp.join_date > bounds.start) ? emp.join_date : bounds.start;
        const effEnd = (emp.last_working_day && emp.last_working_day < bounds.end) ? emp.last_working_day : bounds.end;
        const activeDays = effEnd >= effStart
          ? Math.floor((Date.parse(`${effEnd}T00:00:00Z`) - Date.parse(`${effStart}T00:00:00Z`)) / 86400000) + 1
          : 0;

        const empSums = sums.filter(s => s.employee_id === emp.id && s.attendance_date >= effStart && s.attendance_date <= effEnd);
        const presentDays = empSums.filter(s => ['PRESENT', 'ON_DUTY', 'SHORT_HOURS', 'HOLIDAY_WORKED', 'WEEKLY_OFF_WORKED'].includes(s.status)).length;
        const halfDays = empSums.filter(s => s.status === 'HALF_DAY' || s.status === 'HALF_DAY_LEAVE').length;
        const missingPunches = empSums.filter(s => s.status === 'MISSING_PUNCH' || s.missing_punch).length;
        const leaveConflicts = empSums.filter(s => s.status === 'LEAVE_PUNCH_CONFLICT' || s.leave_conflict).length;
        const lateCount = empSums.filter(s => s.is_late).length;
        const absentDays = empSums.filter(s => s.status === 'ABSENT').length;

        const empLeaves = leaves.filter(lv => lv.employee_id === emp.id && lv.status === 'APPROVED' && !(lv.to_date < effStart || lv.from_date > effEnd));
        const paidLeaveDays = empLeaves.filter(l => l.leave_code !== 'LOP').reduce((s, l) => s + Math.max(0, Number(l.days || 0) - Number(l.lop_converted_days || 0)), 0);
        const lopLeaveDays = empLeaves.reduce((s, l) => s + (l.leave_code === 'LOP' ? Number(l.days || 0) : Number(l.lop_converted_days || 0)), 0);

        const latePenaltyDays = pol.late_flag_deduction_rule === 'THREE_LATE_HALF_DAY' ? Math.floor(lateCount / 3) * 0.5 : 0;
        const deductions = absentDays + lopLeaveDays + (halfDays * 0.5) + latePenaltyDays + (pol.missing_punch_at_closure === 'MARK_ABSENT' ? missingPunches : 0);
        const payableDays = Math.max(0, Math.round((activeDays - deductions) * 100) / 100);

        const approvedOtMins = empSums.reduce((s, x) => s + Number(x.approved_ot_mins || 0), 0);
        const unapprovedOtMins = empSums.reduce((s, x) => s + Number(x.unapproved_ot_mins || 0), 0);

        return {
          employee_id: emp.id,
          employee_code: emp.employee_code,
          employee_name: emp.full_name,
          plant_id: emp.plant_id,
          department: emp.department,
          active_calendar_days: activeDays,
          total_period_days: totalPeriodDays,
          present_days: presentDays,
          half_days: halfDays,
          paid_leave_days: paidLeaveDays,
          lop_days: lopLeaveDays,
          absent_days: absentDays,
          late_flags: lateCount,
          late_penalty_days: latePenaltyDays,
          missing_punches: missingPunches,
          leave_conflicts: leaveConflicts,
          approved_ot_hours: Math.round((approvedOtMins / 60) * 100) / 100,
          unapproved_ot_hours: Math.round((unapprovedOtMins / 60) * 100) / 100,
          payable_days: payableDays
        };
      });

      return { month: monthStr, bounds, rows };
    },

    lockMonthAttendance(monthStr, branchId = 'ALL') {
      const { user } = this.getActingEmployee();
      const guard = this.canApproveRecord(user, null, 'HR_MONTH_APPROVE');
      if (!guard.allowed) throw new Error(guard.reason);

      const pol = this.getPolicy();
      const { bounds, rows } = this.computeMonthlyPayrollData(monthStr, branchId);
      const totalMissing = rows.reduce((s, r) => s + r.missing_punches, 0);
      const totalConflicts = rows.reduce((s, r) => s + r.leave_conflicts, 0);

      if ((totalMissing > 0 || totalConflicts > 0) && pol.missing_punch_at_closure === 'BLOCK') {
        throw new Error(`Closure blocked (MTH-02 / UAT-56): ${totalMissing} Missing Punch(es) and ${totalConflicts} Leave-Punch Conflict(s) remain unresolved in ${monthStr}. Resolve them first.`);
      }

      const closures = (window.DB && window.DB.getAll('hr_monthly_closures')) || [];
      const existing = closures.find(c => c.month === monthStr);
      const closureRec = {
        id: existing ? existing.id : `CLS-${monthStr}`,
        month: monthStr,
        period_start: bounds.start,
        period_end: bounds.end,
        branch_id: branchId,
        status: 'LOCKED',
        reopened_employee_ids: [],
        approved_by: user.full_name || user.username,
        approved_by_id: user.id,
        locked_at: this.getServerNow().iso,
        summary_snapshot: rows
      };
      window.DB.upsert('hr_monthly_closures', closureRec);
      window.DB.logAudit('HR_MONTH_LOCKED', 'HR_MONTH_CLOSE', closureRec.id, `Locked monthly attendance for ${monthStr} (${rows.length} employees) by ${closureRec.approved_by}.`);
      return closureRec;
    },

    reopenMonthAttendance(monthStr, reason, partialEmpId = '') {
      const { user } = this.getActingEmployee();
      const guard = this.canApproveRecord(user, null, 'HR_MONTH_REOPEN');
      if (!guard.allowed) throw new Error(guard.reason);
      if (!reason || !reason.trim()) throw new Error('Mandatory audit reason is required to reopen a locked month.');

      const closures = (window.DB && window.DB.getAll('hr_monthly_closures')) || [];
      const rec = closures.find(c => c.month === monthStr);
      if (!rec) throw new Error('Monthly closure record not found.');

      if (partialEmpId) {
        const list = Array.isArray(rec.reopened_employee_ids) ? [...rec.reopened_employee_ids] : [];
        if (!list.includes(partialEmpId)) list.push(partialEmpId);
        window.DB.update('hr_monthly_closures', rec.id, {
          reopened_employee_ids: list,
          last_reopened_at: this.getServerNow().iso,
          last_reopened_by: user.full_name || user.username,
          reopen_reason: reason.trim(),
          payroll_retransfer_required: true
        });
      } else {
        window.DB.update('hr_monthly_closures', rec.id, {
          status: 'REOPENED',
          reopened_employee_ids: [],
          last_reopened_at: this.getServerNow().iso,
          last_reopened_by: user.full_name || user.username,
          reopen_reason: reason.trim(),
          payroll_retransfer_required: true
        });
      }

      window.DB.insert('hr_notifications', {
        id: `HRN-${Date.now().toString(36)}-PAYROLL`,
        type: 'PAYROLL_REOPEN_NOTICE',
        severity: 'HIGH',
        employee_id: partialEmpId || 'ALL',
        employee_name: partialEmpId || 'All Branch Employees',
        title: `Payroll Period Reopened (${monthStr})`,
        message: `Locked attendance ${partialEmpId ? `for ${partialEmpId} ` : ''}reopened by ${user.full_name || user.username}. Reason: ${reason}. Re-transfer payroll export before final payout.`,
        created_at: this.getServerNow().iso,
        read: false
      });

      window.DB.logAudit('HR_MONTH_REOPENED', 'HR_MONTH_CLOSE', rec.id, `Reopened ${monthStr}${partialEmpId ? ' for ' + partialEmpId : ''}. Reason: ${reason}`);
      return window.DB.getById('hr_monthly_closures', rec.id);
    },

    exportPayrollVersioned(monthStr, branchId = 'ALL') {
      const exports = ((window.DB && window.DB.getAll('hr_payroll_exports')) || []).filter(x => x.month === monthStr);
      const nextVer = exports.reduce((m, x) => Math.max(m, Number(x.version || 0)), 0) + 1;
      const { bounds, rows } = this.computeMonthlyPayrollData(monthStr, branchId);
      const closures = (window.DB && window.DB.getAll('hr_monthly_closures')) || [];
      const closure = closures.find(c => c.month === monthStr);

      const exportRec = {
        id: `PAYEXP-${monthStr}-V${nextVer}`,
        month: monthStr,
        version: nextVer,
        period_start: bounds.start,
        period_end: bounds.end,
        closure_status: closure ? closure.status : 'PROVISIONAL',
        employee_count: rows.length,
        exported_by: (window.State && window.State.currentUser && window.State.currentUser.name) || 'HR Manager',
        exported_at: this.getServerNow().iso,
        rows
      };
      window.DB.insert('hr_payroll_exports', exportRec);
      if (closure) {
        window.DB.update('hr_monthly_closures', closure.id, { payroll_retransfer_required: false, last_export_version: nextVer });
      }
      window.DB.logAudit('HR_PAYROLL_EXPORT', 'HR_MONTH_CLOSE', exportRec.id, `Generated Payroll Hand-off Export v${nextVer} for ${monthStr} (${rows.length} employees).`);
      return exportRec;
    },

    // =========================================================================
    // EMPLOYEE MASTER LIFECYCLE, DUPLICATES & SEPARATION CLEARANCE (EMP-01..09 / GAR-04)
    // =========================================================================

    isCircularManager(empId, candidateMgrId) {
      if (!empId || !candidateMgrId) return false;
      if (empId === candidateMgrId) return true;
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const visited = new Set([empId]);
      let curId = candidateMgrId;
      for (let i = 0; i < 20 && curId; i++) {
        if (visited.has(curId)) return true;
        visited.add(curId);
        const cur = emps.find(e => e.id === curId || e.employee_code === curId);
        curId = cur ? cur.reporting_manager_id : null;
      }
      return false;
    },

    saveEmployee(empInput) {
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const retiredCodes = (window.DB && window.DB.getAll('hr_retired_emp_codes')) || [];
      const existing = empInput.id ? emps.find(e => e.id === empInput.id) : null;
      const code = String(empInput.employee_code || '').trim().toUpperCase();
      if (!code || !empInput.full_name) throw new Error('Employee Code and Full Name are mandatory.');

      if (!existing && retiredCodes.some(rc => String(rc.code || '').toUpperCase() === code)) {
        throw new Error(`Employee code "${code}" belongs to a separated employee and cannot be reused (EMP-09).`);
      }
      const dupCode = emps.find(e => (!existing || e.id !== existing.id) && String(e.employee_code || '').toUpperCase() === code);
      if (dupCode) throw new Error(`Employee code "${code}" is already assigned to ${dupCode.full_name}.`);

      const cleanMob = String(empInput.mobile_number || empInput.mobile || (existing && (existing.mobile_number || existing.mobile)) || '').replace(/\D/g, '').slice(-10);
      if (cleanMob) {
        const dupMob = emps.find(e => (!existing || e.id !== existing.id) && (e.mobile_number === cleanMob || e.mobile === cleanMob));
        if (dupMob) throw new Error(`Duplicate Mobile detected: "${cleanMob}" is already registered to ${dupMob.full_name} (${dupMob.employee_code}).`);
      }

      if (empInput.reporting_manager_id && existing && this.isCircularManager(existing.id, empInput.reporting_manager_id)) {
        throw new Error('Circular reporting hierarchy detected (EMP-07). Choose another reporting manager.');
      }

      let fName = empInput.first_name || '';
      let mName = empInput.middle_name || '';
      let lName = empInput.last_name || '';
      let fullName = (empInput.full_name || '').trim();

      if (!fName && fullName) {
        const parts = fullName.split(/\s+/);
        fName = parts[0] || '';
        if (parts.length === 2) {
          lName = parts[1] || '';
        } else if (parts.length > 2) {
          mName = parts.slice(1, -1).join(' ');
          lName = parts[parts.length - 1];
        }
      } else if (fName && !fullName) {
        fullName = `${fName} ${mName ? mName + ' ' : ''}${lName}`.trim();
      }

      const cleanEmail = (empInput.email || (existing && existing.email) || `${(fName || fullName || 'employee').toLowerCase().replace(/\s+/g, '.')}@stockiq.com`).trim();

      const rec = {
        ...(existing || {}),
        ...empInput,
        id: existing ? existing.id : code,
        employee_code: code,
        first_name: fName,
        middle_name: mName,
        last_name: lName,
        full_name: fullName,
        email: cleanEmail,
        mobile: cleanMob,
        mobile_number: cleanMob,
        phone: cleanMob,
        status: empInput.status || (existing && existing.status) || 'Active',
        user_type: empInput.user_type || (existing && existing.user_type) || 'Employee',
        weekly_off_mode: empInput.weekly_off_mode || (existing && existing.weekly_off_mode) || 'FIXED',
        photo: empInput.photo || (existing && existing.photo) || null,
        avatar_url: empInput.avatar_url || empInput.photo || (existing && (existing.avatar_url || existing.photo)) || null,
        updated_at: new Date().toISOString()
      };
      if (!existing) rec.created_at = new Date().toISOString();

      // Two-Way User Master Reflection & Synchronization (EMP-01 & User Master Parity)
      const shouldAutoCreateUser = rec.user_id === 'AUTO' || (!rec.user_id && !existing);
      const allUsers = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('users') || []) : [];

      if (shouldAutoCreateUser) {
        // Check if user already exists with this employee code or email
        let matchedUser = allUsers.find(u => 
          (u.employee_id && String(u.employee_id).toUpperCase() === code) ||
          (cleanEmail && u.email && u.email.toLowerCase() === cleanEmail.toLowerCase())
        );

        if (matchedUser) {
          rec.user_id = matchedUser.id;
        } else {
          // Auto-generate next User ID
          let maxNum = 0;
          allUsers.forEach(u => {
            const match = u.id && u.id.match(/^USR-(\d+)$/);
            if (match) {
              const num = parseInt(match[1], 10);
              if (num > maxNum) maxNum = num;
            }
          });
          const nextUserId = `USR-${String(maxNum + 1).padStart(3, '0')}`;

          // Auto-generate compliant username: Branch Code + Year + Seq
          const branchCode = (window.UserManagementModule && typeof window.UserManagementModule.getBranchCode === 'function')
            ? window.UserManagementModule.getBranchCode(rec.plant_id)
            : 'PUN';
          const joinYear = rec.join_date ? String(rec.join_date).slice(0, 4) : '2026';
          let candidateUsername = `${branchCode}${joinYear}${String(maxNum + 1).padStart(3, '0')}`;
          let attempt = 1;
          while (allUsers.some(u => String(u.username || '').toUpperCase() === candidateUsername)) {
            candidateUsername = `${branchCode}${joinYear}${String(maxNum + 1 + attempt).padStart(3, '0')}`;
            attempt++;
          }

          // System password generation & salted SHA-256 hash
          const rawPwd = (window.UserManagementModule && typeof window.UserManagementModule.generateSystemPassword === 'function')
            ? window.UserManagementModule.generateSystemPassword(branchCode, joinYear, candidateUsername)
            : `${branchCode}@${joinYear}#A7`;
          const salt = (window.UserManagementModule && typeof window.UserManagementModule.generateSalt === 'function')
            ? window.UserManagementModule.generateSalt()
            : 'a1b2c3d4e5f60718';
          const pwdHash = (window.UserManagementModule && typeof window.UserManagementModule.hashPassword === 'function')
            ? window.UserManagementModule.hashPassword(rawPwd, salt)
            : `sha256$${salt}$${rawPwd}`;

          const isUserInactive = ['Inactive', 'Terminated', 'Resigned'].includes(rec.status);
          const plantStores = (window.UserManagementModule && typeof window.UserManagementModule.getStoresForFacilities === 'function')
            ? window.UserManagementModule.getStoresForFacilities([rec.plant_id || 'PLANT-01'])
            : ((window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('warehouses') || []) : []);
          const defaultWhId = plantStores[0]?.id || (rec.plant_id === 'PLANT-02' ? 'WH-002' : 'WH-MSC-001');
          const defaultAssignedStores = plantStores.length > 0 ? ['ALL', ...plantStores.map(s => s.id)] : ['ALL'];

          const newUser = {
            id: nextUserId,
            employee_id: code,
            employee_name: rec.full_name,
            first_name: rec.first_name,
            middle_name: rec.middle_name,
            last_name: rec.last_name,
            display_name: rec.full_name,
            full_name: rec.full_name,
            user_type: rec.user_type || 'Employee',
            designation: rec.designation || 'Workshop Technician',
            department: rec.department || 'Service Workshop',
            specialty: rec.specialty || '',
            mobile_number: rec.mobile_number,
            phone: rec.mobile_number,
            email: rec.email,
            gender: rec.gender || 'Male',
            employment_type: rec.employment_type || 'Full-Time',
            probation_end_date: rec.probation_end_date || '',
            reporting_manager: rec.reporting_manager_id || '',
            reporting_manager_id: rec.reporting_manager_id || '',
            delegate_user_id: rec.delegate_user_id || '',
            shift_id: rec.shift_id || 'SHIFT-GEN',
            weekly_off_mode: rec.weekly_off_mode || 'FIXED',
            weekly_off_days: Array.isArray(rec.weekly_off_days) ? rec.weekly_off_days : ['Sunday'],
            kiosk_pin: rec.kiosk_pin || '1234',
            driving_licence_no: rec.driving_licence_no || '',
            licence_expiry: rec.licence_expiry || '',
            national_id_masked: rec.national_id_masked || '',
            ot_eligible: rec.ot_eligible !== false,
            test_drive_authorized: Boolean(rec.test_drive_authorized),
            photo: rec.photo || null,
            avatar_url: rec.avatar_url || rec.photo || null,
            username: candidateUsername,
            primary_role: rec.primary_role || 'ROLE-TECHNICIAN',
            primary_role_id: rec.primary_role || 'ROLE-TECHNICIAN',
            company_id: 'COMP-01',
            plant_id: rec.plant_id || 'PLANT-01',
            assigned_plants: [rec.plant_id || 'PLANT-01'],
            warehouse_id: defaultWhId,
            assigned_stores: defaultAssignedStores,
            assigned_warehouses: defaultAssignedStores,
            status: isUserInactive ? 'INACTIVE' : 'ACTIVE',
            joining_date: rec.join_date || window.HrEngine.getServerNow().dateStr,
            effective_from: rec.join_date || window.HrEngine.getServerNow().dateStr,
            failed_logins: 0,
            must_change_password: true,
            two_factor_enabled: true,
            password_salt: salt,
            password_hash: pwdHash,
            password_history: [pwdHash],
            created_at: new Date().toISOString()
          };

          window.DB.insert('users', newUser);
          rec.user_id = newUser.id;

          if (typeof window.DB.syncUserToBackend === 'function') {
            try {
              window.DB.syncUserToBackend(newUser, 'POST');
            } catch (_) {}
          }

          window.DB.logAudit('USER_CREATED_FROM_HR', 'HR_USER_SYNC', newUser.id, `Auto-created User Master account ${candidateUsername} (${newUser.id}) for employee ${rec.full_name} (${rec.employee_code}).`);
        }
      }

      window.DB.upsert('hr_employees', rec);

      // Sync updates to linked User Master (EMP-01)
      if (rec.user_id && rec.user_id !== 'AUTO') {
        const linkedUser = window.DB.getById('users', rec.user_id);
        if (linkedUser) {
          const userInactive = ['Inactive', 'Terminated', 'Resigned'].includes(rec.status);
          let userAssignedPlants = (Array.isArray(linkedUser.assigned_plants) && linkedUser.assigned_plants.length > 0)
            ? linkedUser.assigned_plants
            : [rec.plant_id || 'PLANT-01'];
          if (rec.plant_id && !userAssignedPlants.includes(rec.plant_id)) {
            userAssignedPlants = [rec.plant_id];
          }
          const syncStores = (window.UserManagementModule && typeof window.UserManagementModule.getStoresForFacilities === 'function')
            ? window.UserManagementModule.getStoresForFacilities(userAssignedPlants)
            : [];
          const syncStoreIds = syncStores.map(s => s.id);
          let linkedStores = Array.isArray(linkedUser.assigned_stores) ? linkedUser.assigned_stores : ['ALL'];
          if (syncStoreIds.length > 0) {
            linkedStores = linkedStores.filter(id => id === 'ALL' || syncStoreIds.includes(id));
            if (linkedStores.length === 0 || linkedStores.includes('ALL')) {
              linkedStores = ['ALL', ...syncStoreIds];
            }
          }
          const primaryWhId = syncStoreIds.includes(linkedUser.warehouse_id) ? linkedUser.warehouse_id : (syncStores[0]?.id || 'WH-002');

          const userUpdates = {
            full_name: rec.full_name,
            first_name: rec.first_name || linkedUser.first_name,
            middle_name: rec.middle_name || linkedUser.middle_name,
            last_name: rec.last_name || linkedUser.last_name,
            display_name: rec.full_name,
            employee_id: rec.employee_code,
            employee_name: rec.full_name,
            user_type: rec.user_type || linkedUser.user_type || 'Employee',
            designation: rec.designation,
            department: rec.department,
            specialty: rec.specialty || linkedUser.specialty || '',
            mobile_number: rec.mobile_number,
            phone: rec.mobile_number,
            email: rec.email || linkedUser.email,
            gender: rec.gender || linkedUser.gender,
            employment_type: rec.employment_type || linkedUser.employment_type,
            probation_end_date: rec.probation_end_date || linkedUser.probation_end_date,
            reporting_manager: rec.reporting_manager_id || linkedUser.reporting_manager,
            reporting_manager_id: rec.reporting_manager_id || linkedUser.reporting_manager_id,
            delegate_user_id: rec.delegate_user_id || linkedUser.delegate_user_id,
            shift_id: rec.shift_id || linkedUser.shift_id,
            weekly_off_mode: rec.weekly_off_mode || linkedUser.weekly_off_mode,
            weekly_off_days: rec.weekly_off_days || linkedUser.weekly_off_days,
            kiosk_pin: rec.kiosk_pin || linkedUser.kiosk_pin,
            driving_licence_no: rec.driving_licence_no || linkedUser.driving_licence_no,
            licence_expiry: rec.licence_expiry || linkedUser.licence_expiry,
            national_id_masked: rec.national_id_masked || linkedUser.national_id_masked,
            ot_eligible: rec.ot_eligible !== false,
            test_drive_authorized: Boolean(rec.test_drive_authorized),
            photo: rec.photo !== undefined ? rec.photo : linkedUser.photo,
            avatar_url: (rec.avatar_url || rec.photo) !== undefined ? (rec.avatar_url || rec.photo) : linkedUser.avatar_url,
            primary_role: rec.primary_role || linkedUser.primary_role,
            primary_role_id: rec.primary_role || linkedUser.primary_role_id,
            plant_id: rec.plant_id || linkedUser.plant_id,
            assigned_plants: userAssignedPlants,
            warehouse_id: primaryWhId,
            assigned_stores: linkedStores,
            assigned_warehouses: linkedStores,
            status: userInactive ? 'INACTIVE' : 'ACTIVE',
            updated_at: new Date().toISOString()
          };
          window.DB.update('users', linkedUser.id, userUpdates);
          if (typeof window.DB.syncUserToBackend === 'function') {
            try {
              window.DB.syncUserToBackend({ ...linkedUser, ...userUpdates }, 'PUT');
            } catch (_) {}
          }
        }
      }

      window.DB.logAudit(existing ? 'HR_EMP_UPDATED' : 'HR_EMP_CREATED', 'HR_EMPLOYEES', rec.id, `${existing ? 'Updated' : 'Created'} employee ${rec.full_name} (${rec.employee_code}).`);
      return rec;
    },

    initiateSeparation(payload) {
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const emp = emps.find(e => e.id === payload.employee_id);
      if (!emp) throw new Error('Employee not found.');

      window.DB.update('hr_employees', emp.id, {
        status: 'On Notice',
        resignation_date: payload.resignation_date || this.getServerNow().dateStr,
        last_working_day: payload.last_working_day || payload.resignation_date
      });

      const sepRec = {
        id: `SEP-${emp.id}`,
        employee_id: emp.id,
        employee_code: emp.employee_code,
        employee_name: emp.full_name,
        plant_id: emp.plant_id,
        separation_type: payload.separation_type || 'Resigned',
        resignation_date: payload.resignation_date || this.getServerNow().dateStr,
        last_working_day: payload.last_working_day || this.getServerNow().dateStr,
        reason: payload.reason || '',
        store_cleared: false,
        store_cleared_by: '',
        accounts_cleared: false,
        accounts_cleared_by: '',
        branch_cleared: false,
        branch_cleared_by: '',
        status: 'CLEARANCE_PENDING',
        created_at: this.getServerNow().iso
      };
      window.DB.upsert('hr_separations', sepRec);
      window.DB.logAudit('HR_SEPARATION_INIT', 'HR_SEPARATION', sepRec.id, `Initiated exit clearance for ${emp.full_name} (LWD: ${sepRec.last_working_day}).`);
      return sepRec;
    },

    finalizeSeparation(sepId) {
      const seps = (window.DB && window.DB.getAll('hr_separations')) || [];
      const sep = seps.find(s => s.id === sepId);
      if (!sep) throw new Error('Separation record not found.');

      // Block final separation until Store, Accounts & Branch custody clearances pass (GAR-04 / UAT-63)
      if (!sep.store_cleared || !sep.accounts_cleared || !sep.branch_cleared) {
        const missing = [
          !sep.store_cleared ? 'Store Tools/Parts Clearance' : '',
          !sep.accounts_cleared ? 'Accounts Cash/Advance Reconciliation' : '',
          !sep.branch_cleared ? 'Branch/Workshop Keys & Handover Clearance' : ''
        ].filter(Boolean).join(', ');
        throw new Error(`Exit Blocked (GAR-04 / UAT-63): Pending custody clearance for ${missing}.`);
      }

      const { user } = this.getActingEmployee();
      const guard = this.canApproveRecord(user, sep.employee_id, 'HR_EMPLOYEE_MANAGE');
      if (!guard.allowed) throw new Error(guard.reason);

      const finalStatus = sep.separation_type === 'Terminated' ? 'Terminated' : 'Resigned';
      const emp = window.DB.getById('hr_employees', sep.employee_id);
      if (emp) {
        window.DB.update('hr_employees', emp.id, { status: finalStatus });
        window.DB.upsert('hr_retired_emp_codes', { id: `RET-${emp.employee_code}`, code: emp.employee_code, retired_at: this.getServerNow().iso });

        // Immediately disable linked User Master account (EMP-01 / UAT-58)
        if (emp.user_id) {
          window.DB.update('users', emp.user_id, { status: 'INACTIVE', deactivated_at: this.getServerNow().iso });
        }

        // Reassign any pending approvals & subordinates away from separated manager (EMP-01 / EMP-07)
        const replacement = window.DB.resolveEffectiveApprover(emp.reporting_manager_id || 'USR-001', emp.plant_id, this.getServerNow().dateStr);
        const allEmps = window.DB.getAll('hr_employees') || [];
        allEmps.forEach(sub => {
          if (sub.reporting_manager_id === emp.id) {
            window.DB.update('hr_employees', sub.id, { reporting_manager_id: replacement.employee_id || '' });
          }
        });
        (window.DB.getAll('hr_leave_applications') || []).forEach(lv => {
          if (lv.status === 'PENDING_APPROVAL' && (lv.assigned_approver_id === emp.id || lv.assigned_approver_id === emp.user_id)) {
            window.DB.update('hr_leave_applications', lv.id, {
              assigned_approver_id: replacement.approver_id,
              assigned_approver_name: replacement.employee_name,
              delegated_note: `Reassigned on exit of ${emp.full_name}`
            });
          }
        });
        (window.DB.getAll('hr_corrections') || []).forEach(c => {
          if (c.status === 'PENDING_APPROVAL' && (c.assigned_approver_id === emp.id || c.assigned_approver_id === emp.user_id)) {
            window.DB.update('hr_corrections', c.id, {
              assigned_approver_id: replacement.approver_id,
              assigned_approver_name: replacement.employee_name,
              delegated_note: `Reassigned on exit of ${emp.full_name}`
            });
          }
        });
      }

      window.DB.update('hr_separations', sep.id, {
        status: 'COMPLETED',
        finalized_by: (user && (user.full_name || user.username)) || 'HR Manager',
        finalized_at: this.getServerNow().iso
      });
      window.DB.logAudit('HR_SEPARATION_FINALIZED', 'HR_SEPARATION', sep.id, `Completed exit clearance & revoked login access for ${sep.employee_name}.`);
      return sep;
    },

    canViewEmployeeDocuments(viewerUser, targetEmp) {
      if (!viewerUser || !targetEmp) return { allowed: false, reason: 'Missing user or target employee.' };
      if (viewerUser.id === 'USR-001' || targetEmp.user_id === viewerUser.id) return { allowed: true };
      const roleIds = [viewerUser.primary_role, viewerUser.primary_role_id, viewerUser.role].filter(Boolean);
      if (roleIds.includes('ROLE-001') || roleIds.includes('ROLE-OWNER') || roleIds.includes('ROLE-HR-MGR') || roleIds.includes('HR_MGR')) {
        return { allowed: true };
      }
      // Cross-branch document access denied even for Branch Manager of another branch (PM-05 / UAT-65)
      if (viewerUser.plant_id && viewerUser.plant_id !== 'ALL' && targetEmp.plant_id && viewerUser.plant_id !== targetEmp.plant_id) {
        return { allowed: false, reason: 'Access Denied (PM-05 / UAT-65): Sensitive documents cannot be accessed across branches.' };
      }
      const hasPerm = window.State && typeof window.State.hasPermission === 'function'
        ? window.State.hasPermission('HR_DOCUMENT_VIEW', 'VIEW')
        : false;
      if (!hasPerm) return { allowed: false, reason: 'Missing permission HR_DOCUMENT_VIEW.' };
      return { allowed: true };
    },

    getFacilityGeofenceConfig(facilityId) {
      const pol = this.getPolicy();
      const plants = (window.DB && window.DB.getAll('plants')) || [];
      const cfgs = (window.DB && window.DB.getAll('hr_facility_configs')) || [];
      const plant = plants.find(p => p.id === facilityId || p.code === facilityId) || null;
      const saved = cfgs.find(c => c.id === facilityId || c.facility_id === facilityId || (plant && c.id === plant.id)) || null;
      const geoPol = (pol.branch_geofences && facilityId) ? pol.branch_geofences[facilityId] : null;
      return {
        id: (plant && plant.id) || facilityId,
        facility_id: (plant && plant.id) || facilityId,
        facility_code: (saved && saved.facility_code) || (plant && plant.code) || facilityId || '',
        facility_name: (saved && saved.facility_name) || (plant && plant.name) || facilityId || 'Main Branch',
        address: (saved && saved.address) || (plant && [plant.address, plant.city, plant.state, plant.pincode].filter(Boolean).join(', ')) || '',
        latitude: (saved && saved.latitude !== undefined && saved.latitude !== null && saved.latitude !== '')
          ? Number(saved.latitude)
          : ((geoPol && geoPol.lat !== undefined) ? Number(geoPol.lat) : null),
        longitude: (saved && saved.longitude !== undefined && saved.longitude !== null && saved.longitude !== '')
          ? Number(saved.longitude)
          : ((geoPol && geoPol.lng !== undefined) ? Number(geoPol.lng) : null),
        geofence_radius_m: Number((saved && saved.geofence_radius_m) || (geoPol && geoPol.radius_meters) || pol.default_geofence_radius_m || 100),
        max_gps_accuracy_m: Number((saved && saved.max_gps_accuracy_m) || pol.default_max_gps_accuracy_m || 300),
        location_validation_enabled: (saved && saved.location_validation_enabled !== undefined) ? Boolean(saved.location_validation_enabled) : true,
        face_validation_enabled: (saved && saved.face_validation_enabled !== undefined) ? Boolean(saved.face_validation_enabled) : true,
        liveness_validation_enabled: (saved && saved.liveness_validation_enabled !== undefined) ? Boolean(saved.liveness_validation_enabled) : true,
        status: (saved && saved.status) || ((plant && plant.is_active === false) ? 'INACTIVE' : 'ACTIVE')
      };
    },

    getEmployeeFaceProfile(targetId) {
      if (!targetId) return null;
      const profiles = (window.DB && window.DB.getAll('hr_face_profiles')) || [];
      let match = profiles.find(p => p.employee_id === targetId || p.id === targetId || p.user_id === targetId);
      if (match) return match;
      const emps = (window.DB && window.DB.getAll('hr_employees')) || [];
      const emp = emps.find(e => e.id === targetId || e.user_id === targetId || e.employee_code === targetId);
      if (emp) {
        match = profiles.find(p => p.employee_id === emp.id || p.employee_id === emp.employee_code || p.id === emp.id);
        if (match) return match;
      }
      return null;
    },

    formatDurationLabel(mins) {
      const m = Math.max(0, Math.round(Number(mins || 0)));
      const h = Math.floor(m / 60);
      const rem = m % 60;
      if (h > 0 && rem > 0) return `${h}h ${rem}m`;
      if (h > 0) return `${h}h`;
      return `${rem}m`;
    },

    formatTime12h(isoStr) {
      if (!isoStr) return '—';
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase();
    },

    formatTimeHm(isoStr) {
      if (!isoStr) return '';
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return String(isoStr).slice(11, 16);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    },

    formatDateDmy(dateStr) {
      if (!dateStr) return '—';
      const parts = String(dateStr).slice(0, 10).split('-');
      if (parts.length !== 3) return dateStr;
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const mIdx = parseInt(parts[1], 10) - 1;
      return `${parts[2]}-${months[mIdx] || parts[1]}-${parts[0]}`;
    },

    buildPunchConfirmationSummary(emp, punchType, apiRes, attendanceDate) {
      const summary = this.recomputeDailyAttendance(emp.id, attendanceDate);
      const punchTs = (apiRes && (apiRes.server_timestamp || (apiRes.punch && apiRes.punch.server_timestamp))) || this.getServerNow().iso;
      const facCfg = this.getFacilityGeofenceConfig(apiRes?.punch?.branch_id || emp.plant_id);
      const totalUnpaidBreak = Number(summary ? (summary.deducted_break_mins || 0) : 0);
      const grossMins = Number(summary ? (summary.gross_mins || 0) : 0);
      const netMins = Number(summary ? (summary.net_mins || 0) : 0);

      return {
        punchType,
        punchTimeFormatted: this.formatTime12h(punchTs),
        employeeName: emp.full_name,
        employeeCode: emp.employee_code || emp.id,
        attendanceDateFormatted: this.formatDateDmy(attendanceDate),
        facilityName: apiRes?.facility_name || facCfg.facility_name,
        locationVerification: apiRes?.geofence_status === 'VALID'
          ? `Successful (${apiRes.distance_meters}m within ${facCfg.geofence_radius_m}m geofence)`
          : (apiRes?.geofence_status === 'DISABLED' ? 'Successful (Location check disabled)' : 'Successful'),
        faceVerification: apiRes?.face_verification === 'SUCCESS'
          ? `Successful (Match: ${apiRes.face_match_score || 100}%, Liveness: ${apiRes.liveness_score || 100}%)`
          : (apiRes?.face_verification === 'NOT_REQUIRED' ? 'Skipped (Disabled by facility policy)' : 'Successful'),
        verificationRef: apiRes?.verification_reference || '',
        punchInTimeFormatted: this.formatTime12h(summary?.first_in || punchTs),
        punchOutTimeFormatted: this.formatTime12h(summary?.last_out || punchTs),
        grossDuration: this.formatDurationHm ? this.formatDurationHm(grossMins) : this.formatDurationLabel(grossMins),
        unpaidBreak: this.formatDurationLabel(totalUnpaidBreak),
        netWorkingHours: this.formatDurationLabel(netMins),
        attendanceStatus: summary?.status === 'WORKING' ? 'Present' : (summary?.status ? summary.status.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Present')
      };
    }
  };

  window.HrEngine = HrEngine;
})();
