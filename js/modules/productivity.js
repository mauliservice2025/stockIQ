/* ==========================================================================
   ENTERPRISE ISCM - GARAGE STAFF PRODUCTIVITY & INCENTIVE FRAMEWORK
   Connects Face Attendance (hours worked) with Job Card Operations (output & quality)
   ========================================================================== */

window.ProductivityModule = {
  preset: 'THIS_MONTH', // TODAY | YESTERDAY | THIS_WEEK | THIS_MONTH | CUSTOM
  fromDate: '',
  toDate: '',
  facilityFilter: 'ALL',
  data: null,
  records: null,

  async fetchDashboard() {
    try {
      const qs = new URLSearchParams({
        preset: this.preset,
        facility_id: this.facilityFilter
      });
      if (this.preset === 'CUSTOM' && this.fromDate && this.toDate) {
        qs.set('from', this.fromDate);
        qs.set('to', this.toDate);
      }
      const res = await fetch(`/api/productivity/dashboard?${qs.toString()}`);
      if (res.ok) this.data = await res.json();
    } catch (e) {
      console.warn('[ProductivityModule] fetchDashboard error:', e);
    }
  },

  async render(container) {
    if (container) this.container = container;
    const target = this.container || document.getElementById('view-container') || document.getElementById('main-content');
    if (!target) return;

    await this.fetchDashboard();
    const d = this.data || { period: { from: '', to: '', preset: this.preset }, mechanics: [], helpers: [], riders: [], managers: [] };
    const plants = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('plants') || []) : [];

    const scoreBadge = (s) => {
      const cls = s >= 90 ? 'badge-success' : (s >= 75 ? 'badge-info' : (s >= 60 ? 'badge-warning' : 'badge-danger'));
      return `<span class="badge ${cls}" style="font-size:11px; font-weight:800; padding:3px 8px;">${s}/100</span>`;
    };

    const presetBtn = (key, label) => {
      const act = this.preset === key;
      return `<button type="button" class="btn btn-xs ${act ? 'btn-primary' : 'btn-secondary'}" onclick="window.ProductivityModule.setPreset('${key}')">${label}</button>`;
    };

    target.innerHTML = `
      <div class="content-card" style="padding: 14px 18px;">
        <!-- Header & Actions -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-bottom:1px solid var(--border-subtle); padding-bottom:10px; margin-bottom:12px;">
          <div>
            <div style="font-size:16px; font-weight:800; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
              <span>📊 Garage Staff Productivity &amp; Incentive Framework</span>
              <span class="badge badge-info" style="font-size:10px;">Face Attendance × Job Card Output</span>
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
              Period: <strong>${d.period.from}</strong> to <strong>${d.period.to}</strong> &bull; Weighted 0–100 Scorecards with Anti-Gaming Safeguards
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.ProductivityModule.showLogLaborModal()">🔧 Log Labor Line</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.ProductivityModule.showLogWashModal()">🚿 Wash &amp; QC</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.ProductivityModule.showLogPickupDropModal()">🛵 Pickup / Drop</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.ProductivityModule.showTargetsModal()">🎯 Targets</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.ProductivityModule.exportCsv()">📥 Export CSV</button>
          </div>
        </div>

        <!-- Filters Bar -->
        <div class="toolbar" style="padding:8px 12px; background:rgba(255,255,255,0.02); border:1px solid var(--border-subtle); border-radius:6px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            ${presetBtn('TODAY', 'Today')}
            ${presetBtn('YESTERDAY', 'Yesterday')}
            ${presetBtn('THIS_WEEK', 'This Week')}
            ${presetBtn('THIS_MONTH', 'This Month')}
            ${presetBtn('CUSTOM', 'Custom Range')}
            ${this.preset === 'CUSTOM' ? `
              <input type="date" id="prod-from" class="form-control form-control-sm" style="width:130px; height:28px;" value="${this.fromDate || d.period.from}" onchange="window.ProductivityModule.fromDate=this.value" />
              <input type="date" id="prod-to" class="form-control form-control-sm" style="width:130px; height:28px;" value="${this.toDate || d.period.to}" onchange="window.ProductivityModule.toDate=this.value" />
              <button type="button" class="btn btn-primary btn-xs" onclick="window.ProductivityModule.render()">Apply</button>
            ` : ''}
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <select class="form-control form-control-sm" style="width:auto; min-width:170px; height:28px;" onchange="window.ProductivityModule.facilityFilter=this.value; window.ProductivityModule.render();">
              <option value="ALL" ${this.facilityFilter === 'ALL' ? 'selected' : ''}>All Branches</option>
              ${plants.length > 0 ? plants.map(p => `<option value="${p.id}" ${this.facilityFilter === p.id ? 'selected' : ''}>${p.name || p.code}</option>`).join('') : `
                <option value="PLANT-01" ${this.facilityFilter === 'PLANT-01' ? 'selected' : ''}>Mauli Service Center - I</option>
                <option value="PLANT-02" ${this.facilityFilter === 'PLANT-02' ? 'selected' : ''}>Mauli Service Center - II</option>
              `}
            </select>
          </div>
        </div>

        <!-- 1. MECHANICS LEADERBOARD -->
        <div style="margin-bottom:18px;">
          <div style="font-size:13px; font-weight:800; color:var(--primary-300); margin-bottom:6px;">
            🔧 MECHANICS — Output (40% Labor/Hr, 20% TAT) &amp; Quality (30% Rework, 10% Attendance)
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Mechanic Name</th>
                  <th class="text-right">Punched Hrs</th>
                  <th class="text-right">Bikes Done</th>
                  <th class="text-right">Labor Billed</th>
                  <th class="text-right">Labor / Hr</th>
                  <th class="text-right">Avg TAT</th>
                  <th class="text-right">Rework %</th>
                  <th class="text-center">Score</th>
                  <th>Incentive &amp; Safeguard Gate</th>
                </tr>
              </thead>
              <tbody>
                ${d.mechanics.length === 0 ? `<tr><td colspan="9" style="text-align:center; padding:18px; color:var(--text-muted);">No mechanic labor lines in selected period.</td></tr>` : d.mechanics.map(m => `
                  <tr>
                    <td><strong>${m.name}</strong><div style="font-size:10px; color:var(--text-muted);">${m.employee_id} &bull; ★ ${m.avg_rating}</div></td>
                    <td class="cell-num">${m.punched_hrs} hrs</td>
                    <td class="cell-num font-bold">${m.bikes_done}</td>
                    <td class="cell-num font-bold">₹${Number(m.labor_billed).toLocaleString('en-IN')}</td>
                    <td class="cell-num font-bold" style="color:#10b981;">₹${m.labor_per_hour}/hr</td>
                    <td class="cell-num">${m.avg_tat_mins} mins</td>
                    <td class="cell-num" style="color:${m.rework_pct >= 2 ? '#ef4444' : '#10b981'}; font-weight:700;">${m.rework_pct}%</td>
                    <td class="text-center">${scoreBadge(m.score)}</td>
                    <td>
                      <div style="font-weight:700; color:${m.safeguard_passed ? '#10b981' : '#ef4444'}; font-size:11.5px;">₹${m.incentive_amount.toLocaleString('en-IN')}</div>
                      <div style="font-size:10px; color:var(--text-muted);">${m.safeguard_reason}${m.anti_gaming_flag ? ' • ⚠️ Low Output/Hr' : ''}</div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- 2. HELPERS / WASHERS LEADERBOARD -->
        <div style="margin-bottom:18px;">
          <div style="font-size:13px; font-weight:800; color:#06b6d4; margin-bottom:6px;">
            🚿 HELPERS / WASHERS — Wash Output (35%), QC Rejection % (30%), Avg Wash Time (25%), Attendance (10%)
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Helper / Washer</th>
                  <th class="text-right">Punched Hrs</th>
                  <th class="text-right">Bikes Washed</th>
                  <th class="text-right">Avg Wash Time</th>
                  <th class="text-right">QC Reject %</th>
                  <th class="text-center">Score</th>
                  <th>Incentive (₹5/bike &gt; 100 &amp; QC &lt; 5%)</th>
                </tr>
              </thead>
              <tbody>
                ${d.helpers.length === 0 ? `<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);">No wash bay logs in selected period.</td></tr>` : d.helpers.map(h => `
                  <tr>
                    <td><strong>${h.name}</strong><div style="font-size:10px; color:var(--text-muted);">${h.employee_id} (${h.total_attempts} attempts)</div></td>
                    <td class="cell-num">${h.punched_hrs} hrs</td>
                    <td class="cell-num font-bold">${h.bikes_washed}</td>
                    <td class="cell-num">${h.avg_wash_mins} mins</td>
                    <td class="cell-num" style="color:${h.qc_reject_pct >= 5 ? '#ef4444' : '#10b981'}; font-weight:700;">${h.qc_reject_pct}%</td>
                    <td class="text-center">${scoreBadge(h.score)}</td>
                    <td>
                      <div style="font-weight:700; color:${h.safeguard_passed ? '#10b981' : '#ef4444'}; font-size:11.5px;">₹${h.incentive_amount.toLocaleString('en-IN')}</div>
                      <div style="font-size:10px; color:var(--text-muted);">${h.safeguard_reason}</div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- 3. PICKUP & DROP RIDERS LEADERBOARD -->
        <div style="margin-bottom:18px;">
          <div style="font-size:13px; font-weight:800; color:#f59e0b; margin-bottom:6px;">
            🛵 PICKUP &amp; DROP RIDERS — On-Time % (35%), Cash Variance (25%), Verified Rating (25%), Trips (15%)
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Rider Name</th>
                  <th class="text-right">Trips Done</th>
                  <th class="text-right">On-Time %</th>
                  <th class="text-right">Cash Collected</th>
                  <th class="text-right">Cash Variance</th>
                  <th class="text-center">Verified Rating</th>
                  <th class="text-center">Score</th>
                  <th>Incentive (₹20 / 5★ Trip &amp; ₹0 Variance)</th>
                </tr>
              </thead>
              <tbody>
                ${d.riders.length === 0 ? `<tr><td colspan="8" style="text-align:center; padding:18px; color:var(--text-muted);">No pickup/drop trips in selected period.</td></tr>` : d.riders.map(r => `
                  <tr>
                    <td><strong>${r.name}</strong><div style="font-size:10px; color:var(--text-muted);">${r.employee_id}</div></td>
                    <td class="cell-num font-bold">${r.trips_done}</td>
                    <td class="cell-num font-bold">${r.on_time_pct}%</td>
                    <td class="cell-num">₹${Number(r.cash_collected).toLocaleString('en-IN')}</td>
                    <td class="cell-num font-bold" style="color:${Math.abs(r.cash_variance) > 0.01 ? '#ef4444' : '#10b981'};">₹${Number(r.cash_variance).toLocaleString('en-IN')}</td>
                    <td class="text-center">★ ${r.avg_rating} (${r.five_star_verified}× 5★)</td>
                    <td class="text-center">${scoreBadge(r.score)}</td>
                    <td>
                      <div style="font-weight:700; color:${r.safeguard_passed ? '#10b981' : '#ef4444'}; font-size:11.5px;">₹${r.incentive_amount.toLocaleString('en-IN')}</div>
                      <div style="font-size:10px; color:${r.safeguard_passed ? 'var(--text-muted)' : '#ef4444'};">${r.safeguard_reason}</div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- 4. BRANCH MANAGER / SERVICE ADVISOR SCORECARD -->
        <div>
          <div style="font-size:13px; font-weight:800; color:#a855f7; margin-bottom:6px;">
            👔 BRANCH MANAGER / SERVICE ADVISOR — Target (35%), Ticket Size (20%), Discount Leakage (15%), Retention (15%), Estimate Accuracy (15%)
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Branch</th>
                  <th class="text-right">Target (₹)</th>
                  <th class="text-right">Achieved (₹)</th>
                  <th class="text-right">Avg Ticket Size</th>
                  <th class="text-right">Discount Leakage</th>
                  <th class="text-right">Est. Accuracy</th>
                  <th class="text-right">Retention %</th>
                  <th class="text-center">Score</th>
                  <th>1% Commission Gate</th>
                </tr>
              </thead>
              <tbody>
                ${d.managers.map(b => `
                  <tr>
                    <td><strong>${b.branch_name}</strong><div style="font-size:10px; color:var(--text-muted);">${b.facility_id}</div></td>
                    <td class="cell-num">₹${Number(b.revenue_target).toLocaleString('en-IN')}</td>
                    <td class="cell-num font-bold">₹${Number(b.achieved_revenue).toLocaleString('en-IN')} <span style="font-size:10px; color:var(--text-muted);">(${b.target_pct}%)</span></td>
                    <td class="cell-num">₹${Number(b.avg_ticket_size).toLocaleString('en-IN')}</td>
                    <td class="cell-num" style="color:${b.discount_leakage_pct >= 3 ? '#ef4444' : '#10b981'}; font-weight:700;">${b.discount_leakage_pct}%</td>
                    <td class="cell-num">${b.estimate_accuracy_pct}%</td>
                    <td class="cell-num">${b.retention_pct}%</td>
                    <td class="text-center">${scoreBadge(b.score)}</td>
                    <td style="font-weight:700; color:${b.safeguard_passed ? '#10b981' : 'var(--text-muted)'};">₹${b.incentive_amount.toLocaleString('en-IN')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  },

  setPreset(p) {
    this.preset = p;
    if (p !== 'CUSTOM') this.render();
    else this.render();
  },

  showLogLaborModal() {
    window.State.showModal({
      title: '🔧 Log Mechanic Labor Line',
      maxWidth: '560px',
      contentHtml: `
        <form onsubmit="window.ProductivityModule.submitLaborLine(event)">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:10px;">
            <div>
              <label class="form-label" style="font-size:12px;">Job Card # *</label>
              <input type="text" id="lbr-jc" class="form-control cell-mono" placeholder="JC/MSC1/2026/000015" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Branch *</label>
              <select id="lbr-fac" class="form-control">
                <option value="PLANT-01">Mauli Service Center - I</option>
                <option value="PLANT-02">Mauli Service Center - II</option>
              </select>
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Mechanic ID *</label>
              <input type="text" id="lbr-mech-id" class="form-control cell-mono" value="EMP-1004" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Mechanic Name *</label>
              <input type="text" id="lbr-mech-name" class="form-control" value="Suresh Patil" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Labor Item *</label>
              <input type="text" id="lbr-item" class="form-control" placeholder="General Service & Oil Change" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Labor Amount (₹) *</label>
              <input type="number" id="lbr-amt" class="form-control" value="650" min="0" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Standard Mins</label>
              <input type="number" id="lbr-std" class="form-control" value="60" min="5" />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Actual Time (Mins)</label>
              <input type="number" id="lbr-act" class="form-control" value="55" min="5" />
            </div>
          </div>
          <label style="display:flex; align-items:center; gap:6px; font-size:12px; margin-bottom:12px;">
            <input type="checkbox" id="lbr-rework" /> Manager Confirmed Repeat Rework (within 14 days for same issue)
          </label>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Labor Line</button>
          </div>
        </form>
      `
    });
  },

  async submitLaborLine(e) {
    e.preventDefault();
    const res = await fetch('/api/productivity/labor-lines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job_card_id: document.getElementById('lbr-jc').value.trim(),
        facility_id: document.getElementById('lbr-fac').value,
        mechanic_id: document.getElementById('lbr-mech-id').value.trim(),
        mechanic_name: document.getElementById('lbr-mech-name').value.trim(),
        labor_item: document.getElementById('lbr-item').value.trim(),
        amount: Number(document.getElementById('lbr-amt').value || 0),
        standard_mins: Number(document.getElementById('lbr-std').value || 60),
        actual_mins: Number(document.getElementById('lbr-act').value || 60),
        is_rework: document.getElementById('lbr-rework').checked,
        rework_confirmed: document.getElementById('lbr-rework').checked
      })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.closeModal();
    window.State.showToast(d.message, 'success');
    this.render();
  },

  showLogWashModal() {
    window.State.showModal({
      title: '🚿 Log Wash Bay Attempt & QC Result',
      maxWidth: '520px',
      contentHtml: `
        <form onsubmit="window.ProductivityModule.submitWash(event)">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;">
            <div>
              <label class="form-label" style="font-size:12px;">Job Card # *</label>
              <input type="text" id="wsh-jc" class="form-control cell-mono" placeholder="JC/MSC1/2026/000015" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Helper / Washer ID *</label>
              <input type="text" id="wsh-id" class="form-control cell-mono" value="EMP-W01" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Helper Name *</label>
              <input type="text" id="wsh-name" class="form-control" value="Ganesh Kamble" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Wash Duration (Mins)</label>
              <input type="number" id="wsh-mins" class="form-control" value="18" min="1" />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">QC Result</label>
              <select id="wsh-qc" class="form-control">
                <option value="PASSED">PASSED</option>
                <option value="REJECTED">REJECTED (Triggers Re-Wash)</option>
              </select>
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Branch</label>
              <select id="wsh-fac" class="form-control">
                <option value="PLANT-01">Mauli Service Center - I</option>
                <option value="PLANT-02">Mauli Service Center - II</option>
              </select>
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Wash Attempt</button>
          </div>
        </form>
      `
    });
  },

  async submitWash(e) {
    e.preventDefault();
    const res = await fetch('/api/productivity/wash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job_card_id: document.getElementById('wsh-jc').value.trim(),
        facility_id: document.getElementById('wsh-fac').value,
        washer_id: document.getElementById('wsh-id').value.trim(),
        washer_name: document.getElementById('wsh-name').value.trim(),
        wash_minutes: Number(document.getElementById('wsh-mins').value || 18),
        qc_result: document.getElementById('wsh-qc').value
      })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.closeModal();
    window.State.showToast(d.message, 'success');
    this.render();
  },

  showLogPickupDropModal() {
    window.State.showModal({
      title: '🛵 Log Pickup / Drop Trip & Cash Handover',
      maxWidth: '560px',
      contentHtml: `
        <form onsubmit="window.ProductivityModule.submitPickupDrop(event)">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;">
            <div>
              <label class="form-label" style="font-size:12px;">Job Card # *</label>
              <input type="text" id="pd-jc" class="form-control cell-mono" placeholder="JC/MSC1/2026/000015" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Task Type</label>
              <select id="pd-type" class="form-control">
                <option value="PICKUP">PICKUP</option>
                <option value="DROP" selected>DROP</option>
                <option value="PART_RUN">PART_RUN</option>
              </select>
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Rider ID *</label>
              <input type="text" id="pd-id" class="form-control cell-mono" value="EMP-D01" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Rider Name *</label>
              <input type="text" id="pd-name" class="form-control" value="Rahul Jadhav" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Cash Collected (₹)</label>
              <input type="number" id="pd-coll" class="form-control" value="1500" min="0" />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Cash Deposited at Counter (₹)</label>
              <input type="number" id="pd-dep" class="form-control" value="1500" min="0" />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Delay vs Slot (Mins)</label>
              <input type="number" id="pd-delay" class="form-control" value="0" />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Verified Customer Rating (1–5)</label>
              <input type="number" id="pd-rating" class="form-control" value="5" min="1" max="5" />
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Trip</button>
          </div>
        </form>
      `
    });
  },

  async submitPickupDrop(e) {
    e.preventDefault();
    const res = await fetch('/api/productivity/pickup-drop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job_card_id: document.getElementById('pd-jc').value.trim(),
        task_type: document.getElementById('pd-type').value,
        driver_id: document.getElementById('pd-id').value.trim(),
        driver_name: document.getElementById('pd-name').value.trim(),
        cash_collected: Number(document.getElementById('pd-coll').value || 0),
        cash_deposited_amount: Number(document.getElementById('pd-dep').value || 0),
        delay_minutes: Number(document.getElementById('pd-delay').value || 0),
        delivery_rating: Number(document.getElementById('pd-rating').value || 5),
        rating_verified: true
      })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.closeModal();
    window.State.showToast(d.message, Math.abs(d.cash_variance || 0) > 0.01 ? 'warning' : 'success');
    this.render();
  },

  showTargetsModal() {
    window.State.showModal({
      title: '🎯 Configure Monthly Branch Targets & Benchmarks',
      maxWidth: '480px',
      contentHtml: `
        <form onsubmit="window.ProductivityModule.submitTargets(event)">
          <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:12px;">
            <div>
              <label class="form-label" style="font-size:12px;">Branch</label>
              <select id="tgt-fac" class="form-control">
                <option value="PLANT-01">Mauli Service Center - I</option>
                <option value="PLANT-02">Mauli Service Center - II</option>
              </select>
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Monthly Revenue Target (₹)</label>
              <input type="number" id="tgt-rev" class="form-control" value="650000" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Mechanic Labor Benchmark (₹/hr)</label>
              <input type="number" id="tgt-lbr" class="form-control" value="250" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Mechanic Monthly Bike Target</label>
              <input type="number" id="tgt-mbikes" class="form-control" value="50" required />
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Targets</button>
          </div>
        </form>
      `
    });
  },

  async submitTargets(e) {
    e.preventDefault();
    const res = await fetch('/api/productivity/targets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        facility_id: document.getElementById('tgt-fac').value,
        revenue_target: Number(document.getElementById('tgt-rev').value || 650000),
        labor_benchmark_per_hr: Number(document.getElementById('tgt-lbr').value || 250),
        mechanic_bike_target: Number(document.getElementById('tgt-mbikes').value || 50)
      })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.closeModal();
    window.State.showToast(d.message, 'success');
    this.render();
  },

  exportCsv() {
    if (!this.data) return;
    let csv = 'Role,Name,ID,Primary Output,Quality Metric,Score,Incentive (INR),Safeguard\n';
    this.data.mechanics.forEach(m => csv += `"Mechanic","${m.name}","${m.employee_id}","₹${m.labor_billed} (${m.bikes_done} bikes)","Rework ${m.rework_pct}%",${m.score},${m.incentive_amount},"${m.safeguard_reason}"\n`);
    this.data.helpers.forEach(h => csv += `"Helper/Washer","${h.name}","${h.employee_id}","${h.bikes_washed} washed","QC Reject ${h.qc_reject_pct}%",${h.score},${h.incentive_amount},"${h.safeguard_reason}"\n`);
    this.data.riders.forEach(r => csv += `"Pickup/Drop Rider","${r.name}","${r.employee_id}","${r.trips_done} trips (${r.on_time_pct}% on-time)","Variance ₹${r.cash_variance}",${r.score},${r.incentive_amount},"${r.safeguard_reason}"\n`);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Staff_Productivity_${this.data.period.from}_to_${this.data.period.to}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
};
