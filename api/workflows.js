/**
 * ============================================================================
 * WORKFLOW MANAGEMENT ENGINE API (api/workflows.js)
 * ============================================================================
 * Provides configurable workflow definitions and Organization / Facility-level
 * activation & parameter overrides.
 *
 * Built-in Workflows:
 *   1. GST_APPLICABILITY           - Independent Parts & Labour GST toggles
 *   2. ADVANCE_PAYMENT_APPLICABILITY - Job Card / Vehicle Advance Collection,
 *                                      Adjustment & Immediate Refund
 * ============================================================================
 */

const BUILTIN_WORKFLOWS = [
  {
    id: 'WF-DEF-GST',
    workflow_code: 'GST_APPLICABILITY',
    workflow_name: 'GST Applicability Workflow',
    category: 'TAXATION_AND_BILLING',
    description: 'Configure whether GST is applicable on Parts (item-wise Item Master GST rates), Labour (Service Master tax_rate), both, or neither across Job Card and Counter Sales billing.',
    default_enabled: true,
    default_config: {
      gst_on_parts: true,
      gst_on_labour: true,
      apply_parts_gst_to_counter_sales: true,
      labour_fallback_rate: 18
    },
    config_schema: {
      fields: [
        { key: 'gst_on_parts', label: 'GST Applicable on Parts', type: 'boolean', description: 'Calculate item-wise GST on spare parts as configured in Item Master (applies to Job Card & Counter Sales).' },
        { key: 'gst_on_labour', label: 'GST Applicable on Labour', type: 'boolean', description: 'Calculate GST on labour charges as per service-specific tax_rate configured in Service Master.' }
      ]
    },
    is_system_defined: true,
    is_active: true
  },
  {
    id: 'WF-DEF-ADVANCE',
    workflow_code: 'ADVANCE_PAYMENT_APPLICABILITY',
    workflow_name: 'Advance Payment Applicability Workflow',
    category: 'BILLING_AND_COLLECTIONS',
    description: 'Enable Collect Advance on Job Card List, multiple advance receipts per Job Card/Vehicle, final bill advance adjustment (excess/deficit/multi-receipt), vehicle-level balance retention, and immediate refunds.',
    default_enabled: true,
    default_config: {
      allow_multiple_advances: true,
      block_after_billed: true,
      keep_balance_scope: 'VEHICLE_NUMBER',
      immediate_refund: true
    },
    config_schema: {
      fields: [
        { key: 'allow_multiple_advances', label: 'Allow Multiple Advance Collections', type: 'boolean', description: 'Allow collecting multiple advance receipts against the same Job Card / Vehicle.' },
        { key: 'block_after_billed', label: 'Block Advance After Bill / Delivery', type: 'boolean', description: 'Disable Collect Advance once a Job Card is billed, settled, or vehicle delivered.' }
      ]
    },
    is_system_defined: true,
    is_active: true
  }
];

let tablesEnsured = false;

