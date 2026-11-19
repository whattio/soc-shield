const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const {
  db,
  searchSubstances,
  getSubstance,
  checkCompliance,
  getStatistics,
  getShieldStatistics,
  getAllSubstances,
  upsertSubstance,
  updateSubstanceImage,
  getProduct,
  getAllProducts,
  associateSocsToProduct,
  removeSocFromProduct,
  getProductsBySubstance,
  recordAudienceMember,
  updateAudienceLogin,
  getAudienceMember,
  getAudienceStats,
  getAllAudienceMembers
} = require('../db/database');

const { evaluateBomRiskProfile, generateRiskProfile } = require('../services/risk_shield');

const { enrichSubstance } = require('../services/enrichment_engine');
const { handleMcpRequest, MCP_TOOLS } = require('../mcp/mcp_server');
const {
  exportCirpassJsonLd,
  exportWhattioDppV2,
  exportScipPayload
} = require('../services/dpp_exporter');
const { bootstrapBaseline } = require('../../scripts/bootstrap_baseline');

const app = express();
const PORT = process.env.PORT || 8080;

// Optional commercial / enterprise integrations (all disabled by default in standalone mode)
const WHATTIO_CORE_API_URL = (process.env.WHATTIO_CORE_API_URL || '').trim().replace(/\/+$/, '');
const WHATTIO_FEED_URL = (process.env.WHATTIO_FEED_URL || '').trim();
const WHATTIO_FEED_TOKEN = (process.env.WHATTIO_FEED_TOKEN || '').trim();
const ADMIN_API_KEY = (process.env.ADMIN_API_KEY || '').trim();
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || 'http://localhost:8080').trim().replace(/\/+$/, '');
const LEGAL_URL = `${PUBLIC_BASE_URL}/legal`;
const STAFF_EMAIL_DOMAINS = (process.env.STAFF_EMAIL_DOMAINS || '')
  .split(',')
  .map(d => d.trim().toLowerCase())
  .filter(Boolean);
const SOC_EXTENSIONS_DIR = (process.env.SOC_EXTENSIONS_DIR || '').trim();
const loadedExtensions = [];

// -------------------------------------------------------------
// Data Provenance & Upstream Synchronization Ledger (Loaded from provenance.json)
// -------------------------------------------------------------
const DEFAULT_DATA_PROVENANCE = {
  database_version: '2026.12-official',
  last_aggregated_at: '2026-12-07T21:48:21Z',
  retrieval_status: 'VERIFIED_OFFICIAL_SYNC',
  synthetic_records: 0,
  total_sources_ingested: 3,
  sources: {
    echa_eu: {
      name: 'European Chemicals Agency (ECHA)',
      jurisdiction: 'European Union (EU)',
      scope: 'REACH SVHC Candidate List (Art. 59), EU POPs Regulation (EU 2019/1021), REACH Annex XVII Restrictions + EU RoHS Annex II flags',
      official_url: 'https://echa.europa.eu/candidate-list-table'
    },
    california_oehha_prop65: {
      name: 'California OEHHA Proposition 65',
      jurisdiction: 'United States — California',
      scope: 'Safe Drinking Water and Toxic Enforcement Act of 1986',
      official_url: 'https://oehha.ca.gov/proposition-65/proposition-65-list'
    },
    nih_pubchem: {
      name: 'NIH PubChem (PUG-REST & PUG-View)',
      jurisdiction: 'United States / Global',
      scope: 'Verified CIDs, CAS Registry Numbers, EC Numbers, EPA DTXSID cross-IDs, Molecular Properties & live GHS/HSDB',
      official_url: 'https://pubchem.ncbi.nlm.nih.gov/'
    }
  }
};

function loadLiveProvenance() {
  const candidates = [
    path.join(__dirname, '../../data/provenance.json'),
    path.join(__dirname, '../data/provenance.json')
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      }
    } catch (e) {
      console.warn(`Could not read ${p}:`, e.message);
    }
  }
  return DEFAULT_DATA_PROVENANCE;
}

const DATA_PROVENANCE = loadLiveProvenance();
const DATASET_SNAPSHOT_VERSION = DATA_PROVENANCE.database_version || '2026.12-official';
const DATASET_SNAPSHOT_DATE = (DATA_PROVENANCE.last_aggregated_at || '2026-12-07').slice(0, 10);

app.use(cors());
app.use(express.json());

// Serve static frontend assets
app.use(express.static(path.join(__dirname, '../../public')));

// Explicit favicon handler
app.get('/favicon.ico', (req, res) => {
  res.setHeader('Content-Type', 'image/svg+xml');
  res.sendFile(path.join(__dirname, '../../public/assets/favicon.svg'));
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'whatt.io // SoC-Shield (Substances of Concern Intelligence)',
    version: DATASET_SNAPSHOT_VERSION,
    mode: WHATTIO_CORE_API_URL ? 'connected' : 'standalone',
    timestamp: new Date().toISOString(),
    uptime_seconds: process.uptime()
  });
});

// Runtime configuration & feature flags (enables zero-dependency standalone UI)
app.get('/api/config', (req, res) => {
  res.json({
    success: true,
    mode: WHATTIO_CORE_API_URL ? 'connected' : 'standalone',
    standalone: !WHATTIO_CORE_API_URL,
    auth_enabled: Boolean(WHATTIO_CORE_API_URL),
    feed_sync_enabled: Boolean(WHATTIO_FEED_URL && WHATTIO_FEED_TOKEN),
    image_generation_enabled: false,
    extensions_loaded: loadedExtensions.length,
    synthetic_records: DATA_PROVENANCE.synthetic_records ?? 0,
    dataset_snapshot: {
      version: DATASET_SNAPSHOT_VERSION,
      snapshot_date: DATASET_SNAPSHOT_DATE,
      source_mode: (WHATTIO_FEED_URL && WHATTIO_FEED_TOKEN) ? 'live_feed' : 'static_baseline'
    }
  });
});

