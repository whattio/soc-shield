-- whatt.io Substances of Concern (SoC) Database Schema
-- Standardized schema supporting FTS5 full-text indexing and JSON storage

CREATE TABLE IF NOT EXISTS substances (
  id TEXT PRIMARY KEY,
  cas_number TEXT NOT NULL UNIQUE,
  ec_number TEXT,
  preferred_name TEXT NOT NULL,
  iupac_name TEXT,
  molecular_formula TEXT,
  molecular_weight REAL,
  canonical_smiles TEXT,
  inchikey TEXT,
  pubchem_cid INTEGER,
  dtxsid TEXT,
  structure_2d_url TEXT,
  concern_categories TEXT NOT NULL, -- JSON array of tags
  signal_word TEXT,
  is_svhc INTEGER DEFAULT 0,
  prio_level TEXT DEFAULT 'None',
  is_rohs INTEGER DEFAULT 0,
  is_pop INTEGER DEFAULT 0,
  is_carcinogenic INTEGER DEFAULT 0,
  is_endocrine_disruptor INTEGER DEFAULT 0,
  is_pbt INTEGER DEFAULT 0,
  is_pfas INTEGER DEFAULT 0,
  severity_score INTEGER DEFAULT 0, -- 0=Safe, 1=Strategic/Regional Risk, 2=Legal Risk
  is_eu_violation INTEGER DEFAULT 0, -- Tier 1: REACH SVHC, RoHS, Stockholm POP, Annex XIV
  is_prio_risk INTEGER DEFAULT 0, -- Tier 2: Swedish KemI PRIO Phase-out
  is_prop65 INTEGER DEFAULT 0, -- Tier 3: California Proposition 65 warning requirement
  alert_level TEXT DEFAULT 'NOMINAL', -- 'CRITICAL' | 'STRATEGIC' | 'REGIONAL' | 'NOMINAL'
  data_json TEXT NOT NULL, -- Complete canonical SubstanceOfConcern JSON object
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_substances_cas ON substances(cas_number);
CREATE INDEX IF NOT EXISTS idx_substances_ec ON substances(ec_number);
CREATE INDEX IF NOT EXISTS idx_substances_name ON substances(preferred_name);
CREATE INDEX IF NOT EXISTS idx_substances_dtxsid ON substances(dtxsid);
CREATE INDEX IF NOT EXISTS idx_substances_prio ON substances(prio_level);
CREATE INDEX IF NOT EXISTS idx_substances_svhc ON substances(is_svhc);
CREATE INDEX IF NOT EXISTS idx_substances_pfas ON substances(is_pfas);
CREATE INDEX IF NOT EXISTS idx_substances_severity ON substances(severity_score);
CREATE INDEX IF NOT EXISTS idx_substances_eu_violation ON substances(is_eu_violation);
CREATE INDEX IF NOT EXISTS idx_substances_prio_risk ON substances(is_prio_risk);
CREATE INDEX IF NOT EXISTS idx_substances_prop65 ON substances(is_prop65);
CREATE INDEX IF NOT EXISTS idx_substances_alert_level ON substances(alert_level);

-- Full-Text Search Virtual Table using SQLite FTS5
CREATE VIRTUAL TABLE IF NOT EXISTS fts_substances USING fts5(
  id UNINDEXED,
  cas_number,
  ec_number,
  preferred_name,
  iupac_name,
  synonyms,
  molecular_formula,
  concern_categories,
  tokenize='porter unicode61'
);

-- Registered Digital Product Passports (DPP Products)
CREATE TABLE IF NOT EXISTS dpp_products (
  id TEXT PRIMARY KEY,
  product_uri TEXT UNIQUE NOT NULL,
  product_name TEXT NOT NULL,
  gtin TEXT,
  brand_name TEXT,
  product_category TEXT,
  manufacturer TEXT,
  batch_or_serial TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_prod_uri ON dpp_products(product_uri);
CREATE INDEX IF NOT EXISTS idx_prod_gtin ON dpp_products(gtin);
CREATE INDEX IF NOT EXISTS idx_prod_cat ON dpp_products(product_category);

-- Bi-Directional SoC Product Associations (Reverse Lookup & Injection)
CREATE TABLE IF NOT EXISTS product_soc_associations (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES dpp_products(id) ON DELETE CASCADE,
  product_uri TEXT NOT NULL,
  cas_number TEXT NOT NULL,
  component_name TEXT NOT NULL,
  material_type TEXT,
  concentration_w_w REAL NOT NULL,
  detection_method TEXT,
  threshold_exceeded INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_assoc_cas ON product_soc_associations(cas_number);
CREATE INDEX IF NOT EXISTS idx_assoc_prod_uri ON product_soc_associations(product_uri);
CREATE INDEX IF NOT EXISTS idx_assoc_prod_id ON product_soc_associations(product_id);

-- Registered Community Members & Audience Registry (whatt.io SSO & Lead Capture)
CREATE TABLE IF NOT EXISTS audience_members (
  id TEXT PRIMARY KEY,
  whatt_user_id INTEGER,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  company TEXT,
  role TEXT,
  newsletter_opt_in INTEGER DEFAULT 1,
  team_name TEXT,
  profile_photo TEXT,
  registered_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL,
  login_count INTEGER DEFAULT 1,
  metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_audience_email ON audience_members(email);
CREATE INDEX IF NOT EXISTS idx_audience_role ON audience_members(role);
CREATE INDEX IF NOT EXISTS idx_audience_optin ON audience_members(newsletter_opt_in);
CREATE INDEX IF NOT EXISTS idx_audience_reg_at ON audience_members(registered_at);