async function ensureWorkflowTables(pg, apiData) {
  apiData.workflow_definitions = apiData.workflow_definitions || [];
  apiData.workflow_configurations = apiData.workflow_configurations || [];

  // Seed in-memory fallback definitions if empty
  for (const wf of BUILTIN_WORKFLOWS) {
    if (!apiData.workflow_definitions.some(d => d.workflow_code === wf.workflow_code)) {
      apiData.workflow_definitions.push({
        ...wf,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
    if (!apiData.workflow_configurations.some(c => c.workflow_code === wf.workflow_code && c.facility_id === 'ORG_DEFAULT')) {
      apiData.workflow_configurations.push({
        id: `WF-CFG-${wf.workflow_code}-ORG`,
        workflow_code: wf.workflow_code,
        scope_type: 'ORGANIZATION',
        facility_id: 'ORG_DEFAULT',
        is_enabled: wf.default_enabled,
        config_json: { ...wf.default_config },
        updated_by: 'System',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
  }

  if (tablesEnsured || !pg || !pg.isAvailable()) return;

  try {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS workflow_definitions (
        id VARCHAR(50) PRIMARY KEY,
        workflow_code VARCHAR(80) UNIQUE NOT NULL,
        workflow_name VARCHAR(150) NOT NULL,
        category VARCHAR(80) NOT NULL DEFAULT 'BILLING_AND_OPERATIONS',
        description TEXT,
        config_schema JSONB DEFAULT '{}'::jsonb,
        default_enabled BOOLEAN DEFAULT TRUE,
        default_config JSONB DEFAULT '{}'::jsonb,
        is_system_defined BOOLEAN DEFAULT TRUE,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pg.query(`
      CREATE TABLE IF NOT EXISTS workflow_configurations (
        id VARCHAR(50) PRIMARY KEY,
        workflow_code VARCHAR(80) NOT NULL REFERENCES workflow_definitions(workflow_code),
        scope_type VARCHAR(20) NOT NULL DEFAULT 'ORGANIZATION',
        facility_id VARCHAR(50) NOT NULL DEFAULT 'ORG_DEFAULT',
        is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_by VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workflow_code, facility_id)
      );
    `);

    await pg.query(`CREATE INDEX IF NOT EXISTS idx_wf_cfg_code_fac ON workflow_configurations(workflow_code, facility_id);`);

    for (const wf of BUILTIN_WORKFLOWS) {
      await pg.query(`
        INSERT INTO workflow_definitions (
          id, workflow_code, workflow_name, category, description,
          config_schema, default_enabled, default_config, is_system_defined, is_active
        ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10)
        ON CONFLICT (workflow_code) DO NOTHING
      `, [
        wf.id, wf.workflow_code, wf.workflow_name, wf.category, wf.description,
        JSON.stringify(wf.config_schema), wf.default_enabled, JSON.stringify(wf.default_config),
        wf.is_system_defined, wf.is_active
      ]);

      await pg.query(`
        INSERT INTO workflow_configurations (
          id, workflow_code, scope_type, facility_id, is_enabled, config_json, updated_by
        ) VALUES ($1, $2, 'ORGANIZATION', 'ORG_DEFAULT', $3, $4::jsonb, 'System')
        ON CONFLICT (workflow_code, facility_id) DO NOTHING
      `, [
        `WF-CFG-${wf.workflow_code}-ORG`,
        wf.workflow_code,
        wf.default_enabled,
        JSON.stringify(wf.default_config)
      ]);
    }

    tablesEnsured = true;
  } catch (err) {
    console.warn('[Workflows] Table ensure warning:', err.message);
  }
}

async function loadDefinitionsAndConfigs(pg, apiData) {
  await ensureWorkflowTables(pg, apiData);

  let definitions = [];
  let configurations = [];

  if (pg && pg.isAvailable()) {
    try {
      const defRes = await pg.query('SELECT * FROM workflow_definitions WHERE is_active = TRUE ORDER BY is_system_defined DESC, created_at ASC');
      const cfgRes = await pg.query('SELECT * FROM workflow_configurations ORDER BY scope_type DESC, facility_id ASC');
      definitions = defRes.rows || [];
      configurations = cfgRes.rows || [];
    } catch (err) {
      console.warn('[Workflows] DB read fallback:', err.message);
    }
  }

  if (definitions.length === 0) {
    definitions = apiData.workflow_definitions.filter(d => d.is_active !== false);
  }
  if (configurations.length === 0) {
    configurations = apiData.workflow_configurations;
  }

  return { definitions, configurations };
}

function resolveEffectiveWorkflows(definitions, configurations, facilityId) {
  const effective = {};
  const facId = (facilityId && facilityId !== 'ALL') ? String(facilityId).trim() : 'ORG_DEFAULT';

  for (const def of definitions) {
    const code = def.workflow_code;
    const facCfg = facId !== 'ORG_DEFAULT'
      ? configurations.find(c => c.workflow_code === code && String(c.facility_id) === facId)
      : null;
    const orgCfg = configurations.find(c => c.workflow_code === code && c.facility_id === 'ORG_DEFAULT');

    const chosen = facCfg || orgCfg;
    const baseConfig = typeof def.default_config === 'object' && def.default_config ? def.default_config : {};
    const chosenConfig = chosen && typeof chosen.config_json === 'object' && chosen.config_json ? chosen.config_json : {};

    effective[code] = {
      workflow_code: code,
      workflow_name: def.workflow_name,
      category: def.category,
      is_enabled: chosen ? Boolean(chosen.is_enabled) : Boolean(def.default_enabled),
      config: { ...baseConfig, ...chosenConfig },
      source: facCfg ? 'FACILITY' : (orgCfg ? 'ORGANIZATION' : 'DEFAULT'),
      facility_id: facCfg ? facId : 'ORG_DEFAULT',
      has_facility_override: Boolean(facCfg),
      updated_by: chosen ? chosen.updated_by : 'System',
      updated_at: chosen ? chosen.updated_at : def.updated_at
    };
  }

  return effective;
}

async function handleRequest(req, res, pathname, parsedUrl, ctx) {
  const { pg, apiData, sendJson, parseBody } = ctx;
  const query = parsedUrl.query || {};

  // GET /api/workflows/effective?facility_id=XXX
  if (req.method === 'GET' && pathname === '/api/workflows/effective') {
    const { definitions, configurations } = await loadDefinitionsAndConfigs(pg, apiData);
    const effective = resolveEffectiveWorkflows(definitions, configurations, query.facility_id);
    return sendJson(res, 200, {
      facility_id: query.facility_id || 'ORG_DEFAULT',
      workflows: effective
    });
  }

  // GET /api/workflows
  if (req.method === 'GET' && pathname === '/api/workflows') {
    const { definitions, configurations } = await loadDefinitionsAndConfigs(pg, apiData);
    const effective = resolveEffectiveWorkflows(definitions, configurations, query.facility_id);
    return sendJson(res, 200, {
      definitions,
      configurations,
      effective
    });
  }

  // POST /api/workflows (Define a new workflow)
  if (req.method === 'POST' && pathname === '/api/workflows') {
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });
      await ensureWorkflowTables(pg, apiData);

      const rawCode = (body.workflow_code || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      const name = (body.workflow_name || '').trim();
      const category = (body.category || 'CUSTOM_WORKFLOW').trim().toUpperCase();
      const description = (body.description || '').trim();
      const defaultEnabled = body.default_enabled !== false;
      const defaultConfig = (body.default_config && typeof body.default_config === 'object') ? body.default_config : {};
      const configSchema = (body.config_schema && typeof body.config_schema === 'object') ? body.config_schema : { fields: [] };

      if (!rawCode || !name) {
        return sendJson(res, 400, { error: 'workflow_code and workflow_name are required.' });
      }

      const id = `WF-DEF-${Date.now()}`;
      const now = new Date().toISOString();
      const newDef = {
        id,
        workflow_code: rawCode,
        workflow_name: name,
        category,
        description,
        config_schema: configSchema,
        default_enabled: defaultEnabled,
        default_config: defaultConfig,
        is_system_defined: false,
        is_active: true,
        created_at: now,
        updated_at: now
      };

      const orgCfg = {
        id: `WF-CFG-${rawCode}-ORG`,
        workflow_code: rawCode,
        scope_type: 'ORGANIZATION',
        facility_id: 'ORG_DEFAULT',
        is_enabled: defaultEnabled,
        config_json: { ...defaultConfig },
        updated_by: body.created_by || 'Admin',
        created_at: now,
        updated_at: now
      };

      if (pg && pg.isAvailable()) {
        try {
          const exists = await pg.query('SELECT 1 FROM workflow_definitions WHERE workflow_code = $1', [rawCode]);
          if (exists.rows.length > 0) {
            return sendJson(res, 409, { error: `Workflow code '${rawCode}' already exists.` });
          }
          await pg.query(`
            INSERT INTO workflow_definitions (
              id, workflow_code, workflow_name, category, description,
              config_schema, default_enabled, default_config, is_system_defined, is_active
            ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, FALSE, TRUE)
          `, [
            id, rawCode, name, category, description,
            JSON.stringify(configSchema), defaultEnabled, JSON.stringify(defaultConfig)
          ]);
          await pg.query(`
            INSERT INTO workflow_configurations (
              id, workflow_code, scope_type, facility_id, is_enabled, config_json, updated_by
            ) VALUES ($1, $2, 'ORGANIZATION', 'ORG_DEFAULT', $3, $4::jsonb, $5)
          `, [
            orgCfg.id, rawCode, defaultEnabled, JSON.stringify(defaultConfig), orgCfg.updated_by
          ]);
        } catch (dbErr) {
          return sendJson(res, 500, { error: 'Failed to create workflow: ' + dbErr.message });
        }
      } else {
        if (apiData.workflow_definitions.some(d => d.workflow_code === rawCode)) {
          return sendJson(res, 409, { error: `Workflow code '${rawCode}' already exists.` });
        }
      }

      apiData.workflow_definitions.push(newDef);
      apiData.workflow_configurations.push(orgCfg);

      return sendJson(res, 201, { definition: newDef, configuration: orgCfg });
    });
  }

  // PUT /api/workflows/:code/config
  if (req.method === 'PUT' && pathname.startsWith('/api/workflows/') && pathname.endsWith('/config')) {
    const code = decodeURIComponent(pathname.replace('/api/workflows/', '').replace('/config', '').trim()).toUpperCase();
    return parseBody(req, async (err, body) => {
      if (err) return sendJson(res, 400, { error: 'Invalid JSON payload' });
      await ensureWorkflowTables(pg, apiData);

      const facilityId = (body.facility_id && body.facility_id !== 'ALL') ? String(body.facility_id).trim() : 'ORG_DEFAULT';
      const scopeType = facilityId === 'ORG_DEFAULT' ? 'ORGANIZATION' : 'FACILITY';
      const isEnabled = Boolean(body.is_enabled);
      const configJson = (body.config_json && typeof body.config_json === 'object') ? body.config_json : {};
      const updatedBy = (body.updated_by || 'Admin').trim();
      const cfgId = `WF-CFG-${code}-${facilityId}`;
      const now = new Date().toISOString();

      if (pg && pg.isAvailable()) {
        try {
          const defRes = await pg.query('SELECT * FROM workflow_definitions WHERE workflow_code = $1', [code]);
          if (defRes.rows.length === 0) {
            return sendJson(res, 404, { error: `Workflow '${code}' not found.` });
          }

          await pg.query(`
            INSERT INTO workflow_configurations (
              id, workflow_code, scope_type, facility_id, is_enabled, config_json, updated_by, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, NOW(), NOW())
            ON CONFLICT (workflow_code, facility_id)
            DO UPDATE SET
              scope_type = EXCLUDED.scope_type,
              is_enabled = EXCLUDED.is_enabled,
              config_json = EXCLUDED.config_json,
              updated_by = EXCLUDED.updated_by,
              updated_at = NOW()
          `, [cfgId, code, scopeType, facilityId, isEnabled, JSON.stringify(configJson), updatedBy]);
        } catch (dbErr) {
          return sendJson(res, 500, { error: 'Failed to save workflow configuration: ' + dbErr.message });
        }
      }

      const existingIdx = apiData.workflow_configurations.findIndex(
        c => c.workflow_code === code && String(c.facility_id) === facilityId
      );
      const savedCfg = {
        id: cfgId,
        workflow_code: code,
        scope_type: scopeType,
        facility_id: facilityId,
        is_enabled: isEnabled,
        config_json: configJson,
        updated_by: updatedBy,
        updated_at: now
      };
      if (existingIdx >= 0) {
        apiData.workflow_configurations[existingIdx] = { ...apiData.workflow_configurations[existingIdx], ...savedCfg };
      } else {
        apiData.workflow_configurations.push({ ...savedCfg, created_at: now });
      }

      return sendJson(res, 200, { success: true, configuration: savedCfg });
    });
  }

  // DELETE /api/workflows/:code/config?facility_id=XXX (Reset facility override to org default)
  if (req.method === 'DELETE' && pathname.startsWith('/api/workflows/') && pathname.endsWith('/config')) {
    const code = decodeURIComponent(pathname.replace('/api/workflows/', '').replace('/config', '').trim()).toUpperCase();
    const facilityId = (query.facility_id || '').trim();
    if (!facilityId || facilityId === 'ORG_DEFAULT' || facilityId === 'ALL') {
      return sendJson(res, 400, { error: 'A specific facility_id is required to reset a facility override.' });
    }

    if (pg && pg.isAvailable()) {
      try {
        await pg.query('DELETE FROM workflow_configurations WHERE workflow_code = $1 AND facility_id = $2', [code, facilityId]);
      } catch (dbErr) {
        return sendJson(res, 500, { error: 'Failed to reset facility override: ' + dbErr.message });
      }
    }

    apiData.workflow_configurations = apiData.workflow_configurations.filter(
      c => !(c.workflow_code === code && String(c.facility_id) === facilityId)
    );
    return sendJson(res, 200, { success: true, message: `Facility override removed for ${code} (${facilityId}).` });
  }

  return false;
}

module.exports = {
  BUILTIN_WORKFLOWS,
  ensureWorkflowTables,
  loadDefinitionsAndConfigs,
  resolveEffectiveWorkflows,
  handleRequest
};