// Optional live regulatory feed status (gated behind WHATTIO_FEED_URL + WHATTIO_FEED_TOKEN)
app.get('/api/feed/status', (req, res) => {
  const enabled = Boolean(WHATTIO_FEED_URL && WHATTIO_FEED_TOKEN);
  res.json({
    success: true,
    feed_sync_enabled: enabled,
    mode: enabled ? 'commercial_live_feed' : 'static_baseline_snapshot',
    baseline_version: DATASET_SNAPSHOT_VERSION,
    baseline_date: DATASET_SNAPSHOT_DATE,
    message: enabled
      ? 'Live regulatory feed integration is configured.'
      : `Running on bundled official baseline snapshot (${DATASET_SNAPSHOT_VERSION}). Configure WHATTIO_FEED_URL and WHATTIO_FEED_TOKEN for continuous EU REACH / KemI PRIO / Prop 65 / TSCA sync.`
  });
});

// -------------------------------------------------------------
// Legal Notice & Terms of Use Metadata
// -------------------------------------------------------------
const LEGAL_METADATA = {
  notice: "Served 'as-is' as an open technical conduit for DPP compliance without warranty of any kind. Regulatory audits or filings require independent verification against primary official source documents.",
  disclaimer_url: LEGAL_URL,
  terms_of_use: LEGAL_URL,
  as_is: true,
  data_provenance: "Synchronized directly from official European Chemicals Agency (ECHA), California OEHHA Proposition 65, and NIH PubChem PUG-REST/PUG-View records, with Swedish KemI PRIO criteria evaluation."
};

const LEGAL_DISCLAIMER_SECTIONS = [
  {
    section: "§ 1",
    title: "Nature of Service and Data Provenance",
    content: "The Substances of Concern (SOC) Database provided by whatt.io is an open-source aggregation service. The data contained herein is retrieved directly from official governmental and regulatory channels, including but not limited to the Swedish Chemicals Agency (KemI), the European Chemicals Agency (ECHA/EU), and relevant United States federal agencies. whatt.io acts solely as a technical conduit; we do not alter, modify, curate, or validate the raw data provided by these official sources. The data is served 'as-is' via API and MCP (Model Context Protocol) for the purpose of facilitating Digital Product Passport (DPP) compliance."
  },
  {
    section: "§ 2",
    title: "\"As-Is\" and \"As-Available\" Provision",
    content: "The SOC Database is provided to the public and API consumers on an \"AS IS\" and \"AS AVAILABLE\" basis. whatt.io makes no representations or warranties of any kind, express or implied, regarding the completeness, accuracy, timeliness, or reliability of the information provided."
  },
  {
    section: "§ 3",
    title: "Disclaimer of Warranties",
    content: "To the maximum extent permitted by applicable law, whatt.io explicitly disclaims all warranties, including but not limited to: (a) Implied Warranties of Merchantability: No guarantee that the data is fit for a specific commercial purpose; (b) Fitness for a Particular Purpose: No guarantee that the data will suffice for specific legal compliance audits; (c) Accuracy & Completeness: No warranty that the data is exhaustive or free from errors inherent in the source material; (d) Uninterrupted Service: No guarantee that the API or website will be available without interruption."
  },
  {
    section: "§ 4",
    title: "Limitation of Liability",
    content: "Under no circumstances shall whatt.io, its founders, employees, or affiliates be held liable for any direct, indirect, incidental, consequential, or punitive damages arising out of the use of, or the inability to use, this database. This includes, but is not limited to, legal penalties, regulatory fines, product recalls, or financial losses resulting from a user's reliance on the data provided by this service."
  },
  {
    section: "§ 5",
    title: "User Responsibility and Duty to Verify",
    content: "The use of the SOC Database is entirely at the user's own risk. Users are hereby notified that this database is a productivity tool and not a substitute for professional legal or chemical regulatory counsel. It is the sole responsibility of the user to: (1) Verify critical data against the original official source documents; (2) Ensure compliance with the latest versions of EU REACH, RoHS, and other applicable national laws; (3) Conduct independent audits before finalizing Digital Product Passports or regulatory filings."
  },
  {
    section: "§ 6",
    title: "Open Source License",
    content: "This database is provided free of charge as an open-source contribution to the circular economy. By accessing the data, the user agrees to these terms and acknowledges that whatt.io provides no guarantee of service continuity or data persistence."
  }
];

// Provenance Ledger is loaded dynamically via loadLiveProvenance() above.

// Response Middleware: Attach Legal & Provenance Headers & Inject Metadata into JSON
app.use((req, res, next) => {
  res.setHeader('X-Legal-Notice', `Served 'as-is' as an open technical conduit without warranty. Full terms: ${LEGAL_URL}`);
  res.setHeader('X-Disclaimer-Url', LEGAL_URL);
  res.setHeader('X-Data-Snapshot', DATA_PROVENANCE.database_version);
  res.setHeader('X-Data-Aggregated-At', DATA_PROVENANCE.last_aggregated_at);

  if (req.path.startsWith('/api/') && req.path !== '/api/ontology' && req.path !== '/api/export') {
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (body && typeof body === 'object' && !Array.isArray(body) && !body.jsonrpc) {
        if (!body.legal_notice) {
          body.legal_notice = LEGAL_METADATA.notice;
          body.disclaimer_url = LEGAL_METADATA.disclaimer_url;
        }
      }
      return originalJson(body);
    };
  }
  next();
});

// -------------------------------------------------------------
// 0. Optional whatt.io Core SSO Endpoints (Opt-in via WHATTIO_CORE_API_URL)
// -------------------------------------------------------------
const WHATTIO_UA = 'whattio-soc-shield/1.0 (+https://github.com/whattio/soc-shield)';

function checkIsStaff(email) {
  if (!email || typeof email !== 'string' || STAFF_EMAIL_DOMAINS.length === 0) return false;
  const lower = email.trim().toLowerCase();
  return STAFF_EMAIL_DOMAINS.some(domain => lower.endsWith(domain.startsWith('@') ? domain : `@${domain}`));
}

