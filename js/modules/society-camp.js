/* ==========================================================================
   ENTERPRISE ISCM - SOCIETY CAMP, COUPON & REFERRAL MANAGEMENT MODULE
   - 7-Factor Site Scoring & Permission-First Camp Lifecycle
   - 10-Point Non-Invasive Inspection Standard (Photo for RED + Disclaimer)
   - Double Opt-In Verification & Single-Use Bound Vouchers
   - Billing Intake Detection, Reserve -> Redeem -> Release & Before-GST Cap
   - Profit-Based Camp ROI, New vs Existing Split & Staff Fraud Alerts
   ========================================================================== */

window.SocietyCampModule = {
  activeTab: 'CAMPS', // CAMPS | INSPECTIONS | VOUCHERS | ROI | CONTROLS
  data: null,
  offlineQueueKey: 'stockiq_camp_offline_queue_v1',
  detectedVouchers: null,
  lastInvoicePreview: null,

  fmtMoney(v) {
    const n = Number(v || 0);
    return (n < 0 ? '-₹' : '₹') + Math.abs(Math.round(n)).toLocaleString('en-IN');
  },

  esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  getOfflineQueue() {
    try {
      return JSON.parse(localStorage.getItem(this.offlineQueueKey) || '[]');
    } catch {
      return [];
    }
  },

  async syncOfflineQueue() {
    const q = this.getOfflineQueue();
    if (!q.length) return;
    const remaining = [];
    for (const item of q) {
      try {
        const res = await fetch('/api/society-camps/inspections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item)
        });
        if (!res.ok) remaining.push(item);
      } catch {
        remaining.push(item);
      }
    }
    localStorage.setItem(this.offlineQueueKey, JSON.stringify(remaining));
    if (window.App?.showToast) {
      window.App.showToast(`Synced ${q.length - remaining.length} offline inspection(s).`, 'success');
    }
    await this.render();
  },

  async fetchDashboard() {
    try {
      const res = await fetch('/api/society-camps/dashboard');
      if (res.ok) this.data = await res.json();
    } catch (e) {
      console.warn('[SocietyCampModule] fetch error:', e);
    }
  },

  async postJson(url, payload, onSuccess) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok) {
        if (window.App?.showToast) window.App.showToast(json.error || 'Request failed', 'error');
        else alert(json.error || 'Request failed');
        return false;
      }
      if (window.App?.showToast) window.App.showToast(json.message || 'Saved successfully', 'success');
      if (window.App?.closeModal) window.App.closeModal();
      if (onSuccess) onSuccess(json);
      await this.render();
      return true;
    } catch (e) {
      if (window.App?.showToast) window.App.showToast(e.message, 'error');
      return false;
    }
  },

  async render(container) {
    if (container) this.container = container;
    const target = this.container || document.getElementById('view-container') || document.getElementById('main-content');
    if (!target) return;

    await this.fetchDashboard();
    const d = this.data || { camps: [], checks: [], inspections: [], leads: [], vouchers: [], fraud_alerts: [], inspector_stats: [], config: {} };
    const offlineCnt = this.getOfflineQueue().length;

    const totalInspected = (d.camps || []).reduce((s, c) => s + Number(c.funnel?.inspected || 0), 0);
    const totalRedeemed = (d.vouchers || []).filter(v => v.status === 'REDEEMED').length;
    const totalActive = (d.vouchers || []).filter(v => ['ACTIVE', 'RESERVED'].includes(v.status)).length;
    const totalNetReturn = (d.camps || []).reduce((s, c) => s + Number(c.roi?.net_return || 0), 0);
    const totalAlerts = (d.fraud_alerts || []).length;

    const tabBtn = (id, label) => {
      const act = this.activeTab === id;
      return `<button type="button" class="btn btn-sm ${act ? 'btn-primary' : 'btn-secondary'}" onclick="window.SocietyCampModule.activeTab='${id}'; window.SocietyCampModule.render();">${label}</button>`;
    };

    target.innerHTML = `
      <div class="content-card" style="padding:14px 18px;">
        <!-- Header -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-bottom:1px solid var(--border-subtle); padding-bottom:10px; margin-bottom:12px;">
          <div>
            <div style="font-size:16px; font-weight:800; color:var(--text-primary); display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span>⛺ Society Camp, Coupon &amp; Referral Management</span>
              <span class="badge badge-success" style="font-size:10px;">Measured Funnel &bull; Double Opt-In &bull; Profit ROI</span>
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
              Permission-First Camps &bull; 10-Point Non-Invasive Check &bull; Single-Use Bound Vouchers &bull; Before-GST Labor Cap (30%)
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${offlineCnt > 0 ? `<button type="button" class="btn btn-warning btn-sm" onclick="window.SocietyCampModule.syncOfflineQueue()">📶 Sync Offline (${offlineCnt})</button>` : ''}
            <button type="button" class="btn btn-primary btn-sm" onclick="window.SocietyCampModule.showPlanCampModal()">+ Plan Society Camp</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.SocietyCampModule.showInspectModal()">📋 10-Point Bike Check</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.SocietyCampModule.render()">🔄 Refresh</button>
          </div>
        </div>

        <!-- KPI Strip -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(165px, 1fr)); gap:10px; margin-bottom:14px;">
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #3b82f6;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Society Camps</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#60a5fa;">${(d.camps || []).length}</div>
            <div style="font-size:10px; color:var(--text-muted);">${totalInspected} bikes inspected</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #10b981;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Camp Net Return</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#34d399;">${this.fmtMoney(totalNetReturn)}</div>
            <div style="font-size:10px; color:var(--text-muted);">Profit-based ROI (40% margin)</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #f59e0b;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Active / Reserved</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#fbbf24;">${totalActive}</div>
            <div style="font-size:10px; color:var(--text-muted);">${totalRedeemed} redeemed on paid bills</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #8b5cf6;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">10-Point Inspections</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#a78bfa;">${(d.inspections || []).length}</div>
            <div style="font-size:10px; color:var(--text-muted);">${offlineCnt} queued offline</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid ${totalAlerts > 0 ? '#ef4444' : '#06b6d4'};">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Fraud &amp; Red Alerts</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:${totalAlerts > 0 ? '#f87171' : '#22d3ee'};">${totalAlerts}</div>
            <div style="font-size:10px; color:var(--text-muted);">Inspector red-rate &amp; device checks</div>
          </div>
        </div>

        <!-- Tabs -->
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px; border-bottom:1px solid var(--border-subtle); padding-bottom:10px;">
          ${tabBtn('CAMPS', '📅 Camps & Site Scoring')}
          ${tabBtn('INSPECTIONS', '🔧 10-Point Inspections & Leads')}
          ${tabBtn('VOUCHERS', '🎟️ Opt-In, Vouchers & Billing')}
          ${tabBtn('ROI', '📈 Profit ROI & Funnel')}
          ${tabBtn('CONTROLS', '🛡️ Fraud & 10-Point Standard')}
        </div>

        <div id="scamp-tab-body">
          ${this.renderTabContent(d)}
        </div>
      </div>
    `;
  },

  renderTabContent(d) {
    if (this.activeTab === 'CAMPS') return this.renderCampsTab(d);
    if (this.activeTab === 'INSPECTIONS') return this.renderInspectionsTab(d);
    if (this.activeTab === 'VOUCHERS') return this.renderVouchersTab(d);
    if (this.activeTab === 'ROI') return this.renderRoiTab(d);
    return this.renderControlsTab(d);
  },

  renderCampsTab(d) {
    const camps = d.camps || [];
    return `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <div style="font-size:12px; color:var(--text-muted);">
          <strong>Site Rule:</strong> Go ahead at Site Score &ge; 65. Written society permission is mandatory for <code>APPROVED</code> status. No fluid draining or repairs on site.
        </div>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.SocietyCampModule.showPlanCampModal()">+ Plan &amp; Score Society</button>
      </div>
      <div style="overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Date &amp; Society</th>
              <th>Site Score</th>
              <th>Status</th>
              <th>Written Permission</th>
              <th>Staff &amp; Kit</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${camps.length ? camps.map(c => `
              <tr>
                <td>
                  <div style="font-weight:700;">${this.esc(c.location_name)}</div>
                  <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">${this.esc((c.activity_date || '').toString().slice(0, 10))} &bull; Pin: ${this.esc(c.pincode || '-')} &bull; Flats: ${c.society_flats || '-'}</div>
                </td>
                <td class="cell-mono">
                  <span class="badge ${Number(c.site_score) >= 65 ? 'badge-success' : 'badge-warning'}">${c.site_score || 0}/100</span>
                </td>
                <td><span class="badge ${c.camp_status === 'COMPLETED' ? 'badge-success' : c.camp_status === 'APPROVED' ? 'badge-info' : 'badge-warning'}">${this.esc(c.camp_status || 'PLANNED')}</span></td>
                <td>
                  ${c.permission_obtained ? `<span class="badge badge-success">✓ ${this.esc(c.permission_ref || 'Permitted')}</span>` : `<span class="badge badge-warning">Pending</span>`}
                </td>
                <td style="font-size:11.5px;">
                  <div>${(c.staff || []).length} staff assigned</div>
                  <div style="color:var(--text-muted);">${c.kit_checked_at ? '✓ Kit Verified' : 'Kit pending'}</div>
                </td>
                <td>
                  <div style="display:flex; gap:4px; flex-wrap:wrap;">
                    ${!c.kit_checked_at ? `<button type="button" class="btn btn-secondary btn-sm" onclick="window.SocietyCampModule.kitOrClose('${this.esc(c.id)}', 'KIT_CHECK')">✓ Kit Check</button>` : ''}
                    ${c.camp_status !== 'COMPLETED' ? `<button type="button" class="btn btn-primary btn-sm" onclick="window.SocietyCampModule.kitOrClose('${this.esc(c.id)}', 'CLOSE')">Close Camp</button>` : ''}
                  </div>
                </td>
              </tr>
            `).join('') : `<tr><td colspan="6" style="text-align:center; padding:18px; color:var(--text-muted);">No society camps planned yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  },

  kitOrClose(campId, action) {
    this.postJson('/api/society-camps/camps/kit-close', { field_activity_id: campId, action });
  },

  renderInspectionsTab(d) {
    const insps = d.inspections || [];
    const leads = d.leads || [];
    return `
      <div style="display:grid; gap:16px;">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <div style="font-weight:700; font-size:13.5px;">🔧 10-Point Health Check Inspections ("X of 10 checks OK" — Tell, Don't Sell)</div>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.SocietyCampModule.showInspectModal()">+ New 10-Point Check</button>
          </div>
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Customer &amp; Bike</th>
                  <th>Society &amp; Inspector</th>
                  <th>Odometer</th>
                  <th>Findings Summary</th>
                  <th>Verification</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${insps.map(i => `
                  <tr>
                    <td>
                      <div style="font-weight:700;">${this.esc(i.customer_name)}</div>
                      <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">${this.esc(i.vehicle_reg_no)} &bull; ${this.esc(i.phone)}</div>
                    </td>
                    <td>
                      <div style="font-size:12px;">${this.esc(i.location_name || '-')}</div>
                      <div style="font-size:11px; color:var(--text-muted);">By ${this.esc(i.inspector_name)}</div>
                    </td>
                    <td class="cell-mono">${Number(i.odometer_km || 0).toLocaleString('en-IN')} km</td>
                    <td>
                      <span class="badge badge-success">${i.ok_count} OK</span>
                      ${Number(i.amber_count) > 0 ? `<span class="badge badge-warning">${i.amber_count} Amber</span>` : ''}
                      ${Number(i.red_count) > 0 ? `<span class="badge" style="background:rgba(239,68,68,0.18); color:#f87171;">${i.red_count} Urgent</span>` : ''}
                    </td>
                    <td>${i.phone_verified_at ? '<span class="badge badge-success">✓ Verified</span>' : '<span class="badge badge-warning">Awaiting Opt-In</span>'}</td>
                    <td>
                      ${!i.phone_verified_at ? `<button type="button" class="btn btn-primary btn-sm" onclick="window.SocietyCampModule.verifyLead('${this.esc(i.lead_id)}')">✓ Verify &amp; Issue Voucher</button>` : '<span style="font-size:11px; color:var(--text-muted);">Voucher Active</span>'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">📋 Registered Camp Leads (${leads.length})</div>
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead><tr><th>Name &amp; Phone</th><th>Vehicle</th><th>Device / Staff</th><th>Verified</th><th>Status</th><th>Notes</th></tr></thead>
              <tbody>
                ${leads.map(l => `
                  <tr>
                    <td><div style="font-weight:700;">${this.esc(l.name)}</div><div class="cell-mono" style="font-size:11px; color:var(--text-muted);">${this.esc(l.phone)}</div></td>
                    <td class="cell-mono">${this.esc(l.vehicle_reg_no || '-')} (${this.esc(l.vehicle_model || '-')})</td>
                    <td style="font-size:11px; color:var(--text-muted);">${this.esc(l.registered_by || '-')} &bull; ${this.esc(l.registered_device || '-')}</td>
                    <td>${l.phone_verified_at ? '<span class="badge badge-success">YES</span>' : '<span class="badge badge-warning">NO</span>'}</td>
                    <td><span class="badge ${l.status === 'CONVERTED' ? 'badge-success' : 'badge-info'}">${this.esc(l.status)}</span></td>
                    <td style="font-size:11.5px; color:var(--text-muted);">${this.esc(l.notes || '')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  },

  verifyLead(leadId) {
    this.postJson('/api/society-camps/leads/verify', { lead_id: leadId });
  },

  async detectVoucher() {
    const q = document.getElementById('scamp-detect-q')?.value?.trim();
    if (!q) return;
    const res = await fetch(`/api/society-camps/vouchers/detect?query=${encodeURIComponent(q)}`);
    const json = await res.json();
    this.detectedVouchers = json.matches || [];
    const box = document.getElementById('scamp-detect-result');
    if (!box) return;
    if (!this.detectedVouchers.length) {
      box.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:8px 0;">No active/reserved camp voucher found for "${this.esc(q)}".</div>`;
      return;
    }
    box.innerHTML = this.detectedVouchers.map(v => `
      <div style="padding:10px; border:1px solid #3b82f6; border-radius:6px; background:rgba(59,130,246,0.08); margin-top:8px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div>
            <span style="font-weight:800; color:#60a5fa;">★ Camp voucher available: ₹${v.discount_value} off labor</span>
            <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">Code: ${this.esc(v.code)} &bull; Vehicle: ${this.esc(v.bound_vehicle_reg_no)} &bull; Phone: ${this.esc(v.bound_phone)} &bull; Status: ${this.esc(v.status)}</div>
          </div>
          <div style="display:flex; gap:6px;">
            ${v.status === 'ACTIVE' ? `<button type="button" class="btn btn-secondary btn-sm" onclick="window.SocietyCampModule.transitionVoucher('${this.esc(v.id)}', 'RESERVE')">Reserve at Job Card</button>` : ''}
            ${v.status === 'RESERVED' ? `<button type="button" class="btn btn-warning btn-sm" onclick="window.SocietyCampModule.transitionVoucher('${this.esc(v.id)}', 'RELEASE')">Release (Cancel JC)</button>` : ''}
            <button type="button" class="btn btn-primary btn-sm" onclick="window.SocietyCampModule.transitionVoucher('${this.esc(v.id)}', 'REDEEM')">Redeem on Payment</button>
          </div>
        </div>
      </div>
    `).join('');
  },

  async transitionVoucher(voucherId, action) {
    const parts = Number(document.getElementById('scamp-bill-parts')?.value || 700);
    const labor = Number(document.getElementById('scamp-bill-labor')?.value || 550);
    await this.postJson('/api/society-camps/vouchers/transition', {
      voucher_id: voucherId,
      action,
      parts_amount: parts,
      labor_amount: labor
    }, (json) => {
      if (json.invoice_preview) this.lastInvoicePreview = json.invoice_preview;
    });
  },

  renderVouchersTab(d) {
    const vouchers = d.vouchers || [];
    const inv = this.lastInvoicePreview;
    return `
      <div style="display:grid; gap:16px;">
        <!-- Billing Intake Simulator -->
        <div class="kpi-card" style="padding:14px;">
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">🧾 Billing Intake Auto-Detection &amp; Before-GST Labor Cap Simulator</div>
          <div style="display:grid; grid-template-columns:2fr 1fr 1fr auto; gap:10px; align-items:end;">
            <div>
              <label class="form-label">Search Phone / Vehicle Reg / Voucher Code</label>
              <input id="scamp-detect-q" class="form-control" placeholder="e.g. MH14CD9012 or 9890044556" value="MH14CD9012" />
            </div>
            <div>
              <label class="form-label">Parts (₹)</label>
              <input id="scamp-bill-parts" type="number" class="form-control" value="700" />
            </div>
            <div>
              <label class="form-label">Eligible Labor (₹)</label>
              <input id="scamp-bill-labor" type="number" class="form-control" value="550" />
            </div>
            <button type="button" class="btn btn-primary" onclick="window.SocietyCampModule.detectVoucher()">Detect at Intake</button>
          </div>
          <div id="scamp-detect-result"></div>
          ${inv ? `
            <div style="margin-top:10px; padding:10px 12px; border:1px dashed var(--border-subtle); border-radius:6px; font-size:12px;">
              <strong>Transparent Invoice (Discount Applied Before GST):</strong>
              Parts ${this.fmtMoney(inv.parts)} + Labor ${this.fmtMoney(inv.labor)} = ${this.fmtMoney(inv.preDiscountBill)}
              &rarr; Less Camp Voucher (max 30% of labor): <strong style="color:#34d399;">-${this.fmtMoney(inv.discount)}</strong>
              &rarr; Taxable Value: <strong>${this.fmtMoney(inv.taxableValue)}</strong> + GST (18%): ${this.fmtMoney(inv.gst18)}
              = <strong>Grand Total: ${this.fmtMoney(inv.grandTotal)}</strong>
            </div>
          ` : ''}
        </div>

        <!-- Vouchers Table -->
        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">🎟️ Single-Use Bound Camp Vouchers &amp; Personal Referral Codes</div>
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Voucher Code</th>
                  <th>Customer &amp; Bound Phone/Vehicle</th>
                  <th>Rule &amp; Cap</th>
                  <th>Referral Code</th>
                  <th>Status</th>
                  <th>Invoice / Discount</th>
                </tr>
              </thead>
              <tbody>
                ${vouchers.map(v => `
                  <tr>
                    <td><span class="badge badge-info cell-mono">${this.esc(v.code)}</span></td>
                    <td>
                      <div style="font-weight:700;">${this.esc(v.customer_name || '-')}</div>
                      <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">${this.esc(v.bound_phone)} &bull; ${this.esc(v.bound_vehicle_reg_no)}</div>
                    </td>
                    <td class="cell-mono" style="font-size:11.5px;">₹${v.discount_value} off labor (cap ${v.max_percent_of_labor}%, min ₹${v.min_bill_amount})</td>
                    <td><span class="badge badge-success cell-mono">${this.esc(v.referral_code || '-')}</span></td>
                    <td><span class="badge ${v.status === 'REDEEMED' ? 'badge-success' : v.status === 'RESERVED' ? 'badge-warning' : 'badge-info'}">${this.esc(v.status)}</span></td>
                    <td class="cell-mono" style="font-size:11.5px;">${v.invoice_id ? `${this.esc(v.invoice_id)} (-${this.fmtMoney(v.discount_applied)})` : 'Valid till ' + this.esc((v.valid_until || '').toString().slice(0, 10))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  },

  renderRoiTab(d) {
    const camps = d.camps || [];
    return `
      <div style="display:grid; gap:14px;">
        <div style="font-size:12px; color:var(--text-muted);">
          <strong>Profit-Based ROI:</strong> Calculated on Ex-GST Net Sales &times; 40% Contribution Margin minus Total Camp Cost (staff time + materials + messaging + referral wallet credits), with New-to-Chain vs Existing customers separated.
        </div>
        <div style="overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Society Camp</th>
                <th>Funnel (Reg &rarr; Insp &rarr; Ver &rarr; Red)</th>
                <th>New vs Existing</th>
                <th>Net Sales (Ex-GST)</th>
                <th>Contribution (40%)</th>
                <th>Total Cost</th>
                <th>Net Return / ROI</th>
                <th>CAC / New Cust</th>
              </tr>
            </thead>
            <tbody>
              ${camps.map(c => {
                const f = c.funnel || {};
                const r = c.roi || {};
                return `
                  <tr>
                    <td>
                      <div style="font-weight:700;">${this.esc(c.location_name)}</div>
                      <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">${this.esc((c.activity_date || '').toString().slice(0, 10))} &bull; Visit Rate: ${f.visit_rate_pct || 0}%</div>
                    </td>
                    <td class="cell-mono">${f.registered} &rarr; ${f.inspected} &rarr; ${f.verified} &rarr; <strong>${f.vouchers_redeemed}</strong></td>
                    <td class="cell-mono">
                      <span class="badge badge-success">${f.new_to_chain} New (+${f.referred_friends} ref)</span>
                      <span class="badge badge-info">${f.existing_visited} Existing</span>
                    </td>
                    <td class="cell-mono">${this.fmtMoney(r.net_sales_ex_gst)}</td>
                    <td class="cell-mono" style="font-weight:700;">${this.fmtMoney(r.contribution)}</td>
                    <td class="cell-mono">${this.fmtMoney(r.total_cost)}</td>
                    <td class="cell-mono">
                      <span style="font-weight:800; color:${Number(r.net_return) >= 0 ? '#34d399' : '#f87171'};">${this.fmtMoney(r.net_return)}</span>
                      <div style="font-size:11px; color:var(--text-muted);">${r.roi_x}x ROI</div>
                    </td>
                    <td class="cell-mono" style="font-weight:700;">${this.fmtMoney(r.cac_per_new_customer)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderControlsTab(d) {
    const alerts = d.fraud_alerts || [];
    const checks = d.checks || [];
    const stats = d.inspector_stats || [];
    return `
      <div style="display:grid; gap:16px;">
        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">🚨 Staff &amp; Voucher Fraud Anomaly Alerts</div>
          ${alerts.length ? alerts.map(a => `
            <div style="padding:10px 12px; border-left:3px solid #ef4444; background:rgba(239,68,68,0.08); border-radius:4px; margin-bottom:8px;">
              <strong>${this.esc(a.rule)}:</strong> ${this.esc(a.detail)}
            </div>
          `).join('') : `<div style="padding:10px 12px; border-left:3px solid #10b981; background:rgba(16,185,129,0.08); border-radius:4px; font-size:12px;">No active fraud anomalies detected.</div>`}

          <div style="margin-top:10px;">
            <table class="data-table">
              <thead><tr><th>Inspector</th><th>Total Inspections</th><th>Inspections with RED</th><th>Red Rate</th></tr></thead>
              <tbody>
                ${stats.map(s => {
                  const pct = s.total > 0 ? Math.round((s.with_red / s.total) * 100) : 0;
                  return `<tr><td style="font-weight:700;">${this.esc(s.inspector_name)}</td><td class="cell-mono">${s.total}</td><td class="cell-mono">${s.with_red}</td><td class="cell-mono">${pct}%</td></tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">📏 Fixed 10-Point Non-Invasive Inspection Standard</div>
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead><tr><th>#</th><th>Check</th><th>Method</th><th>Green</th><th>Amber</th><th>Red (Photo Required)</th></tr></thead>
              <tbody>
                ${checks.map(c => `
                  <tr>
                    <td class="cell-mono">${c.sort_order}</td>
                    <td style="font-weight:700;">${this.esc(c.name)} ${c.is_safety_critical ? '<span class="badge badge-warning">Safety</span>' : ''}</td>
                    <td style="font-size:11.5px; color:var(--text-muted);">${this.esc(c.method)}</td>
                    <td style="font-size:11.5px; color:#34d399;">${this.esc(c.green_rule)}</td>
                    <td style="font-size:11.5px; color:#fbbf24;">${this.esc(c.amber_rule)}</td>
                    <td style="font-size:11.5px; color:#f87171;">${this.esc(c.red_rule)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  },

  showPlanCampModal() {
    const today = new Date().toISOString().split('T')[0];
    const html = `
      <div style="display:grid; gap:10px;">
        <div><label class="form-label">Society Name &amp; Locality *</label><input id="sc-loc" class="form-control" placeholder="e.g. Blue Ridge Township, Hinjewadi" /></div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
          <div><label class="form-label">Date</label><input id="sc-date" type="date" class="form-control" value="${today}" /></div>
          <div><label class="form-label">Pincode</label><input id="sc-pin" class="form-control" value="411057" /></div>
          <div><label class="form-label">Flats</label><input id="sc-flats" type="number" class="form-control" value="450" /></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div><label class="form-label">Written Permission Ref</label><input id="sc-perm" class="form-control" placeholder="Letter/Email #..." /></div>
          <div>
            <label class="form-label">Status</label>
            <select id="sc-status" class="form-control">
              <option value="PLANNED">PLANNED</option>
              <option value="APPROVED">APPROVED (Requires Permission)</option>
            </select>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:8px;">
          <div><label class="form-label">Density (25%)</label><input id="sc-s1" type="number" class="form-control" value="85" /></div>
          <div><label class="form-label">Distance (20%)</label><input id="sc-s2" type="number" class="form-control" value="80" /></div>
          <div><label class="form-label">Access (15%)</label><input id="sc-s3" type="number" class="form-control" value="75" /></div>
        </div>
        <label style="display:flex; align-items:center; gap:6px; font-size:12px;">
          <input id="sc-perm-ok" type="checkbox" checked /> Written permission obtained from society management
        </label>
      </div>
    `;
    const footer = `
      <button type="button" class="btn btn-secondary" onclick="window.App.closeModal()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="window.SocietyCampModule.submitPlanCamp()">Save Society Camp</button>
    `;
    if (window.App?.openModal) window.App.openModal('Plan & Score Society Camp', html, footer);
  },

  submitPlanCamp() {
    this.postJson('/api/society-camps/camps', {
      location_name: document.getElementById('sc-loc')?.value?.trim(),
      activity_date: document.getElementById('sc-date')?.value,
      pincode: document.getElementById('sc-pin')?.value?.trim(),
      society_flats: Number(document.getElementById('sc-flats')?.value || 0),
      permission_obtained: Boolean(document.getElementById('sc-perm-ok')?.checked),
      permission_ref: document.getElementById('sc-perm')?.value?.trim(),
      camp_status: document.getElementById('sc-status')?.value,
      scores: {
        density: Number(document.getElementById('sc-s1')?.value || 80),
        distance: Number(document.getElementById('sc-s2')?.value || 80),
        access: Number(document.getElementById('sc-s3')?.value || 75)
      }
    });
  },

  showInspectModal() {
    const camps = this.data?.camps || [];
    const checks = this.data?.checks || [];
    const html = `
      <div style="display:grid; gap:10px; max-height:65vh; overflow-y:auto; padding-right:4px;">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label class="form-label">Camp</label>
            <select id="sci-camp" class="form-control">
              ${camps.map(c => `<option value="${this.esc(c.id)}">${this.esc(c.location_name)}</option>`).join('') || '<option value="FA-MEGA-01">Megapolis Society</option>'}
            </select>
          </div>
          <div><label class="form-label">Inspector Name</label><input id="sci-insp" class="form-control" value="Amit Verma" /></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
          <div><label class="form-label">Customer Name *</label><input id="sci-name" class="form-control" /></div>
          <div><label class="form-label">Phone *</label><input id="sci-phone" class="form-control" /></div>
          <div><label class="form-label">Vehicle Reg No *</label><input id="sci-reg" class="form-control" placeholder="MH12XY9876" /></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div><label class="form-label">Vehicle Model</label><input id="sci-mod" class="form-control" value="Honda Activa 6G" /></div>
          <div><label class="form-label">Odometer (km)</label><input id="sci-odo" type="number" class="form-control" value="14500" /></div>
        </div>
        <div style="border-top:1px solid var(--border-subtle); padding-top:8px;">
          <div style="font-weight:700; font-size:12px; margin-bottom:6px;">10-Point Inspection (Photo URL required for RED)</div>
          ${checks.map(c => `
            <div style="display:grid; grid-template-columns:1.3fr 1fr 1fr; gap:6px; align-items:center; margin-bottom:4px; font-size:11.5px;">
              <span>${this.esc(c.name)}</span>
              <select class="form-control sci-chk" data-code="${this.esc(c.code)}">
                <option value="GREEN">GREEN (OK)</option>
                <option value="AMBER">AMBER (Plan)</option>
                <option value="RED">RED (Urgent)</option>
                <option value="NOT_CHECKED">NOT_CHECKED</option>
              </select>
              <input class="form-control sci-photo" data-code="${this.esc(c.code)}" placeholder="Photo URL (if RED)" />
            </div>
          `).join('')}
        </div>
        <label style="display:flex; align-items:center; gap:6px; font-size:11.5px;">
          <input id="sci-ack" type="checkbox" checked /> Customer acknowledged: "This is a basic visual check, not a roadworthiness certificate."
        </label>
        <label style="display:flex; align-items:center; gap:6px; font-size:11.5px;">
          <input id="sci-offline" type="checkbox" /> Save to Offline Queue (simulate weak basement signal)
        </label>
      </div>
    `;
    const footer = `
      <button type="button" class="btn btn-secondary" onclick="window.App.closeModal()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="window.SocietyCampModule.submitInspect()">Save Inspection</button>
    `;
    if (window.App?.openModal) window.App.openModal('10-Point Society Camp Inspection', html, footer);
  },

  submitInspect() {
    const items = [];
    document.querySelectorAll('.sci-chk').forEach(sel => {
      const code = sel.getAttribute('data-code');
      const photoEl = document.querySelector(`.sci-photo[data-code="${code}"]`);
      items.push({
        check_code: code,
        status: sel.value,
        photo_url: photoEl?.value?.trim() || null
      });
    });
    const payload = {
      field_activity_id: document.getElementById('sci-camp')?.value,
      inspector_name: document.getElementById('sci-insp')?.value?.trim(),
      name: document.getElementById('sci-name')?.value?.trim(),
      phone: document.getElementById('sci-phone')?.value?.trim(),
      vehicle_reg_no: document.getElementById('sci-reg')?.value?.trim(),
      vehicle_model: document.getElementById('sci-mod')?.value?.trim(),
      odometer_km: Number(document.getElementById('sci-odo')?.value || 0),
      customer_ack: Boolean(document.getElementById('sci-ack')?.checked),
      marketing_consent: true,
      items
    };
    if (document.getElementById('sci-offline')?.checked) {
      const q = this.getOfflineQueue();
      q.push(payload);
      localStorage.setItem(this.offlineQueueKey, JSON.stringify(q));
      if (window.App?.closeModal) window.App.closeModal();
      if (window.App?.showToast) window.App.showToast('Saved to offline queue. Click Sync Offline when online.', 'info');
      this.render();
      return;
    }
    this.postJson('/api/society-camps/inspections', payload);
  }
};
