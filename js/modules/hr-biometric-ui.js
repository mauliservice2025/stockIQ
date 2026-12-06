/* ==========================================================================
   STOCKIQ ENTERPRISE - FACE RECOGNITION & GEOFENCE ATTENDANCE WORKFLOW UI
   1. Verified GPS + Face + Liveness Punch In / Punch Out Modal (Scenarios 1-2)
   2. Facility Location & Geofence Configuration Screen (Section 4)
   3. Employee Face Enrollment, Consent & Approval Wizard (Section 5)
   4. Failed Verification Exception & Attendance Assistance Workflow (Section 6)
   5. Complete Transaction & Verification Audit Ledger (Section 9)
   ========================================================================== */

(function () {
  function esc(val) {
    return String(val === undefined || val === null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTimestampDisplay(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    if (window.HrEngine && typeof window.HrEngine.formatLocalDateTime12h === 'function') {
      return window.HrEngine.formatLocalDateTime12h(d);
    }
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return `${ymd} ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}`;
  }

  function isHrAdminUser(user) {
    if (!user) return false;
    if (user.id === 'USR-001' || user.username === 'admin') return true;
    const roleIds = [user.primary_role, user.primary_role_id, user.role].filter(Boolean);
    return roleIds.some(r => ['ROLE-001', 'ROLE-002', 'ROLE-003', 'ROLE-OWNER', 'ROLE-HR-MGR', 'ROLE-BRANCH-MGR', 'OWNER', 'HR_MGR', 'BRANCH_MGR'].includes(r));
  }

  const HrBiometricUI = {
    _activeCameraStream: null,
    _enrollPreviewInterval: null,
    _punchState: null,

    stopStreams() {
      if (this._enrollPreviewInterval) {
        clearInterval(this._enrollPreviewInterval);
        this._enrollPreviewInterval = null;
      }
      if (window.HrFaceGeo) {
        window.HrFaceGeo.stopCamera(this._activeCameraStream, document.getElementById('hr-bio-video'));
      }
      this._activeCameraStream = null;
    },

    closeModalClean() {
      this.stopStreams();
      if (window.State && typeof window.State.closeModal === 'function') {
        window.State.closeModal();
      }
    },

    faceStatusBadge(profile) {
      if (!profile) return `<span class="badge badge-danger" style="font-size:10.5px;">Not Enrolled</span>`;
      if (profile.status === 'ACTIVE') return `<span class="badge badge-success" style="font-size:10.5px;">Face Active</span>`;
      if (profile.status === 'PENDING_APPROVAL') return `<span class="badge badge-warning" style="font-size:10.5px;">Pending Approval</span>`;
      return `<span class="badge badge-danger" style="font-size:10.5px;">${esc(profile.status)}</span>`;
    },

    /**
     * Quick Verified Punch Banner rendered on Dashboard and Attendance Punch screen.
     */
    renderVerifiedPunchCard(emp, openSession, shift) {
      if (!emp) {
        return `<div style="padding: 16px; color: var(--text-muted); font-size: 12.5px;">Current user is not linked to an Employee profile. Link a user in Employees tab or contact HR/Admin.</div>`;
      }
      const facCfg = window.HrEngine.getFacilityGeofenceConfig(emp.plant_id);
      const faceProf = window.HrEngine.getEmployeeFaceProfile(emp.id);
      const hasOpenBreak = Boolean(openSession && openSession.openBreak);
      const hasOpenIn = Boolean(openSession && openSession.openIn);

      // Detect single punch / missing out punch from previous days
      const unresolvedSinglePunches = (window.HrEngine && window.HrEngine.getUnresolvedSinglePunches)
        ? window.HrEngine.getUnresolvedSinglePunches(emp.id)
        : [];
      const prevSingle = unresolvedSinglePunches[0] || (openSession && openSession.previousSinglePunch ? {
        attendance_date: openSession.previousSinglePunch.attendance_date,
        first_in: openSession.previousSinglePunch.server_timestamp,
        server_timestamp: openSession.previousSinglePunch.server_timestamp
      } : null);

      return `
        <div style="background: rgba(59,130,246,0.08); border: 1px solid rgba(59,130,246,0.28); border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; font-size: 12px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
            <div>
              <strong>${esc(emp.full_name)}</strong> <span class="cell-mono" style="color:var(--primary-300);">(${esc(emp.employee_code)})</span>
              &bull; <span>${esc(facCfg.facility_name)}</span>
            </div>
            <div>${this.faceStatusBadge(faceProf)}</div>
          </div>
          <div style="color: var(--text-secondary); margin-bottom: 4px;">
            Shift: <strong>${esc(shift ? shift.name : 'General')}</strong> (${esc(shift ? `${shift.start_time}-${shift.end_time}` : '09:00-18:00')})
            &bull; Geofence: <strong>${facCfg.location_validation_enabled ? `${facCfg.geofence_radius_m}m radius` : 'Disabled'}</strong>
            &bull; Face Check: <strong>${facCfg.face_validation_enabled ? (facCfg.liveness_validation_enabled ? 'Face + Liveness' : 'Face Match') : 'Disabled'}</strong>
          </div>
          <div>
            Session: ${hasOpenIn ? `<span class="badge badge-success">Punched In (${esc(openSession.openIn.attendance_date)} • ${window.HrEngine.formatTime12h(openSession.openIn.server_timestamp)})</span>` : `<span class="badge badge-subtle">Not Punched In</span>`}
            ${hasOpenBreak ? ` <span class="badge badge-warning">Break Open — Close Break Before Punch Out</span>` : ''}
          </div>

          ${prevSingle ? `
            <div style="margin-top: 10px; padding: 10px 14px; border-radius: 8px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.38); display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
              <div style="flex: 1; min-width: 260px;">
                <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px;">
                  <span class="badge badge-danger" style="font-size: 10.5px;">⚠️ Single Punch Detected</span>
                  <strong style="color: #f87171; font-size: 12px;">Missing Out Punch on ${esc(prevSingle.attendance_date)}</strong>
                </div>
                <div style="font-size: 11.5px; color: var(--text-secondary); line-height: 1.4;">
                  You punched in on <strong>${esc(prevSingle.attendance_date)}</strong> at <strong>${window.HrEngine.formatTime12h(prevSingle.first_in || prevSingle.server_timestamp || '')}</strong> and forgot to punch out.
                  Session has transitioned to today for a fresh Punch In. Please submit a manual Attendance Correction to regularize ${esc(prevSingle.attendance_date)}.
                </div>
              </div>
              <div>
                <button class="btn btn-warning btn-sm" onclick="window.HrModule.showCorrectionModal('CORRECTION', '${esc(emp.id)}', '${esc(prevSingle.attendance_date)}')">
                  📝 Submit Attendance Correction
                </button>
              </div>
            </div>
          ` : ''}
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px;">
          <select id="web-punch-branch" class="form-control form-control-sm">
            ${(window.HrModule ? window.HrModule.getBranches() : []).map(b => `<option value="${b.id}" ${emp.plant_id === b.id ? 'selected' : ''}>Facility: ${esc(b.name || b.code)}</option>`).join('')}
          </select>
          <select id="web-punch-break-type" class="form-control form-control-sm">
            <option value="LUNCH">Lunch Break (Unpaid)</option>
            <option value="TEA">Tea Break (Paid up to 15m)</option>
            <option value="PERSONAL">Personal Break (Unpaid)</option>
          </select>
        </div>

        <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px;">
          <button id="btn-face-punch-in" class="btn btn-primary" onclick="window.HrBiometricUI.openVerifiedPunchModal('PUNCH_IN')" ${hasOpenIn ? 'disabled' : ''}>
            🪪 Face + GPS Punch In
          </button>
          <button id="btn-web-break-start" class="btn btn-secondary" onclick="window.HrModule.triggerWebPunch('BREAK_START')" ${(!hasOpenIn || hasOpenBreak) ? 'disabled' : ''}>
            ☕ Start Break
          </button>
          <button id="btn-web-break-end" class="btn ${hasOpenBreak ? 'btn-warning' : 'btn-secondary'}" onclick="window.HrModule.triggerWebPunch('BREAK_END')" ${!hasOpenBreak ? 'disabled' : ''}>
            ✅ End Break
          </button>
          <button id="btn-face-punch-out" class="btn btn-danger" onclick="window.HrBiometricUI.openVerifiedPunchModal('PUNCH_OUT')" ${!hasOpenIn ? 'disabled' : ''}>
            🪪 Face + GPS Punch Out
          </button>
          <button id="btn-raise-assistance" class="btn btn-outline btn-sm" onclick="window.HrBiometricUI.openAssistanceRequestModal('${esc(emp.id)}', '${hasOpenIn ? 'PUNCH_OUT' : 'PUNCH_IN'}')">
            🛟 Assistance Request
          </button>
        </div>

        ${hasOpenBreak ? `
          <div style="padding: 8px 10px; border-radius: 6px; background: rgba(245,158,11,0.12); border: 1px solid rgba(245,158,11,0.35); font-size: 11.5px; color: var(--color-warning); margin-bottom: 8px;">
            <strong>Open Break Active:</strong> Break must be closed before Punch Out. Click <strong>End Break</strong> first.
          </div>
        ` : ''}
      `;
    },

    /**
     * SCENARIO 1 & 2: Step-by-step Location + Face + Liveness Punch Verification Modal.
     */
    async openVerifiedPunchModal(punchType, explicitBranchId = null) {
      this.stopStreams();
      const { emp } = window.HrEngine.getActingEmployee();
      if (!emp) {
        window.State.showToast('No linked Employee profile for the current logged-in user.', 'error');
        return;
      }

      if (window.HrEngine && typeof window.HrEngine.autoCloseStaleSessions === 'function') {
        window.HrEngine.autoCloseStaleSessions(emp.id);
      }
      const branchId = explicitBranchId || document.getElementById('web-punch-branch')?.value || emp.plant_id;
      const { openIn, openBreak } = window.HrEngine.getOpenSession(emp.id);

      // Client-side immediate guards before even triggering GPS/camera
      if (emp.status !== 'Active' && emp.status !== 'On Notice') {
        window.State.showToast(`Employee status is ${emp.status}. Only Active employees can punch.`, 'error');
        return;
      }
      if (punchType === 'PUNCH_IN' && openIn) {
        window.State.showToast(`Duplicate Punch In blocked: active Punch In exists from ${openIn.attendance_date}.`, 'error');
        return;
      }
      if (punchType === 'PUNCH_OUT' && !openIn) {
        window.State.showToast('No active Punch In found. Please Punch In first.', 'error');
        return;
      }
      if (punchType === 'PUNCH_OUT' && openBreak) {
        window.State.showModal({
          title: 'Open Break Must Be Closed',
          maxWidth: '480px',
          contentHtml: `
            <div style="padding: 14px; border-radius: 8px; background: rgba(245,158,11,0.1); border: 1px solid rgba(245,158,11,0.35); margin-bottom: 14px;">
              <div style="font-weight: 700; color: var(--color-warning); margin-bottom: 6px;">Active Break Detected</div>
              <div style="font-size: 13px; color: var(--text-primary);">Your break started at <strong>${window.HrEngine.formatTime12h(openBreak.server_timestamp)}</strong> is still open. Close the break before proceeding with Punch Out.</div>
            </div>
            <div style="display:flex; justify-content:flex-end; gap:8px;">
              <button class="btn btn-secondary" onclick="window.HrBiometricUI.closeModalClean()">Cancel</button>
              <button id="btn-modal-end-break" class="btn btn-warning" onclick="window.HrBiometricUI._endBreakThenContinue('${esc(branchId)}')">End Active Break &amp; Continue Punch Out</button>
            </div>
          `
        });
        return;
      }

      const facCfg = window.HrEngine.getFacilityGeofenceConfig(branchId);
      this._punchState = {
        emp,
        branchId,
        facCfg,
        punchType,
        step: 1,
        coords: null,
        locResult: null,
        faceRes: null,
        confirmation: null
      };

      const titleLabel = punchType === 'PUNCH_IN' ? 'Employee Punch In — Location & Face Verification' : 'Employee Punch Out — Location & Face Verification';
      window.State.showModal({
        title: titleLabel,
        maxWidth: '680px',
        contentHtml: `
          <div id="hr-verif-wizard-body" style="min-height: 280px;"></div>
        `
      });

      await this._runStep1LocationValidation();
    },

    async _endBreakThenContinue(branchId) {
      await window.HrModule.triggerWebPunch('BREAK_END');
      this.closeModalClean();
      await this.openVerifiedPunchModal('PUNCH_OUT', branchId);
    },

    async _runStep1LocationValidation() {
      const st = this._punchState;
      const body = document.getElementById('hr-verif-wizard-body');
      if (!st || !body) return;

      body.innerHTML = this._renderWizardHeader(1) + `
        <div style="padding: 18px; border: 1px solid var(--border-subtle); border-radius: 8px; text-align: center;">
          <div style="font-size: 28px; margin-bottom: 8px;">📍</div>
          <div style="font-weight: 700; font-size: 14px; margin-bottom: 6px;">Validating Authorized Facility Location...</div>
          <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 12px;">
            Target Facility: <strong>${esc(st.facCfg.facility_name)}</strong> (${esc(st.facCfg.facility_code)}) &bull; Allowed Geofence: <strong>${st.facCfg.geofence_radius_m}m</strong>
          </div>
          <div style="font-size: 12px; color: var(--primary-300);">Capturing high-accuracy device GPS coordinates...</div>
        </div>
      `;

      let coords = null;
      if (st.facCfg.location_validation_enabled) {
        const gps = await window.HrFaceGeo.captureLocation({ timeoutMs: 10000 });
        if (!gps.ok) {
          this._renderPunchBlockedError('Location Check Failed', gps.error, gps.code);
          return;
        }
        coords = gps;
      }
      st.coords = coords;

      try {
        const serverLoc = await window.DB.validateAttendanceLocation({
          employee_id: st.emp.id,
          facility_id: st.branchId,
          punch_type: st.punchType,
          latitude: coords ? coords.latitude : null,
          longitude: coords ? coords.longitude : null,
          gps_accuracy: coords ? coords.accuracy : null,
          device_id: `WEB-${navigator.userAgent.slice(0, 24)}`
        });
        st.locResult = serverLoc;
        st.step = 2;

        if (!serverLoc.facility_config.face_validation_enabled) {
          await this._executeVerifiedPunchOnServer({ faces_detected: 0, liveness_passed: true, probe_descriptor: null });
          return;
        }
        await this._runStep2FaceCamera();
      } catch (err) {
        this._renderPunchBlockedError(
          err.code === 'OUTSIDE_GEOFENCE' ? 'Outside Authorized Facility Geofence' : 'Location / Eligibility Check Failed',
          err.message,
          err.code || 'LOCATION_FAILED'
        );
      }
    },

    async _runStep2FaceCamera() {
      const st = this._punchState;
      const body = document.getElementById('hr-verif-wizard-body');
      if (!st || !body) return;

      const d = st.locResult || {};
      body.innerHTML = this._renderWizardHeader(2) + `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 12px; border-radius:6px; background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.3); font-size:12px; margin-bottom:12px;">
          <span>✅ <strong>Location Verified:</strong> ${esc(st.facCfg.facility_name)} (${d.distance_meters !== null && d.distance_meters !== undefined ? `${d.distance_meters}m / ${d.radius_meters}m` : 'Location check disabled'}, Accuracy: ±${d.gps_accuracy ?? 0}m)</span>
          <span class="badge badge-success">Geofence OK</span>
        </div>

        <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 14px; align-items: start;">
          <div style="position: relative; background: #0f172a; border-radius: 8px; overflow: hidden; border: 1px solid var(--border-subtle); aspect-ratio: 4 / 3;">
            <video id="hr-bio-video" autoplay playsinline muted style="width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1);"></video>
            <div style="position: absolute; inset: 0; display:flex; align-items:center; justify-content:center; pointer-events:none;">
              <div style="width: 150px; height: 195px; border: 2px dashed rgba(56, 189, 248, 0.85); border-radius: 50%;"></div>
            </div>
            <div id="hr-bio-live-pill" style="position:absolute; bottom:8px; left:8px; right:8px; background:rgba(15,23,42,0.82); color:#f8fafc; font-size:11px; padding:4px 8px; border-radius:4px; text-align:center;">
              Opening front camera...
            </div>
          </div>

          <div style="display:flex; flex-direction:column; gap:8px; font-size:12px;">
            <div style="padding:10px; border:1px solid var(--border-subtle); border-radius:6px;">
              <div style="font-weight:700; margin-bottom:6px;">Live Security Checklist</div>
              <div id="chk-cam-status" style="margin-bottom:4px;">⏳ Camera Access: Requesting...</div>
              <div id="chk-face-status" style="margin-bottom:4px;">⏳ Single Face Detection: Waiting...</div>
              <div id="chk-live-status" style="margin-bottom:4px;">⏳ Liveness Check: ${st.facCfg.liveness_validation_enabled ? 'Blink / natural movement' : 'Disabled'}</div>
              <div id="chk-match-status">⏳ Profile Match: Pending capture</div>
            </div>
            <div style="font-size:11px; color:var(--text-muted); line-height:1.4;">
              Center your face inside the oval frame. Only one face should be visible.
            </div>
            <button id="btn-verify-capture-punch" class="btn btn-primary" onclick="window.HrBiometricUI._captureAndVerifyFacePunch()" disabled>
              Verify Face &amp; Complete ${st.punchType === 'PUNCH_IN' ? 'Punch In' : 'Punch Out'}
            </button>
            <button class="btn btn-outline btn-xs" onclick="window.HrBiometricUI.openAssistanceRequestModal('${esc(st.emp.id)}', '${esc(st.punchType)}', 'CAMERA_OR_FACE_ISSUE')">
              Having trouble? Raise Attendance Assistance Request
            </button>
            <button class="btn btn-secondary btn-xs" onclick="window.HrBiometricUI.closeModalClean()">Cancel</button>
          </div>
        </div>
      `;

      const videoEl = document.getElementById('hr-bio-video');
      const camRes = await window.HrFaceGeo.openFrontCamera(videoEl);
      const camStatus = document.getElementById('chk-cam-status');
      const livePill = document.getElementById('hr-bio-live-pill');
      const verifyBtn = document.getElementById('btn-verify-capture-punch');

      if (!camRes.ok) {
        if (camStatus) camStatus.innerHTML = `<span style="color:var(--color-danger);">✕ Camera: ${esc(camRes.code)}</span>`;
        this._renderPunchBlockedError('Front Camera Unavailable', camRes.error, camRes.code);
        return;
      }
      this._activeCameraStream = camRes.stream;
      if (camStatus) camStatus.innerHTML = `<span style="color:var(--color-success);">✓ Camera Access: Active</span>`;
      if (livePill) livePill.textContent = 'Camera ready. Keep face centered & click Verify.';
      if (verifyBtn) verifyBtn.disabled = false;
    },

    async _captureAndVerifyFacePunch() {
      const st = this._punchState;
      const videoEl = document.getElementById('hr-bio-video');
      const verifyBtn = document.getElementById('btn-verify-capture-punch');
      const faceLbl = document.getElementById('chk-face-status');
      const liveLbl = document.getElementById('chk-live-status');
      const matchLbl = document.getElementById('chk-match-status');
      const livePill = document.getElementById('hr-bio-live-pill');
      if (!st || !videoEl) return;

      if (verifyBtn) { verifyBtn.disabled = true; verifyBtn.textContent = 'Verifying Live Face...'; }

      try {
        const cap = await window.HrFaceGeo.runLivenessAndCapture(videoEl, {
          frames: 6,
          intervalMs: 160,
          onProgress: (step, total, res) => {
            if (livePill) livePill.textContent = `Scanning live frames (${step}/${total})... Blink or turn head slightly.`;
            if (faceLbl) {
              faceLbl.innerHTML = res.faceCount === 1
                ? `<span style="color:var(--color-success);">✓ Single Face Detected (Quality ${res.qualityScore}%)</span>`
                : `<span style="color:var(--color-danger);">✕ Faces Detected: ${res.faceCount}</span>`;
            }
          }
        });

        if (!cap.ok) {
          if (liveLbl && cap.code === 'LIVENESS_FAILED') {
            liveLbl.innerHTML = `<span style="color:var(--color-danger);">✕ Liveness Failed</span>`;
          }
          // Send failed attempt telemetry to server for audit logging & retry tracking
          try {
            await window.DB.submitVerifiedPunch({
              employee_id: st.emp.id,
              facility_id: st.branchId,
              punch_type: st.punchType,
              latitude: st.coords ? st.coords.latitude : null,
              longitude: st.coords ? st.coords.longitude : null,
              gps_accuracy: st.coords ? st.coords.accuracy : null,
              faces_detected: cap.faceCount || 0,
              liveness_passed: Boolean(cap.livenessPassed),
              liveness_score: cap.livenessScore || 0,
              probe_descriptor: null,
              device_id: `WEB-${navigator.userAgent.slice(0, 24)}`
            });
          } catch (srvErr) {
            if (livePill) livePill.textContent = srvErr.message;
            if (verifyBtn) { verifyBtn.disabled = false; verifyBtn.textContent = 'Retry Face Verification'; }
            window.State.showToast(srvErr.message, 'error');
            if (srvErr.code === 'RETRY_LIMIT_EXCEEDED') {
              this._renderPunchBlockedError('Verification Locked — Max Failed Attempts', srvErr.message, srvErr.code);
            }
            return;
          }
          if (verifyBtn) { verifyBtn.disabled = false; verifyBtn.textContent = 'Retry Face Verification'; }
          window.State.showToast(cap.error, 'error');
          return;
        }

        if (liveLbl) liveLbl.innerHTML = `<span style="color:var(--color-success);">✓ Liveness Verified (${cap.livenessScore}%)</span>`;
        if (matchLbl) matchLbl.textContent = '⏳ Verifying biometric identity on server...';
        await this._executeVerifiedPunchOnServer({
          faces_detected: cap.faceCount,
          liveness_passed: cap.livenessPassed,
          liveness_score: cap.livenessScore,
          probe_descriptor: cap.descriptor
        });
      } catch (err) {
        if (verifyBtn) { verifyBtn.disabled = false; verifyBtn.textContent = 'Retry Face Verification'; }
        window.State.showToast(err.message, 'error');
      }
    },

    async _executeVerifiedPunchOnServer(faceTelemetry) {
      const st = this._punchState;
      if (!st) return;

      try {
        const res = await window.DB.submitVerifiedPunch({
          employee_id: st.emp.id,
          facility_id: st.branchId,
          punch_type: st.punchType,
          latitude: st.coords ? st.coords.latitude : null,
          longitude: st.coords ? st.coords.longitude : null,
          gps_accuracy: st.coords ? st.coords.accuracy : null,
          faces_detected: faceTelemetry.faces_detected,
          liveness_passed: faceTelemetry.liveness_passed,
          liveness_score: faceTelemetry.liveness_score ?? 100,
          probe_descriptor: faceTelemetry.probe_descriptor,
          device_id: `WEB-${navigator.userAgent.slice(0, 24)}`,
          request_key: `VERIF-${st.emp.id}-${st.punchType}-${Math.floor(Date.now() / 3000)}`
        });

        this.stopStreams();
        const attDate = (res.punch && res.punch.attendance_date) || window.HrEngine.getServerNow().dateStr;
        const conf = window.HrEngine.buildPunchConfirmationSummary(st.emp, st.punchType, res, attDate);
        st.confirmation = conf;
        st.step = 3;
        this._renderPunchConfirmation(conf);
        if (window.HrModule) window.HrModule.refreshBody();
        if (window.UserManagementModule && typeof window.UserManagementModule.renderUsers === 'function') window.UserManagementModule.renderUsers();
      } catch (err) {
        if (err.code === 'RETRY_LIMIT_EXCEEDED') {
          this._renderPunchBlockedError('Verification Locked — Max Failed Attempts', err.message, err.code);
          return;
        }
        const matchLbl = document.getElementById('chk-match-status');
        const verifyBtn = document.getElementById('btn-verify-capture-punch');
        const livePill = document.getElementById('hr-bio-live-pill');
        if (matchLbl) matchLbl.innerHTML = `<span style="color:var(--color-danger);">✕ ${esc(err.message)}</span>`;
        if (livePill) livePill.textContent = err.message;
        if (verifyBtn) { verifyBtn.disabled = false; verifyBtn.textContent = 'Retry Face Verification'; }
        window.State.showToast(err.message, 'error');
      }
    },

    _renderPunchConfirmation(conf) {
      const body = document.getElementById('hr-verif-wizard-body');
      if (!body) return;
      const isIn = conf.punchType === 'PUNCH_IN';

      const rowsHtml = isIn ? `
        <tr><td>Employee</td><td><strong>${esc(conf.employeeName)}</strong></td></tr>
        <tr><td>Employee Code</td><td class="cell-mono">${esc(conf.employeeCode)}</td></tr>
        <tr><td>Attendance Date</td><td class="cell-mono">${esc(conf.attendanceDateFormatted)}</td></tr>
        <tr><td>Facility</td><td>${esc(conf.facilityName)}</td></tr>
        <tr><td>Location Verification</td><td><span class="badge badge-success">${esc(conf.locationVerification)}</span></td></tr>
        <tr><td>Face Verification</td><td><span class="badge badge-success">${esc(conf.faceVerification)}</span></td></tr>
        <tr><td>Attendance Status</td><td><span class="badge badge-success">${esc(conf.attendanceStatus)}</span></td></tr>
        <tr><td>Verification Ref</td><td class="cell-mono">${esc(conf.verificationRef)}</td></tr>
      ` : `
        <tr><td>Punch In</td><td class="cell-mono"><strong>${esc(conf.punchInTimeFormatted)}</strong></td></tr>
        <tr><td>Punch Out</td><td class="cell-mono"><strong>${esc(conf.punchOutTimeFormatted)}</strong></td></tr>
        <tr><td>Gross Duration</td><td class="cell-mono">${esc(conf.grossDuration)}</td></tr>
        <tr><td>Unpaid Break</td><td class="cell-mono">${esc(conf.unpaidBreak)}</td></tr>
        <tr><td>Net Working Hours</td><td class="cell-mono"><strong>${esc(conf.netWorkingHours)}</strong></td></tr>
        <tr><td>Attendance Status</td><td><span class="badge badge-success">${esc(conf.attendanceStatus)}</span></td></tr>
        <tr><td>Face Verification</td><td><span class="badge badge-success">${esc(conf.faceVerification)}</span></td></tr>
        <tr><td>Location Verification</td><td><span class="badge badge-success">${esc(conf.locationVerification)}</span></td></tr>
        <tr><td>Verification Ref</td><td class="cell-mono">${esc(conf.verificationRef)}</td></tr>
      `;

      body.innerHTML = this._renderWizardHeader(3) + `
        <div id="hr-punch-confirmation-card" style="text-align:center; padding: 14px; border-radius: 8px; background: rgba(16,185,129,0.1); border: 1px solid rgba(16,185,129,0.35); margin-bottom: 12px;">
          <div style="font-size: 20px; font-weight: 800; color: var(--color-success);">
            ${isIn ? 'Punch In Successful' : 'Punch Out Successful'}
          </div>
          <div style="font-size: 26px; font-weight: 800; margin-top: 4px;" class="cell-mono">${esc(conf.punchTimeFormatted)}</div>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead><tr><th>Particulars</th><th>Details</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <div style="display:flex; justify-content:flex-end; margin-top: 14px;">
          <button class="btn btn-primary" onclick="window.HrBiometricUI.closeModalClean()">Done</button>
        </div>
      `;
    },

    _renderPunchBlockedError(heading, message, code) {
      this.stopStreams();
      const st = this._punchState;
      const body = document.getElementById('hr-verif-wizard-body');
      if (!body) return;
      body.innerHTML = `
        <div id="hr-punch-blocked-panel" style="padding: 16px; border-radius: 8px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.35); margin-bottom: 14px;">
          <div style="font-weight: 800; font-size: 15px; color: var(--color-danger); margin-bottom: 6px;">✕ ${esc(heading)}</div>
          <div style="font-size: 13px; color: var(--text-primary); margin-bottom: 6px;">${esc(message)}</div>
          <div class="cell-mono" style="font-size: 11px; color: var(--text-muted);">Code: ${esc(code)}</div>
        </div>
        <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <button class="btn btn-warning btn-sm" onclick="window.HrBiometricUI.openAssistanceRequestModal('${esc(st ? st.emp.id : '')}', '${esc(st ? st.punchType : 'PUNCH_IN')}', '${esc(code)}')">
            🛟 Raise Attendance Assistance Request
          </button>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-secondary btn-sm" onclick="window.HrBiometricUI.closeModalClean()">Close</button>
            ${code !== 'RETRY_LIMIT_EXCEEDED' && code !== 'NOT_ENROLLED' && code !== 'DUPLICATE_PUNCH_IN' && code !== 'ALREADY_PUNCHED_OUT' ? `
              <button class="btn btn-primary btn-sm" onclick="window.HrBiometricUI._runStep1LocationValidation()">Retry Verification</button>
            ` : ''}
          </div>
        </div>
      `;
    },

    _renderWizardHeader(activeStep) {
      const steps = [
        { num: 1, label: '1. GPS & Geofence' },
        { num: 2, label: '2. Camera, Face & Liveness' },
        { num: 3, label: '3. Attendance Confirmed' }
      ];
      return `
        <div style="display:flex; gap:8px; margin-bottom:14px;">
          ${steps.map(s => {
            const done = activeStep > s.num;
            const cur = activeStep === s.num;
            const bg = done ? 'rgba(16,185,129,0.14)' : (cur ? 'rgba(59,130,246,0.16)' : 'rgba(255,255,255,0.03)');
            const bd = done ? 'rgba(16,185,129,0.4)' : (cur ? 'rgba(59,130,246,0.45)' : 'var(--border-subtle)');
            return `<div style="flex:1; text-align:center; padding:6px 8px; border-radius:6px; border:1px solid ${bd}; background:${bg}; font-size:11.5px; font-weight:${cur || done ? '700' : '500'};">${done ? '✓ ' : ''}${s.label}</div>`;
          }).join('')}
        </div>
      `;
    },

    /**
     * DEDICATED TAB: BIOMETRICS, FACILITY GEOFENCE & ATTENDANCE ASSISTANCE (§4, §5, §6, §9)
     */
    renderBiometricsAndGeofenceTab() {
      const branches = (window.HrModule ? window.HrModule.getBranches() : (window.DB.getAll('plants') || []));
      const emps = window.DB.getAll('hr_employees') || [];
      const assistReqs = window.DB.getAll('hr_assistance_requests') || [];
      const verifLogs = (window.DB.getAll('hr_verification_logs') || []).slice(0, 25);
      const { user, emp: actingEmp } = window.HrEngine.getActingEmployee();
      const canManage = isHrAdminUser(user);

      return `
        <!-- 1. Facility Location Configuration (Section 4) -->
        <div class="content-card" style="margin-bottom: 14px;">
          <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <div class="card-title" style="font-size: 14px; font-weight: 700;">Facility Location &amp; Verification Configuration</div>
              <div style="font-size: 11px; color: var(--text-muted);">Configure authorized branch GPS coordinates, geofence radius (m), and verification toggles.</div>
            </div>
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Facility Code</th>
                  <th>Facility Name &amp; Address</th>
                  <th>Latitude / Longitude</th>
                  <th>Geofence &amp; Accuracy</th>
                  <th>Location Check</th>
                  <th>Face Check</th>
                  <th>Liveness Check</th>
                  <th>Status</th>
                  <th class="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                ${branches.map(b => {
                  const cfg = window.HrEngine.getFacilityGeofenceConfig(b.id);
                  const hasCoords = cfg.latitude !== null && cfg.longitude !== null;
                  return `
                    <tr>
                      <td class="cell-mono font-bold">${esc(cfg.facility_code)}</td>
                      <td>
                        <div style="font-weight: 600;">${esc(cfg.facility_name)}</div>
                        <div style="font-size: 11px; color: var(--text-muted);">${esc(cfg.address || '—')}</div>
                      </td>
                      <td class="cell-mono" style="font-size: 11.5px;">
                        ${hasCoords ? `${Number(cfg.latitude).toFixed(5)}, ${Number(cfg.longitude).toFixed(5)}` : '<span class="badge badge-warning">Not Configured</span>'}
                      </td>
                      <td class="cell-mono" style="font-size: 11.5px;">
                        <div>Radius: <strong>${cfg.geofence_radius_m}m</strong></div>
                        <div style="font-size:10.5px; color:var(--text-muted);">Max Acc: ±${cfg.max_gps_accuracy_m}m</div>
                      </td>
                      <td><span class="badge ${cfg.location_validation_enabled ? 'badge-success' : 'badge-subtle'}">${cfg.location_validation_enabled ? 'Enabled' : 'Disabled'}</span></td>
                      <td><span class="badge ${cfg.face_validation_enabled ? 'badge-success' : 'badge-subtle'}">${cfg.face_validation_enabled ? 'Enabled' : 'Disabled'}</span></td>
                      <td><span class="badge ${cfg.liveness_validation_enabled ? 'badge-success' : 'badge-subtle'}">${cfg.liveness_validation_enabled ? 'Enabled' : 'Disabled'}</span></td>
                      <td><span class="badge ${cfg.status === 'ACTIVE' ? 'badge-success' : 'badge-danger'}">${esc(cfg.status)}</span></td>
                      <td class="text-right">
                        <button class="btn btn-secondary btn-xs" onclick="window.HrBiometricUI.openFacilityConfigModal('${esc(b.id)}')" ${!canManage ? 'disabled' : ''}>Configure</button>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- 2. Employee Face Registration & Enrollment Approval Workflow (Section 5) -->
        <div class="content-card" style="margin-bottom: 14px;">
          <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <div class="card-title" style="font-size: 14px; font-weight: 700;">Employee Face Registration, Consent &amp; Approval</div>
              <div style="font-size: 11px; color: var(--text-muted);">Encrypted biometric templates only (AES-256-GCM). Raw facial images are never stored in attendance logs.</div>
            </div>
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Emp Code</th>
                  <th>Employee</th>
                  <th>Facility</th>
                  <th>Consent</th>
                  <th>Quality</th>
                  <th>Template Hash</th>
                  <th>Enrollment Status</th>
                  <th class="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${emps.map(e => {
                  const prof = window.HrEngine.getEmployeeFaceProfile(e.id);
                  return `
                    <tr>
                      <td class="cell-mono font-bold">${esc(e.employee_code)}</td>
                      <td><strong>${esc(e.full_name)}</strong><div style="font-size:10.5px; color:var(--text-muted);">${esc(e.designation || '')}</div></td>
                      <td>${esc(window.HrModule ? window.HrModule.getBranchName(e.plant_id) : e.plant_id)}</td>
                      <td>${prof && prof.consent_accepted ? '<span class="badge badge-success">Accepted</span>' : '<span class="badge badge-subtle">Pending</span>'}</td>
                      <td class="cell-mono">${prof && prof.quality_score ? `${prof.quality_score}%` : '—'}</td>
                      <td class="cell-mono" style="font-size:10.5px;">${prof && prof.template_hash ? `${prof.template_hash.slice(0, 12)}...` : '—'}</td>
                      <td>${this.faceStatusBadge(prof)}</td>
                      <td class="text-right">
                        <div style="display:inline-flex; gap:4px; flex-wrap:wrap; justify-content:flex-end;">
                          <button class="btn btn-primary btn-xs" onclick="window.HrBiometricUI.openFaceEnrollModal('${esc(e.id)}')">${prof ? 'Re-Enroll Face' : 'Enroll Face'}</button>
                          ${prof && prof.status === 'PENDING_APPROVAL' && canManage ? `
                            <button class="btn btn-success btn-xs" onclick="window.HrBiometricUI.decideFaceProfile('${esc(e.id)}', 'ACTIVE')">Approve</button>
                            <button class="btn btn-outline btn-xs" style="color:var(--color-danger);" onclick="window.HrBiometricUI.decideFaceProfile('${esc(e.id)}', 'REJECTED')">Reject</button>
                          ` : ''}
                          ${prof && prof.status === 'ACTIVE' && canManage ? `
                            <button class="btn btn-outline btn-xs" style="color:var(--color-danger);" onclick="window.HrBiometricUI.decideFaceProfile('${esc(e.id)}', 'REVOKED')">Revoke</button>
                          ` : ''}
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- 3. Exception Handling & Attendance Assistance Requests (Section 6) -->
        <div class="content-card" style="margin-bottom: 14px;">
          <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <div class="card-title" style="font-size: 14px; font-weight: 700;">Failed Verification &amp; Attendance Assistance Requests (Manual Exception Workflow)</div>
              <div style="font-size: 11px; color: var(--text-muted);">Employee Raises Request &rarr; Supervisor Verifies Identity &amp; Reason &rarr; Authorized Manager Approves Manual Attendance.</div>
            </div>
            ${actingEmp ? `<button class="btn btn-secondary btn-sm" onclick="window.HrBiometricUI.openAssistanceRequestModal('${esc(actingEmp.id)}', 'PUNCH_IN')">+ Raise Assistance Request</button>` : ''}
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Request ID</th>
                  <th>Employee</th>
                  <th>Date &amp; Type</th>
                  <th>Failure Reason / Remarks</th>
                  <th>Supervisor Verification</th>
                  <th>Status</th>
                  <th class="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                ${assistReqs.length === 0 ? `<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);">No attendance assistance requests recorded.</td></tr>` : assistReqs.map(r => `
                  <tr>
                    <td class="cell-mono" style="font-size:11px;">${esc(r.id)}</td>
                    <td><strong>${esc(r.employee_name)}</strong><div style="font-size:10.5px; color:var(--text-muted);">${esc(r.employee_code)}</div></td>
                    <td><span class="cell-mono">${esc(r.attendance_date)}</span> <span class="badge badge-info">${esc(r.punch_type)}</span></td>
                    <td style="font-size:11.5px;"><span class="badge badge-warning">${esc(r.failure_reason)}</span> ${esc(r.employee_remarks)}</td>
                    <td style="font-size:11.5px;">${r.supervisor_verified_by ? `<strong>${esc(r.supervisor_verified_by)}</strong>: ${esc(r.supervisor_reason)}` : '<span style="color:var(--text-muted);">Pending Supervisor Verify</span>'}</td>
                    <td><span class="badge ${r.status === 'APPROVED' ? 'badge-success' : (r.status === 'REJECTED' ? 'badge-danger' : 'badge-warning')}">${esc(r.status)}</span></td>
                    <td class="text-right">
                      ${r.status === 'PENDING_SUPERVISOR_VERIFY' ? `
                        <button class="btn btn-primary btn-xs" onclick="window.HrBiometricUI.openSupervisorVerifyModal('${esc(r.id)}')">Supervisor Verify</button>
                      ` : (r.status === 'SUPERVISOR_VERIFIED' && canManage ? `
                        <button class="btn btn-success btn-xs" onclick="window.HrBiometricUI.decideAssistanceManager('${esc(r.id)}', 'APPROVED')">Approve Manual</button>
                        <button class="btn btn-outline btn-xs" style="color:var(--color-danger);" onclick="window.HrBiometricUI.decideAssistanceManager('${esc(r.id)}', 'REJECTED')">Reject</button>
                      ` : `<span style="font-size:11px; color:var(--text-muted);">${esc(r.manager_decided_by || '—')}</span>`)}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- 4. Verification & Failed Attempts Audit Log (§9 Transaction Fields) -->
        ${this.renderVerificationLogTable(verifLogs)}
      `;
    },

    renderVerificationLogTable(logs) {
      const list = logs || (window.DB.getAll('hr_verification_logs') || []).slice(0, 25);
      return `
        <div class="content-card" style="margin-top: 14px;">
          <div class="card-header" style="padding: 10px 16px;">
            <div class="card-title" style="font-size: 13.5px; font-weight: 700;">Biometric &amp; Location Verification Audit Trail (Success &amp; Failed Attempts)</div>
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Attendance / Log ID</th>
                  <th>Employee &amp; Facility</th>
                  <th>Punch &amp; Date</th>
                  <th>Server Time</th>
                  <th>GPS &amp; Accuracy</th>
                  <th>Geofence</th>
                  <th>Face / Liveness</th>
                  <th>Verification Ref &amp; Source</th>
                  <th>Status &amp; Remarks</th>
                </tr>
              </thead>
              <tbody>
                ${list.length === 0 ? `<tr><td colspan="9" style="text-align:center; padding:18px; color:var(--text-muted);">No verification attempts logged yet.</td></tr>` : list.map(l => `
                  <tr>
                    <td class="cell-mono" style="font-size:10.5px;">${esc(l.id)}</td>
                    <td style="font-size:11.5px;"><strong>${esc(l.employee_code || l.employee_id)}</strong><div style="font-size:10px; color:var(--text-muted);">${esc(l.facility_id || '—')}</div></td>
                    <td><span class="badge badge-info">${esc(l.punch_type)}</span> <span class="cell-mono" style="font-size:11px;">${esc(l.attendance_date)}</span></td>
                    <td class="cell-mono" style="font-size:10.5px;">${esc(formatTimestampDisplay(l.server_timestamp))}</td>
                    <td class="cell-mono" style="font-size:10.5px;">${l.latitude !== null && l.longitude !== null ? `${Number(l.latitude).toFixed(4)}, ${Number(l.longitude).toFixed(4)} (±${Math.round(l.gps_accuracy || 0)}m)` : '—'}</td>
                    <td><span class="badge ${l.geofence_status === 'VALID' ? 'badge-success' : (l.geofence_status === 'INVALID' ? 'badge-danger' : 'badge-subtle')}">${esc(l.geofence_status)}</span></td>
                    <td style="font-size:11px;">
                      <div>Face: <span class="badge ${l.face_verification === 'SUCCESS' ? 'badge-success' : (l.face_verification === 'FAILED' ? 'badge-danger' : 'badge-subtle')}">${esc(l.face_verification)}</span>${l.face_match_score !== null && l.face_match_score !== undefined ? ` (${l.face_match_score}%)` : ''}</div>
                      <div style="margin-top:2px;">Live: <span class="badge ${l.liveness_status === 'SUCCESS' ? 'badge-success' : (l.liveness_status === 'FAILED' ? 'badge-danger' : 'badge-subtle')}">${esc(l.liveness_status)}</span></div>
                    </td>
                    <td style="font-size:10.5px;"><div class="cell-mono">${esc(l.verification_reference || '—')}</div><div>${esc(l.attendance_source)} &bull; ${esc(l.device_id)}</div></td>
                    <td style="font-size:11px;">
                      <span class="badge ${l.transaction_status === 'SUCCESS' ? 'badge-success' : (l.transaction_status === 'PENDING' ? 'badge-warning' : 'badge-danger')}">${esc(l.transaction_status)}</span>
                      <div style="color:var(--text-muted); font-size:10.5px;">${esc(l.remarks || l.failure_code || '')}</div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    },

    /**
     * Facility Geofence Edit Modal (§4)
     */
    openFacilityConfigModal(facilityId) {
      const cfg = window.HrEngine.getFacilityGeofenceConfig(facilityId);
      window.State.showModal({
        title: `Facility Location &amp; Verification Config: ${esc(cfg.facility_name)}`,
        maxWidth: '580px',
        contentHtml: `
          <form onsubmit="event.preventDefault(); window.HrBiometricUI.submitFacilityConfig('${esc(cfg.facility_id)}')" style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
            <div class="form-group">
              <label class="form-label">Facility Code</label>
              <input type="text" id="fac-cfg-code" class="form-control cell-mono" value="${esc(cfg.facility_code)}" readonly />
            </div>
            <div class="form-group">
              <label class="form-label">Facility Name</label>
              <input type="text" id="fac-cfg-name" class="form-control" value="${esc(cfg.facility_name)}" readonly />
            </div>
            <div class="form-group" style="grid-column: span 2;">
              <label class="form-label">Facility Address</label>
              <input type="text" id="fac-cfg-addr" class="form-control" value="${esc(cfg.address)}" />
            </div>
            <div class="form-group">
              <label class="form-label">GPS Latitude</label>
              <input type="number" step="0.000001" id="fac-cfg-lat" class="form-control cell-mono" value="${cfg.latitude !== null ? cfg.latitude : ''}" placeholder="e.g. 18.651200" />
            </div>
            <div class="form-group">
              <label class="form-label">GPS Longitude</label>
              <input type="number" step="0.000001" id="fac-cfg-lng" class="form-control cell-mono" value="${cfg.longitude !== null ? cfg.longitude : ''}" placeholder="e.g. 73.761400" />
            </div>
            <div style="grid-column: span 2;">
              <button type="button" class="btn btn-outline btn-xs" onclick="window.HrBiometricUI._fillFacilityCurrentGps()">📍 Capture My Current GPS Coordinates</button>
            </div>
            <div class="form-group">
              <label class="form-label">Geofence Radius (Metres)</label>
              <input type="number" id="fac-cfg-radius" class="form-control" value="${cfg.geofence_radius_m}" min="10" max="10000" required />
            </div>
            <div class="form-group">
              <label class="form-label">Max GPS Accuracy Allowed (Metres)</label>
              <input type="number" id="fac-cfg-acc" class="form-control" value="${cfg.max_gps_accuracy_m}" min="10" max="5000" required />
            </div>
            <div class="form-group">
              <label class="form-label">Facility Attendance Status</label>
              <select id="fac-cfg-status" class="form-control">
                <option value="ACTIVE" ${cfg.status === 'ACTIVE' ? 'selected' : ''}>Active</option>
                <option value="INACTIVE" ${cfg.status === 'INACTIVE' ? 'selected' : ''}>Inactive</option>
              </select>
            </div>
            <div style="display:flex; flex-direction:column; gap:6px; justify-content:center; font-size:12px;">
              <label><input type="checkbox" id="fac-cfg-loc" ${cfg.location_validation_enabled ? 'checked' : ''} /> Location Validation Enabled</label>
              <label><input type="checkbox" id="fac-cfg-face" ${cfg.face_validation_enabled ? 'checked' : ''} /> Face Verification Enabled</label>
              <label><input type="checkbox" id="fac-cfg-live" ${cfg.liveness_validation_enabled ? 'checked' : ''} /> Liveness Verification Enabled</label>
            </div>
            <div style="grid-column: span 2; display:flex; justify-content:flex-end; gap:8px; border-top:1px solid var(--border-subtle); padding-top:10px;">
              <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
              <button type="submit" class="btn btn-primary">Save Facility Config</button>
            </div>
          </form>
        `
      });
    },

    async _fillFacilityCurrentGps() {
      const res = await window.HrFaceGeo.captureLocation();
      if (!res.ok) {
        window.State.showToast(res.error, 'error');
        return;
      }
      const latEl = document.getElementById('fac-cfg-lat');
      const lngEl = document.getElementById('fac-cfg-lng');
      if (latEl) latEl.value = res.latitude.toFixed(6);
      if (lngEl) lngEl.value = res.longitude.toFixed(6);
      window.State.showToast(`Captured GPS (${res.latitude.toFixed(5)}, ${res.longitude.toFixed(5)}, ±${res.accuracy}m).`, 'success');
    },

    async submitFacilityConfig(facilityId) {
      try {
        const { user } = window.HrEngine.getActingEmployee();
        await window.DB.saveFacilityGeofenceConfig({
          facility_id: facilityId,
          facility_code: document.getElementById('fac-cfg-code')?.value,
          facility_name: document.getElementById('fac-cfg-name')?.value,
          address: document.getElementById('fac-cfg-addr')?.value,
          latitude: document.getElementById('fac-cfg-lat')?.value,
          longitude: document.getElementById('fac-cfg-lng')?.value,
          geofence_radius_m: Number(document.getElementById('fac-cfg-radius')?.value || 100),
          max_gps_accuracy_m: Number(document.getElementById('fac-cfg-acc')?.value || 300),
          location_validation_enabled: Boolean(document.getElementById('fac-cfg-loc')?.checked),
          face_validation_enabled: Boolean(document.getElementById('fac-cfg-face')?.checked),
          liveness_validation_enabled: Boolean(document.getElementById('fac-cfg-live')?.checked),
          status: document.getElementById('fac-cfg-status')?.value || 'ACTIVE',
          updated_by: (user && (user.full_name || user.username)) || 'HR/Admin'
        });
        window.State.closeModal();
        window.State.showToast('Facility location & biometric verification configuration saved.', 'success');
        if (window.HrModule) window.HrModule.refreshBody();
        if (window.UserManagementModule && typeof window.UserManagementModule.renderUsers === 'function') window.UserManagementModule.renderUsers();
      } catch (err) {
        window.State.showToast(err.message, 'error');
      }
    },

    /**
     * SECTION 5: Employee Face Registration & Biometric Consent Wizard
     */
    openFaceEnrollModal(empId) {
      this.stopStreams();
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
            plant_id: u.plant_id || 'PLANT-01'
          };
          window.DB.upsert('hr_employees', emp);
        }
      }
      if (!emp) return;
      const pol = window.HrEngine.getPolicy();

      window.State.showModal({
        title: `Face Registration &amp; Consent: ${esc(emp.full_name)} (${esc(emp.employee_code)})`,
        maxWidth: '640px',
        contentHtml: `
          <div style="font-size:12px; display:flex; flex-direction:column; gap:12px;">
            <div style="padding:10px 12px; border-radius:6px; background:rgba(59,130,246,0.08); border:1px solid rgba(59,130,246,0.28);">
              <strong>Step 1 &amp; 2: Employee Biometric Consent Notice</strong>
              <p style="margin:6px 0; color:var(--text-secondary); line-height:1.45;">
                ${esc(pol.biometric_consent_notice || 'Facial landmarks are converted into an encrypted biometric template solely for attendance verification. Retention: ' + (pol.biometric_retention_years || 3) + ' years. Raw photos are never saved in attendance transactions.')}
              </p>
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-weight:600;">
                <input type="checkbox" id="enroll-consent-chk" onchange="window.HrBiometricUI._onEnrollConsentToggle(this.checked)" />
                I explain/accept biometric consent for face enrollment and privacy notice.
              </label>
            </div>

            <div id="enroll-camera-box" style="display:none; grid-template-columns:1.2fr 1fr; gap:12px; align-items:start;">
              <div style="position:relative; background:#0f172a; border-radius:8px; overflow:hidden; border:1px solid var(--border-subtle); aspect-ratio:4 / 3;">
                <video id="hr-bio-video" autoplay playsinline muted style="width:100%; height:100%; object-fit:cover; transform:scaleX(-1);"></video>
                <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; pointer-events:none;">
                  <div style="width:145px; height:188px; border:2px dashed rgba(56,189,248,0.85); border-radius:50%;"></div>
                </div>
                <div id="enroll-quality-pill" style="position:absolute; bottom:8px; left:8px; right:8px; background:rgba(15,23,42,0.84); color:#f8fafc; font-size:11px; padding:4px 8px; border-radius:4px; text-align:center;">
                  Position a single face clearly inside the guide oval.
                </div>
              </div>
              <div style="display:flex; flex-direction:column; gap:8px;">
                <div style="padding:10px; border:1px solid var(--border-subtle); border-radius:6px;">
                  <div><strong>Step 3:</strong> Capture Front Face</div>
                  <div><strong>Step 4:</strong> Validate Quality &amp; Single Face</div>
                  <div><strong>Step 5:</strong> Generate Encrypted AES-256-GCM Template</div>
                  <div><strong>Step 6:</strong> Queue for HR/Admin Approval</div>
                </div>
                <button id="btn-submit-face-enroll" class="btn btn-primary" onclick="window.HrBiometricUI._captureAndSaveEnrollment('${esc(emp.id)}')">
                  Capture &amp; Create Biometric Profile
                </button>
              </div>
            </div>

            <div style="display:flex; justify-content:flex-end; gap:8px; border-top:1px solid var(--border-subtle); padding-top:10px;">
              <button class="btn btn-secondary" onclick="window.HrBiometricUI.closeModalClean()">Close</button>
            </div>
          </div>
        `
      });
    },

    async _onEnrollConsentToggle(accepted) {
      const box = document.getElementById('enroll-camera-box');
      if (!box) return;
      if (!accepted) {
        box.style.display = 'none';
        this.stopStreams();
        return;
      }
      box.style.display = 'grid';
      const videoEl = document.getElementById('hr-bio-video');
      const pill = document.getElementById('enroll-quality-pill');
      const camRes = await window.HrFaceGeo.openFrontCamera(videoEl);
      if (!camRes.ok) {
        if (pill) pill.textContent = camRes.error;
        window.State.showToast(camRes.error, 'error');
        return;
      }
      this._activeCameraStream = camRes.stream;

      // Start live preview quality tracker
      if (this._enrollPreviewInterval) clearInterval(this._enrollPreviewInterval);
      this._enrollPreviewInterval = setInterval(async () => {
        if (!videoEl || videoEl.readyState < 2 || !document.getElementById('enroll-quality-pill')) return;
        try {
          const res = await window.HrFaceGeo.analyzeVideoFrame(videoEl);
          const p = document.getElementById('enroll-quality-pill');
          if (!p) return;
          if (res.ok) {
            p.innerHTML = `<span style="color:#4ade80; font-weight:700;">✓ Single Face Detected (Quality ${res.qualityScore}%)</span>`;
          } else if (res.faceCount > 1) {
            p.innerHTML = `<span style="color:#f87171;">⚠️ ${res.error}</span>`;
          } else {
            p.innerHTML = `<span style="color:#94a3b8;">${res.error || 'Center your face inside the guide oval'}</span>`;
          }
        } catch (_) {}
      }, 450);
    },

    async _captureAndSaveEnrollment(empId) {
      if (this._enrollPreviewInterval) {
        clearInterval(this._enrollPreviewInterval);
        this._enrollPreviewInterval = null;
      }
      const consent = document.getElementById('enroll-consent-chk')?.checked;
      const videoEl = document.getElementById('hr-bio-video');
      const pill = document.getElementById('enroll-quality-pill');
      const btn = document.getElementById('btn-submit-face-enroll');
      if (!consent) {
        window.State.showToast('Please accept the biometric processing consent checkbox first.', 'error');
        return;
      }
      if (!videoEl) return;
      if (btn) { btn.disabled = true; btn.textContent = 'Validating Face & Generating Template...'; }

      try {
        const cap = await window.HrFaceGeo.runLivenessAndCapture(videoEl, {
          frames: 4,
          intervalMs: 140,
          onProgress: (s, t, r) => {
            if (pill) pill.textContent = `Checking face quality (${s}/${t}): ${r.qualityScore}%`;
          }
        });
        if (!cap.ok) {
          if (pill) pill.textContent = cap.error;
          window.State.showToast(cap.error, 'error');
          if (btn) { btn.disabled = false; btn.textContent = 'Retry Capture & Enroll'; }
          return;
        }
        const { user } = window.HrEngine.getActingEmployee();
        await window.DB.enrollFaceProfile({
          employee_id: empId,
          consent_accepted: true,
          consent_version: 'v1.0',
          faces_detected: cap.faceCount,
          quality_score: cap.qualityScore,
          liveness_passed: cap.livenessPassed,
          liveness_score: cap.livenessScore,
          descriptor: cap.descriptor,
          enrolled_by: (user && (user.full_name || user.username)) || 'HR/Admin'
        });
        this.closeModalClean();
        window.State.showToast('Face biometric template encrypted and submitted for HR/Admin approval.', 'success');
        if (window.HrModule) window.HrModule.refreshBody();
        if (window.UserManagementModule && typeof window.UserManagementModule.renderUsers === 'function') window.UserManagementModule.renderUsers();
      } catch (err) {
        if (pill) pill.textContent = err.message;
        window.State.showToast(err.message, 'error');
        if (btn) { btn.disabled = false; btn.textContent = 'Retry Capture & Enroll'; }
      }
    },

    async decideFaceProfile(empId, status, explicitRemarks = '') {
      const cleanRemarks = String(explicitRemarks || '').trim();
      if ((status === 'REJECTED' || status === 'REVOKED') && !cleanRemarks && window.HrModule && typeof window.HrModule.promptRejectReason === 'function') {
        const emp = window.DB.getById('hr_employees', empId);
        window.HrModule.promptRejectReason({
          title: `${status === 'REVOKED' ? 'Revoke' : 'Reject'} Face Biometric Enrollment`,
          summaryHtml: emp ? `Employee: <strong>${esc(emp.full_name)}</strong> (${esc(emp.employee_code)})` : '',
          onConfirm: (reason) => this.decideFaceProfile(empId, status, reason)
        });
        return;
      }
      try {
        const { user } = window.HrEngine.getActingEmployee();
        await window.DB.decideFaceProfile({
          employee_id: empId,
          status,
          remarks: cleanRemarks || undefined,
          approved_by: (user && (user.full_name || user.username)) || 'HR/Admin'
        });
        window.State.showToast(`Employee biometric profile updated to ${status}.`, 'success');
        if (window.HrModule) window.HrModule.refreshBody();
        if (window.UserManagementModule && typeof window.UserManagementModule.renderUsers === 'function') window.UserManagementModule.renderUsers();
      } catch (err) {
        window.State.showToast(err.message, 'error');
      }
    },

    /**
     * SECTION 6: Exception Handling — Attendance Assistance Requests
     */
    openAssistanceRequestModal(empId = '', defaultPunchType = 'PUNCH_IN', defaultFailureCode = 'TECHNICAL_ISSUE') {
      this.stopStreams();
      const emps = (window.DB.getAll('hr_employees') || []).filter(e => e.status === 'Active' || e.status === 'On Notice');
      const { emp: acting } = window.HrEngine.getActingEmployee();
      const targetEmpId = empId || (acting && acting.id) || (emps[0] && emps[0].id) || '';
      const now = window.HrEngine.getServerNow();

      window.State.showModal({
        title: 'Raise Attendance Assistance Request (Exception Process)',
        maxWidth: '500px',
        contentHtml: `
          <form onsubmit="event.preventDefault(); window.HrBiometricUI._submitAssistanceRaise()" style="display:flex; flex-direction:column; gap:10px; font-size:12.5px;">
            <div style="padding:8px 10px; border-radius:6px; background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.28); font-size:11.5px;">
              This submits an alternative request to your Supervisor &amp; Manager. Manual overrides never silently bypass verification and are fully audited.
              <div style="margin-top:4px; color:var(--text-secondary);">System Date &amp; Time: <strong class="cell-mono">${esc(now.localDateTime12h || formatTimestampDisplay(now.iso))}</strong></div>
            </div>
            <div class="form-group">
              <label class="form-label">Employee <span style="color: #ef4444; font-weight: 700;">*</span></label>
              <select id="ast-emp" class="form-control">
                ${emps.map(e => `<option value="${esc(e.id)}" ${e.id === targetEmpId ? 'selected' : ''}>${esc(e.full_name)} (${esc(e.employee_code)})</option>`).join('')}
              </select>
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
              <div class="form-group">
                <label class="form-label">Punch Type <span style="color: #ef4444; font-weight: 700;">*</span></label>
                <select id="ast-type" class="form-control">
                  <option value="PUNCH_IN" ${defaultPunchType === 'PUNCH_IN' ? 'selected' : ''}>Punch In</option>
                  <option value="PUNCH_OUT" ${defaultPunchType === 'PUNCH_OUT' ? 'selected' : ''}>Punch Out</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Failure / Exception Reason <span style="color: #ef4444; font-weight: 700;">*</span></label>
                <select id="ast-reason" class="form-control">
                  <option value="NOT_ENROLLED" ${defaultFailureCode === 'NOT_ENROLLED' ? 'selected' : ''}>Face Not Enrolled</option>
                  <option value="CAMERA_UNAVAILABLE" ${['CAMERA_UNAVAILABLE', 'CAMERA_PERMISSION_DENIED', 'CAMERA_OR_FACE_ISSUE'].includes(defaultFailureCode) ? 'selected' : ''}>Camera Unavailable / Denied</option>
                  <option value="FACE_MISMATCH" ${defaultFailureCode === 'FACE_MISMATCH' ? 'selected' : ''}>Recognition Mismatch / Retries Exhausted</option>
                  <option value="GPS_UNAVAILABLE" ${['GPS_UNAVAILABLE', 'GPS_PERMISSION_DENIED', 'GPS_ACCURACY_INSUFFICIENT'].includes(defaultFailureCode) ? 'selected' : ''}>GPS Signal / Accuracy Issue</option>
                  <option value="OUTSIDE_GEOFENCE" ${defaultFailureCode === 'OUTSIDE_GEOFENCE' ? 'selected' : ''}>On-Site / Outside Geofence Exception</option>
                  <option value="TECHNICAL_ISSUE" ${defaultFailureCode === 'TECHNICAL_ISSUE' ? 'selected' : ''}>Technical / Device Issue</option>
                </select>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Employee Explanation / Notes <span style="color: #ef4444; font-weight: 700;">*</span></label>
              <textarea id="ast-notes" class="form-control" rows="2" required placeholder="Describe verification issue or location context..."></textarea>
            </div>
            <div style="display:flex; justify-content:flex-end; gap:8px;">
              <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
              <button type="submit" class="btn btn-primary">Submit Assistance Request</button>
            </div>
          </form>
        `
      });
    },

    async _submitAssistanceRaise() {
      try {
        const empId = document.getElementById('ast-emp')?.value;
        const emp = window.DB.getById('hr_employees', empId);
        await window.DB.submitAssistanceAction({
          action: 'RAISE',
          employee_id: empId,
          facility_id: (emp && emp.plant_id) || 'PLANT-01',
          punch_type: document.getElementById('ast-type')?.value || 'PUNCH_IN',
          failure_reason: document.getElementById('ast-reason')?.value || 'TECHNICAL_ISSUE',
          employee_remarks: document.getElementById('ast-notes')?.value.trim() || '',
          attendance_date: window.HrEngine.getServerNow().dateStr
        });
        window.State.closeModal();
        window.State.showToast('Attendance Assistance Request sent to Supervisor for identity verification.', 'success');
        if (window.HrModule) window.HrModule.refreshBody();
        if (window.UserManagementModule && typeof window.UserManagementModule.renderUsers === 'function') window.UserManagementModule.renderUsers();
      } catch (err) {
        window.State.showToast(err.message, 'error');
      }
    },

    openSupervisorVerifyModal(reqId) {
      const rec = window.DB.getById('hr_assistance_requests', reqId);
      if (!rec) return;
      window.State.showModal({
        title: `Supervisor Identity Verification (${esc(rec.id)})`,
        maxWidth: '480px',
        contentHtml: `
          <form onsubmit="event.preventDefault(); window.HrBiometricUI._submitSupervisorVerify('${esc(rec.id)}')" style="display:flex; flex-direction:column; gap:10px; font-size:12.5px;">
            <div>Employee: <strong>${esc(rec.employee_name)}</strong> (${esc(rec.employee_code)}) &bull; ${esc(rec.attendance_date)} (${esc(rec.punch_type)})</div>
            <div>Exception: <span class="badge badge-warning">${esc(rec.failure_reason)}</span> ${esc(rec.employee_remarks)}</div>
            <label style="display:flex; align-items:center; gap:8px; font-weight:600; cursor:pointer;">
              <input type="checkbox" id="sup-id-verified" required />
              I have physically verified this employee's identity at the facility.
            </label>
            <div class="form-group">
              <label class="form-label">Supervisor Verification Reason <span style="color: #ef4444; font-weight: 700;">*</span></label>
              <textarea id="sup-verify-reason" class="form-control" rows="2" required placeholder="e.g. Verified employee physically at Ravet service bay; phone camera lens damaged."></textarea>
            </div>
            <div style="display:flex; justify-content:flex-end; gap:8px;">
              <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
              <button type="submit" class="btn btn-primary">Submit Verification to Manager</button>
            </div>
          </form>
        `
      });
    },

    async _submitSupervisorVerify(reqId) {
      try {
        const { user, emp } = window.HrEngine.getActingEmployee();
        await window.DB.submitAssistanceAction({
          action: 'SUPERVISOR_VERIFY',
          id: reqId,
          identity_verified: Boolean(document.getElementById('sup-id-verified')?.checked),
          supervisor_name: (user && (user.full_name || user.username)) || 'Supervisor',
          supervisor_employee_id: emp ? emp.id : '',
          supervisor_reason: document.getElementById('sup-verify-reason')?.value.trim() || ''
        });
        window.State.closeModal();
        window.State.showToast('Supervisor identity verification recorded. Awaiting Authorized Manager approval.', 'success');
        if (window.HrModule) window.HrModule.refreshBody();
        if (window.UserManagementModule && typeof window.UserManagementModule.renderUsers === 'function') window.UserManagementModule.renderUsers();
      } catch (err) {
        window.State.showToast(err.message, 'error');
      }
    },

    async decideAssistanceManager(reqId, decision, explicitRemarks = '') {
      const cleanRemarks = String(explicitRemarks || '').trim();
      if (decision === 'REJECTED' && !cleanRemarks && window.HrModule && typeof window.HrModule.promptRejectReason === 'function') {
        const rec = window.DB.getById('hr_assistance_requests', reqId);
        window.HrModule.promptRejectReason({
          title: `Reject Attendance Assistance Request (${esc(reqId)})`,
          summaryHtml: rec ? `Employee: <strong>${esc(rec.employee_name)}</strong> (${esc(rec.employee_code)}) &bull; Date: <span class="cell-mono">${esc(rec.attendance_date)}</span>` : '',
          onConfirm: (reason) => this.decideAssistanceManager(reqId, decision, reason)
        });
        return;
      }
      try {
        const { user, emp } = window.HrEngine.getActingEmployee();
        const res = await window.DB.submitAssistanceAction({
          action: 'MANAGER_DECIDE',
          id: reqId,
          decision,
          manager_name: (user && (user.full_name || user.username)) || 'Manager',
          manager_employee_id: emp ? emp.id : '',
          manager_remarks: cleanRemarks || `Manager ${decision.toLowerCase()} via Biometric Exceptions Queue`
        });
        if (res && res.request && res.request.employee_id) {
          window.HrEngine.recomputeDailyAttendance(res.request.employee_id, res.request.attendance_date);
        }
        window.State.showToast(`Manual attendance request ${decision.toLowerCase()} and logged in audit trail.`, 'success');
        if (window.HrModule) window.HrModule.refreshBody();
        if (window.UserManagementModule && typeof window.UserManagementModule.renderUsers === 'function') window.UserManagementModule.renderUsers();
      } catch (err) {
        window.State.showToast(err.message, 'error');
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.HrBiometricUI = HrBiometricUI;
  }
})();

