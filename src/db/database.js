let DatabaseSync;
try {
  DatabaseSync = require('node:sqlite').DatabaseSync;
  if (!DatabaseSync) throw new Error('DatabaseSync not found');
} catch (e) {
  // Fallback for Node.js < v22.5 using better-sqlite3
  DatabaseSync = require('better-sqlite3');
}
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { generateCirpassSocMapping } = require('../services/cirpass_mapper');
const { generateRiskProfile, evaluateBomRiskProfile } = require('../services/risk_shield');

const DB_PATH = process.env.SOC_DB_PATH
  ? path.resolve(process.env.SOC_DB_PATH)
  : path.join(__dirname, '../../data/soc_database.sqlite');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

// Ensure data directory exists
const dataDir = path.dirname(DB_PATH);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new DatabaseSync(DB_PATH);

// Initialize schema
function initDatabase() {
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);
}

// Upsert a canonical substance
function upsertSubstance(substance) {
  const id = substance.id || `cas-${substance.identifiers.cas_number.replace(/\s+/g, '')}`;
  const cas = substance.identifiers.cas_number.trim();
  const ec = substance.identifiers.ec_number ? substance.identifiers.ec_number.trim() : null;
  const name = substance.identifiers.preferred_name;
  const iupac = substance.identifiers.iupac_name || null;
  const formula = substance.identifiers.molecular_formula || null;
  const mw = substance.identifiers.molecular_weight || null;
  const smiles = substance.identifiers.canonical_smiles || null;
  const inchikey = substance.identifiers.inchikey || null;
  const pubchemCid = substance.identifiers.pubchem_cid || null;
  const dtxsid = substance.identifiers.dtxsid || null;
  const structureUrl = substance.identifiers.structure_2d_url || (pubchemCid ? `https://pubchem.ncbi.nlm.nih.gov/image/imgsrv.fcgi?cid=${pubchemCid}&t=l` : null);
  
  const categories = JSON.stringify(substance.concern_categories || []);
  const signalWord = substance.ghs_classification?.signal_word || 'None';
  
  const isSvhc = substance.regulatory_status?.echa_svhc?.is_listed ? 1 : 0;
  const prioLevel = substance.prio_status?.priority_level || 'None';
  const isRohs = substance.regulatory_status?.rohs_restricted?.is_restricted ? 1 : 0;
  const isPop = substance.regulatory_status?.stockholm_pop?.is_listed ? 1 : 0;
  const isCarc = substance.toxicology?.carcinogenicity?.is_carcinogenic ? 1 : 0;
  const isEd = substance.toxicology?.endocrine_disruption?.is_disruptor ? 1 : 0;
  const isPbt = substance.ecotoxicology?.pbt_classification?.is_pbt ? 1 : 0;
  const isPfas = (substance.concern_categories || []).includes('PFAS_FOREVER_CHEMICAL') ? 1 : 0;

  const now = new Date().toISOString();
  const createdAt = substance.created_at || now;
  const updatedAt = now;

  substance.id = id;
  substance.created_at = createdAt;
  substance.updated_at = updatedAt;
  if (!substance.identifiers.structure_2d_url && structureUrl) {
    substance.identifiers.structure_2d_url = structureUrl;
  }

  // Ensure CIRPASS-2 DPP mapping is attached
  if (!substance.cirpass_dpp) {
    substance.cirpass_dpp = generateCirpassSocMapping(substance);
  }

  // Ensure Project: SOC-Shield Multi-Regional Risk Profile is attached
  if (!substance.risk_profile) {
    substance.risk_profile = generateRiskProfile(substance);
  }

  const severityScore = substance.risk_profile.severity_score;
  const isEuViolation = substance.risk_profile.eu_compliance.status === 'Action Required' ? 1 : 0;
  const isPrioRisk = substance.risk_profile.se_strategic_warning.is_pri_risk ? 1 : 0;
  const isProp65 = substance.risk_profile.us_market_readiness.is_prop65 ? 1 : 0;
  const alertLevel = substance.risk_profile.alert_level;

  const dataJson = JSON.stringify(substance);

  const stmt = db.prepare(`
    INSERT INTO substances (
      id, cas_number, ec_number, preferred_name, iupac_name,
      molecular_formula, molecular_weight, canonical_smiles, inchikey,
      pubchem_cid, dtxsid, structure_2d_url, concern_categories,
      signal_word, is_svhc, prio_level, is_rohs, is_pop,
      is_carcinogenic, is_endocrine_disruptor, is_pbt, is_pfas,
      severity_score, is_eu_violation, is_prio_risk, is_prop65, alert_level,
      data_json, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?
    )
    ON CONFLICT(cas_number) DO UPDATE SET
      ec_number = excluded.ec_number,
      preferred_name = excluded.preferred_name,
      iupac_name = excluded.iupac_name,
      molecular_formula = excluded.molecular_formula,
      molecular_weight = excluded.molecular_weight,
      canonical_smiles = excluded.canonical_smiles,
      inchikey = excluded.inchikey,
      pubchem_cid = excluded.pubchem_cid,
      dtxsid = excluded.dtxsid,
      structure_2d_url = excluded.structure_2d_url,
      concern_categories = excluded.concern_categories,
      signal_word = excluded.signal_word,
      is_svhc = excluded.is_svhc,
      prio_level = excluded.prio_level,
      is_rohs = excluded.is_rohs,
      is_pop = excluded.is_pop,
      is_carcinogenic = excluded.is_carcinogenic,
      is_endocrine_disruptor = excluded.is_endocrine_disruptor,
      is_pbt = excluded.is_pbt,
      is_pfas = excluded.is_pfas,
      severity_score = excluded.severity_score,
      is_eu_violation = excluded.is_eu_violation,
      is_prio_risk = excluded.is_prio_risk,
      is_prop65 = excluded.is_prop65,
      alert_level = excluded.alert_level,
      data_json = excluded.data_json,
      updated_at = excluded.updated_at
  `);

  stmt.run(
    id, cas, ec, name, iupac,
    formula, mw, smiles, inchikey,
    pubchemCid, dtxsid, structureUrl, categories,
    signalWord, isSvhc, prioLevel, isRohs, isPop,
    isCarc, isEd, isPbt, isPfas,
    severityScore, isEuViolation, isPrioRisk, isProp65, alertLevel,
    dataJson, createdAt, updatedAt
  );

  // Update FTS index
  try {
    const deleteFts = db.prepare('DELETE FROM fts_substances WHERE id = ?');
    deleteFts.run(id);

    const synonymsText = (substance.identifiers.synonyms || []).join(' ');
    const insertFts = db.prepare(`
      INSERT INTO fts_substances (id, cas_number, ec_number, preferred_name, iupac_name, synonyms, molecular_formula, concern_categories)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertFts.run(id, cas, ec || '', name, iupac || '', synonymsText, formula || '', categories);
  } catch (err) {
    console.error('FTS index update warning:', err.message);
  }

  return substance;
}

// Get by ID, CAS, or EC
function getSubstance(identifier) {
  if (!identifier) return null;
  const clean = identifier.trim();

  const stmt = db.prepare(`
    SELECT data_json FROM substances
    WHERE id = ? OR cas_number = ? OR ec_number = ? OR dtxsid = ?
    LIMIT 1
  `);
  const row = stmt.get(clean, clean, clean, clean);
  if (!row) return null;
  const sub = JSON.parse(row.data_json);
  if (sub.risk_profile) {
    sub.severity_score = sub.risk_profile.severity_score;
    sub.alert_level = sub.risk_profile.alert_level;
  }
  return sub;
}

// Update substance image with generated AI specimen image
function updateSubstanceImage(identifier, imageUrl, prompt = null) {
  if (!identifier || !imageUrl) return null;
  const sub = getSubstance(identifier);
  if (!sub) return null;

  sub.identifiers.structure_2d_url = imageUrl;
  sub.identifiers.specimen_image_url = imageUrl;
  if (prompt) {
    sub.specimen_image_prompt = prompt;
  }
  sub.updated_at = new Date().toISOString();

  const dataJson = JSON.stringify(sub);
  const stmt = db.prepare(`
    UPDATE substances
    SET structure_2d_url = ?, data_json = ?, updated_at = ?
    WHERE id = ? OR cas_number = ?
  `);
  stmt.run(imageUrl, dataJson, sub.updated_at, sub.id, sub.identifiers.cas_number);
  return sub;
}

// Search and filter (supports Project: SOC-Shield 3-Lens and Severity Filtering)
function searchSubstances({ query, category, regulatoryList, lens, severity, alertLevel, limit = 50, offset = 0 }) {
  let whereClauses = [];
  let params = [];

  if (query && query.trim()) {
    const q = query.trim();
    // Check if query matches FTS or exact CAS / name / formula
    try {
      // Safe FTS query
      const ftsTerm = q.replace(/["*]/g, '') + '*';
      whereClauses.push(`id IN (SELECT id FROM fts_substances WHERE fts_substances MATCH ?)`);
      params.push(ftsTerm);
    } catch {
      whereClauses.push(`(cas_number LIKE ? OR preferred_name LIKE ? OR ec_number LIKE ? OR molecular_formula LIKE ?)`);
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
  }

  // Project: SOC-Shield Multi-Regional Lens Filters
  if (lens && lens !== 'all') {
    if (lens === 'standard') {
      // Standard View: Only items that are illegal in the EU (The "Red" list / Severity 2)
      whereClauses.push(`is_eu_violation = 1`);
    } else if (lens === 'development') {
      // Development View: Both EU violations and Swedish "Horizon" warnings (The "Warning" list)
      whereClauses.push(`(is_eu_violation = 1 OR is_prio_risk = 1)`);
    } else if (lens === 'export') {
      // Global Export View: All the above plus US-specific restrictions (Prop 65)
      whereClauses.push(`(is_eu_violation = 1 OR is_prio_risk = 1 OR is_prop65 = 1)`);
    }
  }

  if (severity !== undefined && severity !== null && severity !== '') {
    whereClauses.push(`severity_score = ?`);
    params.push(Number(severity));
  }

  if (alertLevel && alertLevel !== 'ALL') {
    whereClauses.push(`alert_level = ?`);
    params.push(String(alertLevel).toUpperCase());
  }

  if (category && category !== 'ALL') {
    if (category === 'CIRPASS_ESPR') {
      whereClauses.push(`data_json LIKE '%"cirpass_dpp"%' AND data_json NOT LIKE '%"espr_category":"NONE"%'`);
    } else {
      whereClauses.push(`concern_categories LIKE ?`);
      params.push(`%${category}%`);
    }
  }

  if (regulatoryList) {
    if (regulatoryList === 'SVHC') {
      whereClauses.push(`is_svhc = 1`);
    } else if (regulatoryList === 'PRIO_PHASE_OUT') {
      whereClauses.push(`prio_level = 'Phase-out'`);
    } else if (regulatoryList === 'PRIO_RISK_REDUCTION') {
      whereClauses.push(`prio_level = 'Priority risk-reduction'`);
    } else if (regulatoryList === 'ROHS') {
      whereClauses.push(`is_rohs = 1`);
    } else if (regulatoryList === 'POPS') {
      whereClauses.push(`is_pop = 1`);
    } else if (regulatoryList === 'PFAS') {
      whereClauses.push(`is_pfas = 1`);
    } else if (regulatoryList === 'CMR' || regulatoryList === 'CARCINOGENS') {
      whereClauses.push(`is_carcinogenic = 1`);
    } else if (regulatoryList === 'ENDOCRINE_DISRUPTORS') {
      whereClauses.push(`is_endocrine_disruptor = 1`);
    } else if (regulatoryList === 'PROP65') {
      whereClauses.push(`is_prop65 = 1`);
    }
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  // Get total count
  const countStmt = db.prepare(`SELECT COUNT(*) as total FROM substances ${whereSql}`);
  const countRow = countStmt.get(...params);
  const total = countRow ? Number(countRow.total) : 0;

  // Get page
  const selectSql = `
    SELECT data_json FROM substances
    ${whereSql}
    ORDER BY severity_score DESC, is_eu_violation DESC, is_prio_risk DESC, is_prop65 DESC, preferred_name ASC
    LIMIT ? OFFSET ?
  `;
  const selectStmt = db.prepare(selectSql);
  const rows = selectStmt.all(...params, limit, offset);

  return {
    total,
    limit,
    offset,
    items: rows.map(r => {
      const item = JSON.parse(r.data_json);
      if (item.risk_profile) {
        item.severity_score = item.risk_profile.severity_score;
        item.alert_level = item.risk_profile.alert_level;
      }
      return item;
    })
  };
}

// Batch compliance checker with SOC-Shield Multi-Regional Risk Profiling
function checkCompliance(casList) {
  if (!Array.isArray(casList)) return [];

  const foundSubstances = [];
  const results = [];

  for (const rawCas of casList) {
    const cleanCas = String(rawCas).trim();
    if (!cleanCas) continue;

    const substance = getSubstance(cleanCas);
    if (substance) {
      foundSubstances.push(substance);
      const profile = substance.risk_profile || generateRiskProfile(substance);
      const isSvhc = !!substance.regulatory_status?.echa_svhc?.is_listed;
      const isRohs = !!substance.regulatory_status?.rohs_restricted?.is_restricted;
      const isAnnexXiv = !!substance.regulatory_status?.reach_annex_xiv?.is_listed;
      const isAnnexXvii = !!substance.regulatory_status?.reach_annex_xvii?.is_restricted;
      const isPop = !!substance.regulatory_status?.stockholm_pop?.is_listed;
      const prioLevel = substance.prio_status?.priority_level || 'None';

      results.push({
        cas_number: cleanCas,
        found: true,
        preferred_name: substance.identifiers.preferred_name,
        ec_number: substance.identifiers.ec_number,
        risk_level: profile.alert_level,
        severity_score: profile.severity_score,
        alert_level: profile.alert_level,
        risk_profile: profile,
        is_compliant: profile.severity_score === 0,
        flags: {
          echa_svhc: isSvhc,
          reach_annex_xiv: isAnnexXiv,
          reach_annex_xvii: isAnnexXvii,
          rohs: isRohs,
          stockholm_pop: isPop,
          prio_level: prioLevel,
          prop65: profile.us_market_readiness.is_prop65
        },
        concern_categories: substance.concern_categories,
        substance_id: substance.id
      });
    } else {
      results.push({
        cas_number: cleanCas,
        found: false,
        preferred_name: null,
        ec_number: null,
        risk_level: 'UNKNOWN',
        severity_score: null,
        alert_level: 'UNKNOWN',
        risk_profile: null,
        is_compliant: null,
        flags: null,
        concern_categories: [],
        note: 'Not found in database. Use /api/substances/enrich to fetch from open databases.'
      });
    }
  }

  return results;
}

// SOC-Shield multi-regional statistics
function getShieldStatistics() {
  const totalStmt = db.prepare('SELECT COUNT(*) as c FROM substances');
  const total = Number(totalStmt.get().c);

  const sev2Stmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE severity_score = 2');
  const sev1StratStmt = db.prepare("SELECT COUNT(*) as c FROM substances WHERE alert_level = 'STRATEGIC'");
  const sev1RegStmt = db.prepare("SELECT COUNT(*) as c FROM substances WHERE alert_level = 'REGIONAL'");
  const sev0Stmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE severity_score = 0');

  const euViolStmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_eu_violation = 1');
  const prioRiskStmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_prio_risk = 1');
  const prop65Stmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_prop65 = 1');

  const devLensStmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_eu_violation = 1 OR is_prio_risk = 1');
  const exportLensStmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_eu_violation = 1 OR is_prio_risk = 1 OR is_prop65 = 1');

  return {
    total_substances: total,
    severity_breakdown: {
      severity_2_legal_risk: Number(sev2Stmt.get().c),
      severity_1_strategic_risk: Number(sev1StratStmt.get().c),
      severity_1_regional_risk: Number(sev1RegStmt.get().c),
      severity_0_nominal: Number(sev0Stmt.get().c)
    },
    regional_counts: {
      eu_compliance_gate: Number(euViolStmt.get().c),
      se_horizon_watch: Number(prioRiskStmt.get().c),
      us_market_readiness: Number(prop65Stmt.get().c)
    },
    lens_counts: {
      standard_lens: Number(euViolStmt.get().c),
      development_lens: Number(devLensStmt.get().c),
      export_lens: Number(exportLensStmt.get().c),
      all_catalog: total
    }
  };
}

// Global statistics HUD
function getStatistics() {
  const totalStmt = db.prepare('SELECT COUNT(*) as c FROM substances');
  const total = Number(totalStmt.get().c);

  const svhcStmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_svhc = 1');
  const svhc = Number(svhcStmt.get().c);

  const prioPhaseOutStmt = db.prepare("SELECT COUNT(*) as c FROM substances WHERE prio_level = 'Phase-out'");
  const prioPhaseOut = Number(prioPhaseOutStmt.get().c);

  const prioRiskRedStmt = db.prepare("SELECT COUNT(*) as c FROM substances WHERE prio_level = 'Priority risk-reduction'");
  const prioRiskRed = Number(prioRiskRedStmt.get().c);

  const pfasStmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_pfas = 1');
  const pfas = Number(pfasStmt.get().c);

  const carcStmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_carcinogenic = 1');
  const carcinogens = Number(carcStmt.get().c);

  const edStmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_endocrine_disruptor = 1');
  const endocrineDisruptors = Number(edStmt.get().c);

  const rohsStmt = db.prepare('SELECT COUNT(*) as c FROM substances WHERE is_rohs = 1');
  const rohs = Number(rohsStmt.get().c);

  return {
    total_substances: total,
    breakdown: {
      echa_svhc: svhc,
      prio_phase_out: prioPhaseOut,
      prio_risk_reduction: prioRiskRed,
      pfas_forever_chemicals: pfas,
      carcinogens_cmr: carcinogens,
      endocrine_disruptors: endocrineDisruptors,
      rohs_restricted: rohs
    },
    databases_covered: [
      { name: 'European Chemicals Agency (ECHA — SVHC, POPs, Annex XVII)', region: 'European Union', status: 'Verified Official Sync' },
      { name: 'California OEHHA Proposition 65', region: 'United States (California)', status: 'Verified Official Sync' },
      { name: 'NIH PubChem (PUG-REST / PUG-View)', region: 'United States / Global', status: 'Verified Sync + Live Enrichment' },
      { name: 'Swedish KemI PRIO Criteria Evaluator', region: 'Sweden / Nordic', status: 'Rule-Based Evaluation' }
    ]
  };
}

// Export all records
function getAllSubstances() {
  const stmt = db.prepare('SELECT data_json FROM substances ORDER BY preferred_name ASC');
  return stmt.all().map(r => JSON.parse(r.data_json));
}

// -------------------------------------------------------------
// DPP Products & Bi-Directional SoC Associations
// -------------------------------------------------------------

// Upsert a DPP Product
function upsertProduct({
  id,
  product_uri,
  product_name,
  gtin = null,
  brand_name = null,
  product_category = 'General',
  manufacturer = null,
  batch_or_serial = null,
  metadata = {}
}) {
  const cleanUri = (product_uri || '').trim();
  const prodId = id || `prod-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT INTO dpp_products (
      id, product_uri, product_name, gtin, brand_name,
      product_category, manufacturer, batch_or_serial,
      metadata_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(product_uri) DO UPDATE SET
      product_name = excluded.product_name,
      gtin = COALESCE(excluded.gtin, dpp_products.gtin),
      brand_name = COALESCE(excluded.brand_name, dpp_products.brand_name),
      product_category = COALESCE(excluded.product_category, dpp_products.product_category),
      manufacturer = COALESCE(excluded.manufacturer, dpp_products.manufacturer),
      batch_or_serial = COALESCE(excluded.batch_or_serial, dpp_products.batch_or_serial),
      metadata_json = excluded.metadata_json,
      updated_at = excluded.updated_at
  `);

  stmt.run(
    prodId, cleanUri, product_name, gtin, brand_name,
    product_category, manufacturer, batch_or_serial,
    JSON.stringify(metadata), now, now
  );

  return getProduct(cleanUri);
}

// Get Product by URI or ID including all linked SoCs (supports flexible matching by ID, numeric suffix, URI, or name)
function getProduct(uriOrId) {
  if (!uriOrId) return null;
  const clean = uriOrId.trim();

  let prodStmt = db.prepare(`
    SELECT * FROM dpp_products
    WHERE product_uri = ? OR id = ?
    LIMIT 1
  `);
  let product = prodStmt.get(clean, clean);

  // If not found by exact URI or ID, try flexible matching
  if (!product) {
    prodStmt = db.prepare(`
      SELECT * FROM dpp_products
      WHERE product_uri LIKE ?
         OR product_uri LIKE ?
         OR id LIKE ?
         OR product_name = ? COLLATE NOCASE
         OR gtin = ?
      LIMIT 1
    `);
    product = prodStmt.get(`%/${clean}`, `%/p/${clean}`, `%${clean}%`, clean, clean);
  }

  if (!product) return null;

  // Retrieve associated SoCs joined with substances table
  const socStmt = db.prepare(`
    SELECT a.*, s.preferred_name, s.ec_number, s.molecular_formula,
           s.concern_categories, s.is_svhc, s.is_pfas, s.prio_level,
           s.data_json
    FROM product_soc_associations a
    LEFT JOIN substances s ON a.cas_number = s.cas_number
    WHERE a.product_id = ? OR a.product_uri = ?
    ORDER BY a.concentration_w_w DESC
  `);
  const assocRows = socStmt.all(product.id, product.product_uri);

  const substances = assocRows.map(row => {
    let rawSubstance = null;
    if (row.data_json) {
      try { rawSubstance = JSON.parse(row.data_json); } catch {}
    }
    return {
      association_id: row.id,
      cas_number: row.cas_number,
      preferred_name: row.preferred_name || 'Unregistered Chemical',
      ec_number: row.ec_number,
      formula: row.molecular_formula,
      component_name: row.component_name,
      material_type: row.material_type,
      concentration_w_w: Number(row.concentration_w_w),
      detection_method: row.detection_method,
      threshold_exceeded: Boolean(row.threshold_exceeded),
      concern_categories: row.concern_categories ? JSON.parse(row.concern_categories) : [],
      is_svhc: Boolean(row.is_svhc),
      is_pfas: Boolean(row.is_pfas),
      prio_level: row.prio_level,
      cirpass_dpp: rawSubstance?.cirpass_dpp || null,
      substance_dossier: rawSubstance
    };
  });

  const svhcExceeded = substances.some(s => s.is_svhc && s.threshold_exceeded);
  const pfasPresent = substances.some(s => s.is_pfas);
  const popPresent = substances.some(s => s.cirpass_dpp?.espr_category === 'STOCKHOLM_POP_ANNEX');

  let complianceVerdict = 'CLEAN';
  if (popPresent) complianceVerdict = 'PROHIBITED_POPS_PRESENT';
  else if (svhcExceeded) complianceVerdict = 'MANDATORY_DPP_DISCLOSURE_REQUIRED';
  else if (substances.length > 0) complianceVerdict = 'TRACE_SOC_PRESENT';

  return {
    ...product,
    metadata: product.metadata_json ? JSON.parse(product.metadata_json) : {},
    total_socs: substances.length,
    compliance_verdict: complianceVerdict,
    substances
  };
}

// Get All Registered DPP Products
function getAllProducts() {
  const prodStmt = db.prepare(`SELECT * FROM dpp_products ORDER BY product_name ASC`);
  const products = prodStmt.all();

  return products.map(p => {
    const socCountStmt = db.prepare(`
      SELECT COUNT(*) as count,
             SUM(threshold_exceeded) as exceeded_count
      FROM product_soc_associations
      WHERE product_id = ?
    `);
    const stats = socCountStmt.get(p.id) || { count: 0, exceeded_count: 0 };
    return {
      id: p.id,
      product_uri: p.product_uri,
      product_name: p.product_name,
      gtin: p.gtin,
      brand_name: p.brand_name,
      product_category: p.product_category,
      manufacturer: p.manufacturer,
      batch_or_serial: p.batch_or_serial,
      total_socs: Number(stats.count),
      svhc_threshold_exceeded: Number(stats.exceeded_count) > 0,
      created_at: p.created_at,
      updated_at: p.updated_at
    };
  });
}

// Bi-Directional Linking: Associate multiple SoCs with a Product URI
function associateSocsToProduct({
  product_uri,
  product_name,
  gtin = null,
  brand_name = null,
  product_category = 'General',
  manufacturer = null,
  batch_or_serial = null,
  items = []
}) {
  if (!product_uri) throw new Error('Product URI is required');
  const cleanUri = product_uri.trim();
  const prodName = product_name || cleanUri.split('/').pop().replace(/[-_]/g, ' ').toUpperCase();

  // 1. Ensure product exists
  const product = upsertProduct({
    product_uri: cleanUri,
    product_name: prodName,
    gtin,
    brand_name,
    product_category,
    manufacturer,
    batch_or_serial
  });

  const now = new Date().toISOString();
  const insertAssoc = db.prepare(`
    INSERT INTO product_soc_associations (
      id, product_id, product_uri, cas_number, component_name,
      material_type, concentration_w_w, detection_method,
      threshold_exceeded, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const item of items) {
    const cas = String(item.cas_number || item.cas).trim();
    if (!cas) continue;

    const conc = parseFloat(item.concentration_w_w || item.concentration || 0);
    // Determine threshold: >= 0.1% w/w for REACH SVHC, or 25 ppb for POPs
    const substance = getSubstance(cas);
    const isPop = substance?.regulatory_status?.stockholm_pop?.is_listed;
    const isSvhc = substance?.regulatory_status?.echa_svhc?.is_listed;
    const thresholdExceeded = (isPop && conc > 0.0000025) || (isSvhc && conc >= 0.1) || (conc >= 0.1) ? 1 : 0;

    const assocId = `assoc-${crypto.randomUUID()}`;

    insertAssoc.run(
      assocId,
      product.id,
      cleanUri,
      cas,
      item.component_name || 'Generic Component',
      item.material_type || 'Polymer/Alloy',
      conc,
      item.detection_method || 'Supplier Declaration',
      thresholdExceeded,
      now,
      now
    );
  }

  return getProduct(cleanUri);
}

// Remove an association
function removeSocFromProduct(associationId) {
  const stmt = db.prepare('DELETE FROM product_soc_associations WHERE id = ?');
  stmt.run(associationId);
  return { success: true, deleted_id: associationId };
}

// REVERSE LOOKUP: Find all DPP products containing a specific substance
function getProductsBySubstance(identifier) {
  if (!identifier) return [];
  const substance = getSubstance(identifier);
  const cas = substance ? substance.identifiers.cas_number : identifier.trim();

  const stmt = db.prepare(`
    SELECT a.id as association_id, a.component_name, a.material_type,
           a.concentration_w_w, a.detection_method, a.threshold_exceeded,
           p.id as product_id, p.product_uri, p.product_name, p.gtin,
           p.brand_name, p.product_category, p.manufacturer
    FROM product_soc_associations a
    JOIN dpp_products p ON a.product_id = p.id
    WHERE a.cas_number = ?
    ORDER BY a.concentration_w_w DESC
  `);
  const rows = stmt.all(cas);

  return rows.map(r => ({
    association_id: r.association_id,
    product_id: r.product_id,
    product_uri: r.product_uri,
    product_name: r.product_name,
    gtin: r.gtin,
    brand_name: r.brand_name,
    product_category: r.product_category,
    manufacturer: r.manufacturer,
    component_name: r.component_name,
    material_type: r.material_type,
    concentration_w_w: Number(r.concentration_w_w),
    detection_method: r.detection_method,
    threshold_exceeded: Boolean(r.threshold_exceeded)
  }));
}

// Seed default products if empty
function seedDefaultProducts() {
  const countStmt = db.prepare('SELECT COUNT(*) as count FROM dpp_products');
  if (Number(countStmt.get().count) >= 5) return;

  // Clear partial tables if any incomplete seed occurred
  try {
    db.exec('DELETE FROM product_soc_associations');
    db.exec('DELETE FROM dpp_products');
  } catch {}

  const seeds = [
    {
      product_uri: 'https://dpp.example.org/p/outdoor-expedition-parka-gtx',
      product_name: 'Pro Technical Outdoor Jacket v2 (Demo)',
      gtin: '7350098760012',
      brand_name: 'Nordic Alpine Textiles',
      product_category: 'Textiles & Apparel',
      manufacturer: 'Nordic Alpine Textiles AB',
      batch_or_serial: 'BATCH-2026-T4X',
      items: [
        {
          cas: '335-67-1',
          component_name: 'PTFE Membrane Waterproof Layer',
          material_type: 'Fluoropolymer ePTFE',
          concentration_w_w: 0.04,
          detection_method: 'GC-MS Lab Analysis'
        },
        {
          cas: '7439-92-1',
          component_name: 'Storm Flap Brass Snap Buttons',
          material_type: 'Lead-alloyed Brass',
          concentration_w_w: 0.25,
          detection_method: 'XRF Screening'
        }
      ]
    },
    {
      product_uri: 'https://dpp.example.org/p/nordic-e-bike-battery-pack-48v',
      product_name: 'Nordic High-Capacity E-Bike Battery 48V (Demo)',
      gtin: '7350098760029',
      brand_name: 'Nordic Power Cell Systems',
      product_category: 'Batteries & Energy Storage',
      manufacturer: 'Nordic Power Cell Ltd',
      batch_or_serial: 'SER-48V-89410',
      items: [
        {
          cas: '7439-92-1',
          component_name: 'Internal BMS Solder Terminals',
          material_type: 'Tin-Lead Solder Sn60Pb40',
          concentration_w_w: 0.85,
          detection_method: 'Manufacturer Declaration'
        },
        {
          cas: '7440-43-9',
          component_name: 'High-current Safety Switch Contacts',
          material_type: 'Silver-Cadmium Oxide Alloy',
          concentration_w_w: 0.12,
          detection_method: 'ICP-OES Lab Test'
        },
        {
          cas: '1163-19-5',
          component_name: 'Fireproof Enclosure Casing',
          material_type: 'ABS / DecaBDE Composite',
          concentration_w_w: 2.2,
          detection_method: 'Supplier Declaration'
        }
      ]
    },
    {
      product_uri: 'https://dpp.example.org/p/smart-meter-gateway-v4',
      product_name: 'Smart Energy IoT Edge Gateway v4 (Demo)',
      gtin: '7350098760036',
      brand_name: 'Example Edge Systems',
      product_category: 'Electronics & Telecommunications',
      manufacturer: 'Example Edge Electronics AB',
      batch_or_serial: 'GW-2026-DEMO',
      items: [
        {
          cas: '80-05-7',
          component_name: 'Impact-Resistant Enclosure Top',
          material_type: 'Optical Polycarbonate',
          concentration_w_w: 0.15,
          detection_method: 'HPLC Residual Monomer Test'
        },
        {
          cas: '7439-92-1',
          component_name: 'Through-Hole Connector Solder',
          material_type: 'Solder Joint',
          concentration_w_w: 0.38,
          detection_method: 'XRF Screening'
        }
      ]
    },
    {
      product_uri: 'https://dpp.example.org/p/flexible-industrial-cable-100m',
      product_name: 'Industrial Heavy Duty Flexible Cable 100m (Demo)',
      gtin: '7350098760043',
      brand_name: 'Nordic Flex Wire',
      product_category: 'Construction & Industrial',
      manufacturer: 'Example Wiretech Nordic AB',
      batch_or_serial: 'REEL-2026-90',
      items: [
        {
          cas: '117-81-7',
          component_name: 'Flexible Outer Insulation Jacket',
          material_type: 'Plasticized Polyvinyl Chloride (PVC)',
          concentration_w_w: 14.5,
          detection_method: 'GC-MS Phthalate Scan'
        },
        {
          cas: '85535-84-8',
          component_name: 'Flame Retardant Under-Layer',
          material_type: 'Chlorinated Paraffin Blend',
          concentration_w_w: 1.8,
          detection_method: 'Supplier Declaration'
        }
      ]
    },
    {
      product_uri: 'https://dpp.example.org/p/architectural-acoustic-panel-x',
      product_name: 'Acoustic Soundproofing Wall Panel X (Demo)',
      gtin: '7350098760050',
      brand_name: 'Example Circular Interiors',
      product_category: 'Construction Products',
      manufacturer: 'Example Wood Acoustix AB',
      batch_or_serial: 'LOT-AC-404',
      items: [
        {
          cas: '50-00-0',
          component_name: 'Pressed Mineral Fiber Core Binder',
          material_type: 'Urea-Formaldehyde Resin',
          concentration_w_w: 0.08,
          detection_method: 'Chamber Emission Test EN 717-1'
        },
        {
          cas: '10043-35-3',
          component_name: 'Acoustic Wool Flame Retardant Spray',
          material_type: 'Mineral Borate Compound',
          concentration_w_w: 0.45,
          detection_method: 'Supplier Declaration'
        }
      ]
    }
  ];

  for (const s of seeds) {
    associateSocsToProduct(s);
  }
}

// -------------------------------------------------------------
// Audience Management & whatt.io Registered Community Roster
// -------------------------------------------------------------

function recordAudienceMember({
  whatt_user_id = null,
  email,
  name,
  company = '',
  role = 'Industry Professional',
  newsletter_opt_in = 1,
  team_name = '',
  profile_photo = '',
  metadata = {}
}) {
  if (!email || !name) {
    throw new Error('Email and Name are required to record an audience member.');
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim();
  const now = new Date().toISOString();
  const id = `aud_${crypto.randomUUID ? crypto.randomUUID() : Date.now() + '_' + Math.random().toString(36).slice(2, 8)}`;
  const metadataJson = JSON.stringify(metadata || {});

  const stmt = db.prepare(`
    INSERT INTO audience_members (
      id, whatt_user_id, email, name, company, role,
      newsletter_opt_in, team_name, profile_photo,
      registered_at, last_login_at, login_count, metadata_json
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, 1, ?
    )
    ON CONFLICT(email) DO UPDATE SET
      name = excluded.name,
      company = COALESCE(NULLIF(excluded.company, ''), audience_members.company),
      role = COALESCE(NULLIF(excluded.role, ''), audience_members.role),
      whatt_user_id = COALESCE(excluded.whatt_user_id, audience_members.whatt_user_id),
      newsletter_opt_in = COALESCE(excluded.newsletter_opt_in, audience_members.newsletter_opt_in),
      team_name = COALESCE(NULLIF(excluded.team_name, ''), audience_members.team_name),
      profile_photo = COALESCE(NULLIF(excluded.profile_photo, ''), audience_members.profile_photo),
      last_login_at = excluded.last_login_at,
      login_count = audience_members.login_count + 1
  `);

  stmt.run(
    id,
    whatt_user_id,
    cleanEmail,
    cleanName,
    company || '',
    role || 'Industry Professional',
    newsletter_opt_in ? 1 : 0,
    team_name || `${cleanName}'s Team`,
    profile_photo || '',
    now,
    now,
    metadataJson
  );

  return getAudienceMember(cleanEmail);
}

function updateAudienceLogin(email, updates = {}) {
  if (!email) return null;
  const cleanEmail = email.trim().toLowerCase();
  const now = new Date().toISOString();

  const existing = getAudienceMember(cleanEmail);
  if (!existing) {
    return recordAudienceMember({
      email: cleanEmail,
      name: updates.name || cleanEmail.split('@')[0],
      company: updates.company || '',
      role: updates.role || 'Industry Professional',
      whatt_user_id: updates.whatt_user_id || null,
      team_name: updates.team_name || '',
      profile_photo: updates.profile_photo || '',
      newsletter_opt_in: updates.newsletter_opt_in !== undefined ? updates.newsletter_opt_in : 1
    });
  }

  const stmt = db.prepare(`
    UPDATE audience_members
    SET last_login_at = ?,
        login_count = login_count + 1,
        name = COALESCE(?, name),
        team_name = COALESCE(?, team_name),
        profile_photo = COALESCE(?, profile_photo),
        whatt_user_id = COALESCE(?, whatt_user_id)
    WHERE email = ?
  `);

  stmt.run(
    now,
    updates.name || null,
    updates.team_name || null,
    updates.profile_photo || null,
    updates.whatt_user_id || null,
    cleanEmail
  );

  return getAudienceMember(cleanEmail);
}

function getAudienceMember(email) {
  if (!email) return null;
  const stmt = db.prepare(`SELECT * FROM audience_members WHERE email = ? LIMIT 1`);
  const row = stmt.get(email.trim().toLowerCase());
  if (!row) return null;
  return {
    ...row,
    newsletter_opt_in: Boolean(row.newsletter_opt_in),
    metadata: row.metadata_json ? JSON.parse(row.metadata_json) : {}
  };
}

function getAudienceStats() {
  const totalStmt = db.prepare(`SELECT COUNT(*) as count FROM audience_members`);
  const total = totalStmt.get().count;

  const optInStmt = db.prepare(`SELECT COUNT(*) as count FROM audience_members WHERE newsletter_opt_in = 1`);
  const optInCount = optInStmt.get().count;

  const roleStmt = db.prepare(`
    SELECT role, COUNT(*) as count
    FROM audience_members
    GROUP BY role
    ORDER BY count DESC
  `);
  const roleBreakdown = roleStmt.all();

  const recentStmt = db.prepare(`
    SELECT id, name, email, company, role, newsletter_opt_in, team_name, registered_at, last_login_at, login_count
    FROM audience_members
    ORDER BY registered_at DESC
    LIMIT 20
  `);
  const recent = recentStmt.all().map(r => ({
    ...r,
    newsletter_opt_in: Boolean(r.newsletter_opt_in)
  }));

  return {
    total_members: total,
    newsletter_subscribers: optInCount,
    subscriber_rate_pct: total > 0 ? Math.round((optInCount / total) * 100) : 100,
    roles: roleBreakdown,
    recent_members: recent
  };
}

function getAllAudienceMembers() {
  const stmt = db.prepare(`
    SELECT id, whatt_user_id, email, name, company, role, newsletter_opt_in, team_name, registered_at, last_login_at, login_count
    FROM audience_members
    ORDER BY registered_at DESC
  `);
  return stmt.all().map(r => ({
    ...r,
    newsletter_opt_in: Boolean(r.newsletter_opt_in)
  }));
}

// Initialize on load
initDatabase();
seedDefaultProducts();

module.exports = {
  db,
  initDatabase,
  upsertSubstance,
  updateSubstanceImage,
  getSubstance,
  searchSubstances,
  checkCompliance,
  getStatistics,
  getAllSubstances,
  upsertProduct,
  getProduct,
  getAllProducts,
  associateSocsToProduct,
  removeSocFromProduct,
  getProductsBySubstance,
  seedDefaultProducts,
  getShieldStatistics,
  recordAudienceMember,
  updateAudienceLogin,
  getAudienceMember,
  getAudienceStats,
  getAllAudienceMembers
};