function requireCoreAuthConfigured(res) {
  if (!WHATTIO_CORE_API_URL) {
    res.status(501).json({
      success: false,
      standalone: true,
      error: 'External SSO authentication is disabled in standalone mode. All compliance, BOM audit, DPP export, and MCP features are unlocked locally without login.'
    });
    return false;
  }
  return true;
}

function extractWhattioError(data, fallback = 'Operation failed.') {
  if (!data) return fallback;
  if (typeof data.errors === 'string' && data.errors.trim()) {
    return data.errors.trim();
  }
  if (data.errors && typeof data.errors === 'object') {
    const errorVals = Object.values(data.errors).flat();
    if (errorVals.length > 0 && typeof errorVals[0] === 'string') {
      return errorVals.join(' ');
    }
  }
  if (data.message && data.message !== 'Validation failed') {
    return data.message;
  }
  if (data.error && typeof data.error === 'string') {
    return data.error;
  }
  return data.message || fallback;
}

// 0a. Optional Registration Gate (only active when WHATTIO_CORE_API_URL is configured)
app.post(['/api/v1/auth/register', '/api/auth/register'], async (req, res) => {
  if (!requireCoreAuthConfigured(res)) return;
  try {
    const {
      name,
      email,
      password,
      password_confirmation,
      company,
      role,
      newsletter_opt_in
    } = req.body || {};

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Full name, email, and password are required for free registration.'
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 8 characters long.'
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();

    // 1. Submit registration to configured whatt.io Core API
    const regRes = await fetch(`${WHATTIO_CORE_API_URL}/v2/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': WHATTIO_UA
      },
      body: JSON.stringify({
        name: cleanName,
        email: cleanEmail,
        password,
        password_confirmation: password_confirmation || password
      })
    });

    const regData = await regRes.json();

    if (!regRes.ok || !regData.success) {
      const rawErr = extractWhattioError(regData, 'Registration failed.');
      const lower = rawErr.toLowerCase();
      const isTaken = lower.includes('already been taken') ||
                      lower.includes('already registered') ||
                      lower.includes('already taken') ||
                      lower.includes('already exists') ||
                      lower.includes('unique');

      const isVerifyRequired = lower.includes('verify') || lower.includes('verification');

      let userError = rawErr;
      if (isTaken) {
        userError = 'This email is already registered on whatt.io. If you just created your account, please click the confirmation link sent to your inbox, then switch to Sign In.';
      } else if (isVerifyRequired) {
        userError = 'Please check your email and click the confirmation link sent by whatt.io to verify your account.';
      }

      return res.status(isTaken ? 409 : (regRes.status || 400)).json({
        success: false,
        isTaken,
        requiresVerification: isVerifyRequired,
        error: userError
      });
    }

    const token = regData.data?.token || null;
    const user = regData.data?.user || { id: null, name: cleanName, email: cleanEmail };
    const team = {
      id: user.current_team_id || null,
      name: `${user.name}'s Team`
    };

    // 2. Record new audience member in local database
    const audienceRecord = recordAudienceMember({
      whatt_user_id: user.id || null,
      email: cleanEmail,
      name: cleanName,
      company: (company || '').trim(),
      role: (role || 'Industry Professional').trim(),
      newsletter_opt_in: newsletter_opt_in !== false && newsletter_opt_in !== 0 ? 1 : 0,
      team_name: team.name,
      profile_photo: user.profile_photo || '',
      metadata: {
        source: 'soc_free_registration_gate',
        registered_ip: req.ip || req.headers['x-forwarded-for'] || ''
      }
    });

    console.log(`[whatt.io SSO] Registered new audience member: ${cleanName} <${cleanEmail}> [${audienceRecord.role}] - Opt-in: ${audienceRecord.newsletter_opt_in}`);

    const requiresVerification = !token || (regData.message && regData.message.toLowerCase().includes('verify'));

    res.status(201).json({
      success: true,
      requiresVerification,
      message: requiresVerification
        ? 'Account created! A confirmation link has been sent to your email. Please click the link in your inbox to accept before signing in.'
        : 'Registration successful! Free access pass activated.',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        profile_photo: user.profile_photo || null,
        company: audienceRecord.company,
        role: audienceRecord.role,
        isStaff: checkIsStaff(user.email)
      },
      team
    });
  } catch (err) {
    console.error('[whatt.io Auth Register Error]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 0b. Optional Single Sign-On Login (only active when WHATTIO_CORE_API_URL is configured)
app.post(['/api/v1/auth/login', '/api/auth/login'], async (req, res) => {
  if (!requireCoreAuthConfigured(res)) return;
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Email and password are required.'
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    // 1. Submit login to configured whatt.io Core API
    const loginRes = await fetch(`${WHATTIO_CORE_API_URL}/v2/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': WHATTIO_UA
      },
      body: JSON.stringify({
        email: cleanEmail,
        password
      })
    });

    const loginData = await loginRes.json();
    if (!loginRes.ok || !loginData.success) {
      let errMsg = extractWhattioError(loginData, 'Invalid whatt.io credentials.');
      const lower = errMsg.toLowerCase();
      if (lower.includes('verify') || lower.includes('unverified') || lower.includes('confirmation')) {
        errMsg = 'Your email address is not verified yet. Please check your inbox and click the confirmation link sent by whatt.io.';
      }
      return res.status(loginRes.status || 401).json({
        success: false,
        error: errMsg
      });
    }

    const token = loginData.data?.token;
    let user = loginData.data?.user || { email: cleanEmail };
    let team = { name: `${user.name || 'User'}'s Team` };

    // 2. Attempt to fetch fresh profile & team details from configured Core API
    try {
      const userRes = await fetch(`${WHATTIO_CORE_API_URL}/v2/user`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
          'User-Agent': WHATTIO_UA
        }
      });
      const userData = await userRes.json();
      if (userData.success && userData.data?.user) {
        user = userData.data.user;
        if (userData.data.current_team) {
          team = userData.data.current_team;
        }
      }
    } catch (e) {
      // Gracefully fall back to login response data
    }

    // 3. Update or record audience member in local database
    const audienceRecord = updateAudienceLogin(user.email, {
      name: user.name,
      whatt_user_id: user.id || null,
      team_name: team.name || '',
      profile_photo: user.profile_photo || ''
    });

    console.log(`[whatt.io SSO] Verified login for: ${user.name || cleanEmail} (team: ${team.name || 'whatt.io'})`);

    res.json({
      success: true,
      message: 'Login successful! Free access pass verified.',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        profile_photo: user.profile_photo || null,
        company: audienceRecord?.company || '',
        role: audienceRecord?.role || 'DPP Professional',
        isStaff: checkIsStaff(user.email)
      },
      team
    });
  } catch (err) {
    console.error('[whatt.io Auth Login Error]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 0c. Session Verification / Current User (optional Core SSO)
app.get(['/api/v1/auth/me', '/api/auth/me'], async (req, res) => {
  if (!WHATTIO_CORE_API_URL) {
    return res.json({
      authenticated: true,
      standalone: true,
      user: {
        id: 'local-standalone',
        name: 'Local Operator',
        email: 'standalone@localhost',
        profile_photo: null,
        company: 'Self-Hosted Instance',
        role: 'Compliance Engineer',
        isStaff: false
      },
      team: { name: 'Standalone Workspace' }
    });
  }
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      return res.status(401).json({ authenticated: false, error: 'No authorization header provided.' });
    }

    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return res.status(401).json({ authenticated: false, error: 'Malformed token.' });
    }

    // Validate with configured Core /user endpoint
    const userRes = await fetch(`${WHATTIO_CORE_API_URL}/v2/user`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/json',
        'User-Agent': WHATTIO_UA
      }
    });

    const userData = await userRes.json();
    if (userRes.ok && userData.success && userData.data?.user) {
      const user = userData.data.user;
      const team = userData.data.current_team || { name: `${user.name}'s Team` };
      const audience = getAudienceMember(user.email);

      return res.json({
        authenticated: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          profile_photo: user.profile_photo || null,
          company: audience?.company || '',
          role: audience?.role || 'DPP Professional',
          isStaff: checkIsStaff(user.email)
        },
        team
      });
    }

    res.status(401).json({ authenticated: false, error: 'Session expired or unauthorized.' });
  } catch (err) {
    res.status(500).json({ authenticated: false, error: err.message });
  }
});

