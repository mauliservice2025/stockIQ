/* ==========================================================================
   ENTERPRISE ISCM - CUSTOMER FEEDBACK & REPUTATION MANAGEMENT MODULE
   Policy-Safe (No Review Gating), SLA Service Recovery, Google Reviews,
   Bayesian Adjusted Staff Ratings, & Thank-You/Referral Vouchers
   ========================================================================== */

window.FeedbackModule = {
  activeTab: 'CASES', // CASES | RESPONSES | GOOGLE | VOUCHERS_STAFF
  facilityFilter: 'ALL',
  data: null,

  async fetchDashboard() {
    try {
      const res = await fetch(`/api/feedback/dashboard?facility_id=${encodeURIComponent(this.facilityFilter)}`);
      if (res.ok) this.data = await res.json();
    } catch (e) {
      console.warn('[FeedbackModule] fetch error:', e);
    }
  },

  async render(container) {
    if (container) this.container = container;
    const target = this.container || document.getElementById('view-container') || document.getElementById('main-content');
    if (!target) return;

    await this.fetchDashboard();
    const d = this.data || { kpis: {}, feedbacks: [], cases: [], google_reviews: [], vouchers: [], staff_ratings: [], config: {} };
    const k = d.kpis || {};

    const tabBtn = (id, label) => {
      const act = this.activeTab === id;
      return `<button type="button" class="btn btn-sm ${act ? 'btn-primary' : 'btn-secondary'}" onclick="window.FeedbackModule.activeTab='${id}'; window.FeedbackModule.render();">${label}</button>`;
    };

    target.innerHTML = `
      <div class="content-card" style="padding:14px 18px;">
        <!-- Header -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-bottom:1px solid var(--border-subtle); padding-bottom:10px; margin-bottom:12px;">
          <div>
            <div style="font-size:16px; font-weight:800; color:var(--text-primary); display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span>⭐ Customer Feedback &amp; Reputation Management</span>
              <span class="badge badge-success" style="font-size:10px;">Policy-Safe (Zero Review Gating)</span>
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
              24h Post-Delivery Survey &bull; Safety SLA (30m) &bull; Identical Google Link for All Ratings &bull; Bayesian Staff Attribution
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" onclick="window.FeedbackModule.showSurveySimulatorModal()">📱 10-Sec Survey Simulator</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.FeedbackModule.render()">🔄 Refresh</button>
          </div>
        </div>

        <!-- Executive KPI Strip (Section 9.1) -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:10px; margin-bottom:14px;">
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #3b82f6;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Response Rate</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#60a5fa;">${k.response_rate_pct || 0}%</div>
            <div style="font-size:10px; color:var(--text-muted);">${k.responses || 0} / ${k.requests_delivered || 0} delivered</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #10b981;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Chain Avg Rating &amp; CSAT</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#10b981;">★ ${k.avg_rating || 0} <span style="font-size:12px;">(${k.csat_pct || 0}% CSAT)</span></div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #ef4444;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Open Recovery Cases</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#ef4444;">${k.unhappy_cases_open || 0} <span style="font-size:11px; color:var(--text-muted);">/ ${k.unhappy_cases_total || 0}</span></div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #f59e0b;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Google Link Clicks</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#f59e0b;">${k.google_link_clicks || 0}</div>
            <div style="font-size:10px; color:var(--text-muted);">${k.google_reviews_awaiting_reply || 0} Google reviews awaiting reply</div>
          </div>
        </div>

        <!-- Tabs & Branch Filter -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${tabBtn('CASES', `🚨 Service Recovery Cases (${(d.cases || []).length})`)}
            ${tabBtn('RESPONSES', `⭐ Customer Responses (${(d.feedbacks || []).length})`)}
            ${tabBtn('GOOGLE', `🌐 Google Reviews (${(d.google_reviews || []).length})`)}
            ${tabBtn('VOUCHERS_STAFF', `🎟️ Vouchers &amp; Staff Ratings`)}
          </div>
          <select class="form-control form-control-sm" style="width:auto; min-width:160px;" onchange="window.FeedbackModule.facilityFilter=this.value; window.FeedbackModule.render();">
            <option value="ALL" ${this.facilityFilter === 'ALL' ? 'selected' : ''}>All Branches</option>
            <option value="PLANT-01" ${this.facilityFilter === 'PLANT-01' ? 'selected' : ''}>Branch 1 (MSC-I)</option>
            <option value="PLANT-02" ${this.facilityFilter === 'PLANT-02' ? 'selected' : ''}>Branch 2 (MSC-II)</option>
          </select>
        </div>

        ${this.activeTab === 'CASES' ? this.renderCasesTab(d.cases || []) : ''}
        ${this.activeTab === 'RESPONSES' ? this.renderResponsesTab(d.feedbacks || []) : ''}
        ${this.activeTab === 'GOOGLE' ? this.renderGoogleTab(d.google_reviews || []) : ''}
        ${this.activeTab === 'VOUCHERS_STAFF' ? this.renderVouchersAndStaffTab(d.vouchers || [], d.staff_ratings || []) : ''}
      </div>
    `;
  },

  renderCasesTab(cases) {
    return `
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Case ID &amp; Customer</th>
              <th>Rating &amp; Tags</th>
              <th>Severity &amp; SLA</th>
              <th>Status</th>
              <th>Resolution</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${cases.length === 0 ? '<tr><td colspan="6" style="text-align:center; padding:24px;">No service recovery cases open.</td></tr>' : cases.map(c => `
              <tr>
                <td>
                  <strong class="cell-mono">${c.id}</strong>
                  <div style="font-weight:600;">${c.customer_name} (${c.vehicle_reg_no})</div>
                </td>
                <td>
                  <span style="color:#ef4444; font-weight:800;">★ ${c.rating}/5</span>
                  <div style="font-size:10.5px; color:var(--text-muted);">${c.tags_csv || 'General'}</div>
                </td>
                <td>
                  <span class="badge ${c.severity === 'CRITICAL' ? 'badge-danger' : (c.severity === 'HIGH' ? 'badge-warning' : 'badge-info')}">${c.severity}</span>
                  <div style="font-size:10px; color:var(--text-muted); margin-top:2px;">Due: ${c.first_contact_due_at ? new Date(c.first_contact_due_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</div>
                </td>
                <td><span class="badge ${c.status === 'CLOSED' || c.status === 'RESOLVED' ? 'badge-success' : 'badge-warning'}">${c.status}</span></td>
                <td style="font-size:11px;">${c.resolution || 'Pending'} ${c.resolution_notes ? `<div style="color:var(--text-muted);">${c.resolution_notes}</div>` : ''}</td>
                <td class="text-right" style="white-space:nowrap;">
                  ${c.status === 'OPEN' ? `<button type="button" class="btn btn-primary btn-xs" onclick="window.FeedbackModule.updateCase('${c.id}', 'CONTACTED')">📞 Log Call</button>` : ''}
                  ${!['RESOLVED', 'CLOSED'].includes(c.status) ? `<button type="button" class="btn btn-secondary btn-xs" onclick="window.FeedbackModule.resolveCasePrompt('${c.id}')">✓ Resolve &amp; Close</button>` : '<span style="font-size:11px; color:#10b981;">Resolved</span>'}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  },

  renderResponsesTab(feedbacks) {
    return `
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Job Card &amp; Customer</th>
              <th>Channel</th>
              <th>Rating</th>
              <th>Tags &amp; Comment</th>
              <th>Google Link Policy Check</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            ${feedbacks.map(f => `
              <tr>
                <td>
                  <strong class="cell-mono" style="color:var(--primary-300);">${f.job_card_id}</strong>
                  <div style="font-size:11.5px; font-weight:600;">${f.customer_name} (${f.vehicle_reg_no})</div>
                </td>
                <td><span class="badge badge-subtle">${f.channel}</span></td>
                <td style="font-weight:800; color:${f.rating >= 4 ? '#10b981' : (f.rating === 3 ? '#f59e0b' : '#ef4444')};">★ ${f.rating} / 5</td>
                <td style="font-size:11.5px;">
                  ${f.tags_csv ? `<div><span class="badge badge-warning" style="font-size:9px;">${f.tags_csv}</span></div>` : ''}
                  <span>${f.comment || '—'}</span>
                </td>
                <td>
                  <span class="badge badge-success" style="font-size:9.5px;">✓ Public Link Shown</span>
                  ${f.public_link_clicked_at ? '<div style="font-size:9.5px; color:#60a5fa;">Clicked Google Link</div>' : ''}
                </td>
                <td style="font-size:11px; color:var(--text-muted);">${f.created_at ? new Date(f.created_at).toLocaleDateString() : ''}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  },

  renderGoogleTab(reviews) {
    return `
      <div class="table-responsive">
        <table class="data-table">
          <thead><tr><th>Reviewer</th><th>Stars</th><th>Review Text</th><th>Branch Reply (48h SLA)</th><th class="text-right">Action</th></tr></thead>
          <tbody>
            ${reviews.map(g => `
              <tr>
                <td><strong>${g.reviewer_display_name}</strong><div style="font-size:10px; color:var(--text-muted);">${g.branch_id === 'PLANT-01' ? 'Branch 1' : 'Branch 2'}</div></td>
                <td style="font-weight:800; color:${g.star_rating >= 4 ? '#10b981' : '#ef4444'};">★ ${g.star_rating}/5</td>
                <td style="font-size:12px;">${g.review_text}</td>
                <td style="font-size:11.5px;">${g.reply_text ? `<span style="color:#10b981;">✓ ${g.reply_text}</span>` : `<span class="badge badge-warning">Awaiting Reply</span>`}</td>
                <td class="text-right">
                  ${!g.reply_text ? `<button type="button" class="btn btn-primary btn-xs" onclick="window.FeedbackModule.replyGooglePrompt('${g.id}')">💬 Post Reply</button>` : '<span style="font-size:10.5px; color:var(--text-muted);">Replied</span>'}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  },

  renderVouchersAndStaffTab(vouchers, staffRatings) {
    return `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px;">
        <div>
          <div style="font-size:13px; font-weight:800; color:var(--primary-300); margin-bottom:6px;">🔧 Mechanic Adjusted Ratings (Bayesian Shrinkage)</div>
          <table class="data-table">
            <thead><tr><th>Staff Name</th><th class="text-right">Ratings</th><th class="text-right">Raw Avg</th><th class="text-right">Adjusted</th><th>Themes</th></tr></thead>
            <tbody>
              ${staffRatings.map(s => `
                <tr>
                  <td><strong>${s.employee_name}</strong><div style="font-size:10px; color:var(--text-muted);">${s.role} ${s.meets_min_sample ? '' : '(Sample < 20)'}</div></td>
                  <td class="cell-num">${s.count}</td>
                  <td class="cell-num">${s.raw_avg}</td>
                  <td class="cell-num font-bold" style="color:${s.adjusted_avg >= 4 ? '#10b981' : '#f59e0b'};">★ ${s.adjusted_avg}</td>
                  <td style="font-size:11px;">${s.themes}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div>
          <div style="font-size:13px; font-weight:800; color:#10b981; margin-bottom:6px;">🎟️ Thank-You &amp; Referral Vouchers</div>
          <table class="data-table">
            <thead><tr><th>Code</th><th>Type</th><th>Customer</th><th class="text-right">Discount</th><th>Status</th></tr></thead>
            <tbody>
              ${vouchers.map(v => `
                <tr>
                  <td class="cell-mono font-bold">${v.code}</td>
                  <td><span class="badge badge-subtle" style="font-size:9px;">${v.voucher_type}</span></td>
                  <td>${v.customer_name}</td>
                  <td class="cell-num font-bold">₹${Number(v.discount_amount)}</td>
                  <td><span class="badge ${v.status === 'ACTIVE' ? 'badge-success' : 'badge-secondary'}">${v.status}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  showSurveySimulatorModal() {
    window.State.showModal({
      title: '📱 10-Second Customer Feedback Survey Simulator',
      maxWidth: '540px',
      contentHtml: `
        <form onsubmit="window.FeedbackModule.submitSurvey(event)">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:10px;">
            <div>
              <label class="form-label" style="font-size:12px;">Customer Name *</label>
              <input type="text" id="fb-cust" class="form-control" value="Rahul" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Vehicle Reg No *</label>
              <input type="text" id="fb-veh" class="form-control cell-mono" value="MH12AB1234" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Star Rating (1 to 5) *</label>
              <select id="fb-rating" class="form-control" onchange="document.getElementById('fb-low-box').style.display = Number(this.value) <= 3 ? 'block' : 'none';">
                <option value="5">★★★★★ 5 Stars (Happy)</option>
                <option value="4">★★★★☆ 4 Stars (Happy)</option>
                <option value="3">★★★☆☆ 3 Stars (Neutral)</option>
                <option value="2">★★☆☆☆ 2 Stars (Unhappy)</option>
                <option value="1">★☆☆☆☆ 1 Star (Unhappy)</option>
              </select>
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Mechanic</label>
              <input type="text" id="fb-mech" class="form-control" value="Suresh Patil" />
            </div>
          </div>
          <div id="fb-low-box" style="display:none; padding:10px; border-radius:6px; background:rgba(239,68,68,0.06); border:1px solid rgba(239,68,68,0.25); margin-bottom:10px;">
            <div style="font-size:11.5px; font-weight:700; margin-bottom:6px;">What went wrong? (Multi-select)</div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; font-size:11.5px;">
              <label><input type="checkbox" class="fb-tag-chk" value="BRAKES" /> Brakes (Critical Safety)</label>
              <label><input type="checkbox" class="fb-tag-chk" value="ENGINE_PERFORMANCE" /> Engine</label>
              <label><input type="checkbox" class="fb-tag-chk" value="WASH_QUALITY" /> Wash Quality</label>
              <label><input type="checkbox" class="fb-tag-chk" value="DELAY" /> Delay</label>
              <label><input type="checkbox" class="fb-tag-chk" value="PRICING" /> Pricing</label>
            </div>
          </div>
          <div style="margin-bottom:12px;">
            <label class="form-label" style="font-size:12px;">Customer Comment</label>
            <input type="text" id="fb-comment" class="form-control" placeholder="Optional comment..." />
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Submit Feedback</button>
          </div>
        </form>
      `
    });
  },

  async submitSurvey(e) {
    e.preventDefault();
    const tags = Array.from(document.querySelectorAll('.fb-tag-chk:checked')).map(c => c.value);
    const res = await fetch('/api/feedback/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: document.getElementById('fb-cust').value.trim(),
        vehicle_reg_no: document.getElementById('fb-veh').value.trim(),
        rating: Number(document.getElementById('fb-rating').value),
        mechanic_id: 'EMP-1004',
        mechanic_name: document.getElementById('fb-mech').value.trim(),
        tags,
        comment: document.getElementById('fb-comment').value.trim()
      })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.showModal({
      title: '✅ Thank You Screen (Identical for All Ratings)',
      maxWidth: '480px',
      contentHtml: `
        <div style="display:flex; flex-direction:column; gap:10px; font-size:12.5px;">
          <div>${d.message}</div>
          ${d.voucher_code ? `<div style="padding:8px 10px; background:rgba(16,185,129,0.1); border-radius:6px;">🎁 Thank-You Voucher Issued: <strong class="cell-mono">${d.voucher_code}</strong> (₹100 off min ₹500)</div>` : ''}
          ${d.case_created ? `<div style="padding:8px 10px; background:rgba(239,68,68,0.1); border-radius:6px; color:#ef4444;">🚨 Service Recovery Case Opened: <strong>${d.case_created.id}</strong> (Severity: ${d.case_created.severity})</div>` : ''}
          <div style="padding:10px; border:1px dashed var(--border-medium); border-radius:6px; text-align:center;">
            If you would like to share your experience publicly, you can do it on our Google page (optional):<br>
            <a href="javascript:void(0)" style="color:#60a5fa; font-weight:700;">${d.public_review_url}</a>
          </div>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-primary" onclick="window.State.closeModal(); window.FeedbackModule.render();">Done</button>`
    });
  },

  async updateCase(id, status) {
    const res = await fetch(`/api/feedback/cases/${id}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, actor: window.State?.currentUser?.name || 'Branch Manager' })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.showToast(d.message, 'success');
    this.render();
  },

  async resolveCasePrompt(id) {
    const notes = prompt('Enter resolution notes (confirmed with customer):');
    if (!notes || !notes.trim()) return;
    const res = await fetch(`/api/feedback/cases/${id}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'CLOSED',
        resolution: 'REWORK',
        resolution_notes: notes.trim(),
        customer_confirmed_resolved: true,
        actor: window.State?.currentUser?.name || 'Branch Manager'
      })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.showToast(d.message, 'success');
    this.render();
  },

  async replyGooglePrompt(id) {
    const txt = prompt('Enter polite public reply (no customer phone/vehicle/personal details):');
    if (!txt || !txt.trim()) return;
    const res = await fetch('/api/feedback/google-reviews/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, reply_text: txt.trim(), replied_by: window.State?.currentUser?.name || 'Manager' })
    });
    const d = await res.json();
    window.State.showToast(d.message, 'success');
    this.render();
  }
};
