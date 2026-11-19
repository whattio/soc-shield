/**
 * Project: SOC-Shield Database Migration Script
 * Iterates through all official substances in SQLite,
 * calculates their 3-tier RiskProfile, updates the schema with indexed columns,
 * and attaches the risk_profile and cirpass_dpp entities to each record.
 */

const path = require('path');
let DatabaseSync;
try {
  DatabaseSync = require('node:sqlite').DatabaseSync;
  if (!DatabaseSync) throw new Error();
} catch {
  DatabaseSync = require('better-sqlite3');
}

const { generateRiskProfile } = require('../src/services/risk_shield');
const { generateCirpassSocMapping } = require('../src/services/cirpass_mapper');

const DB_PATH = process.env.SOC_DB_PATH
  ? path.resolve(process.env.SOC_DB_PATH)
  : path.join(__dirname, '../data/soc_database.sqlite');
console.log(`🛡️  Starting SOC-Shield Database Migration on: ${DB_PATH}`);

const db = new DatabaseSync(DB_PATH);

// 1. Ensure table schema has SOC-Shield columns and indexes
console.log('1️⃣  Ensuring table columns and indexes exist...');
const tableInfo = db.prepare('PRAGMA table_info(substances)').all();
const existingCols = new Set(tableInfo.map(c => c.name));

const colsToAdd = [
  { name: 'severity_score', type: 'INTEGER DEFAULT 0' },
  { name: 'is_eu_violation', type: 'INTEGER DEFAULT 0' },
  { name: 'is_prio_risk', type: 'INTEGER DEFAULT 0' },
  { name: 'is_prop65', type: 'INTEGER DEFAULT 0' },
  { name: 'alert_level', type: 'TEXT DEFAULT "NOMINAL"' }
];

for (const col of colsToAdd) {
  if (!existingCols.has(col.name)) {
    console.log(`   + Adding column ${col.name} ${col.type}`);
    db.exec(`ALTER TABLE substances ADD COLUMN ${col.name} ${col.type}`);
  }
}

// Create indexes
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_substances_severity ON substances(severity_score);
  CREATE INDEX IF NOT EXISTS idx_substances_eu_violation ON substances(is_eu_violation);
  CREATE INDEX IF NOT EXISTS idx_substances_prio_risk ON substances(is_prio_risk);
  CREATE INDEX IF NOT EXISTS idx_substances_prop65 ON substances(is_prop65);
  CREATE INDEX IF NOT EXISTS idx_substances_alert_level ON substances(alert_level);
`);

// 2. Fetch all substances
console.log('2️⃣  Processing substances and generating multi-regional risk profiles...');
const rows = db.prepare('SELECT id, cas_number, data_json FROM substances').all();
console.log(`   Found ${rows.length} substances to evaluate.`);

const updateStmt = db.prepare(`
  UPDATE substances
  SET severity_score = ?,
      is_eu_violation = ?,
      is_prio_risk = ?,
      is_prop65 = ?,
      alert_level = ?,
      data_json = ?,
      updated_at = ?
  WHERE id = ?
`);

let countSev2 = 0;
let countSev1Strategic = 0;
let countSev1Regional = 0;
let countSev0 = 0;

let countEuViolation = 0;
let countPrioRisk = 0;
let countProp65 = 0;

const now = new Date().toISOString();

// Batch update in transaction
db.exec('BEGIN TRANSACTION');

for (let i = 0; i < rows.length; i++) {
  const row = rows[i];
  let sub;
  try {
    sub = JSON.parse(row.data_json);
  } catch (e) {
    console.error(`   Error parsing JSON for ${row.id}:`, e);
    continue;
  }

  const profile = generateRiskProfile(sub);
  sub.risk_profile = profile;
  if (!sub.cirpass_dpp) {
    sub.cirpass_dpp = generateCirpassSocMapping(sub);
  }

  if (profile.severity_score === 2) countSev2++;
  else if (profile.alert_level === 'STRATEGIC') countSev1Strategic++;
  else if (profile.alert_level === 'REGIONAL') countSev1Regional++;
  else countSev0++;

  if (profile.eu_compliance.status === 'Action Required') countEuViolation++;
  if (profile.se_strategic_warning.is_pri_risk) countPrioRisk++;
  if (profile.us_market_readiness.is_prop65) countProp65++;

  const isEuViol = profile.eu_compliance.status === 'Action Required' ? 1 : 0;
  const isPrio = profile.se_strategic_warning.is_pri_risk ? 1 : 0;
  const isProp = profile.us_market_readiness.is_prop65 ? 1 : 0;

  updateStmt.run(
    profile.severity_score,
    isEuViol,
    isPrio,
    isProp,
    profile.alert_level,
    JSON.stringify(sub),
    now,
    row.id
  );

  if ((i + 1) % 500 === 0 || i === rows.length - 1) {
    console.log(`   Processed ${i + 1} / ${rows.length} records...`);
  }
}

db.exec('COMMIT');

console.log('\n✅  SOC-Shield Migration Completed Successfully!');
console.log('====================================================');
console.log(`Total Substances Evaluated:       ${rows.length}`);
console.log(`----------------------------------------------------`);
console.log(`Tier 1: EU Legal Risk (Sev 2):    ${countSev2} (${countEuViolation} active EU violations)`);
console.log(`Tier 2: SE Strategic Risk (Sev 1): ${countSev1Strategic} (${countPrioRisk} PRIO phase-outs)`);
console.log(`Tier 3: US Regional Risk (Sev 1):  ${countSev1Regional} (${countProp65} Prop 65 warnings)`);
console.log(`Nominal / Safe Substances (Sev 0): ${countSev0}`);
console.log('====================================================');