// 0d. Logout
app.post(['/api/v1/auth/logout', '/api/auth/logout'], (req, res) => {
  res.json({ success: true, message: 'Logged out successfully.' });
});

// 0e. Audience Intelligence Analytics (Staff or Admin Key Protected)
app.get('/api/admin/audience', (req, res) => {
  try {
    const staffEmail = req.headers['x-user-email'] || req.query.email;
    const isStaff = checkIsStaff(staffEmail);
    const isAdmin = verifyAdminAuth(req);

    if (!isStaff && !isAdmin) {
      return res.status(403).json({ success: false, error: 'Access restricted: Requires whatt.io staff account or admin key.' });
    }

    const stats = getAudienceStats();
    res.json({ success: true, ...stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 0f. Audience Lead Export (CSV Download)
app.get('/api/admin/audience/export', (req, res) => {
  try {
    const staffEmail = req.headers['x-user-email'] || req.query.email;
    const isStaff = checkIsStaff(staffEmail);
    const isAdmin = verifyAdminAuth(req);

    if (!isStaff && !isAdmin) {
      return res.status(403).json({ success: false, error: 'Access restricted: Requires whatt.io staff account or admin key.' });
    }

    const members = getAllAudienceMembers();
    const headers = [
      'Member_ID', 'Whattio_User_ID', 'Full_Name', 'Email',
      'Company_Organization', 'Industry_Role', 'Newsletter_Opt_In',
      'Team_Name', 'Registered_At', 'Last_Login_At', 'Total_Logins'
    ];
    const rows = members.map(m => [
      `"${m.id}"`,
      m.whatt_user_id || '',
      `"${(m.name || '').replace(/"/g, '""')}"`,
      `"${(m.email || '').replace(/"/g, '""')}"`,
      `"${(m.company || '').replace(/"/g, '""')}"`,
      `"${(m.role || '').replace(/"/g, '""')}"`,
      m.newsletter_opt_in ? 'YES' : 'NO',
      `"${(m.team_name || '').replace(/"/g, '""')}"`,
      `"${m.registered_at || ''}"`,
      `"${m.last_login_at || ''}"`,
      m.login_count || 1
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="whattio_soc_subscribers_audience.csv"');
    res.send(csvContent);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 1. Search & Filter Substances
// -------------------------------------------------------------
app.get('/api/substances', (req, res) => {
  try {
    const { q, category, list, lens, severity, alert_level, limit, offset } = req.query;
    const result = searchSubstances({
      query: q,
      category: category || 'ALL',
      regulatoryList: list,
      lens: lens || 'all',
      severity: severity !== undefined ? severity : null,
      alertLevel: alert_level || req.query.alertLevel || null,
      limit: Math.min(Number(limit) || 48, 200),
      offset: Number(offset) || 0
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 2. Get Substance Dossier by CAS or ID
// -------------------------------------------------------------
app.get('/api/substances/:identifier', (req, res) => {
  try {
    const { identifier } = req.params;
    const substance = getSubstance(identifier);
    if (!substance) {
      return res.status(404).json({
        success: false,
        error: `Substance '${identifier}' not found in local cache. Use POST /api/substances/enrich to fetch on-the-fly.`
      });
    }
    res.json({ success: true, data: substance });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 3. Live On-the-Fly Enrichment
// -------------------------------------------------------------
app.post('/api/substances/enrich', async (req, res) => {
  try {
    const { identifier } = req.body;
    if (!identifier) {
      return res.status(400).json({ success: false, error: 'Field "identifier" (CAS RN or chemical name) is required.' });
    }

    const result = await enrichSubstance(identifier);
    res.json({
      success: true,
      source: result.source,
      message: result.source === 'cached' ? 'Retrieved from local database.' : 'Enriched live from open databases (PubChem, HSDB, ECHA, PRIO, CompTox).',
      data: result.substance
    });
  } catch (err) {
    res.status(404).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 3b. Optional Private Extensions Hook & Closed Default Stubs
// -------------------------------------------------------------
function verifyAdminAuth(req) {
  if (!ADMIN_API_KEY) return false;
  const providedKey = req.headers['x-admin-key'] ||
    (req.headers.authorization && req.headers.authorization.replace(/^Bearer\s+/i, '').trim()) ||
    req.query.key ||
    req.body?.admin_key;

  return !!(providedKey && providedKey === ADMIN_API_KEY);
}

// Optional Private Extensions Hook (disabled by default in standalone OSS)
if (SOC_EXTENSIONS_DIR) {
  const extEntry = path.resolve(SOC_EXTENSIONS_DIR, 'index.js');
  if (fs.existsSync(extEntry)) {
    const registerExtension = require(extEntry);
    if (typeof registerExtension === 'function') {
      const meta = registerExtension({
        app,
        db,
        getSubstance,
        upsertSubstance,
        updateSubstanceImage,
        getStatistics,
        verifyAdminAuth,
        config: { PORT, PUBLIC_BASE_URL, WHATTIO_CORE_API_URL }
      });
      loadedExtensions.push((meta && meta.name) ? meta.name : path.basename(SOC_EXTENSIONS_DIR));
      console.log(`🔌 Loaded SoC-Shield extension: ${loadedExtensions[loadedExtensions.length - 1]}`);
    }
  }
}

app.post('/api/substances/:identifier/generate-image', (req, res) => {
  return res.status(403).json({
    success: false,
    error: 'IMAGE_STUDIO_DISABLED',
    message: 'External AI Image Studio synthesis is disabled in the open-source SoC-Shield distribution.'
  });
});

app.get('/api/substances/:identifier/image-prompt', (req, res) => {
  return res.status(403).json({
    success: false,
    error: 'IMAGE_STUDIO_DISABLED',
    message: 'External AI Image Studio synthesis is disabled in the open-source SoC-Shield distribution.'
  });
});

// -------------------------------------------------------------
// 4. Batch BOM Compliance Audit & Multi-Regional Risk Evaluation
// -------------------------------------------------------------
app.post('/api/substances/check-compliance', (req, res) => {
  try {
    const { substances } = req.body;
    if (!Array.isArray(substances)) {
      return res.status(400).json({
        success: false,
        error: 'Expected array of CAS numbers in body field "substances", e.g. { "substances": ["71-43-2", "80-05-7"] }'
      });
    }

    const auditResults = checkCompliance(substances);
    const hasViolations = auditResults.some(r => r.found && !r.is_compliant);
    const unknownCount = auditResults.filter(r => !r.found).length;

    // Fetch full substances for multi-regional BOM risk evaluation
    const foundSubstances = [];
    for (const r of auditResults) {
      if (r.found) {
        const sub = getSubstance(r.cas_number);
        if (sub) foundSubstances.push(sub);
      }
    }
    const multiRegionalBomRisk = evaluateBomRiskProfile(foundSubstances);

    res.json({
      success: true,
      summary: {
        total_queried: substances.length,
        compliant_count: auditResults.filter(r => r.found && r.is_compliant).length,
        restricted_count: auditResults.filter(r => r.found && !r.is_compliant).length,
        unknown_count: unknownCount,
        overall_status: hasViolations ? 'RESTRICTED_SUBSTANCES_PRESENT' : (unknownCount > 0 ? 'PARTIALLY_UNKNOWN' : 'COMPLIANT'),
        soc_shield: {
          overall_severity: multiRegionalBomRisk.overall_severity,
          overall_alert_level: multiRegionalBomRisk.overall_alert_level,
          has_legal_violations: multiRegionalBomRisk.has_legal_violations,
          has_strategic_warnings: multiRegionalBomRisk.has_strategic_warnings,
          has_regional_disclosures: multiRegionalBomRisk.has_regional_disclosures,
          verdict_headline: multiRegionalBomRisk.verdict_headline,
          action_plan: multiRegionalBomRisk.action_plan
        }
      },
      provenance: DATA_PROVENANCE,
      multi_regional_risk: multiRegionalBomRisk,
      results: auditResults
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 4b. Project: SOC-Shield Multi-Regional BOM Audit (Technical Spec)
// -------------------------------------------------------------
app.post('/api/audit/bom', (req, res) => {
  try {
    const rawItems = req.body.substances || req.body.bom_items || req.body.items || req.body;
    if (!Array.isArray(rawItems)) {
      return res.status(400).json({
        success: false,
        error: 'Expected array of substances or BOM items with CAS numbers: { "substances": ["71-43-2", "80-05-7"] } or { "bom_items": [{ "cas": "...", "component_name": "..." }] }'
      });
    }

    const casList = rawItems.map(item => {
      if (typeof item === 'string') return item.trim();
      return (item.cas || item.cas_number || '').trim();
    }).filter(Boolean);

    const auditResults = checkCompliance(casList);
    const foundSubstances = [];
    for (const r of auditResults) {
      if (r.found) {
        const sub = getSubstance(r.cas_number);
        if (sub) foundSubstances.push(sub);
      }
    }

    const multiRegionalBomRisk = evaluateBomRiskProfile(foundSubstances);

    res.json({
      success: true,
      project: 'SOC-Shield',
      provenance: DATA_PROVENANCE,
      lens_evaluation: {
        queried_count: casList.length,
        found_in_database: foundSubstances.length,
        overall_severity_score: multiRegionalBomRisk.overall_severity,
        overall_alert_level: multiRegionalBomRisk.overall_alert_level,
        tier_1_compliance_gate: {
          flagged: multiRegionalBomRisk.has_legal_violations,
          count: multiRegionalBomRisk.tier_breakdown.tier_1_compliance_gate.length,
          substances: multiRegionalBomRisk.tier_breakdown.tier_1_compliance_gate,
          action: multiRegionalBomRisk.has_legal_violations ? 'Digital Product Passport (DPP) must include a mandatory chemical safety warning or substitution note.' : 'Pass. No legal prohibitions detected under REACH/RoHS/POPs.'
        },
        tier_2_horizon_watch: {
          flagged: multiRegionalBomRisk.has_strategic_warnings,
          count: multiRegionalBomRisk.tier_breakdown.tier_2_horizon_watch.length,
          substances: multiRegionalBomRisk.tier_breakdown.tier_2_horizon_watch,
          action: multiRegionalBomRisk.has_strategic_warnings ? 'Priority for phase-out under KemI PRIO. We recommend beginning the search for a greener substitute within the next 18-24 months.' : 'Clear. No KemI PRIO phase-out candidates flagged.'
        },
        tier_3_export_expansion: {
          flagged: multiRegionalBomRisk.has_regional_disclosures,
          count: multiRegionalBomRisk.tier_breakdown.tier_3_export_expansion.length,
          substances: multiRegionalBomRisk.tier_breakdown.tier_3_export_expansion,
          action: multiRegionalBomRisk.has_regional_disclosures ? 'This substance requires specific warning labels for California/US markets under Proposition 65.' : 'Clear. No Prop 65 warning triggers detected.'
        }
      },
      audit_summary: multiRegionalBomRisk,
      detailed_substances: auditResults
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 5. Database Statistics, Provenance & SOC-Shield Multi-Regional Stats
// -------------------------------------------------------------
app.get('/api/stats', (req, res) => {
  try {
    const stats = getStatistics();
    const shieldStats = getShieldStatistics();
    res.json({
      success: true,
      ...stats,
      shield_statistics: shieldStats,
      provenance: DATA_PROVENANCE
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/provenance', (req, res) => {
  res.json({
    success: true,
    provenance: DATA_PROVENANCE
  });
});

app.get('/api/shield/stats', (req, res) => {
  try {
    const shieldStats = getShieldStatistics();
    res.json({ success: true, ...shieldStats, provenance: DATA_PROVENANCE });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 6. Formal Ontology (JSON-LD)
// -------------------------------------------------------------
// -------------------------------------------------------------
// 6. Formal Ontology (JSON-LD)
// -------------------------------------------------------------
app.get('/api/ontology', (req, res) => {
  try {
    const ontologyPath = path.join(__dirname, '../../ontology/whattio-soc-ontology.jsonld');
    const ontologyJson = JSON.parse(fs.readFileSync(ontologyPath, 'utf8'));
    res.setHeader('Content-Type', 'application/ld+json');
    res.json(ontologyJson);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 7. CIRPASS-2 DPP Endpoints
// -------------------------------------------------------------
app.get('/api/substances/:identifier/cirpass', (req, res) => {
  try {
    const { identifier } = req.params;
    const substance = getSubstance(identifier);
    if (!substance) {
      return res.status(404).json({ success: false, error: `Substance '${identifier}' not found.` });
    }
    res.json({
      success: true,
      standard: 'CIRPASS-2 / ESPR Article 7 Core Ontology (CO)',
      cas_number: substance.identifiers.cas_number,
      preferred_name: substance.identifiers.preferred_name,
      cirpass_dpp: substance.cirpass_dpp,
      jsonld_fragment: substance.cirpass_dpp?.cirpass_jsonld_fragment
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/cirpass/validate-bom', (req, res) => {
  try {
    const { bom_items } = req.body; // array of { cas, component_name, concentration_w_w }
    if (!Array.isArray(bom_items)) {
      return res.status(400).json({ success: false, error: 'Expected array "bom_items" with fields: cas, component_name, concentration_w_w' });
    }

    const evaluated = [];
    let requiresDppDisclosure = false;
    let requiresScipDossier = false;

    for (const item of bom_items) {
      const substance = getSubstance(item.cas);
      if (substance) {
        const conc = parseFloat(item.concentration_w_w) || 0;
        const thresholdExceeded = conc >= 0.1; // REACH Art 33 / ESPR threshold
        if (thresholdExceeded && substance.regulatory_status?.echa_svhc?.is_listed) {
          requiresDppDisclosure = true;
          requiresScipDossier = true;
        }

        evaluated.push({
          component: item.component_name || 'Unspecified Component',
          cas_number: item.cas,
          preferred_name: substance.identifiers.preferred_name,
          concentration_w_w: conc,
          threshold_exceeded: thresholdExceeded,
          espr_category: substance.cirpass_dpp?.espr_category || 'CLP_HARMONISED_HAZARD',
          recycling_impact: substance.cirpass_dpp?.recycling_impact || 'NEUTRAL',
          dismantling_required: substance.cirpass_dpp?.dismantling_required || false,
          dismantling_instructions: substance.cirpass_dpp?.dismantling_instructions || 'Standard WEEE disposal',
          cirpass_dpp_payload: substance.cirpass_dpp?.cirpass_jsonld_fragment
        });
      } else {
        evaluated.push({
          component: item.component_name || 'Unspecified Component',
          cas_number: item.cas,
          preferred_name: 'Unknown / Uncached Chemical',
          concentration_w_w: parseFloat(item.concentration_w_w) || 0,
          threshold_exceeded: null,
          note: 'Please enrich substance to retrieve CIRPASS-2 classifications.'
        });
      }
    }

    res.json({
      success: true,
      cirpass_audit_summary: {
        total_components_checked: bom_items.length,
        requires_dpp_disclosure: requiresDppDisclosure,
        requires_scip_notification: requiresScipDossier,
        dpp_compliance_verdict: requiresDppDisclosure ? 'DISCLOSURE_MANDATORY_IN_DPP' : 'PASSPORT_CLEAN'
      },
      evaluated_items: evaluated
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 8. Reverse Lookup: Find All DPP Products Containing a Substance
// -------------------------------------------------------------
app.get('/api/substances/:identifier/products', (req, res) => {
  try {
    const { identifier } = req.params;
    const substance = getSubstance(identifier);
    const products = getProductsBySubstance(identifier);

    res.json({
      success: true,
      substance: {
        cas_number: substance?.identifiers?.cas_number || identifier,
        preferred_name: substance?.identifiers?.preferred_name || 'Substance',
        is_svhc: substance?.regulatory_status?.echa_svhc?.is_listed || false,
        prio_level: substance?.prio_status?.priority_level || 'None'
      },
      total_products_found: products.length,
      products
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 9. DPP Products Registry Endpoints & Standalone Dossier
// -------------------------------------------------------------

// Standalone DPP Product Passport Page (HTML / CIRPASS-2 JSON-LD / JSON content negotiation)
app.get(['/dpp/:identifier', '/passport/:identifier', '/p/:identifier'], (req, res) => {
  try {
    const { identifier } = req.params;
    const accept = req.headers['accept'] || '';
    const format = (req.query.format || '').toLowerCase();

    // 1. Content Negotiation: Return CIRPASS-2 JSON-LD if requested by machine validator
    if (accept.includes('application/ld+json') || format === 'cirpass' || format === 'jsonld') {
      const product = getProduct(identifier);
      if (!product) {
        return res.status(404).json({ error: `Product '${identifier}' not found.` });
      }
      res.setHeader('Content-Type', 'application/ld+json');
      return res.json(exportCirpassJsonLd(product));
    }

    // 2. Return JSON data if requested via API
    if (accept.includes('application/json') || format === 'json') {
      const product = getProduct(identifier);
      if (!product) {
        return res.status(404).json({ success: false, error: `Product '${identifier}' not found.` });
      }
      return res.json({
        success: true,
        product,
        cirpass_jsonld: exportCirpassJsonLd(product),
        whattio_dpp_v2: exportWhattioDppV2(product)
      });
    }

    // 3. Return whatt.io DPP v2 schema
    if (format === 'whattio') {
      const product = getProduct(identifier);
      if (!product) {
        return res.status(404).json({ success: false, error: `Product '${identifier}' not found.` });
      }
      return res.json(exportWhattioDppV2(product));
    }

    // 4. Default: Serve the dedicated HTML DPP Passport Dossier Page
    res.sendFile(path.join(__dirname, '../../public/dpp.html'));
  } catch (err) {
    res.status(500).send(`Server Error: ${err.message}`);
  }
});

// Dedicated PDT Payload Endpoint for whatt.io Core
app.get('/api/products/:identifier/pdt', (req, res) => {
  try {
    const { identifier } = req.params;
    const product = getProduct(identifier);
    if (!product) {
      return res.status(404).json({ success: false, error: `Product '${identifier}' not found.` });
    }

    const totalSocs = (product.substances || []).length;
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const cleanId = encodeURIComponent(product.product_uri.split('/').pop() || product.id);

    const pdtPayload = {
      template_name: "Substances of Concern & Chemical Safety",
      template_id: "pdt-soc-chemical-safety-v1",
      espr_standard: "ESPR 2024/1781 Article 7",
      product_uri: product.product_uri,
      product_name: product.product_name,
      compliance_verdict: product.compliance_verdict,
      total_soc_count: totalSocs,
      has_svhc_candidate: (product.substances || []).some(s => s.is_svhc),
      has_pfas_forever_chemicals: (product.substances || []).some(s => s.is_pfas),
      requires_dismantling: (product.substances || []).some(s => s.cirpass_dpp?.dismantling_required),
      dossier_url: `${baseUrl}/dpp/${cleanId}`,
      cirpass_jsonld_url: `${baseUrl}/api/products/${encodeURIComponent(product.product_uri)}/export?format=cirpass`,
      whattio_dpp_url: `${baseUrl}/api/products/${encodeURIComponent(product.product_uri)}/export?format=whattio`,
      declared_substances: (product.substances || []).map(s => ({
        substance_name: s.preferred_name,
        cas_number: s.cas_number,
        ec_number: s.ec_number,
        component_location: s.component_name,
        material_type: s.material_type,
        concentration_pct: s.concentration_w_w,
        exceeds_0_1_pct_threshold: s.threshold_exceeded,
        dismantling_instructions: s.cirpass_dpp?.dismantling_instructions || "Standard processing"
      })),
      audit_timestamp: new Date().toISOString()
    };

    res.json({
      success: true,
      pdt: pdtPayload
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// List all DPP products
app.get('/api/products', (req, res) => {
  try {
    const products = getAllProducts();
    res.json({
      success: true,
      total: products.length,
      products
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get single product with complete chemical passport
app.get('/api/products/:identifier', (req, res) => {
  try {
    const { identifier } = req.params;
    const product = getProduct(identifier);
    if (!product) {
      return res.status(404).json({ success: false, error: `Product '${identifier}' not found.` });
    }

    res.json({
      success: true,
      product,
      cirpass_jsonld: exportCirpassJsonLd(product),
      whattio_dpp_v2: exportWhattioDppV2(product)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Post-Delivery SoC Builder & Injection: Map SoCs to a Product URI
app.post('/api/products/associate-socs', (req, res) => {
  try {
    const {
      product_uri,
      product_name,
      gtin,
      brand_name,
      product_category,
      manufacturer,
      batch_or_serial,
      items
    } = req.body;

    if (!product_uri) {
      return res.status(400).json({ success: false, error: 'Field "product_uri" is required.' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Expected array "items" with fields: cas (or cas_number), component_name, concentration_w_w.' });
    }

    const updatedProduct = associateSocsToProduct({
      product_uri,
      product_name,
      gtin,
      brand_name,
      product_category,
      manufacturer,
      batch_or_serial,
      items
    });

    res.json({
      success: true,
      message: `Successfully mapped ${items.length} Substance(s) of Concern to DPP product '${product_uri}'.`,
      product: updatedProduct,
      cirpass_jsonld: exportCirpassJsonLd(updatedProduct),
      whattio_dpp_v2: exportWhattioDppV2(updatedProduct)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Delete an association
app.delete('/api/products/:productId/socs/:assocId', (req, res) => {
  try {
    const { assocId } = req.params;
    removeSocFromProduct(assocId);
    res.json({ success: true, message: `Association '${assocId}' deleted.` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Multi-Format DPP Passport Export
app.get('/api/products/:identifier/export', (req, res) => {
  try {
    const { identifier } = req.params;
    const format = (req.query.format || 'cirpass').toLowerCase();
    const product = getProduct(identifier);

    if (!product) {
      return res.status(404).json({ success: false, error: `Product '${identifier}' not found.` });
    }

    if (format === 'cirpass' || format === 'jsonld') {
      res.setHeader('Content-Type', 'application/ld+json');
      res.setHeader('Content-Disposition', `attachment; filename="cirpass_dpp_${product.id}.jsonld"`);
      return res.json(exportCirpassJsonLd(product));
    } else if (format === 'whattio') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="whattio_dpp_v2_${product.id}.json"`);
      return res.json(exportWhattioDppV2(product));
    } else if (format === 'scip') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="echa_scip_${product.id}.json"`);
      return res.json(exportScipPayload(product));
    } else {
      res.status(400).json({ success: false, error: 'Unknown format. Supported: cirpass, whattio, scip.' });
    }
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 10. Bulk Export (JSON or CSV)
// -------------------------------------------------------------
app.get('/api/export', (req, res) => {
  try {
    const format = (req.query.format || 'json').toLowerCase();
    const records = getAllSubstances();

    if (format === 'csv') {
      const headers = [
        'CAS_Number', 'EC_Number', 'Preferred_Name', 'Molecular_Formula',
        'Molecular_Weight', 'GHS_Signal', 'Is_SVHC', 'PRIO_Level',
        'Is_RoHS', 'Is_POP', 'IARC_Group', 'Categories',
        'CIRPASS_ESPR_Category', 'Recycling_Circularity_Impact', 'Dismantling_Required',
        'Severity_Score', 'Alert_Level', 'EU_Compliance_Gate', 'SE_Horizon_Watch', 'US_Market_Readiness'
      ];
      const rows = records.map(r => {
        const rp = r.risk_profile || {};
        return [
          `"${r.identifiers.cas_number || ''}"`,
          `"${r.identifiers.ec_number || ''}"`,
          `"${(r.identifiers.preferred_name || '').replace(/"/g, '""')}"`,
          `"${r.identifiers.molecular_formula || ''}"`,
          r.identifiers.molecular_weight || '',
          `"${r.ghs_classification?.signal_word || ''}"`,
          r.regulatory_status?.echa_svhc?.is_listed ? 'TRUE' : 'FALSE',
          `"${r.prio_status?.priority_level || 'None'}"`,
          r.regulatory_status?.rohs_restricted?.is_restricted ? 'TRUE' : 'FALSE',
          r.regulatory_status?.stockholm_pop?.is_listed ? 'TRUE' : 'FALSE',
          `"${r.toxicology?.carcinogenicity?.iarc_group || ''}"`,
          `"${(r.concern_categories || []).join(';')}"`,
          `"${r.cirpass_dpp?.espr_category || ''}"`,
          `"${r.cirpass_dpp?.recycling_impact || ''}"`,
          r.cirpass_dpp?.dismantling_required ? 'TRUE' : 'FALSE',
          rp.severity_score !== undefined ? rp.severity_score : 0,
          `"${rp.alert_level || 'NOMINAL'}"`,
          rp.eu_compliance?.status ? `"${rp.eu_compliance.status}"` : '"Pass"',
          rp.se_strategic_warning?.is_pri_risk ? 'TRUE' : 'FALSE',
          rp.us_market_readiness?.label_required ? 'TRUE' : 'FALSE'
        ];
      });

      const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="whattio_soc_substances.csv"');
      return res.send(csvContent);
    }

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="whattio_soc_substances.json"');
    res.json({ total: records.length, exported_at: new Date().toISOString(), substances: records });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 8. Model Context Protocol (MCP) JSON-RPC 2.0 Endpoint
// -------------------------------------------------------------
app.post('/api/mcp', async (req, res) => {
  try {
    const response = await handleMcpRequest(req.body);
    res.json(response);
  } catch (err) {
    res.status(500).json({
      jsonrpc: '2.0',
      error: { code: -32603, message: err.message },
      id: req.body?.id || null
    });
  }
});

// -------------------------------------------------------------
// 9. Legal Disclaimer & Terms of Use (JSON & HTML)
// -------------------------------------------------------------
app.get('/api/legal', (req, res) => {
  res.json({
    success: true,
    title: "LEGAL DISCLAIMER & TERMS OF USE: SOC OPEN DATABASE",
    organization: "whatt.io",
    version: "1.0",
    effective_date: "2026-09-11",
    disclaimer_url: LEGAL_URL,
    summary: "The Substances of Concern (SOC) Database provided by whatt.io is an open-source technical conduit aggregating raw regulatory data. The service is provided 'AS IS' and 'AS AVAILABLE' without warranty of any kind. Independent verification against primary source documents is mandatory before regulatory filings.",
    sections: LEGAL_DISCLAIMER_SECTIONS
  });
});

app.get('/legal', (req, res) => {
  res.sendFile(path.join(__dirname, '../../public/legal.html'));
});

app.get('/terms', (req, res) => {
  res.redirect('/legal');
});

// Start listening if run directly (auto-bootstraps baseline snapshot if DB is empty)
async function startServer() {
  await bootstrapBaseline();
  return app.listen(PORT, () => {
    console.log(`🛡️  whatt.io SoC-Shield Server listening on http://localhost:${PORT}`);
    console.log(`🔌 MCP Endpoint active at http://localhost:${PORT}/api/mcp`);
    console.log(`📦 Mode: ${WHATTIO_CORE_API_URL ? 'Connected' : 'Standalone (Zero External Dependencies)'} | Snapshot: ${DATASET_SNAPSHOT_VERSION}`);
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('❌ Failed to start SoC-Shield server:', err);
    process.exit(1);
  });
}

module.exports = { app, PORT, startServer };
