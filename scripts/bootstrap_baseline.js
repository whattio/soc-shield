/**
 * Deterministic Zero-Network Baseline Database Bootstrapper for Project SoC-Shield
 *
 * Initializes the local SQLite database with the official baseline snapshot
 * (2026.12-official: EU REACH SVHC, POPs, Annex XVII, EU RoHS Annex II,
 * California OEHHA Proposition 65, NIH PubChem, and Swedish KemI PRIO criteria —
 * zero synthetic substance rows) plus 5 synthetic demo Digital Product Passports.
 *
 * Safe and idempotent: skips ingestion if the database is already populated (unless --force is passed).
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { db, initDatabase, upsertSubstance, seedDefaultProducts, getStatistics } = require('../src/db/database');

const BASELINE_JSONL_GZ = path.join(__dirname, '../src/data/baseline_substances.jsonl.gz');

async function bootstrapBaseline({ force = false, silent = false } = {}) {
  initDatabase();

  const existingCount = Number(db.prepare('SELECT COUNT(*) AS count FROM substances').get().count || 0);
  if (existingCount > 0 && !force) {
    if (!silent) {
      console.log(`✅ Baseline database already populated (${existingCount} substances).`);
    }
    seedDefaultProducts();
    return { skipped: true, total_substances: existingCount };
  }

  if (!fs.existsSync(BASELINE_JSONL_GZ)) {
    throw new Error(`Missing bundled official baseline snapshot at ${BASELINE_JSONL_GZ}`);
  }

  if (!silent) {
    console.log('🛡️  Bootstrapping SoC-Shield official baseline snapshot (2026.12-official, 0 synthetic substance rows)...');
  }

  const rawJsonl = zlib.gunzipSync(fs.readFileSync(BASELINE_JSONL_GZ)).toString('utf8');
  const lines = rawJsonl.split('\n').filter((line) => line.trim().length > 0);

  db.exec('BEGIN TRANSACTION');
  try {
    for (const line of lines) {
      upsertSubstance(JSON.parse(line));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  // Ensure synthetic demo DPP product passports are present
  seedDefaultProducts();

  const stats = getStatistics();
  if (!silent) {
    console.log(`✅ SoC-Shield official baseline ready: ${stats.total_substances} verified substances indexed.`);
  }
  return { skipped: false, total_substances: stats.total_substances };
}

if (require.main === module) {
  const force = process.argv.includes('--force');
  bootstrapBaseline({ force })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Baseline bootstrap failed:', err);
      process.exit(1);
    });
}

module.exports = { bootstrapBaseline };
