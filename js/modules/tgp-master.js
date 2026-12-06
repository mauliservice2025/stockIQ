window.TgpMasterModule = {
  _loadedFromServer: false,

  renderTabHtml() {
    this.ensureLoaded();

    const slabs = (window.DB && typeof window.DB.getTgpSlabs === 'function')
      ? window.DB.getTgpSlabs().slice().sort((a, b) => Number(a.min_tgp_pct) - Number(b.min_tgp_pct))
      : [];

    return `
      <div class="module-content" style="display: flex; flex-direction: column; gap: 16px;">
        <div class="card" style="padding: 16px 20px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
          <div>
            <h2 style="margin: 0; font-size: 18px; font-weight: 800; display: flex; align-items: center; gap: 8px;">
              <span>🛡️ TGP (Total Gross Profit) Configuration Master</span>
              <span class="badge badge-primary" style="font-size: 10.5px;">Parts Only • Labour Exempt</span>
            </h2>
            <div style="font-size: 12.5px; color: var(--text-muted); margin-top: 4px;">
              Enforces margin-protected maximum discount slabs on Spare Parts &amp; Consumables using <code>((MRP − Purchase Cost) / MRP) × 100</code>. Labour charges remain TGP-exempt.
            </div>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn btn-sm btn-ghost" onclick="window.TgpMasterModule.resetToDefault()">↺ Reset Default Matrix</button>
            <button type="button" class="btn btn-sm btn-primary" style="font-weight: 700;" onclick="window.TgpMasterModule.showSlabModal()">+ Add TGP Slab</button>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 16px; align-items: start;">
          <div class="card" style="padding: 16px;">
            <div style="font-size: 14px; font-weight: 700; margin-bottom: 10px;">TGP Discount Matrix (${slabs.length} Slabs)</div>
            <div class="table-responsive">
              <table class="data-table" style="width: 100%; font-size: 12.5px;">
                <thead>
                  <tr>
                    <th>Slab Name</th>
                    <th style="text-align: right;">Min TGP %</th>
                    <th style="text-align: right;">Max TGP %</th>
                    <th style="text-align: right;">Max Discount %</th>
                    <th>Lock / Policy</th>
                    <th>Status</th>
                    <th style="text-align: right;">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${slabs.map(s => {
                    const maxDisc = Number(s.max_discount_pct || 0);
                    return `
                      <tr>
                        <td style="font-weight: 700;">${s.slab_name || 'Margin Slab'}</td>
                        <td style="text-align: right;" class="cell-mono">${Number(s.min_tgp_pct).toFixed(1)}%</td>
                        <td style="text-align: right;" class="cell-mono">${Number(s.max_tgp_pct).toFixed(1)}%</td>
                        <td style="text-align: right; font-weight: 800; color: ${maxDisc === 0 ? '#ef4444' : '#10b981'};" class="cell-mono">${maxDisc.toFixed(1)}%</td>
                        <td>
                          ${maxDisc === 0
                            ? '<span class="badge badge-danger" style="font-size: 10.5px;">🔒 0% Max Disc (Protected)</span>'
                            : `<span class="badge badge-success" style="font-size: 10.5px;">Up to ${maxDisc}% Allowed</span>`}
                        </td>
                        <td>
                          <span class="badge ${s.is_active !== false ? 'badge-success' : 'badge-subtle'}" style="font-size: 10.5px;">
                            ${s.is_active !== false ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td style="text-align: right; white-space: nowrap;">
                          <button type="button" class="btn btn-xs btn-ghost" title="Edit Slab" onclick="window.TgpMasterModule.showSlabModal('${s.id}')">✏️</button>
                          <button type="button" class="btn btn-xs btn-ghost" style="color: var(--color-danger);" title="Delete Slab" onclick="window.TgpMasterModule.deleteSlab('${s.id}')">🗑️</button>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card" style="padding: 16px; display: flex; flex-direction: column; gap: 12px;">
            <div style="font-size: 14px; font-weight: 700;">🧮 Live TGP Margin Simulator</div>
            <div class="form-group" style="margin: 0;">
              <label class="form-label" style="font-size: 12px;">Purchase Cost (₹)</label>
              <input type="number" id="tgp-sim-cost" class="form-control cell-mono" value="100" min="0" step="any" oninput="window.TgpMasterModule.updateSimulator()" />
            </div>
            <div class="form-group" style="margin: 0;">
              <label class="form-label" style="font-size: 12px;">MRP (₹)</label>
              <input type="number" id="tgp-sim-mrp" class="form-control cell-mono" value="110" min="1" step="any" oninput="window.TgpMasterModule.updateSimulator()" />
            </div>
            <div id="tgp-sim-result" style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 12px;">
            </div>
          </div>
        </div>
      </div>
    `;
  },

  render(container) {
    if (!container) return;
    this.container = container;
    container.innerHTML = this.renderTabHtml();
    this.updateSimulator();
  },

  refresh() {
    if (window.StoreInventoryModule && window.location.hash === '#/tgp-master') {
      window.StoreInventoryModule.activeTab = 'TGP_MASTER';
      window.StoreInventoryModule.render();
      return;
    }
    if (this.container) this.render(this.container);
  },

  ensureLoaded() {
    if (this._loadedFromServer) return;
    this._loadedFromServer = true;
    fetch('/api/tgp-slabs')
      .then(r => r.ok ? r.json() : null)
      .then(rows => {
        if (Array.isArray(rows) && rows.length > 0 && window.DB && window.DB.data) {
          window.DB.data.tgpSlabs = rows;
          window.DB.saveData();
          if (window.location.hash === '#/tgp-master') this.refresh();
        }
      })
      .catch(() => {});
  },

  updateSimulator() {
    const cost = Number((document.getElementById('tgp-sim-cost') || {}).value || 0);
    const mrp = Number((document.getElementById('tgp-sim-mrp') || {}).value || 0);
    const box = document.getElementById('tgp-sim-result');
    if (!box) return;
    if (mrp <= 0 || cost <= 0) {
      box.innerHTML = `<div style="font-size: 12px; color: #ef4444; font-weight: 700;">🔒 Missing MRP or Cost — Locked at 0% Max Discount</div>`;
      return;
    }
    const tgp = ((mrp - cost) / mrp) * 100;
    const maxDisc = (window.DB && typeof window.DB.lookupTgpMaxDiscount === 'function') ? window.DB.lookupTgpMaxDiscount(tgp) : 0;
    box.innerHTML = `
      <div style="display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 6px;">
        <span>Calculated TGP %:</span>
        <strong class="cell-mono" style="color: ${tgp <= 25 ? '#ef4444' : '#10b981'};">${tgp.toFixed(2)}%</strong>
      </div>
      <div style="display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 8px;">
        <span>Max Allowed Discount:</span>
        <strong class="cell-mono">${maxDisc.toFixed(1)}% (₹${((mrp * maxDisc) / 100).toFixed(2)})</strong>
      </div>
      <div>
        ${maxDisc === 0
          ? '<span class="badge badge-danger" style="font-size: 11px;">🔒 0% Max Discount - Protected Low Margin</span>'
          : `<span class="badge badge-success" style="font-size: 11px;">✓ Up to ${maxDisc}% Discount Allowed on Part</span>`}
      </div>
    `;
  },

  showSlabModal(slabId = null) {
    const slabs = (window.DB && typeof window.DB.getTgpSlabs === 'function') ? window.DB.getTgpSlabs() : [];
    const existing = slabId ? slabs.find(s => s.id === slabId) : null;
    const contentHtml = `
      <form onsubmit="event.preventDefault(); window.TgpMasterModule.saveSlab('${existing ? existing.id : ''}');" style="display: flex; flex-direction: column; gap: 12px;">
        <div class="form-group">
          <label class="form-label" style="font-size: 12px; font-weight: 600;">Slab Name <span style="color: var(--color-danger)">*</span></label>
          <input type="text" id="tgp-slab-name" class="form-control" value="${existing ? existing.slab_name : ''}" required placeholder="e.g. Standard Margin" />
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px;">
          <div class="form-group">
            <label class="form-label" style="font-size: 12px; font-weight: 600;">Min TGP %</label>
            <input type="number" id="tgp-min" class="form-control cell-mono" step="0.1" min="0" max="100" value="${existing ? existing.min_tgp_pct : 0}" required />
          </div>
          <div class="form-group">
            <label class="form-label" style="font-size: 12px; font-weight: 600;">Max TGP %</label>
            <input type="number" id="tgp-max" class="form-control cell-mono" step="0.1" min="0" max="100" value="${existing ? existing.max_tgp_pct : 100}" required />
          </div>
          <div class="form-group">
            <label class="form-label" style="font-size: 12px; font-weight: 600;">Max Discount %</label>
            <input type="number" id="tgp-disc" class="form-control cell-mono" step="0.5" min="0" max="100" value="${existing ? existing.max_discount_pct : 10}" required />
          </div>
        </div>
        <div class="form-group">
          <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
            <input type="checkbox" id="tgp-active" ${!existing || existing.is_active !== false ? 'checked' : ''} />
            <span>Active Slab</span>
          </label>
        </div>
        <div style="display: flex; justify-content: flex-end; gap: 8px;">
          <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary" style="font-weight: 700;">Save TGP Slab</button>
        </div>
      </form>
    `;
    window.State.showModal({ title: existing ? 'Edit TGP Slab' : 'Add TGP Slab', contentHtml, maxWidth: '520px' });
  },

  async saveSlab(existingId) {
    const payload = {
      id: existingId || ('TGP-SLAB-' + Date.now()),
      plant_id: 'ALL',
      slab_name: ((document.getElementById('tgp-slab-name') || {}).value || '').trim(),
      min_tgp_pct: Number((document.getElementById('tgp-min') || {}).value || 0),
      max_tgp_pct: Number((document.getElementById('tgp-max') || {}).value || 100),
      max_discount_pct: Number((document.getElementById('tgp-disc') || {}).value || 0),
      is_active: Boolean((document.getElementById('tgp-active') || {}).checked)
    };
    if (payload.min_tgp_pct > payload.max_tgp_pct) {
      window.State.showToast('Min TGP % cannot exceed Max TGP %.', 'danger');
      return;
    }
    try {
      const res = await fetch('/api/tgp-slabs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const saved = await res.json();
      if (!res.ok) {
        window.State.showToast(saved.error || 'Failed to save TGP slab.', 'danger');
        return;
      }
      const list = window.DB.getTgpSlabs();
      const idx = list.findIndex(s => s.id === saved.id);
      if (idx >= 0) list[idx] = saved;
      else list.push(saved);
      window.DB.saveData();
      window.State.closeModal();
      window.State.showToast('TGP Slab saved.', 'success');
      this.refresh();
    } catch (e) {
      window.State.showToast('Network error saving TGP slab.', 'danger');
    }
  },

  async deleteSlab(slabId) {
    if (!window.confirm('Delete this TGP slab?')) return;
    try {
      await fetch('/api/tgp-slabs/' + encodeURIComponent(slabId), { method: 'DELETE' });
      window.DB.data.tgpSlabs = window.DB.getTgpSlabs().filter(s => s.id !== slabId);
      window.DB.saveData();
      window.State.showToast('TGP Slab deleted.', 'info');
      this.refresh();
    } catch (e) {
      window.State.showToast('Failed to delete TGP slab.', 'danger');
    }
  },

  async resetToDefault() {
    try {
      const res = await fetch('/api/tgp-slabs/reset', { method: 'POST' });
      const rows = await res.json();
      window.DB.data.tgpSlabs = Array.isArray(rows) ? rows : window.DB.getDefaultTgpSlabs();
      window.DB.saveData();
      window.State.showToast('TGP Discount Matrix reset to defaults.', 'success');
      this.refresh();
    } catch (e) {
      window.DB.data.tgpSlabs = window.DB.getDefaultTgpSlabs();
      window.DB.saveData();
      this.refresh();
    }
  }
};
